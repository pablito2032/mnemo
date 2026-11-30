// Temas automáticos (decisión 0057): vectores de cada chat con Ollama,
// árbol de Ward, corte en la cantidad de temas pedida, palabras clave y,
// si se pide, nombres con Gemma.

import type { Db } from "../db/connection.ts";
import { embeddingKey, getEmbeddings, saveEmbeddings } from "../db/embeddings.ts";
import type { SummaryProvider } from "../summaries/types.ts";
import { centroids, cutTree, placements, wardTree, type Merge } from "./cluster.ts";
import { DEFAULT_EMBED_MODEL, embedTexts } from "./embed.ts";
import { topicKeywords } from "./keywords.ts";
import { fallbackName, nameTopic } from "./name.ts";
import { topicTexts, type TopicText } from "./text.ts";

export { DEFAULT_EMBED_MODEL };
export const DEFAULT_TOPIC_COUNT = 20;

export interface EmbedProgress {
  done: number;
  total: number;
}

/**
 * Calcula los vectores que faltan o quedaron viejos (cambió el texto del
 * chat). Devuelve los chats con su vector, listos para agrupar.
 */
export async function updateEmbeddings(
  db: Db,
  options: { model?: string; signal?: AbortSignal; onProgress?: (p: EmbedProgress) => void; fetch?: typeof fetch } = {},
): Promise<{ chats: (TopicText & { vector: Float32Array })[]; computed: number; empty: TopicText[] }> {
  const model = options.model ?? DEFAULT_EMBED_MODEL;
  const all = topicTexts(db);
  // Sin título ni nada escrito no hay de dónde sacar el tema: quedan aparte.
  const empty = all.filter((t) => !t.text);
  const texts = all.filter((t) => t.text);
  const stored = getEmbeddings(db, model);
  const pending = texts.filter((t) => stored.get(embeddingKey(t.source, t.externalId))?.textHash !== t.hash);
  // De a tandas chicas, guardando cada una: si se corta, lo hecho queda.
  const STEP = 32;
  for (let i = 0; i < pending.length; i += STEP) {
    const slice = pending.slice(i, i + STEP);
    const vectors = await embedTexts(
      slice.map((t) => t.text),
      {
        model,
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.fetch ? { fetch: options.fetch } : {}),
        onProgress: (done) => options.onProgress?.({ done: i + done, total: pending.length }),
      },
    );
    const items = slice.map((t, j) => ({ source: t.source, externalId: t.externalId, textHash: t.hash, vector: vectors[j]! }));
    saveEmbeddings(db, model, items);
    for (const item of items) stored.set(embeddingKey(item.source, item.externalId), item);
  }
  return {
    chats: texts.map((t) => ({ ...t, vector: stored.get(embeddingKey(t.source, t.externalId))!.vector })),
    computed: pending.length,
    empty,
  };
}

export interface TopicMember {
  conversationId: number;
  title: string;
  /** El título sin comandos ni frases repetidas (el que se le muestra al modelo). */
  topicTitle: string;
  /** Coseno con el centro del tema. */
  fit: number;
  /** Índice de otro tema casi igual de cerca, si lo hay. */
  secondary: number | null;
}

export interface SuggestedTopic {
  index: number;
  name: string;
  keywords: string[];
  /** Proyectos de Claude Code de sus chats, del que más tiene al que menos. */
  projects: { name: string; count: number }[];
  /** Del más típico al menos. */
  members: TopicMember[];
}

/** El árbol se arma una vez; después se corta en cualquier cantidad de temas. */
export interface TopicTree {
  chats: (TopicText & { vector: Float32Array })[];
  merges: Merge[];
}

export const buildTree = (chats: TopicTree["chats"]): TopicTree => ({ chats, merges: wardTree(chats.map((c) => c.vector)) });

/** Los temas de un corte, con nombres de respaldo (palabras clave). */
export function cutTopics(tree: TopicTree, count: number): SuggestedTopic[] {
  const { chats, merges } = tree;
  if (!chats.length) return [];
  const labels = cutTree(chats.length, merges, count);
  const k = Math.max(...labels) + 1;
  const vectors = chats.map((c) => c.vector);
  const places = placements(vectors, labels, centroids(vectors, labels, k));
  const keywords = topicKeywords(chats.map((c) => ({ title: c.topicTitle, text: c.text })), labels, k);
  return keywords.map((words, index) => {
    const mine = chats.map((c, i) => ({ chat: c, place: places[i]! })).filter((x) => x.place.topic === index);
    const projects = new Map<string, number>();
    for (const { chat } of mine) if (chat.project) projects.set(chat.project, (projects.get(chat.project) ?? 0) + 1);
    return {
      index,
      name: fallbackName(words),
      keywords: words,
      projects: [...projects].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      members: mine
        .map(({ chat, place }) => ({ conversationId: chat.conversationId, title: chat.title, topicTitle: chat.topicTitle, fit: place.fit, secondary: place.secondary }))
        .sort((x, y) => y.fit - x.fit),
    };
  });
}

/**
 * El proyecto que se le pasa al modelo para el nombre: solo si tiene más de
 * la mitad de los chats del tema. Con uno solo entre muchos de la app, el
 * modelo lo usaba igual ("Arcade: videojuegos y mods" para chats de otro juego).
 */
export function dominantProject(topic: { projects: SuggestedTopic["projects"]; members: readonly unknown[] }): { name: string; count: number }[] {
  const top = topic.projects[0];
  return top && top.count * 2 > topic.members.length ? [top] : [];
}

/** Les pone nombre con el modelo, de a uno; si uno falla, queda el de respaldo. */
export async function nameTopics(
  topics: SuggestedTopic[],
  provider: SummaryProvider,
  language: string,
  options: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<{ topics: SuggestedTopic[]; failed: number }> {
  const named: SuggestedTopic[] = [];
  let failed = 0;
  for (const topic of topics) {
    try {
      const name = await nameTopic(provider, { keywords: topic.keywords, titles: topic.members.map((m) => m.topicTitle), projects: dominantProject(topic) }, language, options.signal);
      named.push({ ...topic, name });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      failed++;
      named.push(topic);
    }
    options.onProgress?.(named.length, topics.length);
  }
  return { topics: named, failed };
}
