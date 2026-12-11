import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_CHARS_PER_TOKEN } from "../src/core/tokens.ts";
import type { Conversation, Message, MessageKind, Role } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { upsertConversation } from "../src/db/repository.ts";
import { getCharsPerToken, getLiveOpencode, setCharsPerToken, setLiveOpencode } from "../src/db/settings.ts";
import { createApp } from "../src/server/app.ts";

let n = 0;
const msg = (role: Role, text: string, kind: MessageKind = "text", inMainThread = true): Message => ({
  externalId: `m${++n}`,
  role,
  kind,
  text,
  toolName: kind === "tool_use" ? "Bash" : null,
  createdAt: null,
  inMainThread,
  isSidechain: false,
});

const conversation: Conversation = {
  source: "claude-code",
  externalId: "s1",
  title: "Prueba",
  projectPath: null,
  createdAt: "2026-10-20T12:00:00.000Z",
  updatedAt: "2026-10-21T12:00:00.000Z",
  // 46 caracteres de diálogo y 23 de herramienta en el hilo principal; 230 fuera de él.
  messages: [
    msg("user", "a".repeat(23)),
    msg("assistant", "b".repeat(23)),
    msg("assistant", "c".repeat(23), "tool_use"),
    msg("assistant", "d".repeat(230), "text", false),
  ],
  metadata: {},
};

const tokensOf = (db: Db) =>
  db.prepare(`SELECT token_estimate AS total, dialog_token_estimate AS dialog FROM conversations`).get() as { total: number; dialog: number };

describe("caracteres por token", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mnemo-settings-"));
    // Sin base de OpenCode en esta PC de prueba, el ajuste queda apagado.
    process.env.MNEMO_OPENCODE_DB = join(dir, "no-existe.db");
  });
  afterEach(() => {
    delete process.env.MNEMO_OPENCODE_DB;
    rmSync(dir, { recursive: true, force: true });
  });

  it("por defecto estima con 2,3 al importar", () => {
    const db = openDb(":memory:");
    expect(getCharsPerToken(db)).toBe(DEFAULT_CHARS_PER_TOKEN);
    upsertConversation(db, conversation, null);
    // Cada mensaje de 23 caracteres son 10 tokens; el que está fuera del hilo no cuenta.
    expect(tokensOf(db)).toEqual({ total: 30, dialog: 20 });
    db.close();
  });

  it("la lectura en vivo de OpenCode arranca prendida solo si está su base", () => {
    const db = openDb(":memory:");
    expect(getLiveOpencode(db)).toBe(false);
    writeFileSync(join(dir, "opencode.db"), "");
    process.env.MNEMO_OPENCODE_DB = join(dir, "opencode.db");
    expect(getLiveOpencode(db)).toBe(true);
    setLiveOpencode(db, false);
    expect(getLiveOpencode(db)).toBe(false);
    setLiveOpencode(db, true);
    expect(getLiveOpencode(db)).toBe(true);
    db.close();
  });

  it("al cambiarlo recalcula los tokens de la base y rechaza valores fuera de rango", () => {
    const db = openDb(":memory:");
    upsertConversation(db, conversation, null);
    expect(setCharsPerToken(db, 4)).toBe(true);
    expect(tokensOf(db)).toEqual({ total: 18, dialog: 12 });
    expect(db.prepare(`SELECT token_estimate AS t FROM messages WHERE in_main_thread = 0`).get()).toEqual({ t: 58 });
    expect(setCharsPerToken(db, 0.5)).toBe(false);
    expect(setCharsPerToken(db, Number.NaN)).toBe(false);
    expect(getCharsPerToken(db)).toBe(4);
    db.close();
  });

  it("una base calculada con 4 se pone al día sola al abrirla", () => {
    const path = join(dir, "vieja.db");
    const old = openDb(path);
    upsertConversation(old, conversation, null);
    // Como quedaban las bases de antes: tokens con 4 y sin el ajuste elegido.
    setCharsPerToken(old, 4);
    old.prepare(`DELETE FROM settings WHERE key = 'chars_per_token'`).run();
    old.close();

    const reopened = openDb(path);
    expect(tokensOf(reopened)).toEqual({ total: 30, dialog: 20 });
    reopened.close();
  });

  it("la API lo cambia y el medidor del paquete lo usa", async () => {
    const db = openDb(":memory:");
    upsertConversation(db, conversation, null);
    const app = createApp(db, { packsDir: () => dir, reveal: () => {}, copyFile: () => {}, openTerminal: () => {} });
    const request = async (path: string, method = "GET", body?: unknown) => {
      const res = await app.request(path, {
        method,
        headers: { host: "localhost:4170", "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: (await res.json()) as any };
    };

    expect((await request("/api/settings")).body).toEqual({ charsPerToken: 2.3, liveClaudeCode: true, liveOpencode: false, exportWatch: true, exportAction: "move", summaryLanguage: "español", mcpPageTokens: 8000 });
    const pack = (await request("/api/packs", "POST", { name: "P", conversationIds: [1] })).body;
    expect(pack.charsPerToken).toBe(2.3);

    expect((await request("/api/settings", "PUT", { charsPerToken: 4.567 })).body).toEqual({ charsPerToken: 4.57, liveClaudeCode: true, liveOpencode: false, exportWatch: true, exportAction: "move", summaryLanguage: "español", mcpPageTokens: 8000 });
    const after = (await request(`/api/packs/${pack.pack.id}`)).body;
    expect(after.charsPerToken).toBe(4.57);
    expect(after.total.tokens).toBe(Math.ceil(after.total.chars / 4.57));
    expect(after.total.tokens).toBeLessThan(pack.total.tokens);

    expect((await request("/api/settings", "PUT", { charsPerToken: 9 })).status).toBe(400);
    expect((await request("/api/settings", "PUT", { charsPerToken: "3" })).status).toBe(400);
    expect((await request("/api/settings", "PUT", {})).status).toBe(400);
    expect((await request("/api/settings", "PUT", { liveClaudeCode: "no" })).status).toBe(400);
    expect((await request("/api/settings", "PUT", { liveClaudeCode: false })).body).toEqual({
      charsPerToken: 4.57,
      liveClaudeCode: false,
      liveOpencode: false,
      exportWatch: true,
      exportAction: "move",
      summaryLanguage: "español",
      mcpPageTokens: 8000,
    });
    expect((await request("/api/settings", "PUT", { summaryLanguage: "" })).status).toBe(400);
    expect((await request("/api/settings", "PUT", { mcpPageTokens: 500 })).status).toBe(400);
    expect((await request("/api/settings", "PUT", { mcpPageTokens: 12000.5 })).status).toBe(400);
    expect((await request("/api/settings", "PUT", { mcpPageTokens: 12000 })).body.mcpPageTokens).toBe(12000);
    expect((await request("/api/settings", "PUT", { summaryLanguage: "inglés" })).body.summaryLanguage).toBe("inglés");
    db.close();
  });
});
