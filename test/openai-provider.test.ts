import { describe, expect, it } from "vitest";
import { openDb } from "../src/db/connection.ts";
import { getOpenAiConfig } from "../src/db/settings.ts";
import { createApp } from "../src/server/app.ts";
import { createOpenAiProvider, explainHttpError, isLocalUrl, listOpenAiModels, normalizeBaseUrl } from "../src/summaries/openai.ts";
import { providerInfo } from "../src/summaries/providers.ts";
import { ProviderError } from "../src/summaries/types.ts";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("proveedor compatible con OpenAI", () => {
  it("pide /chat/completions con la clave, el modelo y el tope", async () => {
    let url = "";
    let init: RequestInit = {};
    const fetchFake = (async (u: string, i: RequestInit) => {
      url = u;
      init = i;
      return json(200, { choices: [{ message: { content: "<think>x</think>## Objetivo\n\nAlgo" } }], usage: { prompt_tokens: 50, completion_tokens: 9 } });
    }) as unknown as typeof fetch;
    const provider = createOpenAiProvider({ baseUrl: "https://ejemplo.com/v1/", model: "modelo-1", apiKey: "clave", contextTokens: 100_000 }, fetchFake);
    const r = await provider.complete({ system: "s", prompt: "p", maxTokens: 300 });
    expect(r).toEqual({ text: "## Objetivo\n\nAlgo", inputTokens: 50, outputTokens: 9 });
    expect(url).toBe("https://ejemplo.com/v1/chat/completions");
    expect((init.headers as Record<string, string>)["authorization"]).toBe("Bearer clave");
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: "modelo-1",
      max_tokens: 300,
      temperature: 0.2,
      reasoning_effort: "none",
      messages: [{ role: "system" }, { role: "user" }],
    });
    expect(provider).toMatchObject({ id: "openai", model: "modelo-1", contextTokens: 100_000 });
  });

  it("si el servidor no admite reasoning_effort, vuelve a pedir sin el campo y lo recuerda", async () => {
    const bodies: any[] = [];
    const fetchFake = (async (_u: string, i: RequestInit) => {
      const body = JSON.parse(i.body as string);
      bodies.push(body);
      return "reasoning_effort" in body
        ? json(400, { error: { message: "Unrecognized request argument supplied: reasoning_effort" } })
        : json(200, { choices: [{ message: { content: "ok" } }] });
    }) as unknown as typeof fetch;
    const provider = createOpenAiProvider({ baseUrl: "http://127.0.0.1:1234/v1", model: "m", apiKey: "", contextTokens: 8192 }, fetchFake);
    expect((await provider.complete({ system: "s", prompt: "p", maxTokens: 1 })).text).toBe("ok");
    expect((await provider.complete({ system: "s", prompt: "p", maxTokens: 1 })).text).toBe("ok");
    expect(bodies.map((b) => "reasoning_effort" in b)).toEqual([true, false, false]);
  });

  it("una respuesta cortada por el tope lo explica", async () => {
    const fetchFake = (async () => json(200, { choices: [{ message: { content: "" }, finish_reason: "length" }] })) as unknown as typeof fetch;
    const provider = createOpenAiProvider({ baseUrl: "http://127.0.0.1:1234/v1", model: "m", apiKey: "", contextTokens: 8192 }, fetchFake);
    await expect(provider.complete({ system: "s", prompt: "p", maxTokens: 1 })).rejects.toThrow("se quedó sin lugar para responder");
  });

  it("sin clave no manda el encabezado (servidores locales)", async () => {
    let init: RequestInit = {};
    const fetchFake = (async (_u: string, i: RequestInit) => {
      init = i;
      return json(200, { choices: [{ message: { content: "ok" } }] });
    }) as unknown as typeof fetch;
    await createOpenAiProvider({ baseUrl: "http://127.0.0.1:1234/v1", model: "m", apiKey: "", contextTokens: 8192 }, fetchFake).complete({ system: "s", prompt: "p", maxTokens: 1 });
    expect((init.headers as Record<string, string>)["authorization"]).toBeUndefined();
  });

  it("explica los errores; la clave, el modelo y el límite frenan la tanda", async () => {
    const fetchFake = (async () => json(429, { error: { message: "Resource has been exhausted" } })) as unknown as typeof fetch;
    const error = await createOpenAiProvider({ baseUrl: "https://ejemplo.com/v1", model: "m", apiKey: "k", contextTokens: 8192 }, fetchFake)
      .complete({ system: "s", prompt: "p", maxTokens: 1 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).fatal).toBe(true);
    expect((error as Error).message).toContain("Llegaste al límite de ejemplo.com");
    expect(explainHttpError(401, "bad key", "m", "x").fatal).toBe(true);
    expect(explainHttpError(404, "no", "m", "x").message).toContain("no encontró el modelo m");
    expect(explainHttpError(500, "uy", "m", "x")).toMatchObject({ fatal: false, message: "x respondió 500: uy" });
  });

  it("reconoce las direcciones locales y las inválidas", () => {
    expect(isLocalUrl("http://127.0.0.1:1234/v1")).toBe(true);
    expect(isLocalUrl("http://localhost:8080")).toBe(true);
    expect(isLocalUrl("http://[::1]:1234")).toBe(true);
    expect(isLocalUrl("https://openrouter.ai/api/v1")).toBe(false);
    expect(normalizeBaseUrl(" https://a.com/v1/ ")).toBe("https://a.com/v1");
    expect(() => normalizeBaseUrl("ftp://a.com")).toThrow("http:// o https://");
    expect(() => normalizeBaseUrl("no es una url")).toThrow();
  });

  it("lista los modelos sin el prefijo models/ de Gemini", async () => {
    const fetchFake = (async () => json(200, { data: [{ id: "models/gemini-b" }, { id: "models/gemini-a" }] })) as unknown as typeof fetch;
    expect(await listOpenAiModels("https://x.com/v1", "k", fetchFake)).toEqual(["gemini-a", "gemini-b"]);
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await listOpenAiModels("https://x.com/v1", "k", down)).toBeNull();
  });
});

describe("configuración y disponibilidad", () => {
  const request = async (app: ReturnType<typeof createApp>, path: string, method = "GET", body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { host: "localhost:4170", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const noClaude = async () => ({ missing: true, loggedIn: false, authMethod: null, plan: null });

  it("se guarda sin devolver nunca la clave, y avisa si los chats salen de la PC", async () => {
    const db = openDb(":memory:");
    const listed = (async (url: string) =>
      String(url).endsWith("/models") ? json(200, { data: [{ id: "otro" }] }) : json(404, {})) as unknown as typeof fetch;
    const app = createApp(db, { providers: () => providerInfo(db, { fetch: listed, claude: noClaude }) });

    let openai = (await request(app, "/api/summaries/providers")).body.items.find((p: any) => p.id === "openai");
    expect(openai).toMatchObject({ available: false, configurable: true });
    expect(openai.reason).toContain("Falta configurarlo");

    const saved = await request(app, "/api/summaries/openai", "PUT", {
      preset: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
      model: "gemini-flash",
      apiKey: "secreta",
      contextTokens: 200_000,
    });
    expect(saved.body).toEqual({
      preset: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: "gemini-flash",
      hasKey: true,
      contextTokens: 200_000,
      local: false,
    });
    expect(JSON.stringify(saved.body)).not.toContain("secreta");
    expect(getOpenAiConfig(db).apiKey).toBe("secreta");

    openai = (await request(app, "/api/summaries/providers")).body.items.find((p: any) => p.id === "openai");
    expect(openai).toMatchObject({ available: true, model: "gemini-flash", models: ["gemini-flash", "otro"] });
    expect(openai.notice).toBe("Los chats salen de tu PC hacia generativelanguage.googleapis.com.");

    // Sin apiKey queda la guardada; "" la borra. Un servidor local no necesita clave ni avisa.
    await request(app, "/api/summaries/openai", "PUT", { preset: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", model: "local-1", apiKey: "", contextTokens: 8192 });
    openai = (await request(app, "/api/summaries/providers")).body.items.find((p: any) => p.id === "openai");
    expect(openai).toMatchObject({ available: true, notice: null });
    expect((await request(app, "/api/summaries/openai")).body).toMatchObject({ hasKey: false, local: true });

    expect((await request(app, "/api/summaries/openai", "PUT", { preset: "custom", baseUrl: "ftp://x", model: "m", contextTokens: 8192 })).status).toBe(400);
    expect((await request(app, "/api/summaries/openai", "PUT", { preset: "otro", baseUrl: "https://x", model: "m", contextTokens: 8192 })).status).toBe(400);
    expect((await request(app, "/api/summaries/openai", "PUT", { preset: "custom", baseUrl: "https://x", model: "m", contextTokens: 10 })).status).toBe(400);
    db.close();
  });

  it("un servicio externo sin clave no está disponible", async () => {
    const db = openDb(":memory:");
    const app = createApp(db, { providers: () => providerInfo(db, { fetch: (async () => json(500, {})) as unknown as typeof fetch, claude: noClaude }) });
    await request(app, "/api/summaries/openai", "PUT", { preset: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "x:free", contextTokens: 32768 });
    const openai = (await request(app, "/api/summaries/providers")).body.items.find((p: any) => p.id === "openai");
    expect(openai).toMatchObject({ available: false, reason: "Falta la clave del servicio.", models: ["x:free"] });
    db.close();
  });
});
