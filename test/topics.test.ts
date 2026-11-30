// Temas automáticos (decisión 0057): texto de cada chat, vectores con un
// Ollama falso, árbol de Ward, corte, palabras clave y nombres.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PASTE_END, PASTE_START } from "../src/core/pasted.ts";
import type { Conversation, Message } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { getEmbeddings } from "../src/db/embeddings.ts";
import { upsertConversation } from "../src/db/repository.ts";
import type { SummaryProvider } from "../src/summaries/types.ts";
import { cutTree, placements, centroids, wardTree } from "../src/topics/cluster.ts";
import { embedTexts, normalize, withInstruction } from "../src/topics/embed.ts";
import { buildTree, cutTopics, dominantProject, nameTopics, updateEmbeddings } from "../src/topics/index.ts";
import { topicKeywords, words } from "../src/topics/keywords.ts";
import { cleanName, fallbackName } from "../src/topics/name.ts";
import { BOILERPLATE_CHATS, buildTopicText, cleanTitle, findBoilerplate, projectName, sentenceKey, USER_CHARS } from "../src/topics/text.ts";

const v = (...xs: number[]) => normalize(xs);

describe("árbol y corte", () => {
  // Tres grupos claros en 3 dimensiones.
  const vectors = [v(1, 0.1, 0), v(1, 0, 0.1), v(0.9, 0.1, 0.1), v(0, 1, 0.1), v(0.1, 1, 0), v(0, 0.1, 1), v(0.1, 0, 1), v(0, 0.05, 0.95)];

  it("une primero lo más parecido y corta en la cantidad pedida", () => {
    const merges = wardTree(vectors);
    expect(merges).toHaveLength(vectors.length - 1);
    for (let i = 1; i < merges.length; i++) expect(merges[i]!.height).toBeGreaterThanOrEqual(merges[i - 1]!.height);

    const labels = cutTree(vectors.length, merges, 3);
    expect(new Set(labels).size).toBe(3);
    expect(labels.slice(0, 3).every((l) => l === labels[0])).toBe(true);
    expect(labels.slice(3, 5).every((l) => l === labels[3])).toBe(true);
    expect(labels.slice(5).every((l) => l === labels[5])).toBe(true);
    // El grupo 0 es el más grande; a igual tamaño, el que empieza antes.
    expect(labels[0]).toBe(0);
    expect(labels[5]).toBe(1);
    expect(labels[3]).toBe(2);

    expect(new Set(cutTree(vectors.length, merges, 1))).toEqual(new Set([0]));
    expect(new Set(cutTree(vectors.length, merges, 99)).size).toBe(vectors.length);
  });

  it("da siempre lo mismo para los mismos vectores", () => {
    expect(cutTree(vectors.length, wardTree(vectors), 3)).toEqual(cutTree(vectors.length, wardTree(vectors), 3));
  });

  it("sugiere un segundo tema solo si está casi igual de cerca", () => {
    const labels = cutTree(vectors.length, wardTree(vectors), 3);
    const centers = centroids(vectors, labels, 3);
    const between = v(1, 1, 0);
    const [middle, clear] = placements([between, vectors[0]!], [labels[0]!, labels[0]!], centers, 0.05);
    expect(middle!.secondary).toBe(labels[3]);
    expect(clear!.secondary).toBeNull();
    expect(clear!.fit).toBeGreaterThan(middle!.fit);
  });

  it("aguanta casos chicos", () => {
    expect(wardTree([])).toEqual([]);
    expect(wardTree([v(1, 0)])).toEqual([]);
    expect(cutTree(1, [], 5)).toEqual([0]);
  });
});

describe("palabras clave y nombres", () => {
  it("normaliza y descarta las vacías", () => {
    expect(words("Configurar Unity en el ÁRBOL de C# y 2026")).toEqual(["configurar", "unity", "arbol", "c#"]);
  });

  it("elige las palabras propias de cada tema", () => {
    const docs = [
      { title: "Unity sprites", text: "unity juego sprites" },
      { title: "Juego en Unity", text: "unity juego física" },
      { title: "Gastos del mes", text: "gastos presupuesto bluecoins" },
      { title: "Presupuesto", text: "gastos presupuesto ahorro" },
    ];
    const [game, money] = topicKeywords(docs, [0, 0, 1, 1], 2, 2);
    expect(game).toEqual(["unity", "juego"]);
    expect(money).toEqual(["gastos", "presupuesto"]);
    expect(fallbackName(game!)).toBe("Unity · juego");
    expect(fallbackName([])).toBe("Sin nombre");
  });

  it("le pasa el proyecto al modelo solo si es de más de la mitad de los chats", () => {
    const members = (n: number) => Array.from({ length: n }, (_, i) => ({ conversationId: i, title: "", topicTitle: "", fit: 1, secondary: null }));
    expect(dominantProject({ projects: [{ name: "Kiosco", count: 3 }], members: members(5) })).toEqual([{ name: "Kiosco", count: 3 }]);
    expect(dominantProject({ projects: [{ name: "Arcade", count: 1 }], members: members(13) })).toEqual([]);
    expect(dominantProject({ projects: [], members: members(3) })).toEqual([]);
  });

  it("limpia lo que responde el modelo", () => {
    expect(cleanName('"Unity y videojuegos".\n')).toBe("Unity y videojuegos");
    expect(cleanName("Nombre: Finanzas personales")).toBe("Finanzas personales");
    expect(cleanName("\n\n**App de notas**")).toBe("App de notas");
    expect(cleanName("")).toBeNull();
    expect(cleanName("x".repeat(80))).toBeNull();
  });
});

describe("texto de cada chat", () => {
  it("lleva el título, lo escrito con lo pegado recortado, la primera respuesta y el resumen", () => {
    const text = buildTopicText(
      "Error en el build",
      [
        { role: "user", text: `Me falla esto: ${PASTE_START}${"log ".repeat(500)}${PASTE_END}` },
        { role: "assistant", text: `Es el puerto. ${"z".repeat(2000)}` },
        { role: "user", text: "Gracias, anduvo" },
        { role: "assistant", text: "Otra respuesta que no va" },
      ],
      "## Objetivo\n\nArreglar el build.",
    );
    expect(text.startsWith("Título: Error en el build")).toBe(true);
    expect(text).toContain("Me falla esto:");
    expect(text).toContain("[pegado] log log");
    expect(text).not.toContain("log ".repeat(150));
    expect(text).toContain("Gracias, anduvo");
    expect(text).toContain("Respuesta: Es el puerto.");
    expect(text).not.toContain("Otra respuesta");
    expect(text).toContain("Resumen: ## Objetivo");
  });

  it("saca las frases que se repiten en muchos chats, también del título cortado, y suma el proyecto", () => {
    const boring = "Haz el git add y dame el mensaje del commit en una línea.";
    const chats = Array.from({ length: BOILERPLATE_CHATS }, (_, i) => [
      { role: "user", text: `/implement 00${i}-algo. ${boring}` },
      { role: "assistant", text: `Hago la tarea ${i}.` },
    ]);
    const boilerplate = findBoilerplate(chats);
    expect(boilerplate.has(sentenceKey(boring)!)).toBe(true);
    // Una frase de menos chats queda.
    expect(findBoilerplate(chats.slice(1)).size).toBe(0);

    const title = "/implement 002-endurecimiento. Haz el git add y dame el mensaje del commit en u…";
    expect(cleanTitle(title, boilerplate)).toBe("002-endurecimiento.");
    const text = buildTopicText(title, [{ role: "user", text: `Arreglá el stock. ${boring}` }, { role: "assistant", text: "Listo." }], null, {
      project: "C:\\Proyectos\\Kiosco",
      boilerplate,
    });
    expect(text).toBe("Proyecto: Kiosco\n\nTítulo: 002-endurecimiento.\n\nArreglá el stock.\n\nRespuesta: Listo.");
    expect(projectName("/home/ana/apuntes/")).toBe("apuntes");
  });

  it("un chat sin título ni nada escrito queda vacío, pero con la respuesta no", () => {
    expect(buildTopicText("", [], null, { project: "C:\\x\\Kiosco" })).toBe("");
    expect(buildTopicText("", [{ role: "assistant", text: "Hola" }], null)).toBe("Respuesta: Hola");
  });

  it("corta lo escrito en el tope", () => {
    const text = buildTopicText("", [{ role: "user", text: "a".repeat(USER_CHARS * 2) }, { role: "user", text: "no entra" }], null);
    expect(text.length).toBeLessThanOrEqual(USER_CHARS + 1);
    expect(text).not.toContain("no entra");
  });
});

describe("vectores con Ollama", () => {
  let db: Db;
  let calls: string[][];
  /** Un Ollama falso: el vector depende de si el texto habla de unity o de gastos. */
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { model: string; input: string[] };
    calls.push(body.input);
    if (body.model === "falta") return new Response(JSON.stringify({ error: 'model "falta" not found' }), { status: 404 });
    const embeddings = body.input.map((t) => (/unity/i.test(t) ? [1, 0.1, 0] : /gastos/i.test(t) ? [0, 1, 0.1] : [0.1, 0, 1]));
    return new Response(JSON.stringify({ embeddings }), { status: 200 });
  }) as unknown as typeof fetch;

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
  const chat = (id: string, title: string, text: string): Conversation => ({
    source: "claude-app",
    externalId: id,
    title,
    projectPath: null,
    createdAt: "2026-10-20T12:00:00.000Z",
    updatedAt: "2026-10-21T12:00:00.000Z",
    messages: [msg(`${id}-1`, "user", text), msg(`${id}-2`, "assistant", "Dale")],
    metadata: {},
  });

  beforeEach(() => {
    db = openDb(":memory:");
    calls = [];
    upsertConversation(db, chat("a", "Unity sprites", "un juego en unity"), null);
    upsertConversation(db, chat("b", "Física en Unity", "unity y la física"), null);
    upsertConversation(db, chat("c", "Gastos", "mis gastos del mes"), null);
    upsertConversation(db, chat("d", "Más gastos", "gastos y presupuesto"), null);
    upsertConversation(db, chat("e", "Receta", "pan casero"), null);
    db.prepare(`INSERT INTO hidden_conversations (source, external_id, hidden_at) VALUES ('claude-app', 'e', '2026-10-21')`).run();
  });
  afterEach(() => db.close());

  it("pide la instrucción solo a Qwen3 y normaliza", async () => {
    expect(withInstruction("qwen3-embedding:4b", "hola")).toMatch(/^Instruct: .+\nQuery: hola$/);
    expect(withInstruction("embeddinggemma", "hola")).toBe("hola");
    const [vec] = await embedTexts(["unity"], { model: "x", fetch: fakeFetch });
    expect(Math.hypot(...vec!)).toBeCloseTo(1);
  });

  it("calcula solo lo que falta, sin ocultos, y agrupa", async () => {
    const first = await updateEmbeddings(db, { model: "falso", fetch: fakeFetch });
    expect(first.computed).toBe(4);
    expect(first.chats.map((c) => c.title)).not.toContain("Receta");
    expect(getEmbeddings(db, "falso").size).toBe(4);

    calls = [];
    const again = await updateEmbeddings(db, { model: "falso", fetch: fakeFetch });
    expect(again.computed).toBe(0);
    expect(calls).toEqual([]);

    // Si cambia el texto del chat, se recalcula ese solo.
    upsertConversation(db, chat("c", "Gastos de noviembre", "mis gastos del mes"), null);
    expect((await updateEmbeddings(db, { model: "falso", fetch: fakeFetch })).computed).toBe(1);

    const topics = cutTopics(buildTree(again.chats), 2);
    expect(topics.map((t) => t.members.map((m) => m.title).sort())).toEqual([
      ["Física en Unity", "Unity sprites"],
      ["Gastos", "Más gastos"],
    ]);
    expect(topics[0]!.keywords).toContain("unity");

    const provider: SummaryProvider = {
      id: "falso",
      model: "falso",
      contextTokens: 4000,
      complete: async ({ prompt }) => {
        if (prompt.includes("Gastos")) throw new Error("se cayó");
        return { text: "Unity y videojuegos" };
      },
    };
    const named = await nameTopics(topics, provider, "español");
    expect(named.topics.map((t) => t.name)).toEqual(["Unity y videojuegos", topics[1]!.name]);
    expect(named.failed).toBe(1);
  });

  it("explica si falta el modelo", async () => {
    await expect(updateEmbeddings(db, { model: "falta", fetch: fakeFetch })).rejects.toThrow("ollama pull falta");
  });
});
