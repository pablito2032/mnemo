// Resúmenes que hizo Claude y vienen en la exportación (decisión 0069): se
// guardan como "Resumen", resumir los reemplaza y se pueden traducir.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProviderInfo } from "../src/core/api.ts";
import type { Conversation, Message } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { upsertConversation } from "../src/db/repository.ts";
import { getOllamaModel, setSummaryLanguage } from "../src/db/settings.ts";
import { adoptClaudeSummaries, editSummary, getSummary, saveSummary } from "../src/db/summaries.ts";
import { importClaudeApp } from "../src/importers/claude-app/index.ts";
import { createApp } from "../src/server/app.ts";
import { summarizeConversation } from "../src/summaries/summarize.ts";
import type { CompletionRequest, SummaryProvider } from "../src/summaries/types.ts";
import { writeExport } from "./fixtures/claude-app-export.ts";

let n = 0;
const msg = (role: "user" | "assistant", text: string): Message => ({
  externalId: `m${++n}`,
  role,
  kind: "text",
  text,
  toolName: null,
  createdAt: null,
  inMainThread: true,
  isSidechain: false,
});

const OVERVIEW = "**Conversation overview**\n\nThe person asked about bread.";

const appChat = (externalId: string, extra: Partial<Conversation> = {}): Conversation => ({
  source: "claude-app",
  externalId,
  title: `Chat ${externalId}`,
  projectPath: null,
  createdAt: "2026-10-20T12:00:00.000Z",
  updatedAt: "2026-10-21T12:00:00.000Z",
  messages: [msg("user", `Pregunta ${externalId}`), msg("assistant", `Respuesta ${externalId}`)],
  metadata: { claudeSummary: OVERVIEW },
  ...extra,
});

const idOf = (db: Db, externalId: string) =>
  (db.prepare(`SELECT id FROM conversations WHERE external_id = ?`).get(externalId) as { id: number }).id;

/** Proveedor falso que anota los pedidos y responde con un texto fijo. */
function fakeProvider(text: string, model = "falso:1b") {
  const requests: CompletionRequest[] = [];
  const provider: SummaryProvider = {
    id: "ollama",
    model,
    contextTokens: 32_768,
    async complete(request) {
      requests.push(request);
      return { text };
    },
  };
  return { provider, requests };
}

describe("resúmenes de Claude en la base", () => {
  let db: Db;
  beforeEach(() => {
    db = openDb(":memory:");
  });
  afterEach(() => db.close());

  it("guarda el de Claude como Resumen, en inglés, y no lo duplica", () => {
    upsertConversation(db, appChat("a"), null);
    upsertConversation(db, appChat("sin", { metadata: {} }), null);
    upsertConversation(db, appChat("vacio", { metadata: { claudeSummary: "  " } }), null);
    expect(adoptClaudeSummaries(db)).toBe(1);
    expect(getSummary(db, idOf(db, "a"), "summary")).toMatchObject({
      text: OVERVIEW,
      provider: "claude",
      model: "claude.ai",
      language: "inglés",
      edited: false,
      stale: false,
      translatedBy: null,
    });
    expect(getSummary(db, idOf(db, "sin"), "summary")).toBeUndefined();
    expect(getSummary(db, idOf(db, "vacio"), "summary")).toBeUndefined();
    expect(adoptClaudeSummaries(db)).toBe(0);
  });

  it("no toca un resumen propio ni uno de Claude corregido a mano", () => {
    upsertConversation(db, appChat("propio"), null);
    upsertConversation(db, appChat("editado"), null);
    const propio = idOf(db, "propio");
    saveSummary(db, propio, { mode: "summary", text: "Mío", provider: "ollama", model: "gemma4:12b", language: "español", chunks: 1, contentHash: "x" });
    adoptClaudeSummaries(db);
    editSummary(db, idOf(db, "editado"), "summary", "Corregido");
    // Los dos chats cambian: el propio quedó viejo y el editado también.
    upsertConversation(db, appChat("propio", { messages: [msg("user", "Otra")], metadata: { claudeSummary: "New" } }), null);
    upsertConversation(db, appChat("editado", { messages: [msg("user", "Otra")], metadata: { claudeSummary: "New" } }), null);
    expect(adoptClaudeSummaries(db)).toBe(0);
    expect(getSummary(db, propio, "summary")?.text).toBe("Mío");
    expect(getSummary(db, idOf(db, "editado"), "summary")?.text).toBe("Corregido");
  });

  it("si el chat cambió, renueva el de Claude con el de la exportación nueva y olvida la traducción", () => {
    upsertConversation(db, appChat("a"), null);
    adoptClaudeSummaries(db);
    const id = idOf(db, "a");
    db.prepare(`UPDATE summaries SET text = 'Traducido', language = 'español', translated_by = 'gemma4:12b'`).run();
    upsertConversation(db, appChat("a", { messages: [msg("user", "Más")], metadata: { claudeSummary: "Newer overview" } }), null);
    expect(getSummary(db, id, "summary")?.stale).toBe(true);
    expect(adoptClaudeSummaries(db, ["otro"])).toBe(0);
    expect(adoptClaudeSummaries(db, ["a"])).toBe(1);
    expect(getSummary(db, id, "summary")).toMatchObject({ text: "Newer overview", language: "inglés", translatedBy: null, stale: false });
  });

  it("resumir el chat reemplaza el de Claude sin pedir force", async () => {
    upsertConversation(db, appChat("a"), null);
    adoptClaudeSummaries(db);
    const { provider } = fakeProvider("## Objetivo\n\nPan");
    const result = await summarizeConversation(db, idOf(db, "a"), "summary", provider);
    expect(result.generated).toBe(true);
    expect(getSummary(db, idOf(db, "a"), "summary")).toMatchObject({ provider: "ollama", text: "## Objetivo\n\nPan" });
  });

  it("uno de Claude corregido a mano no se pisa sin force", async () => {
    upsertConversation(db, appChat("a"), null);
    adoptClaudeSummaries(db);
    editSummary(db, idOf(db, "a"), "summary", "Corregido");
    const { provider, requests } = fakeProvider("otro");
    expect((await summarizeConversation(db, idOf(db, "a"), "summary", provider)).generated).toBe(false);
    expect(requests).toHaveLength(0);
  });
});

describe("al importar la exportación", () => {
  let root: string;
  let db: Db;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mnemo-test-"));
    db = openDb(":memory:");
  });
  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });

  it("los chats con resumen de Claude quedan con su Resumen", () => {
    writeExport(join(root, "2026-10-02"));
    const report = importClaudeApp(db, { exportDir: join(root, "2026-10-02") });
    expect(report.claudeSummaries).toBe(1);
    expect(getSummary(db, idOf(db, "chat-ramas"), "summary")).toMatchObject({ provider: "claude", language: "inglés" });
    // Releerla sin cambios no vuelve a guardar nada.
    expect(importClaudeApp(db, { exportDir: join(root, "2026-10-02"), force: true }).claudeSummaries).toBe(0);
  });
});

describe("traducir un resumen por la API", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;
  let fake: ReturnType<typeof fakeProvider>;
  let id: number;

  const ollama: ProviderInfo = { id: "ollama", available: true, reason: null, models: ["gemma4:12b", "otro:7b"], model: "gemma4:12b", notice: null, maxPerJob: null, configurable: false };

  const request = async (path: string, method = "GET", body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { host: "localhost:4170", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as any };
  };

  beforeEach(() => {
    db = openDb(":memory:");
    upsertConversation(db, appChat("a"), null);
    upsertConversation(db, appChat("sin", { metadata: {} }), null);
    adoptClaudeSummaries(db);
    id = idOf(db, "a");
    fake = fakeProvider("**Resumen de la conversación**\n\nLa persona preguntó por el pan.");
    app = createApp(db, {
      providers: async () => [ollama],
      summaryProvider: (input) => {
        const made = fakeProvider("**Resumen de la conversación**\n\nLa persona preguntó por el pan.", input.model);
        fake.requests = made.requests;
        return made.provider;
      },
    });
  });
  afterEach(() => db.close());

  it("lo traduce al idioma de los resúmenes, anota el modelo y lo recuerda", async () => {
    const res = await request(`/api/conversations/${id}/summaries/summary/translate`, "POST", { provider: "ollama", model: "otro:7b" });
    expect(res.status).toBe(200);
    expect(res.body.items).toMatchObject([
      { mode: "summary", provider: "claude", language: "español", translatedBy: "otro:7b", text: "**Resumen de la conversación**\n\nLa persona preguntó por el pan." },
    ]);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]!.system).toContain("al español");
    expect(fake.requests[0]!.prompt).toContain(OVERVIEW);
    expect(getOllamaModel(db)).toBe("otro:7b");
  });

  it("si ya está en el idioma de los resúmenes no llama al modelo", async () => {
    setSummaryLanguage(db, "inglés");
    const res = await request(`/api/conversations/${id}/summaries/summary/translate`, "POST", { provider: "ollama" });
    expect(res.status).toBe(200);
    expect(fake.requests).toHaveLength(0);
  });

  it("responde 404 sin el resumen o el chat, y 400 con un proveedor que no está", async () => {
    expect((await request(`/api/conversations/${idOf(db, "sin")}/summaries/summary/translate`, "POST", { provider: "ollama" })).status).toBe(404);
    expect((await request(`/api/conversations/9999/summaries/summary/translate`, "POST", { provider: "ollama" })).status).toBe(404);
    expect((await request(`/api/conversations/${id}/summaries/summary/translate`, "POST", { provider: "openai" })).status).toBe(400);
  });
});
