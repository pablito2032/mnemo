import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LiveOpencodeStatus, SyncEvent } from "../src/core/api.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { createApp } from "../src/server/app.ts";
import { OpencodeLive } from "../src/sync/opencode-live.ts";
import { createOpencodeDb, T0, type OpencodeFixture } from "./fixtures/opencode-db.ts";

describe("lectura en vivo de OpenCode", () => {
  let dir: string;
  let fixture: OpencodeFixture;
  let db: Db;
  let live: OpencodeLive;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mnemo-opencode-live-"));
    fixture = createOpencodeDb(join(dir, "opencode.db"));
    db = openDb(":memory:");
    live = new OpencodeLive(db, { dbPath: fixture.dbPath, quietMs: 50, maxWaitMs: 300, pollMs: 100, retryMs: 100 });
  });

  afterEach(() => {
    live.stop();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** El próximo aviso de chats importados. */
  const nextSync = () =>
    new Promise<SyncEvent>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("No llegó el aviso")), 5000);
      const off = live.onSync((e) => {
        clearTimeout(timeout);
        off();
        resolve(e);
      });
    });

  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;

  /** Agrega un mensaje a una sesión y la marca como actualizada. */
  function appendMessage(sessionId: string, suffix: string, updatedAt: number) {
    const source = new Database(fixture.dbPath);
    source.prepare(`INSERT INTO message (id, session_id, time_created, data) VALUES (?, ?, ?, ?)`).run(
      `msg_${suffix}`,
      sessionId,
      updatedAt,
      JSON.stringify({ role: "user", time: { created: updatedAt } }),
    );
    source
      .prepare(`INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)`)
      .run(`part_${suffix}`, `msg_${suffix}`, sessionId, updatedAt, JSON.stringify({ type: "text", id: `part_${suffix}`, text: `Nuevo ${suffix}` }));
    source.prepare(`UPDATE session SET time_updated = ? WHERE id = ?`).run(updatedAt, sessionId);
    source.close();
  }

  it("se pone al día al prenderse y avisa qué chats importó", async () => {
    const sync = nextSync();
    live.start();
    expect(live.status()).toMatchObject({ enabled: true, watching: true, error: null });
    const event = await sync;
    expect(event.changed).toHaveLength(2);
    expect(count("SELECT COUNT(*) AS n FROM conversations")).toBe(2);
    expect(live.status().lastSyncAt).not.toBeNull();
  });

  it("importa los mensajes que se agregan a una sesión", async () => {
    const first = nextSync();
    live.start();
    await first;
    const id = (db.prepare(`SELECT id FROM conversations WHERE external_id = ?`).get(fixture.ids.main) as { id: number }).id;
    const before = count("SELECT COUNT(*) AS n FROM messages");

    const sync = nextSync();
    appendMessage(fixture.ids.main, "nuevo", T0 + 120_000);
    expect((await sync).changed).toEqual([id]);
    expect(count("SELECT COUNT(*) AS n FROM messages")).toBe(before + 1);
  });

  it("apagada no importa nada", async () => {
    const first = nextSync();
    live.start();
    await first;
    live.stop();
    expect(live.status()).toMatchObject({ enabled: false, watching: false });
    const events: SyncEvent[] = [];
    live.onSync((e) => events.push(e));
    appendMessage(fixture.ids.main, "tarde", T0 + 120_000);
    await new Promise((r) => setTimeout(r, 400));
    expect(events).toEqual([]);
  });

  it("sin la base avisa el error y la toma cuando aparece", async () => {
    const missing = join(dir, "todavia-no.db");
    const later = new OpencodeLive(db, { dbPath: missing, quietMs: 50, pollMs: 100, retryMs: 100 });
    const statuses: LiveOpencodeStatus[] = [];
    later.onStatus((s) => statuses.push(s));
    later.start();
    expect(later.status()).toMatchObject({ enabled: true, watching: false });
    expect(later.status().error).toContain("No está la base");

    createOpencodeDb(missing);
    await new Promise((r) => setTimeout(r, 500));
    later.stop();
    expect(statuses.some((s) => s.watching && s.error === null)).toBe(true);
    expect(count("SELECT COUNT(*) AS n FROM conversations")).toBe(2);
  });

  it("el ajuste prende y apaga la lectura", async () => {
    const app = createApp(db, { opencode: live });
    const put = (liveOpencode: boolean) =>
      app.request("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json", host: "127.0.0.1" },
        body: JSON.stringify({ liveOpencode }),
      });
    await put(true);
    expect(live.status().enabled).toBe(true);
    await put(false);
    expect(live.status().enabled).toBe(false);
    const res = await app.request("/api/live/opencode", { headers: { host: "127.0.0.1" } });
    expect(((await res.json()) as { status: LiveOpencodeStatus }).status).toMatchObject({ enabled: false, dbPath: fixture.dbPath });
  });

  it("/api/events manda el estado al conectarse y los chats importados", async () => {
    const app = createApp(db, { opencode: live });
    const controller = new AbortController();
    const res = await app.request("/api/events", { headers: { host: "127.0.0.1" }, signal: controller.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    const until = async (part: string) => {
      while (!text.includes(part)) text += (await reader.read()).value ?? "";
    };

    await until("event: opencode");
    live.start();
    await until("event: sync");
    expect(text).toMatch(/event: sync\ndata: \{"changed":\[\d+/);
    controller.abort();
    await reader.cancel();
  });
});
