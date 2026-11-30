// Resúmenes guardados (decisión 0047), por fuente e id externo del chat.

import type { Summary, SummaryMode } from "../core/api.ts";
import type { Db } from "./connection.ts";

export type StoredSummary = Summary;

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
  stale: number;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = `s.mode, s.text, s.provider, s.model, s.language, s.chunks, s.edited,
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
         content_hash = excluded.content_hash, chunks = excluded.chunks, edited = 0,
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
