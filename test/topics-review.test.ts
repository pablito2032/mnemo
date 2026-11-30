// Revisión de los temas (decisión 0058): el corte con los cambios de la
// persona aplicados (review.ts) y las rutas del servidor con un Ollama falso.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_GRAPH_SETTINGS, type EmbedModels, type GraphSettings, type TopicActionResult, type TopicGraph, type TopicJob, type TopicsView } from "../src/core/api.ts";
import type { Conversation, Message } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { embeddingKey } from "../src/db/embeddings.ts";
import { upsertConversation } from "../src/db/repository.ts";
import type { TopicEdit } from "../src/db/topics.ts";
import { createApp } from "../src/server/app.ts";
import type { SummaryProvider } from "../src/summaries/types.ts";
import { normalize } from "../src/topics/embed.ts";
import { buildTree } from "../src/topics/index.ts";
import { groupKey, overlap, reviewTopics, type ReviewInput } from "../src/topics/review.ts";
import { createTopicService, parseTopicUndo, type TopicService } from "../src/topics/service.ts";

// Cuatro temas claros en 4 dimensiones: unity, gastos, recetas y música.
const AXES: Record<string, number[]> = {
  unity: [1, 0, 0, 0],
  gastos: [0, 1, 0, 0],
  receta: [0, 0, 1, 0],
  musica: [0, 0, 0, 1],
};
/** Vector de un chat: su tema, con un poco de otro para que no sean todos iguales. */
const vec = (topic: string, i: number, mix: string | null = null, amount = 0) => {
  const base = AXES[topic]!.map((x, d) => x + (d === (i % 4) ? 0.05 * (i % 3) : 0));
  return normalize(mix ? base.map((x, d) => x + amount * AXES[mix]![d]!) : base);
};

let nextId = 1;
const chat = (topic: string, i: number, mix: string | null = null, amount = 0) => {
  const id = nextId++;
  return {
    conversationId: id,
    source: "claude-app",
    externalId: `${topic}-${i}`,
    title: `${topic} ${i}`,
    topicTitle: `${topic} ${i}`,
    project: null,
    text: `chat de ${topic} número ${i}`,
    hash: `h${id}`,
    vector: vec(topic, i, mix, amount),
  };
};

describe("revisión del corte", () => {
  let chats: ReturnType<typeof chat>[];
  let base: ReviewInput;
  let edits: TopicEdit[];
  let editId: number;
  const key = (c: { source: string; externalId: string }) => embeddingKey(c.source, c.externalId);
  const edit = (e: Partial<TopicEdit> & { kind: TopicEdit["kind"] }) => {
    edits.push({ id: editId++, groupKey: null, tagId: null, chatKey: null, targetKey: null, members: null, name: null, createdAt: "2026-11-24", ...e });
  };
  const run = (over: Partial<ReviewInput> = {}) => reviewTopics({ ...base, edits, ...over });
  const titles = (r: ReturnType<typeof run>) => r.suggestions.map((s) => s.members.map((m) => m.title).sort());

  beforeEach(() => {
    nextId = 1;
    editId = 1;
    edits = [];
    chats = [
      ...[0, 1, 2, 3, 4].map((i) => chat("unity", i)),
      ...[0, 1, 2, 3].map((i) => chat("gastos", i)),
      ...[0, 1, 2].map((i) => chat("receta", i)),
      ...[0, 1].map((i) => chat("musica", i)),
    ];
    base = { tree: buildTree(chats), count: 4, edits: [], names: new Map(), accepted: [], vectors: new Map(chats.map((c) => [key(c), c.vector])) };
  });

  it("identifica cada grupo por sus chats, sin importar el orden", () => {
    expect(groupKey(["a", "b"])).toBe(groupKey(["b", "a"]));
    expect(groupKey(["a", "b"])).not.toBe(groupKey(["a", "c"]));
    expect(overlap(new Set(["a", "b", "c", "d", "e"]), new Set(["a", "b", "c", "d"]))).toBe(0.8);

    const r = run();
    expect(r.suggestions).toHaveLength(4);
    expect(r.suggestions.map((s) => s.members.length)).toEqual([5, 4, 3, 2]);
    // Sin nombre guardado: el de las palabras clave, y queda para nombrar.
    expect(r.suggestions.every((s) => s.nameSource === "keywords")).toBe(true);
    expect(r.toName).toHaveLength(4);
    // El mismo grupo en otro corte tiene la misma firma: al cortar en 3 se juntan los dos chicos.
    const finer = r.suggestions.map((s) => s.key);
    const coarser = run({ count: 3 }).suggestions.map((s) => s.key);
    expect(coarser).toHaveLength(3);
    expect(coarser).toEqual(expect.arrayContaining(finer.slice(0, 2)));
    expect(coarser).not.toContain(finer[2]);
    expect(coarser).not.toContain(finer[3]);
  });

  it("usa el nombre guardado, el de la persona antes que nada", () => {
    const [unity, gastos] = run().suggestions;
    const names = new Map([
      [unity!.key, { name: "Unity y videojuegos", edited: false }],
      [gastos!.key, { name: "Mis gastos", edited: true }],
    ]);
    const r = run({ names });
    expect(r.suggestions.slice(0, 2).map((s) => [s.name, s.nameSource])).toEqual([
      ["Unity y videojuegos", "model"],
      ["Mis gastos", "edited"],
    ]);
    expect(r.toName.map((t) => t.key)).not.toContain(unity!.key);
  });

  it("saca, suma y mueve chats; vale el último cambio", () => {
    const [unity, gastos] = run().suggestions;
    const target = chats[0]!; // unity 0
    edit({ kind: "remove", groupKey: unity!.key, chatKey: key(target) });
    let r = run();
    expect(r.suggestions[0]!.members.map((m) => m.title)).not.toContain("unity 0");
    expect(r.unplaced.map((u) => u.title)).toEqual(["unity 0"]);

    // Moverlo a gastos: queda ahí, marcado como sumado a mano.
    edit({ kind: "add", groupKey: gastos!.key, chatKey: key(target) });
    r = run();
    const moved = r.suggestions.find((s) => s.key === gastos!.key)!.members.find((m) => m.title === "unity 0")!;
    expect(moved.added).toBe(true);
    expect(r.unplaced).toEqual([]);

    // Volver a sumarlo a unity: vale el último cambio, y queda en los dos.
    edit({ kind: "add", groupKey: unity!.key, chatKey: key(target) });
    r = run();
    expect(r.suggestions.filter((s) => s.members.some((m) => m.title === "unity 0"))).toHaveLength(2);
  });

  it("une dos temas con el nombre del de destino", () => {
    const [unity, , receta, musica] = run().suggestions;
    edit({ kind: "merge", groupKey: musica!.key, targetKey: receta!.key });
    const r = run({ names: new Map([[receta!.key, { name: "Cocina", edited: true }]]) });
    expect(r.suggestions).toHaveLength(3);
    const merged = r.suggestions.find((s) => s.key === receta!.key)!;
    expect(merged.name).toBe("Cocina");
    expect(merged.groups).toBe(2);
    expect(merged.constituents).toEqual([receta!.key, musica!.key]);
    expect(merged.members).toHaveLength(5);
    // Si el grupo de destino no está en el corte, la unión espera.
    edit({ kind: "merge", groupKey: unity!.key, targetKey: "0000000000000000" });
    expect(run().suggestions).toHaveLength(3);
  });

  it("no vuelve a mostrar un descartado si el grupo es casi el mismo", () => {
    const suggestions = run().suggestions;
    const gastos = suggestions[1]!;
    // Descartado con un chat de más: 4 de 5 en común es el 80 %.
    edit({ kind: "dismiss", groupKey: "x", members: [...gastos.memberKeys, "otro\nchat"], name: "Gastos" });
    let r = run();
    expect(r.suggestions.map((s) => s.key)).not.toContain(gastos.key);
    expect([...r.activeDismissals]).toEqual([1]);
    // Sus chats no quedan "sin tema": están en el descartado.
    expect(r.unplaced).toEqual([]);

    // Con menos coincidencia vuelve a aparecer.
    edits = [];
    edit({ kind: "dismiss", groupKey: "x", members: [...gastos.memberKeys.slice(0, 2), "a\n1", "b\n2"], name: "Gastos" });
    r = run();
    expect(r.suggestions.map((s) => s.key)).toContain(gastos.key);
    expect(r.activeDismissals.size).toBe(0);
  });

  it("marca el segundo tema y sugiere chats para los aceptados", () => {
    // Un chat justo entre dos temas grandes (en uno chico, el chat mismo corre el centro de su tema).
    const big = [...Array.from({ length: 30 }, () => chat("gastos", 0)), ...Array.from({ length: 30 }, () => chat("receta", 0))].map((c, i) => ({ ...c, externalId: `big-${i}` }));
    const middle = { ...chat("gastos", 0, "receta", 1), externalId: "medio", title: "medio" };
    const wide = [...big, middle];
    const r = reviewTopics({ ...base, tree: buildTree(wide), count: 2, edits: [], vectors: new Map(wide.map((c) => [key(c), c.vector])) });
    const placed = r.suggestions.find((s) => s.members.some((m) => m.title === "medio"))!;
    const other = r.suggestions.find((s) => s !== placed)!;
    expect(placed.members.find((m) => m.title === "medio")!.secondary).toEqual({ key: other.key, name: other.name });
    expect(placed.members.find((m) => m.title !== "medio")!.secondary).toBeNull();

    // Un chat de unity con más de música: queda más cerca del centro de música que del de su grupo.
    const between = chat("unity", 9, "musica", 1.6);
    const all = [...chats, between];

    // Si música está aceptado (sus chats ya no están en el árbol), el chat del medio se sugiere ahí.
    const musicKeys = chats.filter((c) => c.title.startsWith("musica")).map(key);
    const rest = all.filter((c) => !c.title.startsWith("musica"));
    const accepted = reviewTopics({
      tree: buildTree(rest),
      count: 3,
      edits: [],
      names: new Map(),
      accepted: [{ tagId: 7, memberKeys: musicKeys }],
      vectors: new Map(all.map((c) => [key(c), c.vector])),
    });
    expect(accepted.candidates.get(7)!.map((c) => c.title)).toEqual(["unity 9"]);

    // Descartado para ese tema, no se sugiere más.
    const rejected = reviewTopics({
      tree: buildTree(rest),
      count: 3,
      edits: [{ id: 1, kind: "reject", groupKey: null, tagId: 7, chatKey: key(between), targetKey: null, members: null, name: null, createdAt: "" }],
      names: new Map(),
      accepted: [{ tagId: 7, memberKeys: musicKeys }],
      vectors: new Map(all.map((c) => [key(c), c.vector])),
    });
    expect(rejected.candidates.get(7)).toEqual([]);
  });
});

describe("temas en el servidor", () => {
  let db: Db;
  let topics: TopicService;
  let app: ReturnType<typeof createApp>;
  let named: string[];
  let ollamaDown: boolean;

  /** Ollama falso: el vector sale de la palabra del tema que tenga el texto. */
  const fakeFetch = (async (url: string, init: RequestInit = {}) => {
    if (ollamaDown) throw new TypeError("fetch failed");
    // Lo que hay bajado: dos modelos de embeddings y uno de texto.
    if (url.endsWith("/api/tags")) {
      return Response.json({ models: [{ name: "falso:latest", size: 1000 }, { name: "otro:latest", size: 2000 }, { name: "gemma4:12b", size: 8000 }] });
    }
    if (url.endsWith("/api/show")) {
      const { model } = JSON.parse(init.body as string) as { model: string };
      return Response.json({ capabilities: model.startsWith("gemma") ? ["completion"] : ["embedding"] });
    }
    const body = JSON.parse(init.body as string) as { input: string[]; model: string };
    if (body.model === "faltante") return Response.json({ error: "model \"faltante\" not found, try pulling it first" }, { status: 404 });
    const embeddings = body.input.map((t) => {
      const topic = Object.keys(AXES).find((k) => t.includes(k)) ?? "musica";
      const n = Number(/(\d+)/.exec(t.replace(/^[\s\S]*Query:/, ""))?.[1] ?? 0);
      return [...vec(topic, n)];
    });
    return new Response(JSON.stringify({ embeddings }), { status: 200 });
  }) as unknown as typeof fetch;

  const namer: SummaryProvider = {
    id: "falso",
    model: "falso",
    contextTokens: 4000,
    complete: async ({ prompt }) => {
      const topic = Object.keys(AXES).find((k) => prompt.includes(k)) ?? "otro";
      named.push(topic);
      return { text: `Tema ${topic}` };
    },
  };

  const msg = (id: string, role: "user" | "assistant", text: string): Message => ({
    externalId: id,
    role,
    kind: "text",
    text,
    toolName: null,
    createdAt: null,
    inMainThread: true,
    isSidechain: false,
  });
  const conversation = (topic: string, i: number): Conversation => ({
    source: "claude-app",
    externalId: `${topic}-${i}`,
    title: `${topic} ${i}`,
    projectPath: null,
    createdAt: "2026-10-20T12:00:00.000Z",
    updatedAt: "2026-10-21T12:00:00.000Z",
    messages: [msg(`${topic}-${i}-1`, "user", `consulta ${i} sobre ${topic}`), msg(`${topic}-${i}-2`, "assistant", "Dale")],
    metadata: {},
  });

  const request = (path: string, init?: RequestInit) => app.request(`http://127.0.0.1${path}`, init);
  const json = async <T>(path: string, method = "GET", body?: unknown): Promise<{ status: number; body: T }> => {
    const r = await request(path, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
    return { status: r.status, body: (await r.json()) as T };
  };
  const action = async (path: string, method = "POST", body?: unknown): Promise<TopicActionResult> => {
    const r = await json<TopicActionResult & { error?: string }>(path, method, body);
    expect(r.status, r.body.error).toBe(200);
    return r.body;
  };
  const group = async (): Promise<TopicsView> => {
    await json("/api/topics/jobs", "POST", {});
    await topics.idle();
    return (await json<TopicsView>("/api/topics")).body;
  };
  const byName = (view: TopicsView, name: string) => view.suggestions.find((s) => s.name === name)!;

  beforeEach(() => {
    db = openDb(":memory:");
    named = [];
    ollamaDown = false;
    for (const [topic, n] of [["unity", 5], ["gastos", 4], ["receta", 3], ["musica", 2]] as const) {
      for (let i = 0; i < n; i++) upsertConversation(db, conversation(topic, i), null);
    }
    topics = createTopicService(db, { fetch: fakeFetch, makeNamer: () => namer, embedModel: "falso" });
    app = createApp(db, { topics });
  });
  afterEach(() => db.close());

  it("antes de agrupar, todos los chats están pendientes", async () => {
    const view = (await json<TopicsView>("/api/topics")).body;
    expect(view.pending).toBe(14);
    expect(view.grouped).toBe(0);
    expect(view.suggestions).toEqual([]);
    expect(view.job).toBeNull();
  });

  it("agrupa, nombra y no vuelve a pedir nombres que ya tiene", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const view = await group();
    expect(view.pending).toBe(0);
    expect(view.grouped).toBe(14);
    expect(view.suggestions.map((s) => [s.name, s.members.length])).toEqual([
      ["Tema unity", 5],
      ["Tema gastos", 4],
      ["Tema receta", 3],
      ["Tema musica", 2],
    ]);
    expect(view.job).toMatchObject({ kind: "group", state: "done", embedded: 14, named: 4, error: null });

    // Al cortar en 3, receta y música se juntan: solo ese grupo es nuevo y se nombra.
    named = [];
    await json("/api/topics/count", "PUT", { count: 3 });
    await topics.idle();
    expect(named).toHaveLength(1);
    expect((await json("/api/topics/count", "PUT", { count: 99 })).status).toBe(400);

    // Con ?count corta sin guardar: lo que muestra el deslizador mientras se arrastra.
    const preview = (await json<TopicsView>("/api/topics?count=2")).body;
    expect(preview.count).toBe(2);
    expect(preview.suggestions).toHaveLength(2);
    expect((await json<TopicsView>("/api/topics")).body.count).toBe(3);
    expect((await json("/api/topics?count=99")).status).toBe(400);
  });

  it("avisa si Ollama no responde", async () => {
    ollamaDown = true;
    const view = await group();
    expect(view.job?.error).toMatch(/Ollama no responde/);
    expect(view.grouped).toBe(0);
    // Mientras corre una tanda no se puede arrancar otra.
    ollamaDown = false;
    await json("/api/topics/jobs", "POST", {});
    expect((await json("/api/topics/jobs", "POST", {})).status).toBe(409);
    await topics.idle();
  });

  it("acepta un tema como etiqueta sugerida y lo deshace", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const before = await group();
    const unity = byName(before, "Tema unity");
    const others = before.suggestions.filter((s) => s !== unity).map((s) => s.key);

    const accepted = await action(`/api/topics/suggestions/${unity.key}/accept`, "POST", { name: "Unity" });
    expect(accepted.message).toMatch(/Aceptado: “Unity”, con 5 chats/);
    const tag = accepted.view.accepted[0]!;
    expect(tag).toMatchObject({ name: "Unity", conversations: 5, suggested: 5 });
    // Sus chats salen del agrupamiento y los demás temas quedan iguales.
    expect(accepted.view.count).toBe(3);
    expect(accepted.view.grouped).toBe(9);
    expect(accepted.view.suggestions.map((s) => s.key)).toEqual(others);
    const origins = db.prepare(`SELECT DISTINCT origin FROM conversation_tags WHERE tag_id = ?`).all(tag.tagId);
    expect(origins).toEqual([{ origin: "suggested" }]);

    const undone = await action("/api/topics/undo", "POST", { undo: accepted.undo });
    expect(undone.view.accepted).toEqual([]);
    expect(undone.view.count).toBe(4);
    expect(undone.view.suggestions.map((s) => s.key)).toContain(unity.key);
    expect(db.prepare(`SELECT COUNT(*) AS n FROM tags`).get()).toEqual({ n: 0 });
  });

  it("aceptar con el nombre de una etiqueta existente la reusa y no la borra al deshacer", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const view = await group();
    await json("/api/tags", "POST", { name: "Gastos" });
    const gastos = byName(view, "Tema gastos");
    const accepted = await action(`/api/topics/suggestions/${gastos.key}/accept`, "POST", { name: "gastos" });
    expect(accepted.message).toMatch(/ya existía/);
    await action("/api/topics/undo", "POST", { undo: accepted.undo });
    expect(db.prepare(`SELECT name, topic_at AS topicAt FROM tags`).all()).toEqual([{ name: "Gastos", topicAt: null }]);
  });

  it("renombra, une, descarta y recupera, con deshacer", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const view = await group();
    const receta = byName(view, "Tema receta");
    const musica = byName(view, "Tema musica");

    const renamed = await action(`/api/topics/suggestions/${receta.key}`, "PATCH", { name: "  Cocina   casera " });
    expect(byName(renamed.view, "Cocina casera").nameSource).toBe("edited");
    const back = await action("/api/topics/undo", "POST", { undo: renamed.undo });
    expect(byName(back.view, "Tema receta").nameSource).toBe("model");

    const merged = await action(`/api/topics/suggestions/${musica.key}/merge`, "POST", { into: receta.key });
    expect(merged.view.suggestions).toHaveLength(3);
    expect(byName(merged.view, "Tema receta").members).toHaveLength(5);
    await action("/api/topics/undo", "POST", { undo: merged.undo });

    const dismissed = await action(`/api/topics/suggestions/${musica.key}/dismiss`);
    expect(dismissed.view.suggestions.map((s) => s.key)).not.toContain(musica.key);
    expect(dismissed.view.dismissed).toMatchObject([{ name: "Tema musica", conversations: 2, active: true }]);
    const restored = await action(`/api/topics/dismissed/${dismissed.view.dismissed[0]!.id}`, "DELETE");
    expect(restored.view.suggestions.map((s) => s.key)).toContain(musica.key);
    expect(restored.view.dismissed).toEqual([]);

    // Errores: firma mal escrita, tema que no está, unir consigo mismo.
    expect((await json(`/api/topics/suggestions/xyz/dismiss`, "POST")).status).toBe(400);
    expect((await json(`/api/topics/suggestions/0123456789abcdef/dismiss`, "POST")).status).toBe(404);
    expect((await json(`/api/topics/suggestions/${receta.key}/merge`, "POST", { into: receta.key })).status).toBe(400);
    expect((await json(`/api/topics/undo`, "POST", { undo: { kind: "nada" } })).status).toBe(400);
  });

  it("saca y mueve chats, y en un tema unido los saca de cualquiera de sus grupos", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const view = await group();
    const unity = byName(view, "Tema unity");
    const gastos = byName(view, "Tema gastos");
    const chat = unity.members[0]!;

    const moved = await action(`/api/topics/chats/${chat.conversationId}/move`, "POST", { from: unity.key, to: gastos.key });
    expect(byName(moved.view, "Tema unity").members).toHaveLength(4);
    expect(byName(moved.view, "Tema gastos").members.find((m) => m.conversationId === chat.conversationId)?.added).toBe(true);
    await action("/api/topics/undo", "POST", { undo: moved.undo });

    const both = await action(`/api/topics/chats/${chat.conversationId}/move`, "POST", { from: unity.key, to: gastos.key, keep: true });
    expect(byName(both.view, "Tema unity").members).toHaveLength(5);
    expect(byName(both.view, "Tema gastos").members).toHaveLength(5);
    await action("/api/topics/undo", "POST", { undo: both.undo });

    const receta = byName(view, "Tema receta");
    const musica = byName(view, "Tema musica");
    const merged = await action(`/api/topics/suggestions/${musica.key}/merge`, "POST", { into: receta.key });
    const fromMusic = byName(merged.view, "Tema receta").members.find((m) => m.title.startsWith("musica"))!;
    const removed = await action(`/api/topics/chats/${fromMusic.conversationId}/remove`, "POST", { from: receta.key });
    expect(byName(removed.view, "Tema receta").members).toHaveLength(4);
    expect(removed.view.unplaced.map((u) => u.conversationId)).toEqual([fromMusic.conversationId]);
    expect((await json(`/api/topics/chats/${fromMusic.conversationId}/remove`, "POST", { from: receta.key })).status).toBe(404);
  });

  it("en un tema aceptado sugiere, suma, saca y deja de usarlo como tema", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const view = await group();
    const musica = byName(view, "Tema musica");
    const accepted = await action(`/api/topics/suggestions/${musica.key}/accept`, "POST", {});
    const tagId = accepted.view.accepted[0]!.tagId;

    // Un chat nuevo de música, después de aceptar: se sugiere para el tema aceptado.
    upsertConversation(db, conversation("musica", 7), null);
    topics.invalidate();
    const regrouped = await group();
    const candidates = regrouped.accepted[0]!.candidates;
    expect(candidates.map((c) => c.title)).toEqual(["musica 7"]);
    const id = candidates[0]!.conversationId;

    const added = await action(`/api/topics/accepted/${tagId}/candidates/${id}`);
    expect(added.view.accepted[0]).toMatchObject({ conversations: 3, candidates: [] });
    // La vista trae los chats del tema, del más típico al menos, con su ajuste y quién lo puso.
    const chats = added.view.accepted[0]!.chats;
    expect(chats.map((c: any) => c.conversationId).sort()).toEqual([...accepted.view.accepted[0]!.chats.map((c: any) => c.conversationId), id].sort());
    expect(chats.every((c: any) => c.origin === "suggested" && typeof c.fit === "number")).toBe(true);
    expect(chats.map((c: any) => c.fit)).toEqual([...chats.map((c: any) => c.fit)].sort((a, b) => b - a));

    // Sacarlo del tema: no vuelve a sugerirse para ese tema.
    const removed = await action(`/api/topics/accepted/${tagId}/chats/${id}`, "DELETE");
    expect(removed.view.accepted[0]).toMatchObject({ conversations: 2, candidates: [] });
    expect(removed.view.accepted[0]!.chats.map((c: any) => c.conversationId)).not.toContain(id);
    const retagged = await action("/api/topics/undo", "POST", { undo: removed.undo });
    expect(retagged.view.accepted[0]!.conversations).toBe(3);

    const plain = await action(`/api/topics/accepted/${tagId}`, "DELETE");
    expect(plain.view.accepted).toEqual([]);
    expect(plain.view.grouped).toBe(15);
    // La etiqueta sigue, como etiqueta común.
    expect(db.prepare(`SELECT COUNT(*) AS n FROM conversation_tags WHERE tag_id = ?`).get(tagId)).toEqual({ n: 3 });
  });

  it("vuelve a leer los chats si se oculta uno", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const view = await group();
    const chat = byName(view, "Tema unity").members[0]!;
    await json(`/api/conversations/${chat.conversationId}/hidden`, "PUT", { hidden: true });
    expect((await json<TopicsView>("/api/topics")).body.grouped).toBe(13);
  });

  it("cambia de modelo de embeddings recién al terminar sus vectores, y borra los de otro (decisión 0061)", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const before = await group();
    expect(before.embedModel).toBe("falso");

    const models = (await json<EmbedModels>("/api/topics/models")).body;
    expect(models).toMatchObject({ current: "falso", chats: 14, ollama: true, stored: [{ model: "falso", vectors: 14 }] });
    expect(models.installed.map((m) => m.name)).toEqual(["falso:latest", "otro:latest"]);
    expect(models.recommended.find((m) => m.name === "qwen3-embedding:4b")).toMatchObject({ installed: false });

    // Uno que no está bajado: la tanda falla y queda el de antes, con sus temas.
    const failed = (await json<{ job: TopicJob }>("/api/topics/jobs", "POST", { model: "faltante" })).body.job;
    expect(failed.model).toBe("faltante");
    await topics.idle();
    const still = (await json<TopicsView>("/api/topics")).body;
    expect(still.job?.error).toMatch(/no está bajado/);
    expect(still.embedModel).toBe("falso");
    expect(still.suggestions.map((s) => s.key)).toEqual(before.suggestions.map((s) => s.key));

    const changed = (await json<{ job: TopicJob }>("/api/topics/jobs", "POST", { model: "otro" })).body.job;
    expect(changed.model).toBe("otro");
    await topics.idle();
    const after = (await json<TopicsView>("/api/topics")).body;
    expect(after).toMatchObject({ embedModel: "otro", grouped: 14, pending: 0, job: { state: "done", embedded: 14, error: null } });
    // Agrupar sin modelo sigue con el nuevo, sin recalcular.
    expect((await json<{ job: TopicJob }>("/api/topics/jobs", "POST", {})).body.job.model).toBeNull();
    await topics.idle();

    expect((await json("/api/topics/vectors?model=otro", "DELETE")).status).toBe(409);
    const cleaned = await json<EmbedModels>("/api/topics/vectors?model=falso", "DELETE");
    expect(cleaned.status).toBe(200);
    expect(cleaned.body.stored).toEqual([{ model: "otro", vectors: 14 }]);
    expect((await json("/api/topics/vectors?model=falso", "DELETE")).status).toBe(404);
    expect((await json("/api/topics/jobs", "POST", { model: "con espacios" })).status).toBe(400);
    expect((await json("/api/topics/jobs", "POST", { kind: "names", model: "otro" })).status).toBe(400);
  });

  it("arma el grafo con los vecinos, los aceptados y los sin tema (decisión 0063)", async () => {
    await json("/api/topics/count", "PUT", { count: 4 });
    await topics.idle();
    const view = await group();
    let graph = (await json<TopicGraph>("/api/topics/graph")).body;
    expect(graph.nodes).toHaveLength(14);
    expect(graph.topics.map((t) => [t.name, t.count, t.accepted])).toEqual([
      ["Tema unity", 5, false],
      ["Tema gastos", 4, false],
      ["Tema receta", 3, false],
      ["Tema musica", 2, false],
    ]);
    expect(graph.topics[0]!.key).toBe(byName(view, "Tema unity").key);
    // Cada chat trae sus 10 vecinos, del más parecido al menos, sin él mismo.
    for (const [i, n] of graph.nodes.entries()) {
      expect(n.neighbors).toHaveLength(10);
      expect(n.neighbors.every(([j]) => j !== i && j >= 0 && j < 14)).toBe(true);
      const sims = n.neighbors.map(([, s]) => s);
      expect(sims).toEqual([...sims].sort((a, b) => b - a));
    }
    // El vecino más parecido de un chat de unity es de unity.
    const unity = graph.nodes.find((n) => n.title === "unity 0")!;
    expect(graph.nodes[unity.neighbors[0]![0]]!.topic).toBe(unity.topic);
    expect(graph.threshold).toBeGreaterThan(0);
    expect(graph.threshold).toBeLessThanOrEqual(1);

    // Aceptar unity: sus chats siguen en el grafo, con el tema aceptado. Un chat sacado de todos queda sin tema.
    const accepted = await action(`/api/topics/suggestions/${byName(view, "Tema unity").key}/accept`, "POST", { name: "Unity" });
    const gastos = byName(accepted.view, "Tema gastos");
    await action(`/api/topics/chats/${gastos.members[0]!.conversationId}/remove`, "POST", { from: gastos.key });
    graph = (await json<TopicGraph>("/api/topics/graph")).body;
    expect(graph.nodes).toHaveLength(14);
    const tagTopic = graph.topics.findIndex((t) => t.accepted);
    expect(graph.topics[tagTopic]).toMatchObject({ key: `tag:${accepted.view.accepted[0]!.tagId}`, name: "Unity", count: 5 });
    expect(graph.nodes.filter((n) => n.topic === tagTopic)).toHaveLength(5);
    const loose = graph.nodes.filter((n) => n.topic === -1);
    expect(loose.map((n) => n.conversationId)).toEqual([gastos.members[0]!.conversationId]);
    // Los sin tema van al final.
    expect(graph.nodes.at(-1)!.topic).toBe(-1);

    // Con ?count corta sin guardar, como la vista; los ocultos no aparecen.
    expect((await json<TopicGraph>("/api/topics/graph?count=2")).body.count).toBe(2);
    expect((await json("/api/topics/graph?count=99")).status).toBe(400);
    await json(`/api/conversations/${loose[0]!.conversationId}/hidden`, "PUT", { hidden: true });
    graph = (await json<TopicGraph>("/api/topics/graph")).body;
    expect(graph.nodes).toHaveLength(13);
    expect(graph.nodes.every((n) => n.neighbors.length === 10 && n.neighbors.every(([j]) => j < 13))).toBe(true);
  });

  it("guarda los ajustes del grafo, mezcla los cambios y los restablece", async () => {
    expect((await json<GraphSettings>("/api/topics/graph/settings")).body).toEqual(DEFAULT_GRAPH_SETTINGS);
    let saved = (await json<GraphSettings>("/api/topics/graph/settings", "PUT", { neighbors: 5, repel: 9999, lineColor: "#AABBCC", colored: { a: 1, b: 1, c: 9 }, uncolored: ["x", "x", 3] })).body;
    expect(saved).toMatchObject({ neighbors: 5, repel: 300, lineColor: "#aabbcc", colored: { a: 1 }, uncolored: ["x"] });
    // Un cambio suelto no pisa los demás; lo que no sirve se ignora.
    saved = (await json<GraphSettings>("/api/topics/graph/settings", "PUT", { threshold: 0.7, dim: "mucho", orphans: false, lineTopicColors: true })).body;
    expect(saved).toMatchObject({ neighbors: 5, threshold: 0.7, dim: DEFAULT_GRAPH_SETTINGS.dim, orphans: false, lineTopicColors: true });
    expect((await json<GraphSettings>("/api/topics/graph/settings")).body).toEqual(saved);
    expect((await json("/api/topics/graph/settings", "PUT", [1, 2])).status).toBe(400);
    // Con null vuelven los de fábrica; un valor guardado roto también.
    expect((await json<GraphSettings>("/api/topics/graph/settings", "PUT", null)).body).toEqual(DEFAULT_GRAPH_SETTINGS);
    db.prepare(`UPDATE settings SET value = '{roto' WHERE key = 'graph_settings'`).run();
    expect((await json<GraphSettings>("/api/topics/graph/settings")).body).toEqual(DEFAULT_GRAPH_SETTINGS);
  });

  it("solo acepta un deshacer bien formado", () => {
    expect(parseTopicUndo({ kind: "edits", ids: [1, 2] })).toEqual({ kind: "edits", ids: [1, 2] });
    expect(parseTopicUndo({ kind: "name", key: "abc", previous: null })).toEqual({ kind: "name", key: "abc", previous: null });
    expect(() => parseTopicUndo({ kind: "edits", ids: ["1"] })).toThrow();
    expect(() => parseTopicUndo({ kind: "retag", tagId: 1, items: [{ conversationId: 1, origin: "otro" }], editIds: [] })).toThrow();
    expect(() => parseTopicUndo(null)).toThrow();
  });
});
