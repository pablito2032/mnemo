import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../src/db/connection.ts";
import { importClaudeApp } from "../src/importers/claude-app/index.ts";
import { parsePeriod } from "../src/importers/claude-app/period.ts";
import { branchedChat, oldChat, writeExport } from "./fixtures/claude-app-export.ts";

describe("importClaudeApp", () => {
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

  const missingFlags = () =>
    Object.fromEntries(
      (db.prepare(`SELECT external_id AS id, missing_from_latest_export AS missing FROM conversations ORDER BY id`).all() as {
        id: string;
        missing: number;
      }[]).map((r) => [r.id, r.missing]),
    );

  it("importa chats y proyectos de los ZIP, sin leer frames ni light_metadata", () => {
    writeExport(join(root, "2026-10-02"));
    const report = importClaudeApp(db, { exportDir: join(root, "2026-10-02") });
    expect(report).toMatchObject({ found: 3, inserted: 2, empty: 1, projects: 1, missing: 0, failed: [], missingParts: [] });
    expect(report.exportedAt).toBe("2026-10-02T00:00:00+00:00");

    const project = db.prepare(`SELECT name, prompt_template AS prompt FROM projects`).get();
    expect(project).toEqual({ name: "Cocina", prompt: "Respondé siempre con cantidades en gramos." });
    expect(db.prepare(`SELECT filename FROM project_docs`).all()).toEqual([{ filename: "harinas.md" }]);
  });

  it("toma la exportación más reciente de la carpeta por defecto y no la relee si no cambió", () => {
    writeExport(join(root, "exportaciones", "2026-09-01"), { createdAt: "2026-09-01T00:00:00+00:00", conversations: [oldChat] });
    writeExport(join(root, "exportaciones", "2026-10-02"));
    process.env["MNEMO_DATA_DIR"] = root;
    try {
      expect(importClaudeApp(db)).toMatchObject({ inserted: 2 });
      expect(importClaudeApp(db)).toMatchObject({ skipped: true });
      expect(importClaudeApp(db, { force: true })).toMatchObject({ unchanged: 2, inserted: 0 });
    } finally {
      delete process.env["MNEMO_DATA_DIR"];
    }
  });

  it("marca los chats que faltan en la exportación nueva sin borrarlos, y los desmarca si vuelven", () => {
    writeExport(join(root, "2026-10-02"));
    importClaudeApp(db, { exportDir: join(root, "2026-10-02") });

    // Trae el chat más viejo, así que abarca todo: el que no vino se borró.
    writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [oldChat] });
    expect(importClaudeApp(db, { exportDir: join(root, "2026-10-09") })).toMatchObject({ unchanged: 1, missing: 1, outside: 0 });
    expect(missingFlags()).toEqual({ "chat-ramas": 1, "chat-viejo": 0 });

    writeExport(join(root, "2026-10-16"), { createdAt: "2026-10-16T00:00:00+00:00" });
    expect(importClaudeApp(db, { exportDir: join(root, "2026-10-16") })).toMatchObject({ missing: 0 });
    expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 0 });
  });

  describe("período de la exportación (decisión 0060)", () => {
    const periodOf = (dir: string) =>
      db.prepare(`SELECT period_start AS start, period_manual AS manual FROM app_exports WHERE path = ?`).get(join(root, dir));

    beforeEach(() => {
      writeExport(join(root, "2026-10-02"));
      importClaudeApp(db, { exportDir: join(root, "2026-10-02") });
    });

    it("una exportación parcial no marca los chats creados antes de su período", () => {
      // Como la de "últimos 30 días": solo trae el chat de 2026.
      writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [branchedChat] });
      const report = importClaudeApp(db, { exportDir: join(root, "2026-10-09") });
      expect(report).toMatchObject({ missing: 0, outside: 1, period: { start: "2026-10-01T12:00:01.000Z", manual: false } });
      expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 0 });
      expect(periodOf("2026-10-09")).toEqual({ start: "2026-10-01T12:00:01.000Z", manual: 0 });
    });

    it("una parcial deja como estaba la marca de los chats anteriores", () => {
      writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [branchedChat] });
      importClaudeApp(db, { exportDir: join(root, "2026-10-09"), period: "all" });
      expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 1 });

      writeExport(join(root, "2026-10-16"), { createdAt: "2026-10-16T00:00:00+00:00", conversations: [branchedChat] });
      expect(importClaudeApp(db, { exportDir: join(root, "2026-10-16") })).toMatchObject({ missing: 1, outside: 1 });
      expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 1 });
    });

    it("dentro del período sí marca el que falta", () => {
      const later = { ...oldChat, uuid: "chat-nuevo", created_at: "2026-10-05T09:00:00.000000Z" };
      writeExport(join(root, "2026-10-06"), { createdAt: "2026-10-06T00:00:00+00:00", conversations: [branchedChat, later] });
      importClaudeApp(db, { exportDir: join(root, "2026-10-06") });

      // Se borró el del 5 de octubre; la del 9 sigue siendo parcial (desde el 1).
      writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [branchedChat] });
      expect(importClaudeApp(db, { exportDir: join(root, "2026-10-09") })).toMatchObject({ missing: 1, outside: 1 });
      expect(missingFlags()).toEqual({ "chat-nuevo": 1, "chat-ramas": 0, "chat-viejo": 0 });
    });

    it("con una fecha indicada marca desde ese día y la recuerda al reimportar", () => {
      const later = { ...oldChat, uuid: "chat-nuevo", created_at: "2026-10-05T09:00:00.000000Z" };
      writeExport(join(root, "2026-10-06"), { createdAt: "2026-10-06T00:00:00+00:00", conversations: [branchedChat, later] });
      importClaudeApp(db, { exportDir: join(root, "2026-10-06") });

      // Solo trae el del 5, pero la persona dice que es desde el 1: el de ramas (del 1) se borró.
      writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [later] });
      const report = importClaudeApp(db, { exportDir: join(root, "2026-10-09"), period: { since: "2026-10-01" } });
      expect(report).toMatchObject({ missing: 1, outside: 1, period: { manual: true } });
      expect(missingFlags()).toEqual({ "chat-nuevo": 0, "chat-ramas": 1, "chat-viejo": 0 });
      expect(periodOf("2026-10-09")).toMatchObject({ manual: 1 });

      // Al reimportar sin indicar nada, se respeta la fecha elegida.
      const again = importClaudeApp(db, { exportDir: join(root, "2026-10-09"), force: true });
      expect(again.period).toEqual(report.period);
      expect(missingFlags()).toMatchObject({ "chat-ramas": 1 });

      // Y "auto" vuelve a deducirlo: desde el 5, el de ramas queda como estaba.
      expect(importClaudeApp(db, { exportDir: join(root, "2026-10-09"), period: "auto" })).toMatchObject({
        period: { start: "2026-10-05T09:00:00.000Z", manual: false },
        outside: 2,
      });
    });

    it("indicar el período relee aunque la exportación no haya cambiado", () => {
      writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [branchedChat] });
      importClaudeApp(db, { exportDir: join(root, "2026-10-09") });
      expect(importClaudeApp(db, { exportDir: join(root, "2026-10-09") })).toMatchObject({ skipped: true });
      expect(importClaudeApp(db, { exportDir: join(root, "2026-10-09"), period: "all" })).toMatchObject({
        skipped: false,
        missing: 1,
        period: { start: null, manual: true },
      });
      expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 1 });
    });

    it("una exportación sin chats no marca nada", () => {
      writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [] });
      expect(importClaudeApp(db, { exportDir: join(root, "2026-10-09") })).toMatchObject({ found: 0, missing: 0, outside: 2 });
      expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 0 });
    });

    it("parsePeriod acepta auto, all y AAAA-MM-DD", () => {
      expect(parsePeriod("auto")).toBe("auto");
      expect(parsePeriod("all")).toBe("all");
      expect(parsePeriod("2026-10-01")).toEqual({ since: "2026-10-01" });
      expect(() => parsePeriod("30d")).toThrow(/Período inválido/);
      expect(() => parsePeriod("2026-13-45")).toThrow(/Período inválido/);
    });
  });

  it("una exportación más vieja suma chats nuevos pero no pisa ni marca", () => {
    writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", conversations: [branchedChat] });
    importClaudeApp(db, { exportDir: join(root, "2026-10-09") });

    const oldVersion = { ...branchedChat, name: "Título viejo" };
    writeExport(join(root, "2026-09-01"), { createdAt: "2026-09-01T00:00:00+00:00", conversations: [oldVersion, oldChat] });
    expect(importClaudeApp(db, { exportDir: join(root, "2026-09-01") })).toMatchObject({ older: true, inserted: 1, unchanged: 1 });

    expect(db.prepare(`SELECT title FROM conversations WHERE external_id = 'chat-ramas'`).get()).toEqual({ title: "Receta de pan casero" });
    expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 0 });
  });

  it("si falta una parte de los chats, avisa y no marca faltantes", () => {
    writeExport(join(root, "2026-10-02"));
    importClaudeApp(db, { exportDir: join(root, "2026-10-02") });

    writeExport(join(root, "2026-10-09"), { createdAt: "2026-10-09T00:00:00+00:00", omit: ["conversations-000.zip"] });
    const report = importClaudeApp(db, { exportDir: join(root, "2026-10-09") });
    expect(report).toMatchObject({ found: 0, missing: 0, missingParts: ["conversations-000.zip"] });
    expect(missingFlags()).toEqual({ "chat-ramas": 0, "chat-viejo": 0 });
  });

  it("acepta el formato viejo con conversations.json suelto", () => {
    writeFileSync(join(root, "conversations.json"), JSON.stringify([oldChat]));
    expect(importClaudeApp(db, { exportDir: root })).toMatchObject({ found: 1, inserted: 1, projects: 0 });
  });

  it("si no hay exportaciones, no falla", () => {
    process.env["MNEMO_DATA_DIR"] = root;
    try {
      expect(importClaudeApp(db)).toMatchObject({ dir: null, found: 0 });
    } finally {
      delete process.env["MNEMO_DATA_DIR"];
    }
  });
});
