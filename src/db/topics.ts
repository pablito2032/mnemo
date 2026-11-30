// Revisión de los temas sugeridos (decisión 0058): nombres por firma de
// grupo, cambios de la persona y etiquetas aceptadas como tema.

import type { Db } from "./connection.ts";
import { embeddingKey } from "./embeddings.ts";

export type TopicEditKind = "remove" | "add" | "merge" | "dismiss" | "reject";

export interface TopicEdit {
  id: number;
  kind: TopicEditKind;
  groupKey: string | null;
  tagId: number | null;
  /** "fuente\nid externo" del chat, como los vectores. */
  chatKey: string | null;
  targetKey: string | null;
  members: string[] | null;
  name: string | null;
  createdAt: string;
}

export type NewTopicEdit = Partial<Omit<TopicEdit, "id" | "createdAt">> & { kind: TopicEditKind };

const splitKey = (key: string | null | undefined) => {
  if (!key) return { source: null, externalId: null };
  const i = key.indexOf("\n");
  return { source: key.slice(0, i), externalId: key.slice(i + 1) };
};

export function listTopicEdits(db: Db): TopicEdit[] {
  const rows = db
    .prepare(
      `SELECT id, kind, group_key AS groupKey, tag_id AS tagId, source, external_id AS externalId,
              target_key AS targetKey, members, name, created_at AS createdAt
       FROM topic_edits ORDER BY id`,
    )
    .all() as (Omit<TopicEdit, "chatKey" | "members"> & { source: string | null; externalId: string | null; members: string | null })[];
  return rows.map(({ source, externalId, members, ...r }) => ({
    ...r,
    chatKey: source !== null && externalId !== null ? embeddingKey(source, externalId) : null,
    members: members === null ? null : (JSON.parse(members) as string[]),
  }));
}

export function addTopicEdit(db: Db, edit: NewTopicEdit): number {
  const { source, externalId } = splitKey(edit.chatKey);
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO topic_edits (kind, group_key, tag_id, source, external_id, target_key, members, name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      edit.kind,
      edit.groupKey ?? null,
      edit.tagId ?? null,
      source,
      externalId,
      edit.targetKey ?? null,
      edit.members ? JSON.stringify(edit.members) : null,
      edit.name ?? null,
      new Date().toISOString(),
    );
  return Number(lastInsertRowid);
}

export function deleteTopicEdits(db: Db, ids: readonly number[]): number {
  const del = db.prepare(`DELETE FROM topic_edits WHERE id = ?`);
  return db.transaction(() => ids.reduce((n, id) => n + del.run(id).changes, 0))();
}

export interface TopicName {
  name: string;
  edited: boolean;
}

export function getTopicNames(db: Db): Map<string, TopicName> {
  const rows = db.prepare(`SELECT group_key AS key, name, edited FROM topic_names`).all() as { key: string; name: string; edited: number }[];
  return new Map(rows.map((r) => [r.key, { name: r.name, edited: r.edited === 1 }]));
}

export function getTopicName(db: Db, key: string): TopicName | null {
  const row = db.prepare(`SELECT name, edited FROM topic_names WHERE group_key = ?`).get(key) as { name: string; edited: number } | undefined;
  return row ? { name: row.name, edited: row.edited === 1 } : null;
}

export function saveTopicName(db: Db, key: string, name: string, edited: boolean, model = ""): void {
  db.prepare(
    `INSERT INTO topic_names (group_key, name, edited, model, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (group_key) DO UPDATE SET name = excluded.name, edited = excluded.edited, model = excluded.model, created_at = excluded.created_at`,
  ).run(key, name, edited ? 1 : 0, model, new Date().toISOString());
}

export function deleteTopicName(db: Db, key: string): void {
  db.prepare(`DELETE FROM topic_names WHERE group_key = ?`).run(key);
}

export interface TopicTag {
  tagId: number;
  name: string;
  topicAt: string;
  /** Todos sus chats, también los ocultos: ninguno vuelve a agruparse. */
  members: { key: string; origin: "manual" | "suggested" }[];
}

/** Las etiquetas aceptadas como tema, por nombre. */
export function listTopicTags(db: Db): TopicTag[] {
  const tags = db
    .prepare(`SELECT id AS tagId, name, topic_at AS topicAt FROM tags WHERE topic_at IS NOT NULL ORDER BY name_key`)
    .all() as Omit<TopicTag, "members">[];
  const members = db.prepare(`SELECT source, external_id AS externalId, origin FROM conversation_tags WHERE tag_id = ?`);
  return tags.map((t) => ({
    ...t,
    members: (members.all(t.tagId) as { source: string; externalId: string; origin: "manual" | "suggested" }[]).map((m) => ({
      key: embeddingKey(m.source, m.externalId),
      origin: m.origin,
    })),
  }));
}

export function getTagTopicAt(db: Db, tagId: number): { exists: boolean; topicAt: string | null } {
  const row = db.prepare(`SELECT topic_at AS topicAt FROM tags WHERE id = ?`).get(tagId) as { topicAt: string | null } | undefined;
  return { exists: !!row, topicAt: row?.topicAt ?? null };
}

export function setTagTopicAt(db: Db, tagId: number, topicAt: string | null): boolean {
  return db.prepare(`UPDATE tags SET topic_at = ? WHERE id = ?`).run(topicAt, tagId).changes > 0;
}

/**
 * Pone la etiqueta a los chats como sugerida por Mnemo. Los que ya la tenían
 * (a mano o sugerida) quedan como estaban. Devuelve los que la recibieron.
 */
export function tagAsSuggested(db: Db, tagId: number, conversationIds: readonly number[]): number[] {
  const put = db.prepare(
    `INSERT INTO conversation_tags (tag_id, source, external_id, origin, added_at)
     SELECT ?, source, external_id, 'suggested', ? FROM conversations WHERE id = ?
     ON CONFLICT (tag_id, source, external_id) DO NOTHING`,
  );
  const now = new Date().toISOString();
  return db.transaction(() => conversationIds.filter((id) => put.run(tagId, now, id).changes > 0))();
}

/** Pone la etiqueta con el origen dado (para deshacer). */
export function tagWithOrigin(db: Db, tagId: number, conversationId: number, origin: "manual" | "suggested"): void {
  db.prepare(
    `INSERT INTO conversation_tags (tag_id, source, external_id, origin, added_at)
     SELECT ?, source, external_id, ?, ? FROM conversations WHERE id = ?
     ON CONFLICT (tag_id, source, external_id) DO UPDATE SET origin = excluded.origin`,
  ).run(tagId, origin, new Date().toISOString(), conversationId);
}

/** Saca la etiqueta de los chats; devuelve el origen que tenía cada uno. */
export function untag(db: Db, tagId: number, conversationIds: readonly number[]): { conversationId: number; origin: "manual" | "suggested" }[] {
  const get = db.prepare(
    `SELECT ct.origin FROM conversation_tags ct JOIN conversations c ON c.source = ct.source AND c.external_id = ct.external_id
     WHERE ct.tag_id = ? AND c.id = ?`,
  );
  const del = db.prepare(
    `DELETE FROM conversation_tags WHERE tag_id = ?
     AND (source, external_id) = (SELECT source, external_id FROM conversations WHERE id = ?)`,
  );
  return db.transaction(() =>
    conversationIds.flatMap((conversationId) => {
      const row = get.get(tagId, conversationId) as { origin: "manual" | "suggested" } | undefined;
      if (!row) return [];
      del.run(tagId, conversationId);
      return [{ conversationId, origin: row.origin }];
    }),
  )();
}

/** "fuente\nid externo" de un chat, o null si no existe. */
export function chatKeyOf(db: Db, conversationId: number): string | null {
  const row = db.prepare(`SELECT source, external_id AS externalId FROM conversations WHERE id = ?`).get(conversationId) as
    | { source: string; externalId: string }
    | undefined;
  return row ? embeddingKey(row.source, row.externalId) : null;
}
