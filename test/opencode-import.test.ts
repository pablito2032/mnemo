import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../src/db/connection.ts";
import { listConversations, listProjectFolders } from "../src/db/queries.ts";
import { backupOpencodeDb, importOpencode, importOpencodeResilient } from "../src/importers/opencode/index.ts";
import { createOpencodeDb, iso, T0, type OpencodeFixture } from "./fixtures/opencode-db.ts";

describe("importOpencode", () => {
  let dir: string;
  let fixture: OpencodeFixture;
  let db: Db;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mnemo-opencode-"));
    fixture = createOpencodeDb(join(dir, "opencode.db"));
    db = openDb(":memory:");
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("importa una vez, cuenta la vacía y no duplica", () => {
    expect(importOpencode(db, { dbPath: fixture.dbPath })).toMatchObject({ found: 3, inserted: 2, empty: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM conversations").get()).toEqual({ n: 2 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM messages").get()).toEqual({ n: 11 });

    expect(importOpencode(db, { dbPath: fixture.dbPath })).toMatchObject({ inserted: 0, skipped: 2, empty: 1 });
    expect(importOpencode(db, { dbPath: fixture.dbPath, force: true })).toMatchObject({ unchanged: 2, empty: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM conversations").get()).toEqual({ n: 2 });
  });

  it("actualiza la conversación si la sesión cambió", () => {
    importOpencode(db, { dbPath: fixture.dbPath });

    const source = new Database(fixture.dbPath);
    source
      .prepare(`INSERT INTO part (id, message_id, session_id, time_created, data) VALUES (?, ?, ?, ?, ?)`)
      .run(
        "part_nuevo",
        "msg_a1",
        fixture.ids.main,
        T0 + 30,
        JSON.stringify({ type: "text", id: "part_nuevo", text: "Una más." }),
      );
    source.prepare(`UPDATE session SET time_updated = ? WHERE id = ?`).run(T0 + 120_000, fixture.ids.main);
    source.close();

    expect(importOpencode(db, { dbPath: fixture.dbPath })).toMatchObject({ updated: 1, skipped: 1, empty: 1 });
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM messages").get() as { n: number };
    expect(n).toBe(12);
    const { updatedAt } = db
      .prepare(`SELECT updated_at AS updatedAt FROM conversations WHERE source = 'opencode' AND external_id = ?`)
      .get(fixture.ids.main) as { updatedAt: string };
    expect(updatedAt).toBe(iso(T0 + 120_000));
  });

  it("si no está la base, no encuentra nada y no falla", () => {
    expect(importOpencode(db, { dbPath: join(dir, "no-existe.db") })).toMatchObject({
      found: 0,
      failed: [],
    });
  });

  it("saltea las sesiones archivadas, salvo que se pidan", () => {
    const source = new Database(fixture.dbPath);
    source.prepare(`UPDATE session SET time_archived = ? WHERE id = ?`).run(T0 + 90_000, fixture.ids.main);
    source.close();

    expect(importOpencode(db, { dbPath: fixture.dbPath })).toMatchObject({ found: 3, archived: 1, inserted: 1, empty: 1 });
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM conversations WHERE external_id = ?`).get(fixture.ids.main) as { n: number };
    expect(n).toBe(0);

    expect(importOpencode(db, { dbPath: fixture.dbPath, includeArchived: true })).toMatchObject({ archived: 0, inserted: 1 });
    expect(db.prepare(`SELECT COUNT(*) AS n FROM conversations`).get()).toEqual({ n: 2 });
  });

  it("el backup lee una copia sin tocar la base", async () => {
    const copy = join(dir, "copia.db");
    await backupOpencodeDb(fixture.dbPath, copy);
    const copied = new Database(copy, { readonly: true });
    try {
      expect(copied.prepare(`SELECT COUNT(*) AS n FROM session`).get()).toEqual({ n: 3 });
    } finally {
      copied.close();
    }
  });

  it("la versión resiliente importa igual cuando no hay bloqueos", async () => {
    expect(await importOpencodeResilient(db, { dbPath: fixture.dbPath })).toMatchObject({
      found: 3,
      inserted: 2,
      empty: 1,
      failed: [],
    });
  });

  it("los subagentes se filtran aparte y no cuentan como proyecto suelto", () => {
    importOpencode(db, { dbPath: fixture.dbPath });
    const page = (sidechain?: boolean) =>
      listConversations(db, { limit: 50, offset: 0, ...(sidechain === undefined ? {} : { sidechain }) });
    expect(page().total).toBe(2);
    expect(page(false).total).toBe(1);
    expect(page(true).items).toMatchObject([{ externalId: fixture.ids.child }]);
    expect(listProjectFolders(db)).toMatchObject([{ path: "C:/Proyectos/demo", conversations: 1 }]);
  });
});
