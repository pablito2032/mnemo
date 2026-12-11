import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readConversations } from "../src/importers/opencode/parse.ts";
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

  it("marca las sesiones hijas como sidechain", () => {
    const [main, child] = readConversations(source);
    expect(main?.messages.every((m) => !m.isSidechain)).toBe(true);
    expect(child?.messages).toHaveLength(2);
    expect(child?.messages.every((m) => m.isSidechain)).toBe(true);
  });
});
