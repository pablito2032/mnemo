// Paquetes de memoria (decisión 0040): lecturas y escrituras, y el texto
// armado. Los chats van por fuente e id externo, como las etiquetas.

import { homedir } from "node:os";
import {
  PACK_CONTENTS,
  PACK_MODES_AVAILABLE,
  PACK_NAME_MAX_LENGTH,
  PACK_TARGETS,
  type ConversationSummary,
  type Launch,
  type LaunchChannel,
  type Pack,
  type PackDetail,
  type FitPlan,
  type PackItem,
  type PackItemFit,
  type PackItemSummary,
  type PackMode,
  type PackSummary,
  type PackText,
  type SummaryMode,
  type TokenGuess,
  usableTokens,
} from "../core/api.ts";
import { estimateTokens } from "../core/tokens.ts";
import { CONTENT_KINDS, onDemandReference, renderConversation, renderPack, renderSummarized } from "../packs/render.ts";
import type { Db } from "./connection.ts";
import { getConversationSummaries, getMessages, listConversations, listProjectFolders } from "./queries.ts";
import { getCharsPerToken } from "./settings.ts";
import { getSummary } from "./summaries.ts";

/** Error de un paquete: el servidor lo responde como 400. */
export class PackError extends Error {}

/** Cuántos chats tiene el paquete `p` que siguen en la base. */
const ITEM_COUNT = `(SELECT COUNT(*) FROM pack_items i
  JOIN conversations c ON c.source = i.source AND c.external_id = i.external_id
  WHERE i.pack_id = p.id) AS items`;

/** La última vez que se abrió un chat nuevo con el paquete `p` (decisión 0056). */
const LAST_USED = `(SELECT MAX(l.created_at) FROM launches l WHERE l.pack_id = p.id) AS lastUsedAt`;

const SUMMARY_COLUMNS = `p.id, p.name, p.updated_at AS updatedAt, ${ITEM_COUNT}, ${LAST_USED}`;

const PACK_COLUMNS = `
  p.id, p.name, p.content, p.note, p.target, p.work_dir AS workDir, p.context_limit AS contextLimit, p.margin,
  p.created_at AS createdAt, p.updated_at AS updatedAt, ${ITEM_COUNT}, ${LAST_USED}`;

/** Paquetes, el usado o cambiado más reciente primero. */
export function listPacks(db: Db): PackSummary[] {
  return db.prepare(`SELECT ${SUMMARY_COLUMNS} FROM packs p ORDER BY p.updated_at DESC, p.id DESC`).all() as PackSummary[];
}

/**
 * Los .md que se guardaron al abrir cada paquete "como archivo", por paquete
 * (decisión 0056). Pueden no existir más: el que llama lo revisa.
 */
export function packFiles(db: Db, packIds?: readonly number[]): Map<number, string[]> {
  const rows = db
    .prepare(`SELECT DISTINCT pack_id AS packId, file_path AS path FROM launches WHERE pack_id IS NOT NULL AND file_path IS NOT NULL`)
    .all() as { packId: number; path: string }[];
  const wanted = packIds ? new Set(packIds) : null;
  const files = new Map<number, string[]>();
  for (const { packId, path } of rows) {
    if (wanted && !wanted.has(packId)) continue;
    files.set(packId, [...(files.get(packId) ?? []), path]);
  }
  return files;
}

/** Paquetes que tienen un chat, para mostrarlos en su encabezado. */
export function packsOfConversation(db: Db, conversationId: number): PackSummary[] {
  return db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM packs p
       WHERE EXISTS (SELECT 1 FROM pack_items i JOIN conversations c ON c.source = i.source AND c.external_id = i.external_id
                     WHERE i.pack_id = p.id AND c.id = ?)
       ORDER BY p.updated_at DESC, p.id DESC`,
    )
    .all(conversationId) as PackSummary[];
}

export function getPack(db: Db, id: number): Pack | undefined {
  return db.prepare(`SELECT ${PACK_COLUMNS} FROM packs p WHERE p.id = ?`).get(id) as Pack | undefined;
}

function checkName(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new PackError("El paquete necesita un nombre");
  if (clean.length > PACK_NAME_MAX_LENGTH) throw new PackError(`El nombre puede tener hasta ${PACK_NAME_MAX_LENGTH} letras`);
  return clean;
}

export function createPack(db: Db, name: string): Pack {
  const now = new Date().toISOString();
  const { lastInsertRowid } = db
    .prepare(`INSERT INTO packs (name, created_at, updated_at) VALUES (?, ?, ?)`)
    .run(checkName(name), now, now);
  return getPack(db, Number(lastInsertRowid)) as Pack;
}

export type PackChanges = Partial<Pick<Pack, "name" | "content" | "note" | "target" | "workDir" | "contextLimit" | "margin">>;

export const NOTE_MAX_LENGTH = 4000;
/** Windows admite rutas largas, pero ninguna carpeta razonable pasa de esto. */
export const WORK_DIR_MAX_LENGTH = 1000;

/** Cambia los datos de un paquete. Devuelve false si no existe. */
export function updatePack(db: Db, id: number, changes: PackChanges): boolean {
  const sets: string[] = [];
  const params: Record<string, string | number | null> = { id, now: new Date().toISOString() };
  if (changes.name !== undefined) {
    sets.push("name = @name");
    params["name"] = checkName(changes.name);
  }
  if (changes.content !== undefined) {
    if (!PACK_CONTENTS.includes(changes.content)) throw new PackError(`content tiene que ser uno de: ${PACK_CONTENTS.join(", ")}`);
    sets.push("content = @content");
    params["content"] = changes.content;
  }
  if (changes.note !== undefined) {
    if (changes.note.length > NOTE_MAX_LENGTH) throw new PackError(`La nota puede tener hasta ${NOTE_MAX_LENGTH} caracteres`);
    sets.push("note = @note");
    params["note"] = changes.note;
  }
  if (changes.target !== undefined) {
    if (!PACK_TARGETS.includes(changes.target)) throw new PackError(`target tiene que ser uno de: ${PACK_TARGETS.join(", ")}`);
    sets.push("target = @target");
    params["target"] = changes.target;
  }
  if (changes.workDir !== undefined) {
    // Vacía vuelve a la recomendada. Que exista se revisa al abrir: la carpeta puede aparecer o borrarse después.
    const dir = changes.workDir?.trim() || null;
    if (dir && dir.length > WORK_DIR_MAX_LENGTH) throw new PackError(`La carpeta puede tener hasta ${WORK_DIR_MAX_LENGTH} caracteres`);
    sets.push("work_dir = @workDir");
    params["workDir"] = dir;
  }
  if (changes.contextLimit !== undefined) {
    if (!Number.isInteger(changes.contextLimit) || changes.contextLimit < 1000 || changes.contextLimit > 10_000_000) {
      throw new PackError("El límite de contexto tiene que ser un entero entre 1.000 y 10.000.000 de tokens");
    }
    sets.push("context_limit = @contextLimit");
    params["contextLimit"] = changes.contextLimit;
  }
  if (changes.margin !== undefined) {
    if (!Number.isInteger(changes.margin) || changes.margin < 0 || changes.margin > 90) {
      throw new PackError("El margen tiene que ser un entero entre 0 y 90 (%)");
    }
    sets.push("margin = @margin");
    params["margin"] = changes.margin;
  }
  return db.prepare(`UPDATE packs SET ${[...sets, "updated_at = @now"].join(", ")} WHERE id = @id`).run(params).changes > 0;
}

export function deletePack(db: Db, id: number): boolean {
  return deletePacks(db, [id]) > 0;
}

/** Borra varios paquetes de una vez; devuelve cuántos había. Los chats no se tocan. */
export function deletePacks(db: Db, ids: readonly number[]): number {
  const remove = db.prepare(`DELETE FROM packs WHERE id = ?`);
  return db.transaction(() => ids.reduce((n, id) => n + remove.run(id).changes, 0))();
}

const touch = (db: Db, packId: number) =>
  db.prepare(`UPDATE packs SET updated_at = ? WHERE id = ?`).run(new Date().toISOString(), packId);

/** Ids de los chats del paquete, en orden, con su modo. Los que ya no están en la base no vienen. */
export function packEntries(db: Db, packId: number): { id: number; mode: PackMode; onDemand: boolean }[] {
  const rows = db
    .prepare(
      `SELECT c.id, i.mode, i.on_demand AS onDemand FROM pack_items i
       JOIN conversations c ON c.source = i.source AND c.external_id = i.external_id
       WHERE i.pack_id = ? ORDER BY i.position, i.added_at`,
    )
    .all(packId) as { id: number; mode: PackMode; onDemand: number }[];
  return rows.map((r) => ({ ...r, onDemand: r.onDemand === 1 }));
}

/**
 * Suma chats al final del paquete, en el orden dado; los que ya están quedan
 * donde estaban. Devuelve cuántos sumó.
 */
export function addToPack(db: Db, packId: number, conversationIds: readonly number[]): number {
  const keys = db.prepare(`SELECT source, external_id AS externalId FROM conversations WHERE id = ?`);
  const insert = db.prepare(
    `INSERT INTO pack_items (pack_id, source, external_id, position, added_at)
     VALUES (@packId, @source, @externalId, (SELECT COALESCE(MAX(position), -1) + 1 FROM pack_items WHERE pack_id = @packId), @now)
     ON CONFLICT (pack_id, source, external_id) DO NOTHING`,
  );
  return db.transaction(() => {
    let added = 0;
    const now = new Date().toISOString();
    for (const id of conversationIds) {
      const key = keys.get(id) as { source: string; externalId: string } | undefined;
      if (key) added += insert.run({ packId, ...key, now }).changes;
    }
    if (added) touch(db, packId);
    return added;
  })();
}

/**
 * Suma los chats de una etiqueta, del más viejo al más nuevo. Sin los
 * ocultos ni las sesiones continuadas, como el filtro de la lista: un oculto
 * se puede sumar igual, a mano.
 */
export function addTagToPack(db: Db, packId: number, tagId: number): number {
  const { items } = listConversations(db, {
    tagIds: [tagId],
    hidden: false,
    continued: false,
    sort: "updated",
    dir: "asc",
    limit: 10_000,
    offset: 0,
  });
  return addToPack(db, packId, items.map((c) => c.id));
}

export function removeFromPack(db: Db, packId: number, conversationId: number): boolean {
  const changes = db
    .prepare(
      `DELETE FROM pack_items WHERE pack_id = ?
       AND (source, external_id) = (SELECT source, external_id FROM conversations WHERE id = ?)`,
    )
    .run(packId, conversationId).changes;
  if (changes) touch(db, packId);
  return changes > 0;
}

/**
 * Cambia cómo hereda un chat del paquete y, si se pasa `onDemand`, prende o
 * apaga el híbrido (decisión 0054). Devuelve false si el chat no está en el paquete.
 */
export function setPackItemMode(db: Db, packId: number, conversationId: number, mode: PackMode, onDemand?: boolean): boolean {
  if (!PACK_MODES_AVAILABLE.includes(mode)) throw new PackError(`mode tiene que ser uno de: ${PACK_MODES_AVAILABLE.join(", ")}`);
  const changes = db
    .prepare(
      `UPDATE pack_items SET mode = ?, on_demand = COALESCE(?, on_demand) WHERE pack_id = ?
       AND (source, external_id) = (SELECT source, external_id FROM conversations WHERE id = ?)`,
    )
    .run(mode, onDemand === undefined ? null : onDemand ? 1 : 0, packId, conversationId).changes;
  if (changes) touch(db, packId);
  return changes > 0;
}

/**
 * Aplica de una vez los cambios sugeridos para que el paquete entre
 * (decisión 0051): qué se copia de cada chat, los modos y los chats que salen.
 * Valida todo antes de tocar nada.
 */
export function applyFitPlan(db: Db, packId: number, plan: FitPlan): void {
  if (plan.content !== undefined && !PACK_CONTENTS.includes(plan.content)) throw new PackError(`content tiene que ser uno de: ${PACK_CONTENTS.join(", ")}`);
  for (const { mode } of plan.modes ?? []) {
    if (!PACK_MODES_AVAILABLE.includes(mode)) throw new PackError(`mode tiene que ser uno de: ${PACK_MODES_AVAILABLE.join(", ")}`);
  }
  db.transaction(() => {
    if (plan.content !== undefined) updatePack(db, packId, { content: plan.content });
    for (const { conversationId, mode, onDemand } of plan.modes ?? []) setPackItemMode(db, packId, conversationId, mode, onDemand);
    for (const conversationId of plan.remove ?? []) removeFromPack(db, packId, conversationId);
    touch(db, packId);
  })();
}

/** Ordena el paquete como dice `conversationIds`;los que no aparecen van al final, en su orden de antes. */
export function reorderPack(db: Db, packId: number, conversationIds: readonly number[]): void {
  const current = packEntries(db, packId).map((e) => e.id);
  const wanted = conversationIds.filter((id) => current.includes(id));
  const order = [...new Set([...wanted, ...current])];
  const update = db.prepare(
    `UPDATE pack_items SET position = ? WHERE pack_id = ?
     AND (source, external_id) = (SELECT source, external_id FROM conversations WHERE id = ?)`,
  );
  db.transaction(() => {
    order.forEach((id, i) => update.run(i, packId, id));
    touch(db, packId);
  })();
}

/**
 * Para cada chat, la primera sesión del paquete que lo continúa (directa o a
 * través de otras): esa ya lo trae copiado entero (decisión 0036).
 */
export function includedIn(db: Db, items: readonly ConversationSummary[]): Map<number, number> {
  const inPack = new Set(items.map((c) => c.id));
  const result = new Map<number, number>();
  for (const c of items) {
    const seen = new Set([c.id]);
    let next = c.continuedInId;
    while (next !== null && !seen.has(next)) {
      if (inPack.has(next)) {
        result.set(c.id, next);
        break;
      }
      seen.add(next);
      next = getConversationSummaries(db, [next])[0]?.continuedInId ?? null;
    }
  }
  return result;
}

// Chats ya armados: el chat más pesado tarda en leerse y el panel pide el
// paquete cada vez que cambia algo. La clave lleva el hash del contenido, así
// que reimportar un chat invalida su entrada. Se limita por caracteres: con
// "Todo", un solo chat puede pasar los 20 millones.
const CACHE_CHARS = 30_000_000;
const rendered = new Map<string, string>();
let cachedChars = 0;

export function renderCached(db: Db, n: number, conversation: ConversationSummary, content: Pack["content"]): string {
  const { hash } = db.prepare(`SELECT content_hash AS hash FROM conversations WHERE id = ?`).get(conversation.id) as { hash: string };
  const key = JSON.stringify([conversation.id, hash, content, n, conversation.title, conversation.projectPath]);
  const hit = rendered.get(key);
  if (hit !== undefined) {
    rendered.delete(key);
    rendered.set(key, hit);
    return hit;
  }
  const messages = getMessages(db, conversation.id, { mainThreadOnly: true, kinds: [...CONTENT_KINDS[content]] });
  const text = renderConversation(n, conversation, messages, content);
  if (text.length > CACHE_CHARS) return text;
  rendered.set(key, text);
  cachedChars += text.length;
  // Sale primero el que se usó hace más tiempo.
  for (const [oldKey, oldText] of rendered) {
    if (cachedChars <= CACHE_CHARS) break;
    rendered.delete(oldKey);
    cachedChars -= oldText.length;
  }
  return text;
}

/**
 * Largo de un resumen que todavía no existe, para estimar cuánto se ahorraría
 * (decisión 0051). Los primeros con Gemma 4 promediaron 2.200 caracteres en
 * modo resumen y 3.600 en "solo lo útil"; se redondea para arriba.
 */
const SUMMARY_CHARS_GUESS: Record<SummaryMode, number> = { summary: 3_000, useful: 4_000 };

/** Lo que ocuparía un chat resumido: con su resumen guardado o, si no hay, estimado y sin pasar de `cap`. */
function guessSummary(db: Db, n: number, conversation: ConversationSummary, mode: SummaryMode, cap: number, charsPerToken: number): TokenGuess {
  const stored = getSummary(db, conversation.id, mode);
  if (stored) return { tokens: estimateTokens(renderSummarized(n, conversation, mode, stored.text), charsPerToken), estimated: false };
  const header = renderSummarized(n, conversation, mode, "").length;
  return { tokens: Math.min(cap, Math.ceil((header + SUMMARY_CHARS_GUESS[mode]) / charsPerToken)), estimated: true };
}

/** Lo que va entre dos partes del texto (ver renderPack). */
const SEPARATOR_CHARS = "\n\n---\n\n".length;

/** El paquete con sus chats, el texto armado y lo que ocupa cada parte. */
export function buildPack(db: Db, packId: number): { detail: PackDetail; text: PackText } | undefined {
  const pack = getPack(db, packId);
  if (!pack) return undefined;
  const entries = packEntries(db, packId);
  const summaries = getConversationSummaries(db, entries.map((e) => e.id));
  const included = includedIn(db, summaries);
  const charsPerToken = getCharsPerToken(db);

  const parts: string[] = [];
  let summarized = 0;
  // Los que van completos, con su número en el texto, por si hace falta saber cuánto ocuparían con "Diálogo".
  const whole: { item: PackItem; n: number }[] = [];
  const items: PackItem[] = summaries.map((conversation, i) => {
    const mode = entries[i]?.mode ?? "full";
    const onDemand = entries[i]?.onDemand ?? false;
    const includedInId = included.get(conversation.id) ?? null;
    // En modo resumen o útil va el resumen; si no hay, el chat completo (decisión 0047).
    // Si es híbrido, el resumen lleva al final la referencia al chat entero (0054).
    let summary: PackItemSummary | null = null;
    let text: string | null = null;
    let onDemandTokens: number | null = null;
    const n = parts.length + 1;
    if (mode === "summary" || mode === "useful") {
      const stored = getSummary(db, conversation.id, mode);
      summary = stored ? { state: stored.stale ? "stale" : "ready", edited: stored.edited } : { state: "missing", edited: false };
      if (stored && includedInId === null) {
        const reference = onDemand ? onDemandReference(conversation.id, conversation.dialogTokenEstimate, "file") : undefined;
        text = renderSummarized(n, conversation, mode, stored.text, reference);
        if (onDemand) onDemandTokens = conversation.dialogTokenEstimate;
        summarized++;
      }
    }
    if (includedInId !== null) return { conversation, mode, onDemand, onDemandTokens, includedInId, chars: 0, tokens: 0, summary, fit: null };
    const full = text === null;
    text ??= renderCached(db, n, conversation, pack.content);
    parts.push(text);
    const tokens = estimateTokens(text, charsPerToken);
    // Un resumen estimado nunca ocupa más que el chat completo.
    const cap = full ? tokens : conversation.tokenEstimate;
    const fit: PackItemFit = {
      summary: guessSummary(db, n, conversation, "summary", cap, charsPerToken),
      useful: guessSummary(db, n, conversation, "useful", cap, charsPerToken),
      reference: estimateTokens(`\n\n${onDemandReference(conversation.id, conversation.dialogTokenEstimate, "file")}`, charsPerToken),
      dialog: null,
    };
    const item: PackItem = { conversation, mode, onDemand, onDemandTokens, includedInId, chars: text.length + SEPARATOR_CHARS, tokens, summary, fit };
    if (full) whole.push({ item, n });
    return item;
  });

  const markdown = renderPack({ name: pack.name, content: pack.content, note: pack.note, conversations: parts, summarized });
  const total = { chars: markdown.length, tokens: estimateTokens(markdown, charsPerToken) };
  // Si no entra, cuánto ocuparía cada chat completo con "Diálogo" (decisión 0051).
  if (pack.content !== "dialog" && total.tokens > usableTokens(pack.contextLimit, pack.margin)) {
    for (const { item, n } of whole) {
      item.fit!.dialog = estimateTokens(renderCached(db, n, item.conversation, "dialog"), charsPerToken);
    }
  }
  return {
    detail: { pack, items, total, launches: listLaunches(db, packId), workDirs: workDirsFor(db, summaries), charsPerToken },
    text: { markdown, ...total },
  };
}

/**
 * Carpetas para Claude Code en la terminal (ver PackDetail.workDirs): los
 * proyectos del paquete, el de más sesiones primero (a la par, el más
 * reciente); la carpeta del usuario; y los demás proyectos de la base.
 */
function workDirsFor(db: Db, conversations: readonly ConversationSummary[]): string[] {
  const counts = new Map<string, { n: number; last: string }>();
  for (const c of conversations) {
    if (c.source !== "claude-code" || !c.projectPath) continue;
    const seen = counts.get(c.projectPath) ?? { n: 0, last: "" };
    counts.set(c.projectPath, { n: seen.n + 1, last: (c.updatedAt ?? "") > seen.last ? (c.updatedAt ?? "") : seen.last });
  }
  const ofPack = [...counts].sort(([, a], [, b]) => b.n - a.n || b.last.localeCompare(a.last)).map(([path]) => path);
  const rest = listProjectFolders(db).map((f) => f.path);
  return [...new Set([...ofPack, homedir(), ...rest])];
}

const LAUNCH_COLUMNS = `id, channel, target, conversations, chars, tokens, file_path AS filePath, created_at AS createdAt`;

export function listLaunches(db: Db, packId: number, limit = 5): Launch[] {
  return db
    .prepare(`SELECT ${LAUNCH_COLUMNS} FROM launches WHERE pack_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(packId, limit) as Launch[];
}

/** Registra un chat nuevo abierto desde el paquete. */
export function recordLaunch(
  db: Db,
  pack: Pack,
  launch: { channel: LaunchChannel; conversations: number; chars: number; tokens: number; filePath: string | null },
): Launch {
  const now = new Date().toISOString();
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO launches (pack_id, pack_name, channel, target, conversations, chars, tokens, file_path, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(pack.id, pack.name, launch.channel, pack.target, launch.conversations, launch.chars, launch.tokens, launch.filePath, now);
  touch(db, pack.id);
  return db.prepare(`SELECT ${LAUNCH_COLUMNS} FROM launches WHERE id = ?`).get(lastInsertRowid) as Launch;
}
