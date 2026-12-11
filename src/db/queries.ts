// Consultas de lectura para el visor. Las escrituras viven en repository.ts.

import {
  defaultLeaf,
  hasForks,
  leavesOf,
  mainLeaf,
  newestLeaf,
  pathTo,
  type ThreadNode,
} from "../core/branches.ts";
import {
  MATCH_END,
  type Branches,
  MATCH_START,
  NATURAL_DIR,
  type ChainLink,
  type ConversationDetail,
  type ListSort,
  type SearchSort,
  type SortDir,
  type ConversationSummary,
  type ProjectFolder,
  type SearchHit,
  type SearchResult,
  type StepRun,
  type StoredMessage,
  type Tag,
  type ConversationTag,
} from "../core/api.ts";
import type { MessageKind, Role, Source } from "../core/types.ts";
import type { Db } from "./connection.ts";

// Los tests y otros módulos las siguen tomando de acá.
export { MATCH_END, MATCH_START };
export type { ConversationDetail, ConversationSummary, SearchHit, SearchResult, StoredMessage };

export interface ConversationFilter {
  source?: Source;
  /** Ruta del proyecto o carpeta, tal cual está guardada. */
  projectPath?: string;
  /** Fecha ISO; compara contra la última actualización del chat. */
  from?: string;
  to?: string;
  /** true: solo los faltantes; false: solo los presentes. */
  missing?: boolean;
  /**
   * true: solo las sesiones que otra continúa; false: sin ellas, porque la
   * que las continúa ya las trae enteras (decisión 0036).
   */
  continued?: boolean;
  /**
   * true: solo las sesiones hijas de OpenCode (subagentes); false: sin ellas,
   * que es lo de siempre (decisión 0070).
   */
  sidechain?: boolean;
  /** true: solo los ocultos; false: sin ellos (decisión 0038). */
  hidden?: boolean;
  /** Ids de etiquetas: solo los chats que tienen todas (decisión 0039). */
  tagIds?: number[];
  /** true: solo los chats sin ninguna etiqueta. */
  untagged?: boolean;
  limit: number;
  offset: number;
}

// Cadenas de sesiones, sobre `conversations c`. El enlace vale solo si la otra
// sesión está en la base; si no, la vieja es la única copia y se muestra.
const NEXT_ID = `(SELECT n.id FROM conversations n
  WHERE n.source = c.source AND n.external_id = c.continued_in AND n.id <> c.id)`;
const PREVIOUS_ID = `(SELECT p.id FROM conversations p
  WHERE p.source = c.source AND p.continued_in = c.external_id AND p.id <> c.id
  ORDER BY p.updated_at DESC, p.id DESC LIMIT 1)`;

// Subagentes de OpenCode: la sesión hija guarda su `parentId` en la metadata (decisión 0070).
const IS_SIDECHAIN = `json_extract(c.metadata, '$.parentId') IS NOT NULL`;

// Ocultos y etiquetas van por id externo, como la importación (decisiones 0038 y 0039).
const IS_HIDDEN = `EXISTS (SELECT 1 FROM hidden_conversations h
  WHERE h.source = c.source AND h.external_id = c.external_id)`;
const TAGS_JSON = `(SELECT json_group_array(json_object('id', t.id, 'name', t.name, 'origin', ct.origin) ORDER BY t.name_key)
  FROM conversation_tags ct JOIN tags t ON t.id = ct.tag_id
  WHERE ct.source = c.source AND ct.external_id = c.external_id)`;

/** Condiciones SQL de un filtro sobre la tabla `conversations` (alias `c`). */
function conversationWhere(filter: ConversationFilter): { clauses: string[]; params: Record<string, string | number> } {
  const clauses: string[] = [];
  const params: Record<string, string | number> = {};
  if (filter.source) {
    clauses.push("c.source = @source");
    params["source"] = filter.source;
  }
  if (filter.projectPath) {
    clauses.push("c.project_path = @projectPath");
    params["projectPath"] = filter.projectPath;
  }
  if (filter.from) {
    clauses.push("c.updated_at >= @from");
    params["from"] = filter.from;
  }
  if (filter.to) {
    clauses.push("c.updated_at <= @to");
    params["to"] = filter.to;
  }
  if (filter.missing !== undefined) {
    clauses.push("c.missing_from_latest_export = @missing");
    params["missing"] = filter.missing ? 1 : 0;
  }
  if (filter.continued !== undefined) {
    clauses.push(`${NEXT_ID} IS ${filter.continued ? "NOT NULL" : "NULL"}`);
  }
  if (filter.sidechain !== undefined) {
    clauses.push(filter.sidechain ? IS_SIDECHAIN : `NOT ${IS_SIDECHAIN}`);
  }
  if (filter.hidden !== undefined) {
    clauses.push(filter.hidden ? IS_HIDDEN : `NOT ${IS_HIDDEN}`);
  }
  filter.tagIds?.forEach((tagId, i) => {
    clauses.push(`EXISTS (SELECT 1 FROM conversation_tags ct
      WHERE ct.tag_id = @tag${i} AND ct.source = c.source AND ct.external_id = c.external_id)`);
    params[`tag${i}`] = tagId;
  });
  if (filter.untagged) {
    clauses.push(`NOT EXISTS (SELECT 1 FROM conversation_tags ct WHERE ct.source = c.source AND ct.external_id = c.external_id)`);
  }
  return { clauses, params };
}

const SUMMARY_COLUMNS = `
  c.id, c.source, c.external_id AS externalId, c.title, c.project_path AS projectPath,
  c.created_at AS createdAt, c.updated_at AS updatedAt, c.message_count AS messageCount,
  c.token_estimate AS tokenEstimate, c.dialog_token_estimate AS dialogTokenEstimate,
  c.missing_from_latest_export AS missing, ${NEXT_ID} AS continuedInId, ${PREVIOUS_ID} AS continuesId,
  ${IS_HIDDEN} AS hidden, ${TAGS_JSON} AS tags`;

type SummaryRow = Omit<ConversationSummary, "missing" | "hidden" | "tags"> & { missing: number; hidden: number; tags: string };

const toSummary = (row: SummaryRow): ConversationSummary => ({
  ...row,
  missing: row.missing === 1,
  hidden: row.hidden === 1,
  tags: JSON.parse(row.tags) as ConversationTag[],
});

/** Orden de la lista; sin sentido, va el natural de cada criterio. */
export interface ListOrder {
  sort?: ListSort;
  dir?: SortDir;
}

/** Valor por el que se ordena cada criterio, sobre `conversations c`. */
const SORT_EXPR: Record<ListSort, string> = {
  updated: "c.updated_at",
  created: "c.created_at",
  tokens: "c.token_estimate",
  messages: "c.message_count",
  title: "fold(c.title)",
  duration: "julianday(c.updated_at) - julianday(c.created_at)",
  // Parte del chat que es diálogo; null en los chats vacíos, que van al final.
  dialog: "CAST(c.dialog_token_estimate AS REAL) / NULLIF(c.token_estimate, 0)",
};

/** ORDER BY de un criterio: los que no tienen el dato, siempre al final; a igual valor, por id. */
function orderBy(sort: ListSort, dir: SortDir = NATURAL_DIR[sort]): string {
  const expr = SORT_EXPR[sort];
  const d = dir === "asc" ? "ASC" : "DESC";
  return `${expr} IS NULL, ${expr} ${d}, c.id ${d}`;
}

/**
 * Carpetas con chats, la de uso más reciente primero. No cuenta las sesiones
 * que otra continúa: la lista las oculta de entrada.
 */
export function listProjectFolders(db: Db): ProjectFolder[] {
  return db
    .prepare(
      `SELECT c.project_path AS path, COUNT(*) AS conversations, MAX(c.updated_at) AS updatedAt
       FROM conversations c WHERE c.project_path IS NOT NULL AND ${NEXT_ID} IS NULL AND NOT ${IS_SIDECHAIN}
       GROUP BY c.project_path ORDER BY updatedAt IS NULL, updatedAt DESC`,
    )
    .all() as ProjectFolder[];
}

/**
 * Etiquetas por nombre, con cuántos chats las tienen. No cuenta las sesiones
 * que otra continúa ni los ocultos: la lista no los muestra de entrada.
 */
export function listTags(db: Db): Tag[] {
  return db
    .prepare(
      `SELECT t.id, t.name,
              (SELECT COUNT(*) FROM conversation_tags ct
               JOIN conversations c ON c.source = ct.source AND c.external_id = ct.external_id
               WHERE ct.tag_id = t.id AND ${NEXT_ID} IS NULL AND NOT ${IS_HIDDEN} AND NOT ${IS_SIDECHAIN}) AS conversations
       FROM tags t ORDER BY t.name_key`,
    )
    .all() as Tag[];
}

/** Etiquetas de un chat, por nombre. */
export function getConversationTags(db: Db, conversationId: number): ConversationTag[] {
  const row = db.prepare(`SELECT ${TAGS_JSON} AS tags FROM conversations c WHERE c.id = ?`).get(conversationId) as
    | { tags: string }
    | undefined;
  return row ? (JSON.parse(row.tags) as ConversationTag[]) : [];
}

/** Lista de chats (por defecto, del más reciente al más viejo), con el total para paginar. */
export function listConversations(
  db: Db,
  filter: ConversationFilter & ListOrder,
): { total: number; items: ConversationSummary[] } {
  const { clauses, params } = conversationWhere(filter);
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

  const { total } = db.prepare(`SELECT COUNT(*) AS total FROM conversations c ${where}`).get(params) as {
    total: number;
  };
  const rows = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM conversations c ${where}
       ORDER BY ${orderBy(filter.sort ?? "updated", filter.dir)}
       LIMIT @limit OFFSET @offset`,
    )
    .all({ ...params, limit: filter.limit, offset: filter.offset }) as SummaryRow[];
  return { total, items: rows.map(toSummary) };
}

/** Filas de varios chats, en el orden de `ids`; los que no existen no vienen. */
export function getConversationSummaries(db: Db, ids: readonly number[]): ConversationSummary[] {
  if (!ids.length) return [];
  const rows = db
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM conversations c WHERE c.id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(ids)) as SummaryRow[];
  const byId = new Map(rows.map((r) => [r.id, toSummary(r)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export function getConversation(db: Db, id: number): ConversationDetail | undefined {
  const row = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS}, metadata,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.in_main_thread = 0) AS offThreadCount
       FROM conversations c WHERE c.id = ?`,
    )
    .get(id) as (SummaryRow & { metadata: string; offThreadCount: number }) | undefined;  if (!row) return undefined;
  const { metadata, ...rest } = row;
  const previous = chainLink(db, row.continuesId);
  return {
    ...toSummary(rest),
    metadata: JSON.parse(metadata) as Record<string, unknown>,
    offThreadCount: row.offThreadCount,
    previous: previous && { ...previous, copiedUntilSeq: copiedUntilSeq(db, id, previous.id) },
    next: chainLink(db, row.continuedInId),
  };
}

function chainLink(db: Db, id: number | null): ChainLink | null {
  if (id === null) return null;
  return (
    (db.prepare(`SELECT id, title, updated_at AS updatedAt FROM conversations WHERE id = ?`).get(id) as ChainLink | undefined) ??
    null
  );
}

/**
 * Última posición de `id` con un mensaje copiado de `previousId`: la sesión
 * continuada repite los mismos ids de mensaje de la anterior, al principio.
 */
function copiedUntilSeq(db: Db, id: number, previousId: number): number | null {
  const row = db
    .prepare(
      `SELECT MAX(b.seq) AS seq FROM messages b
       JOIN messages a ON a.conversation_id = @previousId AND a.external_id = b.external_id
       WHERE b.conversation_id = @id`,
    )
    .get({ id, previousId }) as { seq: number | null };
  return row.seq;
}

export interface MessageFilter {
  /** false: incluye también las ramas y rewinds. */
  mainThreadOnly: boolean;
  /** Ids de los nodos de otra rama (decisión 0037); si viene, reemplaza al hilo principal. */
  path?: string[];
  /** Si viene, solo esos tipos. */
  kinds?: MessageKind[];
  /** Rango de posiciones, inclusive (para abrir un tramo de pasos). */
  fromSeq?: number;
  toSeq?: number;
}

/** Mensajes de un chat en orden. */
export function getMessages(db: Db, conversationId: number, filter: MessageFilter): StoredMessage[] {
  const where = ["conversation_id = ?"];
  const params: (string | number)[] = [conversationId];
  if (filter.path) {
    where.push("node_id IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(filter.path));
  } else if (filter.mainThreadOnly) where.push("in_main_thread = 1");
  if (filter.kinds?.length) {
    where.push(`kind IN (${filter.kinds.map(() => "?").join(", ")})`);
    params.push(...filter.kinds);
  }
  if (filter.fromSeq !== undefined) {
    where.push("seq >= ?");
    params.push(filter.fromSeq);
  }
  if (filter.toSeq !== undefined) {
    where.push("seq <= ?");
    params.push(filter.toSeq);
  }
  const rows = db
    .prepare(
      `SELECT id, seq, role, kind, text, tool_name AS toolName, created_at AS createdAt,
              in_main_thread AS inMainThread, is_sidechain AS isSidechain, token_estimate AS tokenEstimate,
              node_id AS nodeId
       FROM messages WHERE ${where.join(" AND ")} ORDER BY seq`,
    )
    .all(...params) as (Omit<StoredMessage, "inMainThread" | "isSidechain"> & {
    inMainThread: number;
    isSidechain: number;
  })[];
  return rows.map((r) => ({ ...r, inMainThread: r.inMainThread === 1, isSidechain: r.isSidechain === 1 }));
}

/**
 * Tramos de pasos del hilo principal (o de la rama de `path`), sin el texto:
 * el chat más pesado tiene miles de pasos y decenas de MB, y el visor los pide
 * de a un tramo.
 */
export function getStepRuns(db: Db, conversationId: number, path?: string[]): StepRun[] {
  const rows = db
    .prepare(
      `SELECT seq, kind, tool_name AS toolName, token_estimate AS tokenEstimate
       FROM messages WHERE conversation_id = ? AND ${path ? "node_id IN (SELECT value FROM json_each(?))" : "in_main_thread = 1"}
       ORDER BY seq`,
    )
    .all(...(path ? [conversationId, JSON.stringify(path)] : [conversationId])) as { seq: number; kind: MessageKind; toolName: string | null; tokenEstimate: number }[];

  const runs: StepRun[] = [];
  let run: (StepRun & { toolCounts: Map<string, number> }) | null = null;
  const close = () => {
    if (!run) return;
    const { toolCounts, ...rest } = run;
    rest.tools = [...toolCounts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    runs.push(rest);
    run = null;
  };
  for (const row of rows) {
    if (row.kind === "text") {
      close();
      continue;
    }
    run ??= { firstSeq: row.seq, lastSeq: row.seq, count: 0, tools: [], kinds: {}, tokenEstimate: 0, toolCounts: new Map() };
    run.lastSeq = row.seq;
    run.count++;
    run.tokenEstimate += row.tokenEstimate;
    // Se cuentan las llamadas; los resultados van con ellas.
    if (row.kind === "tool_use") {
      const name = row.toolName || "herramienta";
      run.toolCounts.set(name, (run.toolCounts.get(name) ?? 0) + 1);
    } else if (row.kind !== "tool_result") {
      run.kinds[row.kind] = (run.kinds[row.kind] ?? 0) + 1;
    }
  }
  close();
  return runs;
}

/** Nodos del árbol de ramas de un chat, en orden. Vacío si la fuente no arma árbol. */
export function getThreadNodes(db: Db, conversationId: number): ThreadNode[] {
  const rows = db
    .prepare(
      `SELECT node_id AS id, parent_node_id AS parent, MIN(role) AS role, MIN(seq) AS firstSeq, MAX(seq) AS lastSeq,
              MIN(created_at) AS createdAt, MAX(in_main_thread) AS inMainThread
       FROM messages WHERE conversation_id = ? AND node_id IS NOT NULL
       GROUP BY node_id ORDER BY firstSeq`,
    )
    .all(conversationId) as (Omit<ThreadNode, "inMainThread"> & { inMainThread: number })[];
  return rows.map((r) => ({ ...r, inMainThread: r.inMainThread === 1 }));
}

/**
 * Ramas de un chat y cuál se ve, si el chat tiene alguna bifurcación (null si
 * no). Un `leaf` que no es el final de una rama lleva a la más reciente que
 * sale de él; uno que no existe, a la principal.
 */
export function getBranches(db: Db, conversationId: number, leaf?: string): Branches | null {
  const nodes = getThreadNodes(db, conversationId);
  if (!hasForks(nodes)) return null;
  const main = mainLeaf(nodes) as string;
  const chosen = db
    .prepare(
      `SELECT b.leaf_node AS leaf, b.chosen_at AS chosenAt FROM branch_choices b
       JOIN conversations c ON c.source = b.source AND c.external_id = b.external_id
       WHERE c.id = ?`,
    )
    .get(conversationId) as Branches["chosen"] | undefined;
  return {
    nodes,
    leaf: (leaf !== undefined ? newestLeaf(nodes, leaf) : null) ?? main,
    mainLeaf: main,
    defaultLeaf: defaultLeaf(nodes) as string,
    leafCount: leavesOf(nodes).length,
    chosen: chosen ?? null,
  };
}

/** Nodos de la rama que se ve, o undefined si es la principal (alcanza con in_main_thread). */
export function branchPath(branches: Branches | null): string[] | undefined {
  return branches && branches.leaf !== branches.mainLeaf ? pathTo(branches.nodes, branches.leaf) : undefined;
}

/**
 * Convierte lo que escribe la persona en una consulta FTS5 segura: cada
 * palabra suelta busca por prefijo ("deci" encuentra "decisión") y lo que va
 * entre comillas busca la frase exacta. Todas las partes tienen que estar.
 * Devuelve null si no queda nada que buscar.
 */
export function toFtsQuery(input: string): string | null {
  const parts: string[] = [];
  for (const [, phrase, word] of input.matchAll(/"([^"]*)"?|(\S+)/g)) {
    const text = phrase ?? word ?? "";
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    const quoted = `"${text.replaceAll('"', '""')}"`;
    parts.push(phrase === undefined ? `${quoted}*` : quoted);
  }
  return parts.length ? parts.join(" ") : null;
}

export interface SearchOptions extends ConversationFilter {
  /** Lo que escribió la persona; se pasa por toFtsQuery. */
  query: string;
  /** relevance: primero los que coinciden en el título; el resto, como en la lista. */
  sort: SearchSort;
  /** Sentido de los órdenes de la lista; la relevancia no lo usa. */
  dir?: SortDir;
  /** false: busca también en ramas y rewinds. */
  mainThreadOnly: boolean;
  /** Si viene, busca solo en esos tipos de mensaje. */
  kinds?: MessageKind[];
}


/**
 * Busca chats por título y por texto de los mensajes. Devuelve un resultado
 * por chat, con el mensaje que mejor coincide. El fragmento se calcula solo
 * para los resultados de la página: calcularlo para todas las coincidencias
 * tardaba segundos con palabras comunes.
 */
export function searchConversations(db: Db, options: SearchOptions): { total: number; items: SearchResult[] } {
  const match = toFtsQuery(options.query);
  if (!match) return { total: 0, items: [] };

  const { clauses, params } = conversationWhere(options);
  const messageClauses = ["messages_fts MATCH @match"];
  if (options.mainThreadOnly) messageClauses.push("m.in_main_thread = 1");
  if (options.kinds?.length) {
    messageClauses.push(`m.kind IN (${options.kinds.map((_, i) => `@kind${i}`).join(", ")})`);
    options.kinds.forEach((k, i) => (params[`kind${i}`] = k));
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const order =
    options.sort === "relevance" ? "f.titleRank IS NULL, f.titleRank, f.best, c.id DESC" : orderBy(options.sort, options.dir);

  // MATERIALIZED: sin eso SQLite mezcla la CTE con el GROUP BY y bm25() falla.
  const found = `
    WITH message_hits AS MATERIALIZED (
      SELECT m.conversation_id AS cid, m.id AS mid, bm25(messages_fts) AS rank
      FROM messages_fts JOIN messages m ON m.id = messages_fts.rowid
      WHERE ${messageClauses.join(" AND ")}
    ),
    best_hits AS (
      SELECT cid, COUNT(*) AS matches, MIN(rank) AS best, mid FROM message_hits GROUP BY cid
    ),
    title_hits AS MATERIALIZED (
      SELECT rowid AS cid, bm25(conversations_fts) AS titleRank
      FROM conversations_fts WHERE conversations_fts MATCH @match
    ),
    found AS (
      SELECT COALESCE(t.cid, b.cid) AS cid, t.titleRank, b.matches, b.best, b.mid
      FROM title_hits t FULL JOIN best_hits b ON b.cid = t.cid
    )`;
  const allParams = { ...params, match, limit: options.limit, offset: options.offset };

  const rows = db
    .prepare(
      `${found}
       SELECT ${SUMMARY_COLUMNS}, f.titleRank IS NOT NULL AS titleMatch,
              COALESCE(f.matches, 0) AS matches, f.mid AS messageId, COUNT(*) OVER () AS total
       FROM found f JOIN conversations c ON c.id = f.cid
       ${where}
       ORDER BY ${order}
       LIMIT @limit OFFSET @offset`,
    )
    .all(allParams) as (SummaryRow & { titleMatch: number; matches: number; messageId: number | null; total: number })[];

  // Con una página vacía (offset de más) no hay fila de donde sacar el total.
  const total =
    rows[0]?.total ??
    (options.offset > 0
      ? (db.prepare(`${found} SELECT COUNT(*) AS n FROM found f JOIN conversations c ON c.id = f.cid ${where}`).get(allParams) as { n: number }).n
      : 0);

  // CAST: better-sqlite3 pasa los números como decimales y, con "rowid = 2.0",
  // FTS5 ignora el filtro y devuelve la primera coincidencia de toda la base.
  const titleOf = db.prepare(
    `SELECT highlight(conversations_fts, 0, @start, @end) AS title
     FROM conversations_fts WHERE conversations_fts MATCH @match AND rowid = CAST(@id AS INTEGER)`,
  );
  const hitOf = db.prepare(
    `SELECT m.id AS messageId, m.seq, m.role, m.kind, snippet(messages_fts, 0, @start, @end, '…', 16) AS snippet
     FROM messages_fts JOIN messages m ON m.id = messages_fts.rowid
     WHERE messages_fts MATCH @match AND messages_fts.rowid = CAST(@id AS INTEGER)`,
  );
  const marks = { match, start: MATCH_START, end: MATCH_END };

  const items = rows.map(({ titleMatch, matches, messageId, total: _total, ...row }): SearchResult => ({
    ...toSummary(row),
    titleHighlight: titleMatch ? (titleOf.get({ ...marks, id: row.id }) as { title: string }).title : null,
    matches,
    hit: messageId === null ? null : ((hitOf.get({ ...marks, id: messageId }) as SearchHit | undefined) ?? null),
  }));
  return { total, items };
}
