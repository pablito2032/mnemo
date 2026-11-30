import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../src/db/connection.ts";
import { importClaudeCode } from "../src/importers/claude-code/index.ts";
import { sessionEntries } from "./fixtures/claude-code-session.ts";

describe("importClaudeCode", () => {
  let dir: string;
  let file: string;
  let db: Db;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mnemo-test-"));
    mkdirSync(join(dir, "C--Proyectos-demo"));
    file = join(dir, "C--Proyectos-demo", "sesion-1.jsonl");
    writeFileSync(file, sessionEntries.map((e) => JSON.stringify(e)).join("\n") + "\n");
    writeFileSync(join(dir, "C--Proyectos-demo", "vacia.jsonl"), '{"type":"mode","mode":"default"}\n');
    db = openDb(":memory:");
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("importa una vez y no duplica", () => {
    expect(importClaudeCode(db, { projectsDir: dir })).toMatchObject({ found: 2, inserted: 1, empty: 1 });
    expect(importClaudeCode(db, { projectsDir: dir })).toMatchObject({ inserted: 0, skipped: 1 });
    expect(importClaudeCode(db, { projectsDir: dir, force: true })).toMatchObject({ unchanged: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM conversations").get()).toEqual({ n: 1 });
  });

  it("actualiza la conversación si el archivo creció", () => {
    importClaudeCode(db, { projectsDir: dir });
    appendFileSync(
      file,
      JSON.stringify({ type: "user", uuid: "u9", parentUuid: "a7", message: { role: "user", content: "Una más" } }) + "\n",
    );
    utimesSync(file, new Date(), new Date(Date.now() + 5000));

    expect(importClaudeCode(db, { projectsDir: dir })).toMatchObject({ updated: 1 });
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM messages").get() as { n: number };
    expect(n).toBe(21);
  });

  it("busca en el texto sin importar los acentos", () => {
    importClaudeCode(db, { projectsDir: dir });
    const rows = db
      .prepare(
        `SELECT m.external_id AS id FROM messages_fts f JOIN messages m ON m.id = f.rowid
         WHERE messages_fts MATCH ? ORDER BY m.seq`,
      )
      .all("configuracion") as { id: string }[];
    expect(rows.map((r) => r.id)).toEqual(["u1:0"]);
  });

  it("si falta la carpeta, no encuentra nada y no falla", () => {
    expect(importClaudeCode(db, { projectsDir: join(dir, "no-existe") })).toMatchObject({ found: 0, failed: [] });
  });
});
