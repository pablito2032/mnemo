import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { maxSessionUpdated, readConversations } from "../src/importers/opencode/parse.ts";
import { createOpencodeDb, iso, T0, type OpencodeFixture } from "./fixtures/opencode-db.ts";

describe("readConversations (opencode)", () => {
  let dir: string;
  let fixture: OpencodeFixture;
  let source: Database.Database;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mnemo-opencode-"));
    fixture = createOpencodeDb(join(dir, "opencode.db"));
    source = new Database(fixture.dbPath, { readonly: true, fileMustExist: true });
  });

  afterEach(() => {
    source.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("lee los datos de cada sesión", () => {
    const [main, child, empty] = readConversations(source);
    expect(main).toMatchObject({
      source: "opencode",
      externalId: fixture.ids.main,
      title: "Demo OpenCode",
      projectPath: "C:/Proyectos/demo",
      createdAt: iso(T0),
      updatedAt: iso(T0 + 60_000),
    });
    expect(main?.metadata).toMatchObject({
      models: ["deepseek-v4"],
      providers: ["opencode"],
      opencodeVersion: "1.19.6",
      slug: "demo",
      agent: "build",
      cost: 0.12,
    });
    expect(child?.metadata).toMatchObject({ parentId: fixture.ids.main });
    expect(empty?.messages).toHaveLength(0);
  });

  it("traduce cada parte a su tipo de mensaje", () => {
    const [main] = readConversations(source);
    expect(main?.messages.map((m) => [m.externalId, m.kind])).toEqual([
      ["part_u1", "text"],
      ["part_syn", "meta"],
      ["part_file", "image"],
      ["part_r", "thinking"],
      ["part_tool:use", "tool_use"],
      ["part_tool:result", "tool_result"],
      ["part_tool_err:use", "tool_use"],
      ["part_tool_err:result", "tool_result"],
      ["part_text", "text"],
    ]);
  });

  it("asocia cada herramienta con su resultado y su error", () => {
    const [main] = readConversations(source);
    const byId = new Map(main?.messages.map((m) => [m.externalId, m]));
    expect(byId.get("part_tool:use")).toMatchObject({ toolName: "bash", text: '{"command":"ls"}' });
    expect(byId.get("part_tool:result")).toMatchObject({ toolName: "bash", text: "a.txt\nb.txt" });
    expect(byId.get("part_tool_err:result")).toMatchObject({ toolName: "read", text: "[error] File not found" });
  });

  it("lee el esquema nuevo (session_v2) y convive con el viejo", () => {
    const v2db = new Database(join(dir, "v2.db"));
    v2db.exec(`
      CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT NOT NULL);
      CREATE TABLE session (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, slug TEXT, directory TEXT, path TEXT, version TEXT, model TEXT, agent TEXT, cost REAL, time_created INTEGER, time_updated INTEGER, time_archived INTEGER);
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, slug TEXT, directory TEXT, path TEXT, version TEXT, model TEXT, agent TEXT, cost REAL, time_created INTEGER, time_updated INTEGER, time_archived INTEGER);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL, type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (message_id, ordinal));
    `);
    v2db.prepare(`INSERT INTO session VALUES ('ses_vieja', 'p1', NULL, 'Vieja', NULL, 'C:/demo', '', '1.19.6', NULL, 'build', 0, ?, ?, NULL)`).run(T0, T0 + 1000);
    v2db
      .prepare(`INSERT INTO session_v2 VALUES ('ses_nueva', 'p1', NULL, 'Nueva', 'nueva', 'C:/demo', '', '2.5.1', ?, 'build', 0, ?, ?, NULL)`)
      .run(JSON.stringify({ id: "modelo-v2", providerID: "opencode" }), T0 + 2000, T0 + 9000);
    const msg = v2db.prepare(`INSERT INTO session_message VALUES (?, 'ses_nueva', ?, ?, ?, ?, ?)`);
    msg.run("m1", "user", 1, T0 + 2000, T0 + 2000, JSON.stringify({ time: { created: T0 + 2000 }, text: "Hola v2" }));
    msg.run("m2", "assistant", 2, T0 + 3000, T0 + 3000, JSON.stringify({ time: { created: T0 + 3000 }, model: { id: "modelo-v2", providerID: "opencode" } }));
    msg.run("m3", "agent-switched", 3, T0 + 4000, T0 + 4000, JSON.stringify({ time: { created: T0 + 4000 }, agent: "plan" }));
    msg.run("m4", "compaction", 4, T0 + 5000, T0 + 5000, JSON.stringify({ status: "completed", summary: "Resumen previo" }));
    const part = v2db.prepare(`INSERT INTO session_part VALUES ('m2', 'ses_nueva', ?, ?, ?, ?, ?, ?)`);
    part.run(0, "reasoning", null, T0 + 3000, T0 + 3000, JSON.stringify({ type: "reasoning", text: "Pienso" }));
    part.run(1, "tool", "call_1", T0 + 3001, T0 + 3001, JSON.stringify({ type: "tool", id: "call_1", name: "read", state: { status: "completed", input: { path: "x.md" }, content: [{ type: "text", text: "contenido" }] } }));

    const convs = readConversations(v2db);
    // La ultima actualizacion sale del esquema que tenga el dato mas nuevo.
    expect(maxSessionUpdated(v2db)).toBe(T0 + 9000);
    const nueva = convs.find((c) => c.externalId === "ses_nueva");
    expect(nueva).toMatchObject({ title: "Nueva", updatedAt: iso(T0 + 9000), metadata: { model: "modelo-v2", models: ["modelo-v2"] } });
    expect(nueva?.messages.map((m) => [m.role, m.kind, m.text])).toEqual([
      ["user", "text", "Hola v2"],
      ["assistant", "thinking", "Pienso"],
      ["assistant", "tool_use", '{"path":"x.md"}'],
      ["assistant", "tool_result", "contenido"],
      ["assistant", "compact_summary", "Resumen previo"],
    ]);
    const vieja = convs.find((c) => c.externalId === "ses_vieja");
    expect(vieja?.messages).toEqual([]);
    v2db.close();
  });

  it("marca las sesiones hijas como sidechain", () => {
    const [main, child] = readConversations(source);
    expect(main?.messages.every((m) => !m.isSidechain)).toBe(true);
    expect(child?.messages).toHaveLength(2);
    expect(child?.messages.every((m) => m.isSidechain)).toBe(true);
  });
});
