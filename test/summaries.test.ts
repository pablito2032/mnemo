import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Conversation, Message, Role } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { upsertConversation } from "../src/db/repository.ts";
import type { ProviderInfo } from "../src/core/api.ts";
import { getClaudeModel, getOllamaModel, getSummaryLanguage, setSummaryLanguage } from "../src/db/settings.ts";
import { deleteSummary, editSummary, getSummary } from "../src/db/summaries.ts";
import { chunkParts, groupByLength } from "../src/summaries/chunk.ts";
import { createOllamaProvider, stripThinking } from "../src/summaries/ollama.ts";
import { runSummary, summarizeConversation } from "../src/summaries/summarize.ts";
import { ProviderError, type CompletionRequest, type SummaryProvider } from "../src/summaries/types.ts";
import { createSummaryJobs, type JobInput, type SummaryJobs } from "../src/summaries/jobs.ts";
import { demoteHeadings } from "../src/packs/render.ts";
import { createApp } from "../src/server/app.ts";

let n = 0;
const msg = (role: Role, text: string): Message => ({
  externalId: `m${++n}`,
  role,
  kind: "text",
  text,
  toolName: null,
  createdAt: null,
  inMainThread: true,
  isSidechain: false,
});

const chat = (externalId: string, messages: Message[]): Conversation => ({
  source: "claude-code",
  externalId,
  title: `Chat ${externalId}`,
  projectPath: "C:\\proyectos\\demo",
  createdAt: "2026-10-20T12:00:00.000Z",
  updatedAt: "2026-10-21T12:00:00.000Z",
  messages,
  metadata: {},
});

/** Proveedor falso: anota cada pedido y responde según qué le piden. */
function fakeProvider(contextTokens = 32_768) {
  const requests: CompletionRequest[] = [];
  const provider: SummaryProvider = {
    id: "fake",
    model: "falso:1b",
    contextTokens,
    async complete(request) {
      requests.push(request);
      const kind = request.prompt.includes("<tramo")
        ? "notas"
        : request.prompt.includes('<notas parte="')
          ? "juntadas"
          : "final";
      return { text: `${kind} ${requests.length}` };
    },
  };
  return { provider, requests };
}

describe("corte en tramos", () => {
  it("agrupa partes sin partirlas y sin pasarse", () => {
    const parts = ["a".repeat(40), "b".repeat(40), "c".repeat(40)];
    const chunks = chunkParts(parts, 100);
    expect(chunks).toEqual([`${"a".repeat(40)}\n\n${"b".repeat(40)}`, "c".repeat(40)]);
  });

  it("corta una parte más larga que el tope, por renglones y después en pedazos", () => {
    const long = ["x".repeat(30), "y".repeat(30), "z".repeat(150)].join("\n");
    const chunks = chunkParts([long], 70);
    expect(chunks.every((c) => c.length <= 70)).toBe(true);
    expect(chunks.join("").replace(/\s/g, "")).toBe(long.replace(/\s/g, ""));
  });

  it("agrupa textos enteros, y uno largo queda solo", () => {
    expect(groupByLength(["aa", "bb", "c".repeat(10), "dd"], 6)).toEqual([["aa", "bb"], ["c".repeat(10)], ["dd"]]);
  });
});

describe("runSummary", () => {
  const base = { mode: "summary" as const, language: "español", header: "# Chat", charsPerToken: 2.3 };

  it("un chat que entra va en una sola llamada", async () => {
    const { provider, requests } = fakeProvider();
    const r = await runSummary({ ...base, provider, parts: ["**Usuario:**\n\nhola", "**Claude:**\n\nchau"] });
    expect(r).toEqual({ text: "final 1", calls: 1, chunks: 1 });
    expect(requests[0]!.prompt).toContain("## Objetivo");
    expect(requests[0]!.system).toContain("Escribí en español");
  });

  it("un chat largo deja notas por tramo y después las junta", async () => {
    const { provider, requests } = fakeProvider(4_000);
    // Con 4.000 tokens de contexto, cada tramo entra en ~4.400 caracteres.
    const parts = Array.from({ length: 12 }, (_, i) => `**Usuario:**\n\n${String(i).repeat(1_500)}`);
    const progress: string[] = [];
    const r = await runSummary({ ...base, provider, parts, onProgress: (p) => progress.push(`${p.phase} ${p.done}/${p.total}`) });
    expect(r.chunks).toBeGreaterThan(1);
    expect(r.calls).toBe(r.chunks + 1);
    expect(requests.at(-1)!.prompt).toContain(`notas de los ${r.chunks} tramos`);
    expect(requests[0]!.prompt).toContain(`tramo 1 de ${r.chunks}`);
    // Cada tramo lleva el título del chat.
    expect(requests.slice(0, -1).every((q) => q.prompt.includes("# Chat"))).toBe(true);
    expect(progress.at(-1)).toBe("final 1/1");
  });

  it("si las notas no entran juntas, las junta por grupos antes del final", async () => {
    // Notas largas: el proveedor devuelve 3.000 caracteres por tramo.
    const requests: CompletionRequest[] = [];
    const provider: SummaryProvider = {
      id: "fake",
      model: "falso",
      contextTokens: 5_000,
      async complete(request) {
        requests.push(request);
        return { text: request.prompt.includes("<tramo") ? "n".repeat(3_000) : "corto" };
      },
    };
    const parts = Array.from({ length: 30 }, (_, i) => `${i}`.repeat(4_000));
    const r = await runSummary({ ...base, provider, parts });
    expect(requests.some((q) => q.prompt.includes('<notas parte="'))).toBe(true);
    expect(requests.at(-1)!.prompt).toContain("<notas tramo=");
    expect(r.calls).toBeGreaterThan(r.chunks + 1);
  });

  it("respeta la cancelación", async () => {
    const { provider } = fakeProvider();
    const controller = new AbortController();
    controller.abort();
    await expect(runSummary({ ...base, provider, parts: ["hola"], signal: controller.signal })).rejects.toThrow();
  });
});

describe("resúmenes guardados", () => {
  let db: Db;
  let id: number;

  beforeEach(() => {
    db = openDb(":memory:");
    upsertConversation(db, chat("a", [msg("user", "¿Cómo armo X?"), msg("assistant", "Así.")]), null);
    id = (db.prepare(`SELECT id FROM conversations WHERE external_id = 'a'`).get() as { id: number }).id;
  });
  afterEach(() => db.close());

  it("guarda el resumen y no lo regenera si el chat no cambió", async () => {
    const { provider, requests } = fakeProvider();
    const first = await summarizeConversation(db, id, "summary", provider);
    expect(first.generated).toBe(true);
    expect(first.summary).toMatchObject({ text: "final 1", provider: "fake", model: "falso:1b", language: "español", edited: false, stale: false });
    const again = await summarizeConversation(db, id, "summary", provider);
    expect(again.generated).toBe(false);
    expect(requests).toHaveLength(1);
    // El otro modo es otro resumen.
    expect(getSummary(db, id, "useful")).toBeUndefined();
  });

  it("si el chat cambió, queda viejo y se regenera al pedirlo", async () => {
    const { provider } = fakeProvider();
    await summarizeConversation(db, id, "summary", provider);
    upsertConversation(db, chat("a", [msg("user", "¿Cómo armo X?"), msg("assistant", "Así."), msg("user", "¿Y Y?")]), null);
    expect(getSummary(db, id, "summary")!.stale).toBe(true);
    const r = await summarizeConversation(db, id, "summary", provider);
    expect(r.generated).toBe(true);
    expect(r.summary.stale).toBe(false);
  });

  it("uno corregido a mano no se pisa sin force, aunque el chat cambie", async () => {
    const { provider } = fakeProvider();
    await summarizeConversation(db, id, "useful", provider);
    expect(editSummary(db, id, "useful", "mi versión")).toBe(true);
    upsertConversation(db, chat("a", [msg("user", "otra cosa")]), null);
    const kept = await summarizeConversation(db, id, "useful", provider);
    expect(kept.generated).toBe(false);
    expect(kept.summary).toMatchObject({ text: "mi versión", edited: true, stale: true });
    const forced = await summarizeConversation(db, id, "useful", provider, { force: true });
    expect(forced.summary).toMatchObject({ edited: false, stale: false });
    expect(deleteSummary(db, id, "useful")).toBe(true);
    expect(getSummary(db, id, "useful")).toBeUndefined();
  });

  it("usa el idioma del ajuste", async () => {
    expect(getSummaryLanguage(db)).toBe("español");
    setSummaryLanguage(db, "inglés");
    const { provider, requests } = fakeProvider();
    const r = await summarizeConversation(db, id, "summary", provider);
    expect(r.summary.language).toBe("inglés");
    expect(requests[0]!.system).toContain("Escribí en inglés");
  });

  it("un chat sin mensajes no se resume", async () => {
    upsertConversation(db, chat("vacio", [msg("user", "   ")]), null);
    const empty = (db.prepare(`SELECT id FROM conversations WHERE external_id = 'vacio'`).get() as { id: number } | undefined)?.id;
    if (empty === undefined) return; // la importación ya descarta los chats vacíos
    await expect(summarizeConversation(db, empty, "summary", fakeProvider().provider)).rejects.toThrow("no tiene mensajes");
  });
});

describe("proveedor Ollama", () => {
  const respond = (status: number, body: unknown) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("pide el contexto, el tope y temperatura baja, y saca el razonamiento", async () => {
    let sent: any;
    const fetchFake = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ message: { content: "<think>mmm</think>\nResumen" }, prompt_eval_count: 10, eval_count: 3 }));
    }) as unknown as typeof fetch;
    const provider = createOllamaProvider({ model: "gemma4:12b", contextTokens: 16_384, host: "http://x", fetch: fetchFake });
    const r = await provider.complete({ system: "s", prompt: "p", maxTokens: 500 });
    expect(r).toEqual({ text: "Resumen", inputTokens: 10, outputTokens: 3 });
    expect(sent).toMatchObject({ model: "gemma4:12b", stream: false, think: false, options: { num_ctx: 16_384, num_predict: 500, temperature: 0.2 } });
    expect(sent.messages.map((m: any) => m.role)).toEqual(["system", "user"]);
  });

  it("si el modelo no razona, vuelve a pedir sin apagar el razonamiento", async () => {
    const bodies: any[] = [];
    const fetchFake = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      bodies.push(body);
      return "think" in body
        ? new Response(JSON.stringify({ error: '"viejo" does not support thinking' }), { status: 400 })
        : new Response(JSON.stringify({ message: { content: "ok" } }));
    }) as unknown as typeof fetch;
    const provider = createOllamaProvider({ model: "viejo", host: "http://x", fetch: fetchFake });
    expect((await provider.complete({ system: "s", prompt: "p", maxTokens: 1 })).text).toBe("ok");
    expect((await provider.complete({ system: "s", prompt: "p", maxTokens: 1 })).text).toBe("ok");
    expect(bodies.map((b) => "think" in b)).toEqual([true, false, false]);
  });

  it("explica si el modelo no está bajado", async () => {
    const provider = createOllamaProvider({ model: "gemma4:12b", host: "http://x", fetch: respond(404, { error: 'model "gemma4:12b" not found, try pulling it first' }) });
    await expect(provider.complete({ system: "s", prompt: "p", maxTokens: 1 })).rejects.toThrow("ollama pull gemma4:12b");
  });

  it("explica si Ollama no responde", async () => {
    const fetchFake = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const provider = createOllamaProvider({ host: "http://x", fetch: fetchFake });
    const error = await provider.complete({ system: "s", prompt: "p", maxTokens: 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as Error).message).toContain("¿Está abierto?");
  });

  it("stripThinking deja el texto sin el razonamiento", () => {
    expect(stripThinking("<think>a\nb</think>  hola")).toBe("hola");
  });
});

describe("API de resúmenes", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;
  let jobs: SummaryJobs;
  let ids: Record<string, number>;
  /** Para frenar al proveedor falso y probar lo que pasa con una tanda en curso. */
  let gate: Promise<void>;
  let release: () => void;

  const request = async (path: string, method = "GET", body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { host: "localhost:4170", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as any };
  };

  const ollama: ProviderInfo = { id: "ollama", available: true, reason: null, models: ["gemma4:12b", "otro:7b"], model: "gemma4:12b", notice: null, maxPerJob: null, configurable: false };
  const claude: ProviderInfo = { id: "claude-code", available: true, reason: null, models: ["sonnet"], model: "sonnet", notice: "Gasta cupo", maxPerJob: 1, configurable: false };
  const openai: ProviderInfo = { id: "openai", available: false, reason: "Todavía no", models: [], model: "", notice: null, maxPerJob: null, configurable: false };

  beforeEach(() => {
    db = openDb(":memory:");
    ids = {};
    for (const key of ["a", "b"]) {
      upsertConversation(db, chat(key, [msg("user", `Pregunta ${key}`), msg("assistant", `Respuesta ${key}`)]), null);
      ids[key] = (db.prepare(`SELECT id FROM conversations WHERE external_id = ?`).get(key) as { id: number }).id;
    }
    gate = Promise.resolve();
    release = () => {};
    jobs = createSummaryJobs(db, (input: JobInput) => ({
      id: input.provider,
      model: input.model,
      contextTokens: 32_768,
      async complete(request) {
        await gate;
        request.signal?.throwIfAborted();
        // Con Claude, el falso dice que se llegó al límite del plan.
        if (input.provider === "claude-code") throw new ProviderError("Llegaste al límite de uso de tu plan", { fatal: true });
        const key = /Pregunta (\w)/.exec(request.prompt)?.[1];
        return { text: `## Objetivo\n\nResumen de ${key}\n\n\`\`\`sh\n# comentario\n\`\`\`` };
      },
    }));
    app = createApp(db, {
      summaryJobs: jobs,
      providers: async () => [ollama, claude, openai],
    });
  });
  afterEach(() => db.close());

  it("con Claude respeta el tope por tanda, y el límite del plan frena la tanda", async () => {
    const two = await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"], ids["b"]], mode: "summary", provider: "claude-code" });
    expect(two.status).toBe(400);
    expect(two.body.error).toContain("hasta 1 chats por tanda");
    await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"]], mode: "summary", provider: "claude-code" });
    await jobs.idle();
    expect((await request("/api/summaries/jobs")).body.job).toMatchObject({
      state: "done",
      done: 0,
      generated: 0,
      failed: [],
      stopReason: "Llegaste al límite de uso de tu plan",
    });
    expect(getClaudeModel(db)).toBe("sonnet");
  });

  it("estima los tokens a mandar, sin los que ya están al día", async () => {
    const both = (await request("/api/summaries/estimate", "POST", { conversationIds: [ids["a"], ids["b"]], mode: "summary" })).body;
    expect(both.pending).toBe(2);
    expect(both.tokens).toBeGreaterThan(0);
    await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"]], mode: "summary", provider: "ollama" });
    await jobs.idle();
    const one = (await request("/api/summaries/estimate", "POST", { conversationIds: [ids["a"], ids["b"]], mode: "summary" })).body;
    expect(one.pending).toBe(1);
    expect(one.tokens).toBeLessThan(both.tokens);
    expect((await request("/api/summaries/estimate", "POST", { conversationIds: [ids["a"], ids["b"]], mode: "summary", force: true })).body.pending).toBe(2);
  });

  it("lista los proveedores", async () => {
    const { body } = await request("/api/summaries/providers");
    expect(body.items.map((p: ProviderInfo) => [p.id, p.available])).toEqual([
      ["ollama", true],
      ["claude-code", true],
      ["openai", false],
    ]);
  });

  it("resume una tanda, la guarda y recuerda el modelo", async () => {
    const res = await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"], ids["b"]], mode: "summary", provider: "ollama", model: "otro:7b" });
    expect(res.status).toBe(200);
    expect(res.body.job).toMatchObject({ state: "running", total: 2, model: "otro:7b" });
    await jobs.idle();
    expect((await request("/api/summaries/jobs")).body.job).toMatchObject({ state: "done", done: 2, generated: 2, skipped: 0, failed: [] });
    const summaries = await request(`/api/conversations/${ids["a"]}/summaries`);
    expect(summaries.body.items).toMatchObject([{ mode: "summary", model: "otro:7b", edited: false, stale: false }]);
    expect(getOllamaModel(db)).toBe("otro:7b");
    // La segunda vez lo saltea: está al día.
    await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"]], mode: "summary", provider: "ollama" });
    await jobs.idle();
    expect((await request("/api/summaries/jobs")).body.job).toMatchObject({ generated: 0, skipped: 1 });
  });

  it("rechaza un proveedor que no está, un modelo que no está, otro modo y una segunda tanda", async () => {
    const base = { conversationIds: [ids["a"]], mode: "summary" };
    expect((await request("/api/summaries/jobs", "POST", { ...base, provider: "openai" })).body.error).toBe("Todavía no");
    expect((await request("/api/summaries/jobs", "POST", { ...base, provider: "ollama", model: "x" })).status).toBe(400);
    expect((await request("/api/summaries/jobs", "POST", { ...base, mode: "hybrid", provider: "ollama" })).status).toBe(400);
    gate = new Promise((r) => (release = r));
    await request("/api/summaries/jobs", "POST", { ...base, provider: "ollama" });
    expect((await request("/api/summaries/jobs", "POST", { ...base, provider: "ollama" })).status).toBe(409);
    release();
    await jobs.idle();
  });

  it("cancela la tanda en curso", async () => {
    gate = new Promise((r) => (release = r));
    await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"], ids["b"]], mode: "useful", provider: "ollama" });
    expect((await request("/api/summaries/jobs", "DELETE")).status).toBe(200);
    release();
    await jobs.idle();
    expect((await request("/api/summaries/jobs")).body.job).toMatchObject({ state: "cancelled", generated: 0 });
    expect((await request("/api/summaries/jobs", "DELETE")).status).toBe(404);
  });

  it("escribe, corrige y borra un resumen a mano", async () => {
    const path = `/api/conversations/${ids["a"]}/summaries/useful`;
    const written = await request(path, "PUT", { text: "## Decisiones\n\nUsar X" });
    expect(written.body.items).toMatchObject([{ mode: "useful", provider: "manual", edited: true, text: "## Decisiones\n\nUsar X" }]);
    expect((await request(path, "PUT", { text: "  " })).status).toBe(400);
    expect((await request(`/api/conversations/${ids["a"]}/summaries/otro`, "PUT", { text: "x" })).status).toBe(400);
    expect((await request(path, "DELETE")).body.items).toEqual([]);
    expect((await request(path, "DELETE")).status).toBe(404);
  });

  it("en el paquete, un chat en modo resumen va resumido, o completo si falta el resumen", async () => {
    const pack = (await request("/api/packs", "POST", { name: "P", conversationIds: [ids["a"], ids["b"]] })).body.pack;
    const modePath = (key: string) => `/api/packs/${pack.id}/items/${ids[key]}/mode`;
    expect((await request(modePath("a"), "PUT", { mode: "hybrid" })).status).toBe(400);
    let detail = (await request(modePath("a"), "PUT", { mode: "summary" })).body;
    expect(detail.items.map((i: any) => [i.mode, i.summary])).toEqual([
      ["summary", { state: "missing", edited: false }],
      ["full", null],
    ]);
    // Sin resumen, va completo.
    expect((await request(`/api/packs/${pack.id}/text`)).body.markdown).toContain("Pregunta a");

    await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"]], mode: "summary", provider: "ollama" });
    await jobs.idle();
    detail = (await request(`/api/packs/${pack.id}`)).body;
    expect(detail.items[0].summary).toEqual({ state: "ready", edited: false });
    const { markdown } = (await request(`/api/packs/${pack.id}/text`)).body;
    expect(markdown).not.toContain("Pregunta a");
    expect(markdown).toContain("· Resumen\n\n### Objetivo\n\nResumen de a");
    expect(markdown).toContain("# comentario");
    expect(markdown).toContain('Los que dicen "Resumen" o "Solo lo útil"');

    // Si el chat cambia, el resumen queda viejo pero sigue yendo.
    upsertConversation(db, chat("a", [msg("user", "Pregunta a"), msg("assistant", "Otra respuesta")]), null);
    expect((await request(`/api/packs/${pack.id}`)).body.items[0].summary.state).toBe("stale");

    await request(modePath("b"), "PUT", { mode: "summary" });
    await request("/api/summaries/jobs", "POST", { conversationIds: [ids["b"]], mode: "summary", provider: "ollama" });
    await jobs.idle();
    expect((await request(`/api/packs/${pack.id}/text`)).body.markdown).toContain("Todos van resumidos.");
  });

  it("en el paquete, un híbrido suma al resumen la línea para traer el chat entero, y la casilla queda aunque cambie el modo", async () => {
    const pack = (await request("/api/packs", "POST", { name: "H", conversationIds: [ids["a"]] })).body.pack;
    const modePath = `/api/packs/${pack.id}/items/${ids["a"]}/mode`;
    expect((await request(modePath, "PUT", { mode: "summary", onDemand: "sí" })).status).toBe(400);
    let detail = (await request(modePath, "PUT", { mode: "summary", onDemand: true })).body;
    // Sin resumen va completo: la casilla queda, pero no cuenta.
    expect(detail.items[0]).toMatchObject({ onDemand: true, onDemandTokens: null });
    expect(detail.items[0].fit.reference).toBeGreaterThan(0);

    await request("/api/summaries/jobs", "POST", { conversationIds: [ids["a"]], mode: "summary", provider: "ollama" });
    await jobs.idle();
    const plain = (await request(modePath, "PUT", { mode: "summary", onDemand: false })).body.items[0].tokens;
    detail = (await request(modePath, "PUT", { mode: "summary", onDemand: true })).body;
    const item = detail.items[0];
    expect(item.onDemandTokens).toBeGreaterThan(0);
    // Cada parte se redondea por su lado: puede haber un token de diferencia.
    expect(Math.abs(item.tokens - plain - item.fit.reference)).toBeLessThanOrEqual(1);
    const { markdown } = (await request(`/api/packs/${pack.id}/text`)).body;
    expect(markdown).toContain(
      `*Esto es un resumen. Si tenés el conector de Mnemo y hace falta un detalle que no está acá, el chat entero (~${item.onDemandTokens.toLocaleString("es-AR")} tokens) se trae con get_chat id=${ids["a"]}: preguntame antes de traerlo.*`,
    );

    // Sin onDemand, cambiar el modo no apaga la casilla; a "Completo" deja de contar.
    detail = (await request(modePath, "PUT", { mode: "full" })).body;
    expect(detail.items[0]).toMatchObject({ onDemand: true, onDemandTokens: null });
    expect((await request(`/api/packs/${pack.id}/text`)).body.markdown).not.toContain("get_chat");

    // Las sugerencias lo prenden junto con el modo.
    await request(modePath, "PUT", { mode: "full", onDemand: false });
    detail = (await request(`/api/packs/${pack.id}/fit`, "POST", { modes: [{ conversationId: ids["a"], mode: "summary", onDemand: true }] })).body;
    expect(detail.items[0]).toMatchObject({ mode: "summary", onDemand: true });
  });
});

describe("demoteHeadings", () => {
  it("baja los títulos y no toca el código", () => {
    expect(demoteHeadings("# A\n## B\n### C\n```\n# no\n```\n~~~\n## tampoco\n~~~")).toBe(
      "### A\n### B\n#### C\n```\n# no\n```\n~~~\n## tampoco\n~~~",
    );
  });
});
