import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Conversation, Message } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { markMissingConversations, upsertConversation } from "../src/db/repository.ts";
import { createApp } from "../src/server/app.ts";

const msg = (n: number, fields: Partial<Message> = {}): Message => ({
  externalId: `m${n}`,
  role: n % 2 ? "user" : "assistant",
  kind: "text",
  text: `mensaje ${n}`,
  toolName: null,
  createdAt: null,
  inMainThread: true,
  isSidechain: false,
  ...fields,
});

const chat = (fields: Partial<Conversation> & Pick<Conversation, "source" | "externalId">): Conversation => ({
  title: fields.externalId,
  projectPath: null,
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
  messages: [msg(1), msg(2)],
  metadata: {},
  ...fields,
});

describe("API del servidor", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;

  const get = async (path: string, host = "localhost:4170") => {
    const res = await app.request(path, { headers: { host } });
    return { status: res.status, body: (await res.json()) as any };
  };

  beforeEach(() => {
    db = openDb(":memory:");
    upsertConversation(
      db,
      chat({
        source: "claude-code",
        externalId: "sesion-vieja",
        projectPath: "C:\\proyectos\\mnemo",
        updatedAt: "2026-09-25T08:00:00.000Z",
        metadata: { continuedIn: "sesion-nueva" },
      }),
      null,
    );
    upsertConversation(
      db,
      chat({
        source: "claude-code",
        externalId: "sesion-nueva",
        projectPath: "C:\\proyectos\\mnemo",
        updatedAt: "2026-10-05T08:00:00.000Z",
        messages: [
          msg(1),
          msg(2, { kind: "thinking", text: "pensando" }),
          msg(3, { kind: "tool_use", toolName: "Bash", text: "{}" }),
          msg(4, { text: "rewind", inMainThread: false }),
        ],
      }),
      null,
    );
    upsertConversation(db, chat({ source: "claude-app", externalId: "chat-pan", updatedAt: "2026-10-03T23:30:00.000000Z" }), null);
    upsertConversation(db, chat({ source: "claude-app", externalId: "chat-borrado", updatedAt: "2026-10-02T12:00:00.000000Z" }), null);
    markMissingConversations(db, "claude-app", ["chat-pan"]);
    app = createApp(db);
  });

  afterEach(() => db.close());

  const idOf = (externalId: string) =>
    (db.prepare(`SELECT id FROM conversations WHERE external_id = ?`).get(externalId) as { id: number }).id;

  it("devuelve las estadísticas de la base", async () => {
    const { status, body } = await get("/api/stats");
    expect(status).toBe(200);
    expect(body.bySource).toHaveLength(2);
    expect(body.bySource.find((s: any) => s.source === "claude-app")).toMatchObject({ conversations: 2, missing: 1 });
  });

  it("lista los chats del más reciente al más viejo, paginados", async () => {
    const { body } = await get("/api/conversations?limit=2");
    expect(body.total).toBe(4);
    expect(body.items.map((c: any) => c.externalId)).toEqual(["sesion-nueva", "chat-pan"]);
    expect(body).toMatchObject({ limit: 2, offset: 0 });

    const next = await get("/api/conversations?limit=2&offset=2");
    expect(next.body.items.map((c: any) => c.externalId)).toEqual(["chat-borrado", "sesion-vieja"]);
  });

  it("filtra por fuente, proyecto, fechas y faltantes", async () => {
    const ids = async (query: string) => (await get(`/api/conversations?${query}`)).body.items.map((c: any) => c.externalId);
    expect(await ids("source=claude-app")).toEqual(["chat-pan", "chat-borrado"]);
    expect(await ids(`project=${encodeURIComponent("C:\\proyectos\\mnemo")}`)).toEqual(["sesion-nueva", "sesion-vieja"]);
    // `to` con solo el día incluye el día entero.
    expect(await ids("from=2026-10-02&to=2026-10-03")).toEqual(["chat-pan", "chat-borrado"]);
    expect(await ids("missing=true")).toEqual(["chat-borrado"]);

    const { body } = await get("/api/conversations?missing=true");
    expect(body.items[0].missing).toBe(true);
  });

  it("oculta o muestra solo las sesiones que otra continúa, y marca la cadena en cada fila", async () => {
    const ids = async (query: string) => (await get(`/api/conversations?${query}`)).body.items.map((c: any) => c.externalId);
    expect(await ids("continued=false")).toEqual(["sesion-nueva", "chat-pan", "chat-borrado"]);
    expect(await ids("continued=true")).toEqual(["sesion-vieja"]);
    expect((await get("/api/search?q=mensaje&continued=false")).body.total).toBe(3);

    const { body } = await get("/api/conversations");
    const row = (externalId: string) => body.items.find((c: any) => c.externalId === externalId);
    expect(row("sesion-vieja")).toMatchObject({ continuedInId: idOf("sesion-nueva"), continuesId: null });
    expect(row("sesion-nueva")).toMatchObject({ continuedInId: null, continuesId: idOf("sesion-vieja") });
    expect(row("chat-pan")).toMatchObject({ continuedInId: null, continuesId: null });
    expect((await get("/api/conversations?continued=si")).status).toBe(400);
  });

  it("no oculta una sesión si la que la continúa no está en la base", async () => {
    upsertConversation(db, chat({ source: "claude-code", externalId: "sola", metadata: { continuedIn: "no-importada" } }), null);
    const { body } = await get("/api/conversations?continued=false");
    expect(body.items.find((c: any) => c.externalId === "sola")).toMatchObject({ continuedInId: null });
  });

  it("enlaza las sesiones de una cadena y dice hasta dónde llega lo copiado", async () => {
    const nueva = await get(`/api/conversations/${idOf("sesion-nueva")}`);
    // Las dos sesiones comparten los mensajes m1 y m2, en las posiciones 0 y 1 de la nueva.
    expect(nueva.body.conversation.previous).toEqual({
      id: idOf("sesion-vieja"),
      title: "sesion-vieja",
      updatedAt: "2026-09-25T08:00:00.000Z",
      copiedUntilSeq: 1,
    });
    expect(nueva.body.conversation.next).toBeNull();

    const vieja = await get(`/api/conversations/${idOf("sesion-vieja")}`);
    expect(vieja.body.conversation.next).toEqual({ id: idOf("sesion-nueva"), title: "sesion-nueva", updatedAt: "2026-10-05T08:00:00.000Z" });
    expect(vieja.body.conversation.previous).toBeNull();
  });

  it("ordena la lista por cada criterio, con el sentido natural o el elegido", async () => {
    const ids = async (query: string) => (await get(`/api/conversations?${query}`)).body.items.map((c: any) => c.externalId);
    expect(await ids("sort=messages")).toEqual(["sesion-nueva", "chat-borrado", "chat-pan", "sesion-vieja"]);
    expect(await ids("sort=title")).toEqual(["chat-borrado", "chat-pan", "sesion-nueva", "sesion-vieja"]);
    expect(await ids("sort=title&dir=desc")).toEqual(["sesion-vieja", "sesion-nueva", "chat-pan", "chat-borrado"]);
    expect(await ids("sort=updated&dir=asc")).toEqual(["sesion-vieja", "chat-borrado", "chat-pan", "sesion-nueva"]);
    // sesion-nueva tiene razonamiento y herramienta: es la de menos diálogo.
    expect((await ids("sort=dialog")).at(-1)).toBe("sesion-nueva");
    expect((await ids("sort=dialog&dir=asc"))[0]).toBe("sesion-nueva");

    for (const query of ["sort=fecha", "dir=arriba", "sort=relevance"]) {
      expect((await get(`/api/conversations?${query}`)).status, query).toBe(400);
    }
  });

  it("devuelve los tokens del diálogo de cada chat", async () => {
    const { body } = await get("/api/conversations?sort=title&dir=desc");
    const nueva = body.items.find((c: any) => c.externalId === "sesion-nueva");
    expect(nueva.dialogTokenEstimate).toBeGreaterThan(0);
    expect(nueva.dialogTokenEstimate).toBeLessThan(nueva.tokenEstimate);
  });

  it("ordena la búsqueda por los mismos criterios, y acepta el viejo sort=recent", async () => {
    const ids = async (query: string) => (await get(`/api/search?q=mensaje&${query}`)).body.items.map((c: any) => c.externalId);
    expect(await ids("sort=title")).toEqual(["chat-borrado", "chat-pan", "sesion-nueva", "sesion-vieja"]);
    expect(await ids("sort=recent")).toEqual(await ids("sort=updated"));
    expect((await get("/api/search?q=mensaje&dir=asc")).status).toBe(200);
  });

  it("lista las carpetas de proyecto con su cantidad de chats, sin las sesiones continuadas", async () => {
    const { status, body } = await get("/api/projects");
    expect(status).toBe(200);
    expect(body.items).toEqual([{ path: "C:\\proyectos\\mnemo", conversations: 1, updatedAt: "2026-10-05T08:00:00.000Z" }]);
  });

  it("acepta fechas ISO en UTC con milisegundos, como las manda el visor", async () => {
    const ids = async (query: string) => (await get(`/api/conversations?${query}`)).body.items.map((c: any) => c.externalId);
    // El 3 de octubre en Buenos Aires (UTC-3) va de las 03:00 del 3 a las 02:59 del 4 en UTC.
    expect(await ids("from=2026-10-03T03:00:00.000Z&to=2026-10-04T02:59:59.999Z")).toEqual(["chat-pan"]);
  });

  it("rechaza parámetros inválidos con 400", async () => {
    for (const query of ["source=gemini", "limit=0", "limit=500", "offset=-1", "missing=si", "from=ayer", "to=2026-10-03T10:00:00-03:00"]) {
      const { status, body } = await get(`/api/conversations?${query}`);
      expect(status, query).toBe(400);
      expect(body.error).toBeTypeOf("string");
    }
  });

  it("devuelve un chat con su hilo principal, la metadata y lo que quedó fuera del hilo", async () => {
    const { status, body } = await get(`/api/conversations/${idOf("sesion-nueva")}`);
    expect(status).toBe(200);
    expect(body.conversation).toMatchObject({ externalId: "sesion-nueva", offThreadCount: 1, missing: false });
    expect(body.messages.map((m: any) => m.seq)).toEqual([0, 1, 2]);
    expect(body.messages[2]).toMatchObject({ kind: "tool_use", toolName: "Bash", inMainThread: true });

    const old = await get(`/api/conversations/${idOf("sesion-vieja")}`);
    expect(old.body.conversation.metadata).toEqual({ continuedIn: "sesion-nueva" });
  });

  it("incluye las ramas con thread=all y filtra por tipo de mensaje", async () => {
    const id = idOf("sesion-nueva");
    const all = await get(`/api/conversations/${id}?thread=all`);
    expect(all.body.messages.map((m: any) => m.text)).toContain("rewind");

    const text = await get(`/api/conversations/${id}?kinds=text,thinking`);
    expect(text.body.messages.map((m: any) => m.kind)).toEqual(["text", "thinking"]);

    expect((await get(`/api/conversations/${id}?kinds=texto`)).status).toBe(400);
    expect((await get(`/api/conversations/${id}?thread=ramas`)).status).toBe(400);
  });

  it("filtra los mensajes por rango de posiciones", async () => {
    const id = idOf("sesion-nueva");
    const { body } = await get(`/api/conversations/${id}?fromSeq=1&toSeq=2`);
    expect(body.messages.map((m: any) => m.kind)).toEqual(["thinking", "tool_use"]);
    expect((await get(`/api/conversations/${id}?fromSeq=-1`)).status).toBe(400);
  });

  it("devuelve los tramos de pasos del hilo principal, sin el texto", async () => {
    const { status, body } = await get(`/api/conversations/${idOf("sesion-nueva")}/steps`);
    expect(status).toBe(200);
    expect(body.items).toEqual([
      { firstSeq: 1, lastSeq: 2, count: 2, tools: [{ name: "Bash", count: 1 }], kinds: { thinking: 1 }, tokenEstimate: expect.any(Number) },
    ]);
    expect((await get(`/api/conversations/${idOf("chat-pan")}/steps`)).body.items).toEqual([]);
    expect((await get("/api/conversations/9999/steps")).status).toBe(404);
  });

  it("responde 404 si el chat o la ruta no existen, y 400 si el id no es un número", async () => {
    expect((await get("/api/conversations/9999")).status).toBe(404);
    expect((await get("/api/nada")).status).toBe(404);
    expect((await get("/api/conversations/abc")).status).toBe(400);
  });

  it("solo responde a pedidos dirigidos a esta PC", async () => {
    expect((await get("/api/stats", "127.0.0.1:4170")).status).toBe(200);
    expect((await get("/api/stats", "[::1]:4170")).status).toBe(200);
    expect((await get("/api/stats", "malicioso.com")).status).toBe(403);
    expect((await get("/api/stats", "localhost.malicioso.com:4170")).status).toBe(403);
  });
});

describe("Interfaz armada", () => {
  let db: Db;
  let webRoot: string;

  beforeEach(() => {
    db = openDb(":memory:");
    webRoot = mkdtempSync(join(tmpdir(), "mnemo-web-"));
    writeFileSync(join(webRoot, "index.html"), "<!doctype html><title>Mnemo</title>");
    mkdirSync(join(webRoot, "assets"));
    writeFileSync(join(webRoot, "assets", "app.js"), "console.log(1)");
  });

  afterEach(() => {
    db.close();
    rmSync(webRoot, { recursive: true, force: true });
  });

  const request = (app: ReturnType<typeof createApp>, path: string) =>
    app.request(path, { headers: { host: "127.0.0.1:4170" } });

  it("sirve los archivos y index.html para las rutas que no son de la API", async () => {
    const app = createApp(db, { webRoot });
    const asset = await request(app, "/assets/app.js");
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe("console.log(1)");

    for (const path of ["/", "/cualquier/ruta"]) {
      const res = await request(app, path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<title>Mnemo</title>");
    }
  });

  it("sigue respondiendo la API y su 404 en JSON", async () => {
    const app = createApp(db, { webRoot });
    expect((await request(app, "/api/stats")).status).toBe(200);
    const missing = await request(app, "/api/no-existe");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Ruta no encontrada" });
  });

  it("sin webRoot solo sirve la API", async () => {
    expect((await request(createApp(db), "/")).status).toBe(404);
  });
});
