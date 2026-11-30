// Vectores de los chats para los temas (decisión 0057), por fuente e id
// externo y modelo. Se guardan como Float32 normalizados.

import type { Db } from "./connection.ts";

export interface StoredEmbedding {
  source: string;
  externalId: string;
  textHash: string;
  vector: Float32Array;
}

const toBlob = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
const fromBlob = (b: Buffer) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

/** Los vectores de un modelo, por "fuente\nid externo". */
export function getEmbeddings(db: Db, model: string): Map<string, StoredEmbedding> {
  const rows = db
    .prepare(`SELECT source, external_id AS externalId, text_hash AS textHash, vector FROM embeddings WHERE model = ?`)
    .all(model) as { source: string; externalId: string; textHash: string; vector: Buffer }[];
  return new Map(rows.map((r) => [embeddingKey(r.source, r.externalId), { ...r, vector: fromBlob(r.vector) }]));
}

export const embeddingKey = (source: string, externalId: string) => `${source}\n${externalId}`;

export function saveEmbeddings(db: Db, model: string, items: { source: string; externalId: string; textHash: string; vector: Float32Array }[]): void {
  const now = new Date().toISOString();
  const put = db.prepare(
    `INSERT INTO embeddings (source, external_id, model, text_hash, dims, vector, created_at)
     VALUES (@source, @externalId, @model, @textHash, @dims, @vector, @now)
     ON CONFLICT (source, external_id, model) DO UPDATE SET
       text_hash = excluded.text_hash, dims = excluded.dims, vector = excluded.vector, created_at = excluded.created_at`,
  );
  db.transaction(() => {
    for (const item of items) {
      put.run({ source: item.source, externalId: item.externalId, model, textHash: item.textHash, dims: item.vector.length, vector: toBlob(item.vector), now });
    }
  })();
}

/** Cuántos vectores hay guardados de cada modelo (decisión 0061). */
export function countEmbeddingsByModel(db: Db): { model: string; vectors: number }[] {
  return db.prepare(`SELECT model, COUNT(*) AS vectors FROM embeddings GROUP BY model ORDER BY model`).all() as { model: string; vectors: number }[];
}

/** Borra los vectores de un modelo. Devuelve cuántos borró. */
export function deleteEmbeddings(db: Db, model: string): number {
  return db.prepare(`DELETE FROM embeddings WHERE model = ?`).run(model).changes;
}
