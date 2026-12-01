// Resúmenes guardados (decisión 0047), por fuente e id externo del chat.
// Los que genera Claude y trae la exportación entran con el proveedor
// CLAUDE_PROVIDER (decisión 0069).

import { CLAUDE_SUMMARY_PROVIDER, type Summary, type SummaryMode } from "../core/api.ts";
import type { Db } from "./connection.ts";

export type StoredSummary = Summary;

export const CLAUDE_PROVIDER = CLAUDE_SUMMARY_PROVIDER;
/** Claude los escribe en inglés. */
export const CLAUDE_SUMMARY_LANGUAGE = "inglés";

export interface NewSummary {
  mode: SummaryMode;
  text: string;
  provider: string;
  model: string;
  language: string;
  chunks: number;
  /** content_hash del chat que se resumió. */
  contentHash: string;
}

interface Row {
  mode: SummaryMode;
  text: string;
  provider: string;
  model: string;
  language: string;
  chunks: number;
  edited: number;
  translatedBy: string | null;
  stale: number;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = `s.mode, s.text, s.provider, s.model, s.language, s.chunks, s.edited, s.translated_by AS translatedBy,
  s.content_hash <> c.content_hash AS stale, s.created_at AS createdAt, s.updated_at AS updatedAt`;

const toSummary = (r: Row): StoredSummary => ({ ...r, edited: r.edited === 1, stale: r.stale === 1 });

/** Los resúmenes de un chat, uno por modo. */
export function getSummaries(db: Db, conversationId: number): StoredSummary[] {
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM summaries s
       JOIN conversations c ON c.source = s.source AND c.external_id = s.external_id
       WHERE c.id = ? ORDER BY s.mode`,
    )
    .all(conversationId) as Row[];
  return rows.map(toSummary);
}

export function getSummary(db: Db, conversationId: number, mode: SummaryMode): StoredSummary | undefined {
  return getSummaries(db, conversationId).find((s) => s.mode === mode);
}

/** Guarda un resumen generado, en lugar del que hubiera. Devuelve false si el chat no existe. */
export function saveSummary(db: Db, conversationId: number, summary: NewSummary): boolean {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO summaries (source, external_id, mode, text, provider, model, language, content_hash, chunks, edited, created_at, updated_at)
       SELECT source, external_id, @mode, @text, @provider, @model, @language, @contentHash, @chunks, 0, @now, @now
       FROM conversations WHERE id = @id
       ON CONFLICT (source, external_id, mode) DO UPDATE SET
         text = excluded.text, provider = excluded.provider, model = excluded.model, language = excluded.language,
         content_hash = excluded.content_hash, chunks = excluded.chunks, edited = 0, translated_by = NULL,
         created_at = excluded.created_at, updated_at = excluded.updated_at`,
    )
    .run({ ...summary, now, id: conversationId });
  return result.changes > 0;
}

/** Corrige un resumen a mano: queda marcado como editado. Devuelve false si no existe. */
export function editSummary(db: Db, conversationId: number, mode: SummaryMode, text: string): boolean {
  const result = db
    .prepare(
      `UPDATE summaries SET text = ?, edited = 1, updated_at = ?
       WHERE mode = ? AND (source, external_id) = (SELECT source, external_id FROM conversations WHERE id = ?)`,
    )
    .run(text, new Date().toISOString(), mode, conversationId);
  return result.changes > 0;
}

export function deleteSummary(db: Db, conversationId: number, mode: SummaryMode): boolean {
  const result = db
    .prepare(
      `DELETE FROM summaries
       WHERE mode = ? AND (source, external_id) = (SELECT source, external_id FROM conversations WHERE id = ?)`,
    )
    .run(mode, conversationId);
  return result.changes > 0;
}

/**
 * Si un resumen guardado se deja como está al resumir sin forzar: uno
 * corregido a mano, o uno al día que no sea de Claude. El de Claude se
 * reemplaza al resumir, porque se pidió uno propio (decisión 0069).
 */
export function keepsSummary(existing: StoredSummary | undefined, force: boolean): boolean {
  if (!existing || force) return false;
  return existing.edited || (!existing.stale && existing.provider !== CLAUDE_PROVIDER);
}

/**
 * Guarda como "Resumen" el que hizo Claude (metadata.claudeSummary) en los
 * chats de la app que no tienen uno propio (decisión 0069). Si ya estaba el de
 * Claude y el chat cambió, lo renueva con el de la exportación nueva, salvo que
 * se haya corregido a mano. Con `externalIds`, solo esos chats. Devuelve
 * cuántos guardó o renovó.
 */
export function adoptClaudeSummaries(db: Db, externalIds?: readonly string[]): number {
  if (externalIds && !externalIds.length) return 0;
  const now = new Date().toISOString();
  const only = externalIds ? `AND c.external_id IN (SELECT value FROM json_each(@ids))` : "";
  const result = db
    .prepare(
      `INSERT INTO summaries (source, external_id, mode, text, provider, model, language, content_hash, chunks, edited, created_at, updated_at)
       SELECT c.source, c.external_id, 'summary', json_extract(c.metadata, '$.claudeSummary'), @provider, 'claude.ai', @language,
              c.content_hash, 1, 0, @now, @now
       FROM conversations c
       WHERE c.source = 'claude-app' AND trim(coalesce(json_extract(c.metadata, '$.claudeSummary'), '')) <> '' ${only}
       ON CONFLICT (source, external_id, mode) DO UPDATE SET
         text = excluded.text, language = excluded.language, content_hash = excluded.content_hash,
         translated_by = NULL, created_at = excluded.created_at, updated_at = excluded.updated_at
       WHERE summaries.provider = @provider AND summaries.edited = 0 AND summaries.content_hash <> excluded.content_hash`,
    )
    .run({ provider: CLAUDE_PROVIDER, language: CLAUDE_SUMMARY_LANGUAGE, now, ...(externalIds ? { ids: JSON.stringify(externalIds) } : {}) });
  return result.changes;
}

/** Guarda la traducción de un resumen: cambia el texto y el idioma, y anota con qué se tradujo. */
export function saveTranslation(db: Db, conversationId: number, mode: SummaryMode, text: string, language: string, translatedBy: string): boolean {
  const result = db
    .prepare(
      `UPDATE summaries SET text = ?, language = ?, translated_by = ?, updated_at = ?
       WHERE mode = ? AND (source, external_id) = (SELECT source, external_id FROM conversations WHERE id = ?)`,
    )
    .run(text, language, translatedBy, new Date().toISOString(), mode, conversationId);
  return result.changes > 0;
}
