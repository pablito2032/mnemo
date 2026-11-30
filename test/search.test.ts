import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Conversation, Message } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { MATCH_END, MATCH_START, toFtsQuery } from "../src/db/queries.ts";
import { upsertConversation } from "../src/db/repository.ts";
import { createApp } from "../src/server/app.ts";

const msg = (seq: number, text: string, fields: Partial<Message> = {}): Message => ({
  externalId: `m${seq}`,
  role: seq % 2 ? "assistant" : "user",
  kind: "text",
  text,
  toolName: null,
  createdAt: null,
  inMainThread: true,
  isSidechain: false,
  ...fields,
});

const chat = (externalId: string, title: string, updatedAt: string, messages: Message[], source: Conversation["source"] = "claude-app"): Conversation => ({
  source,
  externalId,
  title,
  projectPath: null,
  createdAt: updatedAt,
  updatedAt,
  messages,
  metadata: {},
});

describe("toFtsQuery", () => {
  it("busca cada palabra por prefijo y las frases entre comillas tal cual", () => {
    expect(toFtsQuery("deci base")).toBe('"deci"* "base"*');
    expect(toFtsQuery('"pan casero" receta')).toBe('"pan casero" "receta"*');
  });

  it("neutraliza la sintaxis de FTS5 y las comillas sueltas", () => {
    expect(toFtsQuery("NOT a OR b")).toBe('"NOT"* "a"* "OR"* "b"*');
    expect(toFtsQuery('ab"c')).toBe('"ab""c"*');
    expect(toFtsQuery('"sin cerrar')).toBe('"sin cerrar"');
    expect(toFtsQuery("título:(x)")).toBe('"título:(x)"*');
  });

  it("devuelve null si no queda nada que buscar", () => {
    expect(toFtsQuery("  - * \"\" ")).toBeNull();
  });
});

describe("GET /api/search", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;

  const search = async (query: string) => {
    const res = await app.request(`/api/search?${query}`, { headers: { host: "127.0.0.1:4170" } });
    return { status: res.status, body: (await res.json()) as any };
  };
  const ids = async (query: string) => (await search(query)).body.items.map((r: any) => r.externalId);

  beforeEach(() => {
    db = openDb(":memory:");
    upsertConversation(
      db,
      chat("decisiones", "Decisión sobre la base", "2026-10-01T10:00:00.000Z", [
        msg(0, "¿Qué base usamos?"),
        msg(1, "Usemos SQLite con búsqueda de texto completo."),
      ]),
      null,
    );
    upsertConversation(
      db,
      chat("muchas", "Charla larga", "2026-10-05T10:00:00.000Z", [
        msg(0, "Probé SQLite"),
        msg(1, "SQLite anda bien, SQLite es rápido, SQLite no necesita servidor."),
        msg(2, "pensaba en postgres", { kind: "thinking" }),
        msg(3, "rama descartada con postgres", { inMainThread: false }),
      ]),
      null,
    );
    upsertConversation(
      db,
      chat("codigo", "Sesión de código", "2026-10-03T10:00:00.000Z", [msg(0, "salida: sqlite3 version 3.53", { kind: "tool_result" })], "claude-code"),
      null,
    );
    app = createApp(db);
  });

  afterEach(() => db.close());

  it("encuentra por prefijo y sin distinguir acentos ni mayúsculas", async () => {
    expect(await ids("q=sqlit")).toHaveLength(3);
    expect(await ids("q=decision")).toEqual(["decisiones"]);
    expect(await ids("q=BUSQUEDA")).toEqual(["decisiones"]);
  });

  it("pone primero los chats que coinciden en el título y marca las coincidencias", async () => {
    const { body } = await search("q=base");
    expect(body.items.map((r: any) => r.externalId)).toEqual(["decisiones"]);
    const [first] = body.items;
    expect(first.titleHighlight).toBe(`Decisión sobre la ${MATCH_START}base${MATCH_END}`);
    expect(first.matches).toBe(1);
    expect(first.hit).toMatchObject({ seq: 0, role: "user", kind: "text" });
    expect(first.hit.snippet).toContain(`${MATCH_START}base${MATCH_END}`);
  });

  it("devuelve un resultado por chat con la cantidad de mensajes que coinciden", async () => {
    const { body } = await search("q=sqlite&source=claude-app");
    expect(body.total).toBe(2);
    const muchas = body.items.find((r: any) => r.externalId === "muchas");
    expect(muchas.matches).toBe(2);
    expect(muchas.titleHighlight).toBeNull();
  });

  // better-sqlite3 pasa los números como decimales y FTS5 ignoraba "rowid = 2.0":
  // todos los resultados mostraban el fragmento y el título del primero de la base.
  it("saca el fragmento y el título resaltado de cada chat, no del primero que coincide", async () => {
    const { body } = await search("q=sqlite&thread=all");
    const snippet = (id: string) => body.items.find((r: any) => r.externalId === id).hit.snippet;
    expect(snippet("decisiones")).toContain("texto completo");
    expect(snippet("muchas")).toMatch(/Probé|rápido/);
    expect(snippet("codigo")).toContain("version 3.53");

    const titled = (await search("q=s")).body.items.filter((r: any) => r.titleHighlight);
    expect(titled.length).toBeGreaterThan(1);
    for (const r of titled) expect(r.titleHighlight.replaceAll(MATCH_START, "").replaceAll(MATCH_END, "")).toBe(r.title);
  });

  it("exige todas las palabras y respeta las frases", async () => {
    expect(await ids("q=sqlite rapido")).toEqual(["muchas"]);
    expect(await ids(`q=${encodeURIComponent('"texto completo"')}`)).toEqual(["decisiones"]);
    expect(await ids(`q=${encodeURIComponent('"completo texto"')}`)).toEqual([]);
  });

  it("ordena por fecha con sort=recent y filtra por fuente y fecha", async () => {
    expect(await ids("q=sqlite&sort=recent")).toEqual(["muchas", "codigo", "decisiones"]);
    expect(await ids("q=sqlite&source=claude-code")).toEqual(["codigo"]);
    expect(await ids("q=sqlite&from=2026-10-02&to=2026-10-04")).toEqual(["codigo"]);
  });

  it("filtra por tipo de mensaje y deja afuera las ramas salvo con thread=all", async () => {
    expect(await ids("q=sqlite&kinds=text")).not.toContain("codigo");
    expect(await ids("q=postgres")).toEqual(["muchas"]);
    expect((await search("q=postgres")).body.items[0].matches).toBe(1);
    expect((await search("q=postgres&thread=all")).body.items[0].matches).toBe(2);
    expect(await ids("q=postgres&kinds=text")).toEqual([]);
  });

  it("pagina e informa el total aunque la página quede vacía", async () => {
    const page = await search("q=sqlite&sort=recent&limit=1&offset=1");
    expect(page.body).toMatchObject({ total: 3, limit: 1, offset: 1 });
    expect(page.body.items.map((r: any) => r.externalId)).toEqual(["codigo"]);
    expect((await search("q=sqlite&offset=10")).body).toMatchObject({ total: 3, items: [] });
  });

  it("toma los títulos nuevos y los cambiados al reimportar", async () => {
    upsertConversation(db, chat("decisiones", "Elección del motor", "2026-10-01T10:00:00.000Z", [msg(0, "otra cosa")]), null);
    expect(await ids("q=motor")).toEqual(["decisiones"]);
    expect(await ids("q=base")).toEqual([]);
  });

  it("rechaza una búsqueda vacía o con parámetros inválidos", async () => {
    for (const query of ["", "q=", "q=%20%20", "q=x&sort=fecha", "q=x&kinds=texto", "q=x&thread=ramas", "q=x&limit=0"]) {
      expect((await search(query)).status, query).toBe(400);
    }
    expect((await search("q=---")).body).toMatchObject({ total: 0, items: [] });
    // Lo que en FTS5 sería sintaxis no rompe la consulta.
    for (const q of ['ab"c', "NOT sqlite", "sqlite OR", "(base", "base*", "c:/x", "a AND NEAR(b)"]) {
      expect((await search(`q=${encodeURIComponent(q)}`)).status, q).toBe(200);
    }
  });
});
