// Los temas sugeridos tal como se revisan (decisión 0058): el corte del
// árbol con los cambios de la persona aplicados. Es una función pura: la
// base y Ollama quedan en service.ts.
//
// Cada grupo del corte se identifica por su firma (un hash de sus chats).
// Como el árbol es jerárquico, al mover el control de cantidad la mayoría de
// los grupos siguen iguales, y sus nombres y cambios se mantienen. Los
// cambios de un grupo que ya no aparece quedan guardados por si vuelve.

import { createHash } from "node:crypto";
import type { Source } from "../core/types.ts";
import type { TopicCandidate, TopicChat, TopicNameSource, TopicSuggestion } from "../core/api.ts";
import { embeddingKey } from "../db/embeddings.ts";
import type { TopicEdit, TopicName } from "../db/topics.ts";
import { cosine } from "./cluster.ts";
import { cutTopics, dominantProject, type TopicTree } from "./index.ts";

/** Parte de los chats que tienen que coincidir para que un grupo nuevo cuente como uno descartado. */
export const DISMISS_OVERLAP = 0.8;
/** Sugerencias para sumar a cada tema aceptado, como mucho. */
export const MAX_CANDIDATES = 25;

/** Firma de un grupo: no depende del orden de sus chats. */
export const groupKey = (chatKeys: readonly string[]) =>
  createHash("sha256").update([...chatKeys].sort().join("\0")).digest("hex").slice(0, 16);

/** Qué parte de los chats comparten dos grupos, sobre el más grande. */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const x of a) if (b.has(x)) common++;
  return common / Math.max(a.size, b.size);
}

/** Centro de un grupo de vectores, normalizado; null si no hay ninguno. */
export function centroid(vectors: readonly Float32Array[]): Float32Array | null {
  if (!vectors.length) return null;
  const sum = new Float64Array(vectors[0]!.length);
  for (const v of vectors) for (let i = 0; i < v.length; i++) sum[i]! += v[i]!;
  let norm = 0;
  for (const x of sum) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  return Float32Array.from(sum, (x) => x / norm);
}

export interface AcceptedInput {
  tagId: number;
  /** Todos los chats de la etiqueta. */
  memberKeys: readonly string[];
}

export interface ReviewInput {
  /** El árbol de los chats sin tema aceptado. */
  tree: TopicTree;
  count: number;
  edits: readonly TopicEdit[];
  names: ReadonlyMap<string, TopicName>;
  accepted: readonly AcceptedInput[];
  /** Los vectores guardados de todos los chats, para el centro de los temas aceptados. */
  vectors: ReadonlyMap<string, Float32Array>;
}

/** Un tema sugerido con lo que hace falta para actuar sobre él. */
export interface ReviewedTopic extends TopicSuggestion {
  /** Firmas de los grupos del corte que junta (la primera es la suya). */
  constituents: string[];
  memberKeys: string[];
}

export interface ToName {
  key: string;
  keywords: string[];
  titles: string[];
  projects: { name: string; count: number }[];
}

export interface Review {
  suggestions: ReviewedTopic[];
  /** Ids de los descartes que coinciden con un grupo del corte. */
  activeDismissals: Set<number>;
  unplaced: { conversationId: number; title: string }[];
  candidates: Map<number, TopicCandidate[]>;
  /** Temas sin nombre del modelo ni de la persona. */
  toName: ToName[];
}

export function reviewTopics(input: ReviewInput): Review {
  const { tree, edits, names } = input;
  const chats = tree.chats;
  const chatByKey = new Map(chats.map((c) => [embeddingKey(c.source, c.externalId), c]));
  const keyOfId = new Map(chats.map((c) => [c.conversationId, embeddingKey(c.source, c.externalId)]));
  const raw = cutTopics(tree, input.count);
  const rawKeys = raw.map((t) => groupKey(t.members.map((m) => keyOfId.get(m.conversationId)!)));
  const rawIndex = new Map(rawKeys.map((k, i) => [k, i]));
  /** El ajuste y el segundo tema de cada chat en el corte sin cambios. */
  const rawPlace = new Map<string, { topic: number; fit: number; secondary: number | null }>();
  raw.forEach((t, topic) => t.members.forEach((m) => rawPlace.set(keyOfId.get(m.conversationId)!, { topic, fit: m.fit, secondary: m.secondary })));

  // Sacar y sumar chats: por grupo y chat, vale el último cambio.
  const chatEdits = new Map<string, "add" | "remove">();
  for (const e of edits) {
    if ((e.kind === "add" || e.kind === "remove") && e.groupKey && e.chatKey) chatEdits.set(`${e.groupKey}\0${e.chatKey}`, e.kind);
  }
  const members = raw.map((t, i) => {
    const map = new Map<string, { added: boolean }>();
    for (const m of t.members) {
      const key = keyOfId.get(m.conversationId)!;
      if (chatEdits.get(`${rawKeys[i]}\0${key}`) !== "remove") map.set(key, { added: false });
    }
    return map;
  });
  for (const [pair, kind] of chatEdits) {
    if (kind !== "add") continue;
    const [group, chat] = pair.split("\0") as [string, string];
    const i = rawIndex.get(group);
    if (i !== undefined && chatByKey.has(chat) && !members[i]!.has(chat)) members[i]!.set(chat, { added: true });
  }

  // Uniones: el grupo se suma al de destino, que da el nombre.
  const parent = raw.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x]!)));
  for (const e of edits) {
    if (e.kind !== "merge" || !e.groupKey || !e.targetKey) continue;
    const a = rawIndex.get(e.groupKey);
    const b = rawIndex.get(e.targetKey);
    if (a === undefined || b === undefined) continue;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  }
  const groupsOf = new Map<number, number[]>();
  raw.forEach((_, i) => groupsOf.set(find(i), [...(groupsOf.get(find(i)) ?? []), i]));
  // La suya primero, después las que se le unieron.
  for (const [root, list] of groupsOf) groupsOf.set(root, [root, ...list.filter((i) => i !== root)]);

  const rootName = (root: number): { name: string; nameSource: TopicNameSource } => {
    const stored = names.get(rawKeys[root]!);
    if (stored) return { name: stored.name, nameSource: stored.edited ? "edited" : "model" };
    return { name: raw[root]!.name, nameSource: "keywords" };
  };

  let topics = [...groupsOf].map(([root, list]) => {
    const merged = new Map<string, { added: boolean }>();
    for (const i of list) for (const [k, v] of members[i]!) merged.set(k, { added: (merged.get(k)?.added ?? true) && v.added });
    const memberKeys = [...merged.keys()];
    const center = centroid(memberKeys.map((k) => chatByKey.get(k)!.vector));
    return { root, list, merged, memberKeys, center };
  });

  // Descartes: un grupo con el 80 % de los chats de uno descartado no se muestra.
  const activeDismissals = new Set<number>();
  const dismissedRoots = new Set<number>();
  for (const e of edits) {
    if (e.kind !== "dismiss" || !e.members) continue;
    const gone = new Set(e.members);
    for (const t of topics) {
      if (dismissedRoots.has(t.root) || overlap(new Set(t.memberKeys), gone) < DISMISS_OVERLAP) continue;
      dismissedRoots.add(t.root);
      activeDismissals.add(e.id);
    }
  }
  const dismissedChats = new Set(topics.filter((t) => dismissedRoots.has(t.root)).flatMap((t) => t.memberKeys));
  topics = topics.filter((t) => !dismissedRoots.has(t.root));

  const shown = new Map(topics.map((t) => [t.root, rootName(t.root).name]));
  const suggestions: ReviewedTopic[] = topics.map(({ root, list, merged, memberKeys, center }) => {
    const chatsOf: TopicChat[] = memberKeys.map((key) => {
      const chat = chatByKey.get(key)!;
      const place = rawPlace.get(key)!;
      const secondRoot = place.secondary === null ? null : find(place.secondary);
      const secondary = secondRoot === null || secondRoot === root || !shown.has(secondRoot) ? null : { key: rawKeys[secondRoot]!, name: shown.get(secondRoot)! };
      return {
        conversationId: chat.conversationId,
        title: chat.title,
        source: chat.source as Source,
        project: chat.project,
        fit: center ? cosine(chat.vector, center) : 0,
        secondary,
        added: merged.get(key)!.added,
      };
    });
    chatsOf.sort((a, b) => b.fit - a.fit || a.conversationId - b.conversationId);
    const projects = new Map<string, number>();
    for (const c of chatsOf) if (c.project) projects.set(c.project, (projects.get(c.project) ?? 0) + 1);
    return {
      key: rawKeys[root]!,
      ...rootName(root),
      keywords: raw[root]!.keywords,
      projects: [...projects].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      members: chatsOf,
      groups: list.length,
      constituents: list.map((i) => rawKeys[i]!),
      memberKeys: chatsOf.map((c) => keyOfId.get(c.conversationId)!),
    };
  });
  // Los vacíos (se sacaron todos sus chats) no se muestran.
  const visible = suggestions.filter((s) => s.members.length).sort((a, b) => b.members.length - a.members.length || rawIndex.get(a.key)! - rawIndex.get(b.key)!);

  const placed = new Set(visible.flatMap((s) => s.memberKeys));
  const unplaced = chats
    .filter((c) => {
      const key = embeddingKey(c.source, c.externalId);
      return !placed.has(key) && !dismissedChats.has(key);
    })
    .map((c) => ({ conversationId: c.conversationId, title: c.title }));

  return {
    suggestions: visible,
    activeDismissals,
    unplaced,
    candidates: acceptedCandidates(input, rawPlace, chatByKey),
    toName: visible
      .filter((s) => s.nameSource === "keywords")
      .map((s) => {
        const titles = s.members.map((m) => chatByKey.get(keyOfId.get(m.conversationId)!)!.topicTitle);
        return { key: s.key, keywords: s.keywords, titles, projects: dominantProject({ projects: s.projects, members: s.members }) };
      }),
  };
}

/**
 * Chats que parecen de un tema aceptado: están más cerca de su centro que
 * del de su propio grupo. Cada chat se sugiere solo para el tema aceptado más
 * cercano, y no vuelve a sugerirse si la persona lo descartó para ese tema.
 */
function acceptedCandidates(
  input: ReviewInput,
  rawPlace: ReadonlyMap<string, { fit: number }>,
  chatByKey: ReadonlyMap<string, { conversationId: number; title: string; vector: Float32Array }>,
): Map<number, TopicCandidate[]> {
  const rejected = new Set(input.edits.filter((e) => e.kind === "reject" && e.tagId !== null && e.chatKey).map((e) => `${e.tagId}\0${e.chatKey}`));
  const centers = input.accepted.flatMap((a) => {
    const c = centroid(a.memberKeys.flatMap((k) => (input.vectors.has(k) ? [input.vectors.get(k)!] : [])));
    return c ? [{ tagId: a.tagId, center: c }] : [];
  });
  const out = new Map<number, TopicCandidate[]>(input.accepted.map((a) => [a.tagId, []]));
  for (const [key, chat] of chatByKey) {
    const own = rawPlace.get(key)?.fit ?? 0;
    let best: { tagId: number; fit: number } | null = null;
    for (const { tagId, center } of centers) {
      if (rejected.has(`${tagId}\0${key}`)) continue;
      const fit = cosine(chat.vector, center);
      if (fit > own && (!best || fit > best.fit)) best = { tagId, fit };
    }
    if (best) out.get(best.tagId)!.push({ conversationId: chat.conversationId, title: chat.title, fit: best.fit });
  }
  for (const [tagId, list] of out) out.set(tagId, list.sort((a, b) => b.fit - a.fit).slice(0, MAX_CANDIDATES));
  return out;
}
