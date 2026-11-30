// Los temas dentro del servidor (decisión 0058): arma el árbol con los
// vectores guardados (sin Ollama, en menos de un segundo), corre las tandas
// de agrupar y de nombrar, y aplica las acciones de la pantalla Temas.

import {
  TOPIC_COUNT_MAX,
  TOPIC_COUNT_MIN,
  type AcceptedChat,
  type AcceptedTopic,
  type EmbedModels,
  type DismissedTopic,
  GRAPH_NEIGHBORS,
  type TopicGraph,
  type TopicGraphNode,
  type TopicGraphTopic,
  type TopicActionResult,
  type TopicJob,
  type TopicsView,
  type TopicUndo,
} from "../core/api.ts";
import type { Db } from "../db/connection.ts";
import { countEmbeddingsByModel, deleteEmbeddings, embeddingKey, getEmbeddings } from "../db/embeddings.ts";
import { cleanTagName, createTag, TAG_MAX_LENGTH, tagKey } from "../db/repository.ts";
import { getEmbedModel, getOllamaModel, getSummaryLanguage, getTopicCount, setEmbedModel, setTopicCount } from "../db/settings.ts";
import {
  addTopicEdit,
  chatKeyOf,
  deleteTopicEdits,
  deleteTopicName,
  getTagTopicAt,
  getTopicName,
  getTopicNames,
  listTopicEdits,
  listTopicTags,
  saveTopicName,
  setTagTopicAt,
  tagAsSuggested,
  tagWithOrigin,
  untag,
} from "../db/topics.ts";
import { createOllamaProvider, ollamaHost } from "../summaries/ollama.ts";
import { ProviderError, type SummaryProvider } from "../summaries/types.ts";
import { buildTree, DEFAULT_EMBED_MODEL, updateEmbeddings, type TopicTree } from "./index.ts";
import { isModelName, listEmbeddingModels, modelKey, RECOMMENDED_EMBED_MODELS } from "./embed.ts";
import { nameTopic } from "./name.ts";
import { centroid, reviewTopics, type Review, type ReviewedTopic } from "./review.ts";
import { cosine } from "./cluster.ts";
import { nearestNeighbors, startThreshold, type Neighbor } from "./graph.ts";
import { topicTexts, type TopicText } from "./text.ts";

/** Error de una acción: el servidor lo responde con ese código. */
export class TopicError extends Error {
  readonly status: 400 | 404 | 409;
  constructor(message: string, status: 400 | 404 | 409 = 400) {
    super(message);
    this.status = status;
  }
}

export interface TopicServiceOptions {
  /** Modelo de embeddings si no se eligió ninguno en el ajuste (decisión 0061). */
  embedModel?: string;
  /** El modelo que pone los nombres; por defecto, el de Ollama elegido para resumir. */
  makeNamer?: () => SummaryProvider;
  /** Para las pruebas: el fetch de los vectores. */
  fetch?: typeof fetch;
}

export interface TopicService {
  /** Con `count`, corta en esa cantidad sin guardarla: lo que se ve mientras se arrastra el deslizador. */
  view(count?: number): TopicsView;
  /** Los chats con vector y sus vecinos más parecidos, para el grafo (decisión 0063). Con `count`, como en `view`. */
  graph(count?: number): TopicGraph;
  /** Hay que volver a leer los chats: se importó algo, se ocultó o se etiquetó un chat. */
  invalidate(): void;
  setCount(count: number): TopicsView;
  rename(key: string, name: string): TopicActionResult;
  accept(key: string, name?: string): TopicActionResult;
  merge(key: string, into: string): TopicActionResult;
  dismiss(key: string): TopicActionResult;
  restoreDismissed(id: number): TopicActionResult;
  removeChat(conversationId: number, from: string): TopicActionResult;
  moveChat(conversationId: number, from: string | null, to: string, keep: boolean): TopicActionResult;
  addCandidate(tagId: number, conversationId: number): TopicActionResult;
  rejectCandidate(tagId: number, conversationId: number): TopicActionResult;
  removeFromAccepted(tagId: number, conversationId: number): TopicActionResult;
  unaccept(tagId: number): TopicActionResult;
  undo(undo: TopicUndo): TopicActionResult;
  /**
   * Calcula los vectores que faltan, rearma el árbol y nombra los temas. Falla si hay otra tanda.
   * Con otro `model`, calcula los suyos y recién al terminar pasa a usarlo (decisión 0061).
   */
  startGroup(model?: string): TopicJob;
  /** El modelo de embeddings en uso. */
  embedModel(): string;
  /** Para el menú de modelos: lo que hay en Ollama y los vectores guardados. */
  models(): Promise<EmbedModels>;
  /** Borra los vectores de un modelo que no está en uso. */
  deleteVectors(model: string): Promise<EmbedModels>;
  /** Nombra los temas que no tienen nombre. Si ya hay una tanda, esa los toma. */
  startNames(): TopicJob | null;
  cancel(): boolean;
  status(): TopicJob | null;
  onStatus(listener: (job: TopicJob) => void): () => void;
  /** Para las pruebas: espera a que termine la tanda en curso. */
  idle(): Promise<void>;
}

interface Loaded {
  /** Modelo de los vectores cargados. */
  model: string;
  /** Todos los chats que entran en los temas (sin ocultos ni continuadas), por clave. */
  texts: Map<string, TopicText>;
  tree: TopicTree;
  vectors: Map<string, Float32Array>;
  pending: number;
  empty: TopicText[];
}

const nowIso = () => new Date().toISOString();
const topicName = (name: string) => cleanTagName(name).slice(0, TAG_MAX_LENGTH).trim();

export function createTopicService(db: Db, options: TopicServiceOptions = {}): TopicService {
  const embedModel = () => getEmbedModel(db) ?? options.embedModel ?? DEFAULT_EMBED_MODEL;
  const makeNamer = options.makeNamer ?? (() => createOllamaProvider({ model: getOllamaModel(db) }));
  // Dos niveles: leer los textos (~0,3 s) solo hace falta si cambian los
  // chats; aceptar un tema cambia nada más el árbol (~0,4 s).
  let base: Omit<Loaded, "tree"> | null = null;
  let cache: Loaded | null = null;
  const key = (t: TopicText) => embeddingKey(t.source, t.externalId);
  /** Cambiaron los temas aceptados: hay que rearmar el árbol, no releer los chats. */
  const invalidateTree = () => {
    cache = null;
  };
  const invalidateAll = () => {
    base = null;
    cache = null;
  };

  function load(): Loaded {
    const model = embedModel();
    if (cache && cache.model === model) return cache;
    if (!base || base.model !== model) {
      const all = topicTexts(db);
      const stored = getEmbeddings(db, model);
      const withText = all.filter((t) => t.text);
      base = {
        model,
        texts: new Map(all.map((t) => [key(t), t])),
        vectors: new Map([...stored].map(([k, v]) => [k, v.vector])),
        pending: withText.filter((t) => stored.get(key(t))?.textHash !== t.hash).length,
        empty: all.filter((t) => !t.text),
      };
    }
    const accepted = new Set(listTopicTags(db).flatMap((t) => t.members.map((m) => m.key)));
    const { vectors } = base;
    // Con un vector viejo (el texto cambió) el chat se agrupa igual; cuenta como pendiente.
    const treeChats = [...base.texts.values()]
      .filter((t) => t.text && vectors.has(key(t)) && !accepted.has(key(t)))
      .map((t) => ({ ...t, vector: vectors.get(key(t))! }));
    cache = { ...base, tree: buildTree(treeChats) };
    return cache;
  }

  const countFor = (loaded: Loaded, count = getTopicCount(db)) => Math.max(1, Math.min(count, loaded.tree.chats.length));

  function review(count?: number): { loaded: Loaded; review: Review } {
    const loaded = load();
    const tags = listTopicTags(db);
    return {
      loaded,
      review: reviewTopics({
        tree: loaded.tree,
        count: countFor(loaded, count),
        edits: listTopicEdits(db),
        names: getTopicNames(db),
        accepted: tags.map((t) => ({ tagId: t.tagId, memberKeys: t.members.map((m) => m.key) })),
        vectors: loaded.vectors,
      }),
    };
  }

  function view(count?: number): TopicsView {
    const { loaded, review: r } = review(count);
    const edits = listTopicEdits(db);
    const accepted: AcceptedTopic[] = listTopicTags(db).map((t) => {
      const visible = t.members.filter((m) => loaded.texts.has(m.key));
      const center = centroid(visible.flatMap((m) => (loaded.vectors.has(m.key) ? [loaded.vectors.get(m.key)!] : [])));
      const chats: AcceptedChat[] = visible.map((m) => {
        const text = loaded.texts.get(m.key)!;
        const vector = loaded.vectors.get(m.key);
        return { conversationId: text.conversationId, title: text.title, origin: m.origin, fit: center && vector ? cosine(vector, center) : null };
      });
      chats.sort((a, b) => (b.fit ?? -2) - (a.fit ?? -2) || a.title.localeCompare(b.title, "es"));
      return {
        tagId: t.tagId,
        name: t.name,
        conversations: visible.length,
        suggested: visible.filter((m) => m.origin === "suggested").length,
        chats,
        candidates: r.candidates.get(t.tagId) ?? [],
      };
    });
    const dismissed: DismissedTopic[] = edits
      .filter((e) => e.kind === "dismiss")
      .map((e) => ({ id: e.id, name: e.name ?? "Sin nombre", conversations: e.members?.length ?? 0, active: r.activeDismissals.has(e.id), dismissedAt: e.createdAt }))
      .reverse();
    return {
      embedModel: loaded.model,
      count: count ?? getTopicCount(db),
      maxCount: Math.max(TOPIC_COUNT_MIN, Math.min(TOPIC_COUNT_MAX, loaded.tree.chats.length)),
      grouped: loaded.tree.chats.length,
      pending: loaded.pending,
      suggestions: r.suggestions.map(({ constituents: _c, memberKeys: _m, ...s }) => s),
      accepted,
      dismissed,
      unplaced: r.unplaced,
      empty: loaded.empty.map((t) => ({ conversationId: t.conversationId, title: t.title })),
      job: job ? structuredClone(job) : null,
    };
  }

  // Vecinos del grafo: dependen solo de los vectores, así que se rehacen
  // cuando se releen los chats (invalidateAll), no al aceptar un tema.
  let near: { vectors: Map<string, Float32Array>; keys: string[]; list: Neighbor[][]; threshold: number } | null = null;
  function neighbors(loaded: Loaded) {
    if (near && near.vectors === loaded.vectors) return near;
    const keys = [...loaded.texts.values()].map(key).filter((k) => loaded.texts.get(k)!.text && loaded.vectors.has(k));
    const list = nearestNeighbors(
      keys.map((k) => loaded.vectors.get(k)!),
      GRAPH_NEIGHBORS,
    );
    near = { vectors: loaded.vectors, keys, list, threshold: startThreshold(list) };
    return near;
  }

  function graph(count?: number): TopicGraph {
    const { loaded, review: r } = review(count);
    const nb = neighbors(loaded);
    const topics: TopicGraphTopic[] = [];
    // Clave del chat → su tema; un chat que está en dos temas va en el primero, con el otro como "también".
    const placed = new Map<string, { topic: number; also: string | null }>();
    for (const s of r.suggestions) {
      const topic = topics.push({ key: s.key, name: s.name, accepted: false, keywords: s.keywords.slice(0, 5), count: 0 }) - 1;
      s.members.forEach((m, i) => {
        const k = s.memberKeys[i]!;
        const before = placed.get(k);
        if (before) before.also ??= s.name;
        else placed.set(k, { topic, also: m.secondary?.name ?? null });
      });
    }
    for (const t of listTopicTags(db)) {
      const topic = topics.push({ key: `tag:${t.tagId}`, name: t.name, accepted: true, keywords: [], count: 0 }) - 1;
      for (const m of t.members) {
        const before = placed.get(m.key);
        if (before) before.also ??= t.name;
        else placed.set(m.key, { topic, also: null });
      }
    }
    // Los nodos van agrupados por tema (los sin tema al final), en el orden de los vecinos dentro de cada uno.
    const order = nb.keys.map((k, i) => ({ k, i, topic: placed.get(k)?.topic ?? -1 }));
    order.sort((a, b) => (a.topic < 0 ? 1e9 : a.topic) - (b.topic < 0 ? 1e9 : b.topic) || a.i - b.i);
    const nodeOf = new Map(order.map((o, n) => [o.i, n]));
    const nodes: TopicGraphNode[] = order.map(({ k, i, topic }) => {
      const text = loaded.texts.get(k)!;
      if (topic >= 0) topics[topic]!.count++;
      return {
        conversationId: text.conversationId,
        title: text.title,
        topic,
        also: placed.get(k)?.also ?? null,
        project: text.project,
        neighbors: nb.list[i]!.map(([j, s]) => [nodeOf.get(j)!, Math.round(s * 1000) / 1000] as [number, number]),
      };
    });
    return { embedModel: loaded.model, count: count ?? getTopicCount(db), threshold: nb.threshold, topics, nodes };
  }

  function suggestion(key: string): ReviewedTopic {
    const found = review().review.suggestions.find((s) => s.key === key);
    if (!found) throw new TopicError("Ese tema ya no está en la lista: puede que haya cambiado la cantidad. Recargá la pantalla.", 404);
    return found;
  }

  function chatKey(conversationId: number): string {
    const key = chatKeyOf(db, conversationId);
    if (!key) throw new TopicError("Chat no encontrado", 404);
    return key;
  }

  function topicTag(tagId: number): string {
    const tag = listTopicTags(db).find((t) => t.tagId === tagId);
    if (!tag) throw new TopicError("Ese tema aceptado ya no existe", 404);
    return tag.name;
  }

  const result = (undo: TopicUndo | null, message: string): TopicActionResult => ({ view: view(), undo, message });
  const quote = (s: string) => `“${s}”`;

  // ── Tandas ──────────────────────────────────────────────────────────────
  let job: TopicJob | null = null;
  let controller: AbortController | null = null;
  let running: Promise<void> = Promise.resolve();
  let nextId = 1;
  const listeners = new Set<(job: TopicJob) => void>();
  const emit = () => {
    if (!job) return;
    const snapshot = structuredClone(job);
    for (const l of listeners) l(snapshot);
  };

  /** Nombra de a un tema, volviendo a mirar el corte cada vez: si cambia la cantidad, sigue con los nuevos. */
  async function nameMissing(current: TopicJob, signal: AbortSignal): Promise<void> {
    current.phase = "names";
    current.done = 0;
    current.total = 0;
    const tried = new Set<string>();
    let provider: SummaryProvider | null = null;
    while (!signal.aborted) {
      const next = review().review.toName.filter((t) => !tried.has(t.key));
      current.total = current.done + next.length;
      emit();
      const topic = next[0];
      if (!topic) break;
      tried.add(topic.key);
      try {
        provider ??= makeNamer();
        const name = await nameTopic(provider, topic, getSummaryLanguage(db), signal);
        // Si la persona lo renombró mientras tanto, queda el suyo.
        if (!getTopicName(db, topic.key)) {
          saveTopicName(db, topic.key, topicName(name) || name, false, provider.model);
          current.named++;
        }
      } catch (error) {
        if (signal.aborted) break;
        if (error instanceof ProviderError && error.fatal) {
          current.error = error.message;
          break;
        }
      }
      current.done++;
    }
  }

  function start(kind: TopicJob["kind"], work: (current: TopicJob, signal: AbortSignal) => Promise<void>): TopicJob {
    controller = new AbortController();
    const current: TopicJob = {
      id: nextId++,
      kind,
      state: "running",
      phase: null,
      done: 0,
      total: 0,
      embedded: 0,
      named: 0,
      error: null,
      model: null,
      startedAt: nowIso(),
      finishedAt: null,
    };
    job = current;
    const signal = controller.signal;
    running = work(current, signal)
      .catch((error: unknown) => {
        if (!signal.aborted) current.error = error instanceof Error ? error.message : String(error);
      })
      .finally(() => {
        current.phase = null;
        current.state = signal.aborted ? "cancelled" : "done";
        current.finishedAt = nowIso();
        emit();
      });
    emit();
    return structuredClone(current);
  }

  const busy = () => job?.state === "running";

  // ── Acciones ────────────────────────────────────────────────────────────
  function undoAction(u: TopicUndo): TopicActionResult {
    switch (u.kind) {
      case "edits":
        deleteTopicEdits(db, u.ids);
        break;
      case "name":
        if (u.previous) saveTopicName(db, u.key, u.previous.name, u.previous.edited);
        else deleteTopicName(db, u.key);
        break;
      case "accept":
        db.transaction(() => {
          untag(db, u.tagId, u.conversationIds);
          if (u.created) db.prepare(`DELETE FROM tags WHERE id = ?`).run(u.tagId);
          else if (!u.wasTopic) setTagTopicAt(db, u.tagId, null);
          setTopicCount(db, u.count);
        })();
        invalidateTree();
        break;
      case "untag":
        untag(db, u.tagId, u.conversationIds);
        invalidateTree();
        break;
      case "retag":
        db.transaction(() => {
          for (const item of u.items) tagWithOrigin(db, u.tagId, item.conversationId, item.origin);
          deleteTopicEdits(db, u.editIds);
        })();
        invalidateTree();
        break;
      case "topic":
        setTagTopicAt(db, u.tagId, u.topicAt);
        invalidateTree();
        break;
    }
    return result(null, "Deshecho");
  }

  return {
    view,
    graph,
    invalidate: invalidateAll,

    setCount(count) {
      if (!setTopicCount(db, count)) throw new TopicError(`La cantidad tiene que ser un entero entre ${TOPIC_COUNT_MIN} y ${TOPIC_COUNT_MAX}`);
      return view();
    },

    rename(key, name) {
      suggestion(key);
      const clean = topicName(name);
      if (!clean) throw new TopicError("El nombre no puede quedar vacío");
      const previous = getTopicName(db, key);
      saveTopicName(db, key, clean, true);
      return result({ kind: "name", key, previous }, `Renombrado: ${quote(clean)}`);
    },

    accept(key, name) {
      const s = suggestion(key);
      const clean = topicName(name ?? s.name);
      if (!clean) throw new TopicError("El nombre no puede quedar vacío");
      const undo = db.transaction(() => {
        const existed = db.prepare(`SELECT id FROM tags WHERE name_key = ?`).get(tagKey(clean)) as { id: number } | undefined;
        const tag = createTag(db, clean);
        const wasTopic = getTagTopicAt(db, tag.id).topicAt !== null;
        const added = tagAsSuggested(db, tag.id, s.members.map((m) => m.conversationId));
        if (!wasTopic) setTagTopicAt(db, tag.id, nowIso());
        // Los demás temas quedan iguales: el árbol sin estos chats se corta en uno menos.
        const count = getTopicCount(db);
        setTopicCount(db, Math.max(TOPIC_COUNT_MIN, count - s.groups));
        return { kind: "accept" as const, tagId: tag.id, created: !existed, wasTopic, conversationIds: added, count };
      })();
      invalidateTree();
      const message = undo.created ? `Aceptado: ${quote(clean)}, con ${s.members.length} chats` : `Sumado a la etiqueta ${quote(clean)}, que ya existía`;
      return result(undo, message);
    },

    merge(key, into) {
      if (key === into) throw new TopicError("No se puede unir un tema consigo mismo");
      const source = suggestion(key);
      const target = suggestion(into);
      const id = addTopicEdit(db, { kind: "merge", groupKey: key, targetKey: into });
      return result({ kind: "edits", ids: [id] }, `${quote(source.name)} unido con ${quote(target.name)}`);
    },

    dismiss(key) {
      const s = suggestion(key);
      const id = addTopicEdit(db, { kind: "dismiss", groupKey: key, members: s.memberKeys, name: s.name });
      return result({ kind: "edits", ids: [id] }, `Descartado: ${quote(s.name)}`);
    },

    restoreDismissed(id) {
      const found = listTopicEdits(db).find((e) => e.id === id && e.kind === "dismiss");
      if (!found) throw new TopicError("Ese descarte ya no existe", 404);
      deleteTopicEdits(db, [id]);
      return result(null, `Recuperado: ${quote(found.name ?? "Sin nombre")}`);
    },

    removeChat(conversationId, from) {
      const s = suggestion(from);
      const key = chatKey(conversationId);
      if (!s.memberKeys.includes(key)) throw new TopicError("El chat no está en ese tema", 404);
      // En un tema unido, el chat puede venir de cualquiera de sus grupos.
      const ids = db.transaction(() => s.constituents.map((groupKey) => addTopicEdit(db, { kind: "remove", groupKey, chatKey: key })))();
      return result({ kind: "edits", ids }, `Sacado de ${quote(s.name)}`);
    },

    moveChat(conversationId, from, to, keep) {
      const target = suggestion(to);
      const key = chatKey(conversationId);
      if (!load().tree.chats.some((c) => embeddingKey(c.source, c.externalId) === key)) throw new TopicError("Ese chat no está entre los agrupados", 404);
      const origin = from === null ? null : suggestion(from);
      if (origin && !origin.memberKeys.includes(key)) throw new TopicError("El chat no está en ese tema", 404);
      const ids = db.transaction(() => {
        const list = [addTopicEdit(db, { kind: "add", groupKey: target.key, chatKey: key })];
        if (origin && !keep) for (const groupKey of origin.constituents) list.push(addTopicEdit(db, { kind: "remove", groupKey, chatKey: key }));
        return list;
      })();
      return result({ kind: "edits", ids }, keep ? `También en ${quote(target.name)}` : `Movido a ${quote(target.name)}`);
    },

    addCandidate(tagId, conversationId) {
      const name = topicTag(tagId);
      chatKey(conversationId);
      const added = tagAsSuggested(db, tagId, [conversationId]);
      invalidateTree();
      return result({ kind: "untag", tagId, conversationIds: added }, `Sumado a ${quote(name)}`);
    },

    rejectCandidate(tagId, conversationId) {
      const name = topicTag(tagId);
      const id = addTopicEdit(db, { kind: "reject", tagId, chatKey: chatKey(conversationId) });
      return result({ kind: "edits", ids: [id] }, `No se sugiere más para ${quote(name)}`);
    },

    removeFromAccepted(tagId, conversationId) {
      const name = topicTag(tagId);
      const key = chatKey(conversationId);
      const undo = db.transaction(() => {
        const items = untag(db, tagId, [conversationId]);
        // Si no, vuelve al agrupamiento y se sugiere de nuevo para el mismo tema.
        const id = addTopicEdit(db, { kind: "reject", tagId, chatKey: key });
        return { kind: "retag" as const, tagId, items, editIds: [id] };
      })();
      if (!undo.items.length) {
        deleteTopicEdits(db, undo.editIds);
        throw new TopicError("El chat no tiene esa etiqueta", 404);
      }
      invalidateTree();
      return result(undo, `Sacado de ${quote(name)}`);
    },

    unaccept(tagId) {
      const name = topicTag(tagId);
      const { topicAt } = getTagTopicAt(db, tagId);
      setTagTopicAt(db, tagId, null);
      invalidateTree();
      return result({ kind: "topic", tagId, topicAt: topicAt! }, `${quote(name)} queda como etiqueta común; sus chats vuelven a agruparse`);
    },

    undo: undoAction,

    startGroup(model) {
      if (busy()) throw new TopicError("Ya se están agrupando o nombrando los temas: esperá a que termine o cancelalo.", 409);
      if (model !== undefined && !isModelName(model)) throw new TopicError("El nombre del modelo no es válido");
      const target = model ?? embedModel();
      const changing = modelKey(target) !== modelKey(embedModel());
      start("group", async (current, signal) => {
        current.phase = "embed";
        const { computed } = await updateEmbeddings(db, {
          model: target,
          signal,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          onProgress: (p) => {
            current.done = p.done;
            current.total = p.total;
            emit();
          },
        });
        current.embedded = computed;
        if (signal.aborted) return;
        // Los vectores del modelo nuevo están completos: recién ahora pasa a usarse.
        if (current.model) setEmbedModel(db, current.model);
        invalidateAll();
        await nameMissing(current, signal);
      });
      // `start` devuelve una copia; la tanda real es `job`. El trabajo lee el
      // modelo recién después del primer await, así que llega a tiempo.
      if (changing) {
        job!.model = target;
        emit();
      }
      return structuredClone(job!);
    },

    embedModel,
    models,

    async deleteVectors(model) {
      if (modelKey(model) === modelKey(embedModel())) throw new TopicError("Es el modelo en uso: sus vectores no se borran", 409);
      if (busy() && job?.model && modelKey(job.model) === modelKey(model)) throw new TopicError("Se están calculando sus vectores: cancelá la tanda antes", 409);
      if (!deleteEmbeddings(db, model)) throw new TopicError("No hay vectores de ese modelo", 404);
      return models();
    },

    startNames() {
      if (busy()) return null;
      return start("names", nameMissing);
    },

    cancel() {
      if (!busy() || !controller) return false;
      controller.abort();
      return true;
    },
    status: () => (job ? structuredClone(job) : null),
    onStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    idle: () => running,
  };

  async function models(): Promise<EmbedModels> {
    const installed = await listEmbeddingModels(ollamaHost(), options.fetch ?? fetch);
    const have = new Set((installed ?? []).map((m) => modelKey(m.name)));
    const loaded = load();
    return {
      current: embedModel(),
      chats: loaded.texts.size - loaded.empty.length,
      ollama: installed !== null,
      installed: installed ?? [],
      recommended: RECOMMENDED_EMBED_MODELS.map((m) => ({ ...m, installed: have.has(modelKey(m.name)) })),
      stored: countEmbeddingsByModel(db),
    };
  }
}

/** Revisa el "deshacer" que manda el visor: tiene que ser uno de los que devolvió el servidor. */
export function parseTopicUndo(value: unknown): TopicUndo {
  const bad = () => new TopicError("undo no es válido");
  if (!value || typeof value !== "object") throw bad();
  const u = value as Record<string, unknown>;
  const id = (x: unknown) => Number.isInteger(x) && (x as number) > 0;
  const ids = (x: unknown) => Array.isArray(x) && x.every(id);
  const origin = (x: unknown) => x === "manual" || x === "suggested";
  switch (u["kind"]) {
    case "edits":
      if (ids(u["ids"])) return { kind: "edits", ids: u["ids"] as number[] };
      break;
    case "name": {
      const previous = u["previous"] as Record<string, unknown> | null | undefined;
      if (typeof u["key"] !== "string") break;
      if (previous === null) return { kind: "name", key: u["key"], previous: null };
      if (previous && typeof previous["name"] === "string" && typeof previous["edited"] === "boolean") {
        return { kind: "name", key: u["key"], previous: { name: previous["name"], edited: previous["edited"] } };
      }
      break;
    }
    case "accept":
      if (id(u["tagId"]) && typeof u["created"] === "boolean" && typeof u["wasTopic"] === "boolean" && ids(u["conversationIds"]) && Number.isInteger(u["count"])) {
        return {
          kind: "accept",
          tagId: u["tagId"] as number,
          created: u["created"],
          wasTopic: u["wasTopic"],
          conversationIds: u["conversationIds"] as number[],
          count: u["count"] as number,
        };
      }
      break;
    case "untag":
      if (id(u["tagId"]) && ids(u["conversationIds"])) return { kind: "untag", tagId: u["tagId"] as number, conversationIds: u["conversationIds"] as number[] };
      break;
    case "retag": {
      const items = u["items"];
      if (id(u["tagId"]) && ids(u["editIds"]) && Array.isArray(items) && items.every((i: Record<string, unknown>) => i && id(i["conversationId"]) && origin(i["origin"]))) {
        return { kind: "retag", tagId: u["tagId"] as number, items: items as { conversationId: number; origin: "manual" | "suggested" }[], editIds: u["editIds"] as number[] };
      }
      break;
    }
    case "topic":
      if (id(u["tagId"]) && typeof u["topicAt"] === "string") return { kind: "topic", tagId: u["tagId"] as number, topicAt: u["topicAt"] };
      break;
  }
  throw bad();
}
