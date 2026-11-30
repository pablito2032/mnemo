import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ExportWatchStatus, SyncEvent } from "../src/core/api.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { setExportAction } from "../src/db/settings.ts";
import { createApp } from "../src/server/app.ts";
import { expandEnv } from "../src/sync/downloads-dir.ts";
import { findManifests, hasZipEnd, localDay, locateParts } from "../src/sync/export-files.ts";
import { ExportWatch } from "../src/sync/export-watch.ts";
import { importClaudeApp } from "../src/importers/claude-app/index.ts";
import { oldChat, writeExport } from "./fixtures/claude-app-export.ts";

const PARTS = ["conversations-000.zip", "projects-000.zip", "frames-000.zip", "light_metadata-000.zip"];
const CREATED = "2026-10-02T00:00:00+00:00";

describe("exportación en Descargas", () => {
  let root: string;
  let downloads: string;
  let exportsDir: string;
  let staging: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mnemo-descargas-"));
    downloads = join(root, "Descargas");
    exportsDir = join(root, "exportaciones");
    staging = join(root, "armado");
    mkdirSync(downloads);
    writeExport(staging);
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** Simula que el navegador terminó de bajar estos archivos (con otro nombre, si se pide). */
  const download = (...names: (string | [string, string])[]) => {
    for (const n of names) {
      const [from, to] = Array.isArray(n) ? n : [n, n];
      copyFileSync(join(staging, from), join(downloads, to));
    }
  };

  const locate = () => {
    const names = readdirSync(downloads);
    const [manifest] = findManifests(downloads, names);
    return locateParts(downloads, names, manifest!);
  };

  describe("reconocer las partes", () => {
    it("lee el manifest y dice qué partes faltan", () => {
      download("manifest-prueba.json", "projects-000.zip");
      const located = locate();
      expect(located.manifest.createdAt).toBe(CREATED);
      expect(located.received.map((p) => p.filename)).toEqual(["projects-000.zip"]);
      expect(located.missing).toEqual(["conversations-000.zip", "frames-000.zip", "light_metadata-000.zip"]);
    });

    it("acepta la parte con (1) y descarta la vieja que quedó de otra exportación", () => {
      download("manifest-prueba.json", ...PARTS.slice(1), ["conversations-000.zip", "conversations-000 (1).zip"]);
      writeFileSync(join(downloads, "conversations-000.zip"), "vieja");
      const old = new Date("2026-09-01T00:00:00Z");
      utimesSync(join(downloads, "conversations-000.zip"), old, old);
      const located = locate();
      expect(located.missing).toEqual([]);
      expect(located.received.find((p) => p.filename === "conversations-000.zip")!.path).toBe(join(downloads, "conversations-000 (1).zip"));
    });

    it("no cuenta lo que está a medio bajar", () => {
      download("manifest-prueba.json", "projects-000.zip", "frames-000.zip");
      // Edge y Chrome: el nombre final recién al terminar.
      copyFileSync(join(staging, "conversations-000.zip"), join(downloads, "conversations-000.zip.crdownload"));
      // Firefox: el nombre final vacío y un .part al lado.
      writeFileSync(join(downloads, "light_metadata-000.zip"), "");
      writeFileSync(join(downloads, "light_metadata-000.zip.part"), "PK");
      expect(locate().missing).toEqual(["conversations-000.zip", "light_metadata-000.zip"]);
    });

    it("reconoce un ZIP cortado", () => {
      const zip = join(staging, "conversations-000.zip");
      expect(hasZipEnd(zip)).toBe(true);
      const cut = join(root, "cortado.zip");
      writeFileSync(cut, Buffer.from("PK\x03\x04" + "x".repeat(100)));
      expect(hasZipEnd(cut)).toBe(false);
    });

    it("expande las variables del registro", () => {
      process.env["MNEMO_PRUEBA"] = "D:\\Usuarios\\ana";
      try {
        expect(expandEnv("%MNEMO_PRUEBA%\\Descargas")).toBe("D:\\Usuarios\\ana\\Descargas");
        expect(expandEnv("%NO_EXISTE_ESTA%\\x")).toBe("%NO_EXISTE_ESTA%\\x");
      } finally {
        delete process.env["MNEMO_PRUEBA"];
      }
    });
  });

  describe("vigilante", () => {
    let db: Db;
    let watch: ExportWatch;

    beforeEach(() => {
      db = openDb(":memory:");
      watch = new ExportWatch(db, { downloadsDir: downloads, exportsDir, quietMs: 50, pollMs: 60_000, retryMs: 100 });
    });

    afterEach(() => {
      watch.stop();
      db.close();
    });

    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;

    const nextSync = () =>
      new Promise<SyncEvent>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("No llegó el aviso")), 5000);
        const off = watch.onSync((e) => {
          clearTimeout(timeout);
          off();
          resolve(e);
        });
      });

    const waitStatus = (test: (s: ExportWatchStatus) => boolean) =>
      new Promise<ExportWatchStatus>((resolve, reject) => {
        if (test(watch.status())) return resolve(watch.status());
        const timeout = setTimeout(() => reject(new Error("No llegó el estado")), 5000);
        const off = watch.onStatus((s) => {
          if (!test(s)) return;
          clearTimeout(timeout);
          off();
          resolve(s);
        });
      });

    it("espera a que lleguen todas las partes, mueve la exportación y la importa", async () => {
      download("manifest-prueba.json", "light_metadata-000.zip", "projects-000.zip");
      watch.start();
      expect(watch.status().pending).toMatchObject({ missing: ["conversations-000.zip", "frames-000.zip"] });
      expect(count("SELECT COUNT(*) AS n FROM conversations")).toBe(0);

      const sync = nextSync();
      download("frames-000.zip", "conversations-000.zip");
      expect((await sync).changed).toHaveLength(2);

      const target = join(exportsDir, localDay(Date.parse(CREATED)));
      expect(readdirSync(target).sort()).toEqual(["manifest-prueba.json", ...PARTS].sort());
      expect(readdirSync(downloads)).toEqual([]);
      expect(watch.status()).toMatchObject({
        pending: null,
        last: { dir: target, action: "move", inserted: 2, updated: 0, missingParts: [], leftover: [], error: null },
      });
      expect(count("SELECT COUNT(*) AS n FROM app_exports")).toBe(1);
    });

    it("al copiar deja los originales y no vuelve a importar la misma exportación", async () => {
      setExportAction(db, "copy");
      download("manifest-prueba.json", ...PARTS);
      const sync = nextSync();
      watch.start();
      await sync;
      expect(readdirSync(downloads)).toHaveLength(5);
      expect(watch.status().last).toMatchObject({ action: "copy", inserted: 2 });

      // Otro aviso de la carpeta: la exportación ya está importada.
      writeFileSync(join(downloads, "otra-cosa.txt"), "hola");
      await new Promise((r) => setTimeout(r, 200));
      expect(readdirSync(exportsDir)).toHaveLength(1);
      expect(watch.status().pending).toBeNull();
    });

    it("una segunda exportación del mismo día va a otra carpeta", async () => {
      const day = localDay(Date.parse(CREATED));
      mkdirSync(join(exportsDir, day), { recursive: true });
      download("manifest-prueba.json", ...PARTS);
      const sync = nextSync();
      watch.start();
      await sync;
      expect(watch.status().last?.dir).toBe(join(exportsDir, `${day}-2`));
    });

    it("importa con lo que hay si se pide, sin marcar faltantes si faltan chats", () => {
      download("manifest-prueba.json", "projects-000.zip");
      watch.start();
      const result = watch.importNow();
      expect(result).toMatchObject({ inserted: 0, missingParts: ["conversations-000.zip", "frames-000.zip", "light_metadata-000.zip"] });
      expect(count("SELECT COUNT(*) AS n FROM projects")).toBe(1);
      expect(watch.status().pending).toBeNull();
      expect(watch.importNow()).toBeNull();
    });

    it("toma solo la exportación más nueva", async () => {
      download("manifest-prueba.json", ...PARTS);
      const newer = join(root, "nueva");
      writeExport(newer, { createdAt: "2026-10-09T00:00:00+00:00", conversations: [oldChat] });
      copyFileSync(join(newer, "manifest-prueba.json"), join(downloads, "manifest-nueva.json"));
      watch.start();
      await waitStatus((s) => s.pending !== null);
      expect(watch.status().pending).toMatchObject({ manifest: "manifest-nueva.json", exportedAt: "2026-10-09T00:00:00+00:00" });
    });

    it("avisa si no está la carpeta de Descargas", () => {
      rmSync(downloads, { recursive: true });
      watch.start();
      expect(watch.status()).toMatchObject({ enabled: true, watching: false });
      expect(watch.status().error).toMatch(/No está la carpeta de Descargas/);
    });

    it("el ajuste la prende, la apaga y elige mover o copiar", async () => {
      const app = createApp(db, { exports: watch });
      const put = (body: unknown) =>
        app.request("/api/settings", { method: "PUT", headers: { "content-type": "application/json", host: "127.0.0.1" }, body: JSON.stringify(body) });

      let res = await put({ exportAction: "copy", exportWatch: true });
      expect(await res.json()).toMatchObject({ exportAction: "copy", exportWatch: true });
      expect(watch.status()).toMatchObject({ enabled: true, action: "copy" });

      res = await put({ exportWatch: false });
      expect(watch.status().enabled).toBe(false);
      expect((await put({ exportAction: "borrar" })).status).toBe(400);

      res = await app.request("/api/exports/import-now", { method: "POST", headers: { host: "127.0.0.1" } });
      expect(res.status).toBe(404);
    });

    it("dice el período deducido y deja corregirlo (decisión 0060)", async () => {
      const app = createApp(db, { exports: watch });
      const post = (period: unknown) =>
        app.request("/api/exports/period", {
          method: "POST",
          headers: { "content-type": "application/json", host: "127.0.0.1" },
          body: JSON.stringify({ period }),
        });
      expect((await post("all")).status).toBe(404);

      // Ya estaba un chat de 2022 que esta exportación (desde 2023) no podía traer.
      importClaudeApp(db, { exportDir: preloadOld(root) });
      download("manifest-prueba.json", ...PARTS);
      const sync = nextSync();
      watch.start();
      await sync;
      expect(watch.status().last).toMatchObject({
        missing: 0,
        outside: 1,
        periodStart: "2023-11-02T10:00:00.000Z",
        periodManual: false,
      });

      expect((await post("30 días")).status).toBe(400);
      const old = db.prepare(`SELECT id FROM conversations WHERE external_id = 'chat-2022'`).get() as { id: number };
      const marked = nextSync();
      const res = await post("all");
      expect(await res.json()).toMatchObject({ missing: 1, outside: 0, periodStart: null, periodManual: true });
      // La interfaz se entera de qué chat cambió de marca, sin recargar.
      expect((await marked).changed).toEqual([old.id]);
      expect(watch.status().last).toMatchObject({ missing: 1, periodManual: true, inserted: 2 });
      expect(count("SELECT COUNT(*) AS n FROM conversations WHERE missing_from_latest_export = 1")).toBe(1);
    });
  });
});

/** Una exportación vieja con un solo chat de 2022, que las de prueba no traen. */
function preloadOld(root: string): string {
  const dir = join(root, "vieja");
  writeExport(dir, { createdAt: "2022-12-01T00:00:00+00:00", conversations: [{ ...oldChat, uuid: "chat-2022", created_at: "2022-06-01T00:00:00Z" }] });
  return dir;
}

it("los archivos de la exportación de prueba existen", () => {
  // Control del armado: si cambia writeExport, estas pruebas dejan de tener sentido.
  const dir = mkdtempSync(join(tmpdir(), "mnemo-control-"));
  try {
    writeExport(dir);
    for (const name of [...PARTS, "manifest-prueba.json"]) expect(existsSync(join(dir, name))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
