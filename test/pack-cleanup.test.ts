// Limpieza de paquetes y avance en el panel (decisión 0056).

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PackSummary, SummaryJob } from "../src/core/api.ts";
import type { Conversation } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { upsertConversation } from "../src/db/repository.ts";
import { isPackFile } from "../src/packs/cleanup.ts";
import { createApp } from "../src/server/app.ts";
import { cancelQuestion, isStale, resultMessage } from "../web/src/cleanup.ts";
import { jobItemState } from "../web/src/summaries.ts";

const chat = (externalId: string): Conversation => ({
  source: "claude-code",
  externalId,
  title: `Chat ${externalId}`,
  projectPath: "C:\\proyectos\\demo",
  createdAt: "2026-10-20T12:00:00.000Z",
  updatedAt: "2026-10-21T12:00:00.000Z",
  messages: [
    { externalId: `${externalId}1`, role: "user", kind: "text", text: "Hola", toolName: null, createdAt: null, inMainThread: true, isSidechain: false },
    { externalId: `${externalId}2`, role: "assistant", kind: "text", text: "Dale", toolName: null, createdAt: null, inMainThread: true, isSidechain: false },
  ],
  metadata: {},
});

describe("limpieza de paquetes", () => {
  let db: Db;
  let dir: string;
  let outside: string;
  let app: ReturnType<typeof createApp>;
  let chatId: number;

  const request = async (path: string, method = "GET", body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { host: "localhost:4170", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const create = async (name: string, conversationIds: number[] = [chatId]) =>
    (await request("/api/packs", "POST", { name, conversationIds })).body.pack.id as number;
  /** Lo abre "como archivo" y devuelve la ruta del .md. */
  const saveFile = async (id: number) => (await request(`/api/packs/${id}/launch`, "POST", { channel: "file" })).body.launch.filePath as string;
  const listWithFiles = async () => (await request("/api/packs?files=1")).body.items as PackSummary[];

  beforeEach(() => {
    db = openDb(":memory:");
    dir = mkdtempSync(join(tmpdir(), "mnemo-limpieza-"));
    outside = mkdtempSync(join(tmpdir(), "mnemo-afuera-"));
    app = createApp(db, { packsDir: () => dir, reveal: () => {}, copyFile: () => {}, openTerminal: () => {} });
    upsertConversation(db, chat("a"), null);
    chatId = (db.prepare(`SELECT id FROM conversations`).get() as { id: number }).id;
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("la lista trae el último uso y, si se pide, cuántos .md siguen en la carpeta", async () => {
    const id = await create("Uno");
    let [pack] = (await request("/api/packs")).body.items as PackSummary[];
    expect(pack!.lastUsedAt).toBeNull();
    expect(pack!.files).toBeUndefined();

    const path = await saveFile(id);
    [pack] = await listWithFiles();
    expect(pack!.lastUsedAt).not.toBeNull();
    expect(pack!.files).toBe(1);

    // Un .md que alguien borró a mano ya no cuenta.
    rmSync(path);
    expect((await listWithFiles())[0]!.files).toBe(0);
  });

  it("borra varios paquetes con sus .md, sin tocar los chats ni lo de afuera de la carpeta", async () => {
    const one = await create("Uno");
    const two = await create("Dos");
    const keep = await create("Queda");
    const fileOne = await saveFile(one);
    const fileKeep = await saveFile(keep);
    // Un registro que apunta fuera de la carpeta de los paquetes nunca se borra.
    const foreign = join(outside, "Mnemo - Dos - 2026-10-01 1200.md");
    writeFileSync(foreign, "x");
    db.prepare(
      `INSERT INTO launches (pack_id, pack_name, channel, target, conversations, chars, tokens, file_path, created_at)
       VALUES (?, 'Dos', 'file', 'claude', 1, 1, 1, ?, '2026-10-01T12:00:00.000Z')`,
    ).run(two, foreign);

    const res = await request("/api/packs/delete", "POST", { ids: [one, two, 999], deleteFiles: true });
    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(2);
    expect(res.body.deletedFiles).toBe(1);
    expect(res.body.failedFiles).toEqual([]);
    expect(res.body.items.map((p: PackSummary) => p.id)).toEqual([keep]);
    expect(existsSync(fileOne)).toBe(false);
    expect(existsSync(foreign)).toBe(true);
    expect(existsSync(fileKeep)).toBe(true);
    expect((db.prepare(`SELECT COUNT(*) AS n FROM conversations`).get() as { n: number }).n).toBe(1);
    // El registro de usos queda, sin el paquete.
    expect((db.prepare(`SELECT COUNT(*) AS n FROM launches WHERE pack_id IS NULL`).get() as { n: number }).n).toBe(2);
  });

  it("sin deleteFiles los .md quedan, y un .md compartido con un paquete que queda no se borra", async () => {
    const one = await create("Uno");
    const keep = await create("Queda");
    const shared = await saveFile(one);
    db.prepare(
      `INSERT INTO launches (pack_id, pack_name, channel, target, conversations, chars, tokens, file_path, created_at)
       VALUES (?, 'Queda', 'file', 'claude', 1, 1, 1, ?, '2026-10-01T12:00:00.000Z')`,
    ).run(keep, shared);

    const single = await request(`/api/packs/${one}`, "DELETE");
    expect(single.body.deleted).toBe(1);
    expect(single.body.deletedFiles).toBe(0);
    expect(existsSync(shared)).toBe(true);

    const other = await create("Otro");
    const own = await saveFile(other);
    const withFiles = await request(`/api/packs/${other}?files=1`, "DELETE");
    expect(withFiles.body.deletedFiles).toBe(1);
    expect(existsSync(own)).toBe(false);
    expect(existsSync(shared)).toBe(true);
  });

  it("valida el pedido", async () => {
    expect((await request("/api/packs/delete", "POST", { ids: [] })).status).toBe(400);
    expect((await request("/api/packs/delete", "POST", { ids: ["x"] })).status).toBe(400);
    expect((await request("/api/packs/12345", "DELETE")).status).toBe(404);
  });

  it("solo toca los .md de Mnemo en la carpeta de los paquetes", () => {
    expect(isPackFile(join(dir, "Mnemo - Uno - 2026-11-20 1200.md"), dir)).toBe(true);
    expect(isPackFile(join(dir, "notas.md"), dir)).toBe(false);
    expect(isPackFile(join(dir, "Mnemo - Uno.txt"), dir)).toBe(false);
    expect(isPackFile(join(outside, "Mnemo - Uno - 2026-11-20 1200.md"), dir)).toBe(false);
  });
});

describe("criterios de la interfaz", () => {
  const now = new Date("2026-11-20T12:00:00.000Z");
  const pack = (extra: Partial<PackSummary>): PackSummary => ({ id: 1, name: "P", items: 2, updatedAt: "2026-11-19T12:00:00.000Z", lastUsedAt: null, ...extra });

  it("marca los vacíos y los que no se usan hace más de 30 días", () => {
    expect(isStale(pack({}), now)).toBe(false);
    expect(isStale(pack({ items: 0 }), now)).toBe(true);
    expect(isStale(pack({ updatedAt: "2026-10-01T12:00:00.000Z" }), now)).toBe(true);
    // Usado hace poco, aunque se haya cambiado hace mucho.
    expect(isStale(pack({ updatedAt: "2026-10-01T12:00:00.000Z", lastUsedAt: "2026-11-10T12:00:00.000Z" }), now)).toBe(false);
    expect(isStale(pack({ lastUsedAt: "2026-10-15T12:00:00.000Z", updatedAt: "2026-10-15T12:00:00.000Z" }), now)).toBe(true);
  });

  it("cuenta lo que se borró", () => {
    expect(resultMessage({ items: [], deleted: 1, deletedFiles: 0, failedFiles: [] })).toBe("Se borró un paquete.");
    expect(resultMessage({ items: [], deleted: 1, deletedFiles: 1, failedFiles: [] })).toBe("Se borraron un paquete y un archivo .md.");
    expect(resultMessage({ items: [], deleted: 3, deletedFiles: 5, failedFiles: [] })).toBe("Se borraron 3 paquetes y 5 archivos .md.");
  });

  const job = (extra: Partial<SummaryJob> = {}): SummaryJob => ({
    id: 1,
    mode: "summary",
    provider: "ollama",
    model: "gemma4:12b",
    state: "running",
    conversationIds: [10, 11, 12],
    done: 1,
    total: 3,
    generated: 1,
    skipped: 0,
    failed: [],
    stopReason: null,
    current: { conversationId: 11, title: "B", phase: "chunk", done: 2, total: 7 },
    startedAt: "2026-11-20T12:00:00.000Z",
    finishedAt: null,
    ...extra,
  });

  it("dice qué chat se está resumiendo y cuáles están en cola", () => {
    expect(jobItemState(job(), 10)).toBeNull();
    expect(jobItemState(job(), 11)).toEqual({ kind: "current", step: "tramo 3 de 7" });
    expect(jobItemState(job(), 12)).toEqual({ kind: "queued" });
    expect(jobItemState(job(), 99)).toBeNull();
    expect(jobItemState(job({ state: "done", current: null, done: 3 }), 12)).toBeNull();
    expect(jobItemState(null, 11)).toBeNull();
  });

  it("antes de cancelar avisa si la tanda tiene chats de otros lados", () => {
    expect(cancelQuestion(job(), [10, 11, 12])).toBe("¿Cancelar la tanda? Faltan 2 de 3 chats; lo ya resumido queda guardado.");
    expect(cancelQuestion(job(), [10, 11])).toContain("un chat que no está en este paquete: se cancela entera");
    expect(cancelQuestion(job(), [10])).toContain("2 chats que no están");
  });
});
