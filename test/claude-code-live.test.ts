import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LiveStatus, SyncEvent } from "../src/core/api.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { sessionFileAt } from "../src/importers/claude-code/locate.ts";
import { ClaudeCodeLive } from "../src/sync/claude-code-live.ts";
import { createApp } from "../src/server/app.ts";
import { sessionEntries } from "./fixtures/claude-code-session.ts";

const lines = (entries: unknown[]) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
const extra = (n: number) =>
  JSON.stringify({ type: "user", uuid: `x${n}`, parentUuid: "a7", message: { role: "user", content: `Otra más ${n}` } }) + "\n";

describe("lectura en vivo de Claude Code", () => {
  let dir: string;
  let project: string;
  let db: Db;
  let live: ClaudeCodeLive;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mnemo-live-"));
    project = join(dir, "C--Proyectos-demo");
    mkdirSync(project);
    writeFileSync(join(project, "sesion-1.jsonl"), lines(sessionEntries));
    db = openDb(":memory:");
    live = new ClaudeCodeLive(db, { projectsDir: dir, quietMs: 50, maxWaitMs: 300, retryMs: 100 });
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

  it("se pone al día al prenderse y avisa qué chats importó", () => {
    const events: SyncEvent[] = [];
    live.onSync((e) => events.push(e));
    live.start();
    expect(live.status()).toMatchObject({ enabled: true, watching: true, error: null });
    expect(count("SELECT COUNT(*) AS n FROM conversations")).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]!.changed).toHaveLength(1);
  });

  it("importa una sesión que crece y una nueva", async () => {
    live.start();
    const id = (db.prepare("SELECT id FROM conversations").get() as { id: number }).id;
    const before = count("SELECT COUNT(*) AS n FROM messages");

    let sync = nextSync();
    appendFileSync(join(project, "sesion-1.jsonl"), extra(1));
    expect((await sync).changed).toEqual([id]);
    expect(count("SELECT COUNT(*) AS n FROM messages")).toBe(before + 1);

    sync = nextSync();
    writeFileSync(join(project, "sesion-2.jsonl"), lines(sessionEntries));
    const event = await sync;
    expect(event.changed).toHaveLength(1);
    expect(event.changed[0]).not.toBe(id);
    expect(count("SELECT COUNT(*) AS n FROM conversations")).toBe(2);
  });

  it("una sesión que se escribe sin parar se importa igual al llegar al tope", async () => {
    live.start();
    const sync = nextSync();
    const started = Date.now();
    // Una línea cada 20 ms: nunca hay 50 ms de silencio.
    let n = 0;
    const writer = setInterval(() => appendFileSync(join(project, "sesion-1.jsonl"), extra(++n)), 20);
    try {
      await sync;
    } finally {
      clearInterval(writer);
    }
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("ignora lo que no es una sesión", async () => {
    live.start();
    const events: SyncEvent[] = [];
    live.onSync((e) => events.push(e));
    mkdirSync(join(project, "sesion-1", "tool-results"), { recursive: true });
    writeFileSync(join(project, "sesion-1", "tool-results", "salida.txt"), "hola");
    writeFileSync(join(project, "notas.txt"), "hola");
    await new Promise((r) => setTimeout(r, 400));
    expect(events).toEqual([]);
  });

  it("apagada no importa nada", async () => {
    live.start();
    live.stop();
    expect(live.status()).toMatchObject({ enabled: false, watching: false });
    const events: SyncEvent[] = [];
    live.onSync((e) => events.push(e));
    appendFileSync(join(project, "sesion-1.jsonl"), extra(1));
    await new Promise((r) => setTimeout(r, 400));
    expect(events).toEqual([]);
  });

  it("sin la carpeta avisa el error y la toma cuando aparece", async () => {
    const missing = join(dir, "todavia-no");
    const later = new ClaudeCodeLive(db, { projectsDir: missing, quietMs: 50, retryMs: 100 });
    const statuses: LiveStatus[] = [];
    later.onStatus((s) => statuses.push(s));
    later.start();
    expect(later.status()).toMatchObject({ enabled: true, watching: false });
    expect(later.status().error).toContain("No está la carpeta");

    mkdirSync(join(missing, "proyecto"), { recursive: true });
    writeFileSync(join(missing, "proyecto", "s.jsonl"), lines(sessionEntries));
    await new Promise((r) => setTimeout(r, 400));
    later.stop();
    expect(statuses.some((s) => s.watching && s.error === null)).toBe(true);
    expect(count("SELECT COUNT(*) AS n FROM conversations")).toBe(1);
  });

  it("el ajuste prende y apaga la lectura", async () => {
    const app = createApp(db, { live });
    const put = (liveClaudeCode: boolean) =>
      app.request("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json", host: "127.0.0.1" },
        body: JSON.stringify({ liveClaudeCode }),
      });
    await put(true);
    expect(live.status().enabled).toBe(true);
    await put(false);
    expect(live.status().enabled).toBe(false);
    const res = await app.request("/api/live", { headers: { host: "127.0.0.1" } });
    expect(((await res.json()) as { status: LiveStatus }).status).toMatchObject({ enabled: false, projectsDir: dir });
  });

  it("/api/events manda el estado al conectarse y los chats importados", async () => {
    const app = createApp(db, { live });
    const controller = new AbortController();
    const res = await app.request("/api/events", { headers: { host: "127.0.0.1" }, signal: controller.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    const until = async (part: string) => {
      while (!text.includes(part)) text += (await reader.read()).value ?? "";
    };

    await until("event: status");
    live.start();
    await until("event: sync");
    expect(text).toMatch(/event: sync\ndata: \{"changed":\[\d+\]/);
    controller.abort();
    await reader.cancel();
  });
});

describe("sessionFileAt", () => {
  it("acepta solo <carpeta>/<id>.jsonl existentes", () => {
    const dir = mkdtempSync(join(tmpdir(), "mnemo-live-"));
    try {
      mkdirSync(join(dir, "p", "s1", "subagents"), { recursive: true });
      writeFileSync(join(dir, "p", "s1.jsonl"), "");
      writeFileSync(join(dir, "p", "s1", "subagents", "a.jsonl"), "");
      expect(sessionFileAt(dir, "p\\s1.jsonl")).toMatchObject({ sessionId: "s1" });
      expect(sessionFileAt(dir, "p/s1.jsonl")).toMatchObject({ sessionId: "s1" });
      expect(sessionFileAt(dir, "p/s1/subagents/a.jsonl")).toBeNull();
      expect(sessionFileAt(dir, "p/no-esta.jsonl")).toBeNull();
      expect(sessionFileAt(dir, "p")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
