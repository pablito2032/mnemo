import { defaultLeaf, leavesOf, pathTo } from "../core/branches.ts";
import { hashConversation } from "../core/hash.ts";
import { estimateTokens } from "../core/tokens.ts";
import type { TagRef } from "../core/api.ts";
import type { Conversation, Project, Source } from "../core/types.ts";
import type { Db } from "./connection.ts";
import { getThreadNodes } from "./queries.ts";
import { getCharsPerToken } from "./settings.ts";

export interface SourceFileInfo {
  path: string;
  /** null si el origen no es un archivo suelto (por ejemplo, una exportación). */
  mtimeMs: number | null;
  size: number | null;
}

export interface StoredSourceState {
  sourcePath: string | null;
  sourceMtimeMs: number | null;
  sourceSize: number | null;
}

export type UpsertResult = "inserted" | "updated" | "unchanged";

export function getSourceState(
  db: Db,
  source: Source,
  externalId: string,
): StoredSourceState | undefined {
  return db
    .prepare(
      `SELECT source_path AS sourcePath, source_mtime_ms AS sourceMtimeMs, source_size AS sourceSize
       FROM conversations WHERE source = ? AND external_id = ?`,
    )
    .get(source, externalId) as StoredSourceState | undefined;
}

/**
 * Guarda una conversación sin duplicar. Si el contenido no cambió (mismo
 * hash) solo actualiza los datos del archivo de origen; si cambió, reemplaza
 * todos sus mensajes en una transacción.
 */
export function upsertConversation(
  db: Db,
  conversation: Conversation,
  file: SourceFileInfo | null,
): UpsertResult {
  const hash = hashConversation(conversation);
  const now = new Date().toISOString();

  const existing = db
    .prepare(`SELECT id, content_hash AS hash FROM conversations WHERE source = ? AND external_id = ?`)
    .get(conversation.source, conversation.externalId) as { id: number; hash: string } | undefined;

  const fileParams = {
    sourcePath: file?.path ?? null,
    sourceMtimeMs: file?.mtimeMs != null ? Math.trunc(file.mtimeMs) : null,
    sourceSize: file?.size ?? null,
  };

  if (existing && existing.hash === hash) {
    db.prepare(
      `UPDATE conversations
       SET source_path = @sourcePath, source_mtime_ms = @sourceMtimeMs, source_size = @sourceSize
       WHERE id = @id`,
    ).run({ ...fileParams, id: existing.id });
    return "unchanged";
  }

  const charsPerToken = getCharsPerToken(db);
  const tokens = conversation.messages.map((m) => estimateTokens(m.text, charsPerToken));
  const mainThreadTokens = conversation.messages.reduce(
    (sum, m, i) => (m.inMainThread ? sum + (tokens[i] ?? 0) : sum),
    0,
  );
  const dialogTokens = conversation.messages.reduce(
    (sum, m, i) => (m.inMainThread && m.kind === "text" ? sum + (tokens[i] ?? 0) : sum),
    0,
  );

  const row = {
    source: conversation.source,
    externalId: conversation.externalId,
    title: conversation.title,
    projectPath: conversation.projectPath,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    messageCount: conversation.messages.length,
    tokenEstimate: mainThreadTokens,
    dialogTokenEstimate: dialogTokens,
    hash,
    ...fileParams,
    metadata: JSON.stringify(conversation.metadata),
    importedAt: now,
  };

  const insertMessage = db.prepare(
    `INSERT INTO messages
       (conversation_id, seq, external_id, role, kind, text, tool_name, created_at,
        in_main_thread, is_sidechain, token_estimate, node_id, parent_node_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  db.transaction(() => {
    let id: number;
    if (existing) {
      id = existing.id;
      db.prepare(
        `UPDATE conversations SET
           title = @title, project_path = @projectPath, created_at = @createdAt,
           updated_at = @updatedAt, message_count = @messageCount,
           token_estimate = @tokenEstimate, dialog_token_estimate = @dialogTokenEstimate, content_hash = @hash,
           source_path = @sourcePath, source_mtime_ms = @sourceMtimeMs,
           source_size = @sourceSize, metadata = @metadata, imported_at = @importedAt
         WHERE id = @id`,
      ).run({ ...row, id });
      db.prepare(`DELETE FROM messages WHERE conversation_id = ?`).run(id);
    } else {
      const result = db
        .prepare(
          `INSERT INTO conversations
             (source, external_id, title, project_path, created_at, updated_at,
              message_count, token_estimate, dialog_token_estimate, content_hash, source_path,
              source_mtime_ms, source_size, metadata, imported_at)
           VALUES
             (@source, @externalId, @title, @projectPath, @createdAt, @updatedAt,
              @messageCount, @tokenEstimate, @dialogTokenEstimate, @hash, @sourcePath,
              @sourceMtimeMs, @sourceSize, @metadata, @importedAt)`,
        )
        .run(row);
      id = Number(result.lastInsertRowid);
    }

    conversation.messages.forEach((m, seq) => {
      insertMessage.run(
        id,
        seq,
        m.externalId,
        m.role,
        m.kind,
        m.text,
        m.toolName,
        m.createdAt,
        m.inMainThread ? 1 : 0,
        m.isSidechain ? 1 : 0,
        tokens[seq] ?? 0,
        m.nodeId ?? null,
        m.parentNodeId ?? null,
      );
    });

    // Los mensajes se reemplazaron: si había una rama fijada, se vuelve a aplicar.
    const choice = getBranchChoice(db, conversation.source, conversation.externalId);
    if (choice) applyMainThread(db, id, choice.leaf);
  })();

  return existing ? "updated" : "inserted";
}

/** Guarda un proyecto y reemplaza sus documentos. */
export function upsertProject(db: Db, project: Project): void {
  const row = {
    source: project.source,
    externalId: project.externalId,
    name: project.name,
    description: project.description,
    promptTemplate: project.promptTemplate,
    isStarter: project.isStarter ? 1 : 0,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    importedAt: new Date().toISOString(),
  };
  const insertDoc = db.prepare(
    `INSERT INTO project_docs (project_id, external_id, filename, content, created_at, token_estimate)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  const charsPerToken = getCharsPerToken(db);
  db.transaction(() => {
    const { id } = db
      .prepare(
        `INSERT INTO projects
           (source, external_id, name, description, prompt_template, is_starter,
            created_at, updated_at, imported_at)
         VALUES
           (@source, @externalId, @name, @description, @promptTemplate, @isStarter,
            @createdAt, @updatedAt, @importedAt)
         ON CONFLICT (source, external_id) DO UPDATE SET
           name = excluded.name, description = excluded.description,
           prompt_template = excluded.prompt_template, is_starter = excluded.is_starter,
           created_at = excluded.created_at, updated_at = excluded.updated_at,
           imported_at = excluded.imported_at
         RETURNING id`,
      )
      .get(row) as { id: number };
    db.prepare(`DELETE FROM project_docs WHERE project_id = ?`).run(id);
    for (const d of project.docs) {
      insertDoc.run(id, d.externalId, d.filename, d.content, d.createdAt, estimateTokens(d.content, charsPerToken));
    }
  })();
}

export interface AppExportRecord {
  path: string;
  fingerprint: string;
  exportedAt: string;
  /** Desde cuándo trae los chats (por fecha de creación); null si se tomó como completa. */
  periodStart: string | null;
  /** El período lo indicó la persona: se respeta al reimportar. */
  periodManual: boolean;
}

export function getAppExport(db: Db, path: string): AppExportRecord | undefined {
  const row = db
    .prepare(
      `SELECT path, fingerprint, exported_at AS exportedAt, period_start AS periodStart, period_manual AS periodManual
       FROM app_exports WHERE path = ?`,
    )
    .get(path) as (Omit<AppExportRecord, "periodManual"> & { periodManual: number }) | undefined;
  return row ? { ...row, periodManual: row.periodManual === 1 } : undefined;
}

/** Si ya se importó una exportación con ese created_at (en cualquier carpeta). */
export function hasAppExportFrom(db: Db, exportedAt: string): boolean {
  return db.prepare(`SELECT 1 FROM app_exports WHERE exported_at = ?`).get(exportedAt) !== undefined;
}

/** Fecha de la exportación más nueva que ya se importó. */
export function getLatestAppExportDate(db: Db): string | null {
  const row = db.prepare(`SELECT MAX(exported_at) AS latest FROM app_exports`).get() as { latest: string | null };
  return row.latest;
}

export function saveAppExport(db: Db, record: AppExportRecord, conversations: number): void {
  db.prepare(
    `INSERT INTO app_exports (path, fingerprint, exported_at, conversations, imported_at, period_start, period_manual)
     VALUES (@path, @fingerprint, @exportedAt, @conversations, @importedAt, @periodStart, @periodManual)
     ON CONFLICT (path) DO UPDATE SET
       fingerprint = excluded.fingerprint, exported_at = excluded.exported_at,
       conversations = excluded.conversations, imported_at = excluded.imported_at,
       period_start = excluded.period_start, period_manual = excluded.period_manual`,
  ).run({ ...record, periodManual: record.periodManual ? 1 : 0, conversations, importedAt: new Date().toISOString() });
}

export interface MissingMarks {
  /** Chats de la fuente que quedaron marcados como faltantes. */
  missing: number;
  /** Chats que no vinieron pero son anteriores al período: quedaron como estaban. */
  outside: number;
  /** Ids de los chats cuya marca cambió, para avisar a la interfaz. */
  toggled: number[];
}

/**
 * Marca los chats de la fuente que no están en `presentIds` y desmarca los que
 * sí. Nunca borra: un chat eliminado en claude.ai se conserva.
 *
 * Con `sinceMs`, la exportación es parcial (decisión 0060): un chat creado
 * antes no podía venir, así que su marca queda como estaba. Uno sin fecha de
 * creación cuenta como anterior, para no marcarlo por error.
 */
export function markMissingConversations(
  db: Db,
  source: Source,
  presentIds: Iterable<string>,
  sinceMs: number | null = null,
): MissingMarks {
  const present = new Set(presentIds);
  return db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT id, external_id AS externalId, created_at AS createdAt, missing_from_latest_export AS marked
         FROM conversations WHERE source = ?`,
      )
      .all(source) as { id: number; externalId: string; createdAt: string | null; marked: number }[];
    const update = db.prepare(`UPDATE conversations SET missing_from_latest_export = ? WHERE id = ?`);
    let outside = 0;
    const toggled: number[] = [];
    const mark = (row: (typeof rows)[number], value: 0 | 1) => {
      if (row.marked === value) return;
      update.run(value, row.id);
      toggled.push(row.id);
    };
    for (const row of rows) {
      if (present.has(row.externalId)) {
        mark(row, 0);
      } else if (sinceMs !== null && !(Date.parse(row.createdAt ?? "") >= sinceMs)) {
        outside++;
      } else {
        mark(row, 1);
      }
    }
    const { n } = db
      .prepare(`SELECT COUNT(*) AS n FROM conversations WHERE source = ? AND missing_from_latest_export = 1`)
      .get(source) as { n: number };
    return { missing: n, outside, toggled };
  })();
}

export interface BranchChoice {
  leaf: string;
  chosenAt: string;
}

export function getBranchChoice(db: Db, source: Source, externalId: string): BranchChoice | null {
  return (
    (db
      .prepare(`SELECT leaf_node AS leaf, chosen_at AS chosenAt FROM branch_choices WHERE source = ? AND external_id = ?`)
      .get(source, externalId) as BranchChoice | undefined) ?? null
  );
}

/**
 * Marca como hilo principal la rama que termina en `leaf` y recalcula los
 * tokens del chat, que cuentan solo el hilo principal. Devuelve false si el
 * nodo no está en el chat; en ese caso no cambia nada.
 */
export function applyMainThread(db: Db, conversationId: number, leaf: string): boolean {
  const nodes = getThreadNodes(db, conversationId);
  const path = pathTo(nodes, leaf);
  if (!path.length) return false;
  db.prepare(
    `UPDATE messages SET in_main_thread = (node_id IN (SELECT value FROM json_each(?)))
     WHERE conversation_id = ? AND node_id IS NOT NULL`,
  ).run(JSON.stringify(path), conversationId);
  db.prepare(
    `UPDATE conversations SET
       token_estimate = COALESCE((SELECT SUM(token_estimate) FROM messages
         WHERE conversation_id = @id AND in_main_thread = 1), 0),
       dialog_token_estimate = COALESCE((SELECT SUM(token_estimate) FROM messages
         WHERE conversation_id = @id AND in_main_thread = 1 AND kind = 'text'), 0)
     WHERE id = @id`,
  ).run({ id: conversationId });
  return true;
}

/**
 * Fija la rama que termina en `leaf` como principal, o vuelve a la automática
 * (la del último mensaje, decisión 0022) con null. Devuelve false si el chat
 * no existe o el nodo no es el final de una rama.
 */
export function setBranchChoice(db: Db, conversationId: number, leaf: string | null): boolean {
  const row = externalKey(db, conversationId);
  if (!row) return false;
  const nodes = getThreadNodes(db, conversationId);
  const target = leaf ?? defaultLeaf(nodes);
  if (target === null || !leavesOf(nodes).some((n) => n.id === target)) return false;

  db.transaction(() => {
    if (leaf === null) {
      db.prepare(`DELETE FROM branch_choices WHERE source = ? AND external_id = ?`).run(row.source, row.externalId);
    } else {
      db.prepare(
        `INSERT INTO branch_choices (source, external_id, leaf_node, chosen_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (source, external_id) DO UPDATE SET leaf_node = excluded.leaf_node, chosen_at = excluded.chosen_at`,
      ).run(row.source, row.externalId, leaf, new Date().toISOString());
    }
    applyMainThread(db, conversationId, target);
  })();
  return true;
}

/** Fuente e id externo de un chat: la rama fijada, los ocultos y las etiquetas se guardan por ahí. */
function externalKey(db: Db, conversationId: number): { source: Source; externalId: string } | undefined {
  return db.prepare(`SELECT source, external_id AS externalId FROM conversations WHERE id = ?`).get(conversationId) as
    | { source: Source; externalId: string }
    | undefined;
}

/** Oculta un chat o lo vuelve a mostrar. Devuelve false si el chat no existe. */
export function setHidden(db: Db, conversationId: number, hidden: boolean): boolean {
  const key = externalKey(db, conversationId);
  if (!key) return false;
  if (hidden) {
    db.prepare(
      `INSERT INTO hidden_conversations (source, external_id, hidden_at) VALUES (?, ?, ?)
       ON CONFLICT (source, external_id) DO NOTHING`,
    ).run(key.source, key.externalId, new Date().toISOString());
  } else {
    db.prepare(`DELETE FROM hidden_conversations WHERE source = ? AND external_id = ?`).run(key.source, key.externalId);
  }
  return true;
}

export const TAG_MAX_LENGTH = 40;

/** Nombre de una etiqueta como se guarda: sin espacios de más. */
export const cleanTagName = (name: string) => name.trim().replace(/\s+/g, " ");

/** Clave para comparar nombres sin mayúsculas ni acentos. */
export const tagKey = (name: string) =>
  cleanTagName(name).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Error de una etiqueta: el servidor lo responde como 400 o 409. */
export class TagError extends Error {
  /** true: choca con otra etiqueta (409). */
  readonly conflict: boolean;
  constructor(message: string, conflict = false) {
    super(message);
    this.conflict = conflict;
  }
}

function checkTagName(name: string): string {
  const clean = cleanTagName(name);
  if (!clean) throw new TagError("La etiqueta no puede quedar vacía");
  if (clean.length > TAG_MAX_LENGTH) throw new TagError(`La etiqueta puede tener hasta ${TAG_MAX_LENGTH} letras`);
  return clean;
}

/** Crea una etiqueta; si ya hay una con el mismo nombre (sin contar mayúsculas ni acentos), devuelve esa. */
export function createTag(db: Db, name: string): TagRef {
  const clean = checkTagName(name);
  const existing = db.prepare(`SELECT id, name FROM tags WHERE name_key = ?`).get(tagKey(clean)) as TagRef | undefined;
  if (existing) return existing;
  const { lastInsertRowid } = db
    .prepare(`INSERT INTO tags (name, name_key, created_at) VALUES (?, ?, ?)`)
    .run(clean, tagKey(clean), new Date().toISOString());
  return { id: Number(lastInsertRowid), name: clean };
}

/** Cambia el nombre de una etiqueta. Devuelve false si no existe. */
export function renameTag(db: Db, tagId: number, name: string): boolean {
  const clean = checkTagName(name);
  const other = db.prepare(`SELECT id FROM tags WHERE name_key = ? AND id <> ?`).get(tagKey(clean), tagId);
  if (other) throw new TagError(`Ya hay una etiqueta "${clean}"`, true);
  return db.prepare(`UPDATE tags SET name = ?, name_key = ? WHERE id = ?`).run(clean, tagKey(clean), tagId).changes > 0;
}

/** Borra una etiqueta y la saca de todos sus chats. Devuelve false si no existe. */
export function deleteTag(db: Db, tagId: number): boolean {
  return db.prepare(`DELETE FROM tags WHERE id = ?`).run(tagId).changes > 0;
}

/**
 * Pone o saca una etiqueta de un chat. Devuelve false si no existe el chat o
 * la etiqueta. Al ponerla a mano, una sugerida pasa a ser manual.
 */
export function setConversationTag(db: Db, conversationId: number, tagId: number, on: boolean): boolean {
  const key = externalKey(db, conversationId);
  if (!key || !db.prepare(`SELECT 1 FROM tags WHERE id = ?`).get(tagId)) return false;
  if (on) {
    db.prepare(
      `INSERT INTO conversation_tags (tag_id, source, external_id, origin, added_at) VALUES (?, ?, ?, 'manual', ?)
       ON CONFLICT (tag_id, source, external_id) DO UPDATE SET origin = 'manual'`,
    ).run(tagId, key.source, key.externalId, new Date().toISOString());
  } else {
    db.prepare(`DELETE FROM conversation_tags WHERE tag_id = ? AND source = ? AND external_id = ?`).run(
      tagId,
      key.source,
      key.externalId,
    );
  }
  return true;
}

export interface Stats {
  bySource: {
    source: string;
    conversations: number;
    messages: number;
    offThread: number;
    tokens: number;
    missing: number;
  }[];
  byKind: { kind: string; messages: number }[];
  projects: { projects: number; docs: number };
}

export function getStats(db: Db): Stats {
  const bySource = db
    .prepare(
      `SELECT c.source, COUNT(*) AS conversations, SUM(c.message_count) AS messages,
              SUM(c.token_estimate) AS tokens, SUM(c.missing_from_latest_export) AS missing,
              (SELECT COUNT(*) FROM messages m JOIN conversations c2 ON c2.id = m.conversation_id
               WHERE c2.source = c.source AND m.in_main_thread = 0) AS offThread
       FROM conversations c GROUP BY c.source ORDER BY c.source`,
    )
    .all() as Stats["bySource"];
  const byKind = db
    .prepare(`SELECT kind, COUNT(*) AS messages FROM messages GROUP BY kind ORDER BY messages DESC`)
    .all() as Stats["byKind"];
  const projects = db
    .prepare(`SELECT (SELECT COUNT(*) FROM projects) AS projects, (SELECT COUNT(*) FROM project_docs) AS docs`)
    .get() as Stats["projects"];
  return { bySource, byKind, projects };
}
