import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Conversation, Message } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { listConversations, searchConversations } from "../src/db/queries.ts";
import { upsertConversation } from "../src/db/repository.ts";
import { tagWithOrigin } from "../src/db/topics.ts";
import { createApp } from "../src/server/app.ts";

const msg = (n: number, text: string): Message => ({
  externalId: `m${n}`,
  role: n % 2 ? "user" : "assistant",
  kind: "text",
  text,
  toolName: null,
  createdAt: null,
  inMainThread: true,
  isSidechain: false,
});

const chat = (externalId: string, updatedAt: string, text = "receta de pan"): Conversation => ({
  source: "claude-app",
  externalId,
  title: externalId,
  projectPath: null,
  createdAt: updatedAt,
  updatedAt,
  messages: [msg(1, text), msg(2, "respuesta")],
  metadata: {},
});

describe("chats ocultos y etiquetas", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;

  const request = async (path: string, method = "GET", body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { host: "localhost:4170", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const idOf = (externalId: string) =>
    (db.prepare(`SELECT id FROM conversations WHERE external_id = ?`).get(externalId) as { id: number }).id;
  const ids = async (query = "") =>
    (await request(`/api/conversations?${query}`)).body.items.map((c: any) => c.externalId);
  const newTag = async (name: string) => (await request("/api/tags", "POST", { name })).body.tag as { id: number; name: string };

  beforeEach(() => {
    db = openDb(":memory:");
    upsertConversation(db, chat("pan", "2026-10-03T10:00:00.000Z"), null);
    upsertConversation(db, chat("unity", "2026-10-02T10:00:00.000Z", "movimiento del personaje"), null);
    upsertConversation(db, chat("negocio", "2026-10-01T10:00:00.000Z"), null);
    app = createApp(db);
  });

  afterEach(() => db.close());

  it("oculta un chat de la lista y de la búsqueda con hidden=false, y lo vuelve a mostrar", async () => {
    expect((await request(`/api/conversations/${idOf("pan")}/hidden`, "PUT", { hidden: true })).body).toEqual({ hidden: true });

    expect(await ids("hidden=false")).toEqual(["unity", "negocio"]);
    expect(await ids("hidden=true")).toEqual(["pan"]);
    expect(await ids()).toEqual(["pan", "unity", "negocio"]);
    expect((await request("/api/search?q=pan&hidden=false")).body.total).toBe(1);
    expect((await request("/api/search?q=pan&hidden=true")).body.items[0]).toMatchObject({ externalId: "pan", hidden: true });

    await request(`/api/conversations/${idOf("pan")}/hidden`, "PUT", { hidden: false });
    expect(await ids("hidden=false")).toEqual(["pan", "unity", "negocio"]);
  });

  it("el oculto sobrevive a reimportar el chat con cambios", async () => {
    await request(`/api/conversations/${idOf("pan")}/hidden`, "PUT", { hidden: true });
    upsertConversation(db, chat("pan", "2026-10-04T10:00:00.000Z", "receta de pan con masa madre"), null);
    expect(listConversations(db, { hidden: true, limit: 10, offset: 0 }).items.map((c) => c.externalId)).toEqual(["pan"]);
  });

  it("crea etiquetas sin repetir el nombre por mayúsculas o acentos", async () => {
    const cocina = await newTag("  Cocina   casera ");
    expect(cocina.name).toBe("Cocina casera");
    expect((await newTag("cocina CASERA")).id).toBe(cocina.id);
    expect((await newTag("Diseño")).id).toBe((await newTag("diseno")).id);

    expect((await request("/api/tags", "POST", { name: "   " })).status).toBe(400);
    expect((await request("/api/tags", "POST", { name: "x".repeat(41) })).status).toBe(400);
    expect((await request("/api/tags", "POST", {})).status).toBe(400);
  });

  it("pone y saca etiquetas de un chat, y filtra por todas las elegidas o por sin etiqueta", async () => {
    const cocina = await newTag("Cocina");
    const familia = await newTag("Familia");
    const put = (externalId: string, tagId: number) =>
      request(`/api/conversations/${idOf(externalId)}/tags/${tagId}`, "PUT");

    await put("pan", cocina.id);
    await put("negocio", cocina.id);
    const { body } = await put("negocio", familia.id);
    const manual = (t: { id: number; name: string }) => ({ ...t, origin: "manual" });
    expect(body.tags).toEqual([manual(cocina), manual(familia)]);

    expect(await ids(`tags=${cocina.id}`)).toEqual(["pan", "negocio"]);
    expect(await ids(`tags=${cocina.id},${familia.id}`)).toEqual(["negocio"]);
    expect(await ids("untagged=true")).toEqual(["unity"]);
    expect((await request(`/api/search?q=pan&tags=${familia.id}`)).body.items.map((c: any) => c.externalId)).toEqual([
      "negocio",
    ]);

    const row = (await request("/api/conversations")).body.items.find((c: any) => c.externalId === "negocio");
    expect(row.tags).toEqual([manual(cocina), manual(familia)]);

    const removed = await request(`/api/conversations/${idOf("negocio")}/tags/${cocina.id}`, "DELETE");
    expect(removed.body.tags).toEqual([manual(familia)]);
    expect(await ids(`tags=${cocina.id}`)).toEqual(["pan"]);

    // La que puso Mnemo con un tema automático llega como sugerida; ponerla a mano la confirma.
    tagWithOrigin(db, familia.id, idOf("pan"), "suggested");
    const pan = () => request("/api/conversations").then((r) => r.body.items.find((c: any) => c.externalId === "pan"));
    expect((await pan()).tags).toEqual([manual(cocina), { ...familia, origin: "suggested" }]);
    await put("pan", familia.id);
    expect((await pan()).tags).toEqual([manual(cocina), manual(familia)]);

    expect((await request(`/api/conversations/${idOf("pan")}/tags/999`, "PUT")).status).toBe(404);
    expect((await request(`/api/conversations/999/tags/${cocina.id}`, "PUT")).status).toBe(404);
  });

  it("cuenta los chats de cada etiqueta sin los ocultos", async () => {
    const cocina = await newTag("Cocina");
    await request(`/api/conversations/${idOf("pan")}/tags/${cocina.id}`, "PUT");
    await request(`/api/conversations/${idOf("negocio")}/tags/${cocina.id}`, "PUT");
    await request(`/api/conversations/${idOf("negocio")}/hidden`, "PUT", { hidden: true });

    expect((await request("/api/tags")).body.items).toEqual([{ ...cocina, conversations: 1 }]);
  });

  it("renombra y borra etiquetas", async () => {
    const cocina = await newTag("Cocina");
    const familia = await newTag("Familia");
    await request(`/api/conversations/${idOf("pan")}/tags/${cocina.id}`, "PUT");

    const renamed = await request(`/api/tags/${cocina.id}`, "PATCH", { name: "Recetas" });
    expect(renamed.body.items.map((t: any) => t.name)).toEqual(["Familia", "Recetas"]);
    expect((await request(`/api/tags/${cocina.id}`, "PATCH", { name: "familia" })).status).toBe(409);
    // Cambiar solo las mayúsculas de la misma etiqueta vale.
    expect((await request(`/api/tags/${cocina.id}`, "PATCH", { name: "RECETAS" })).status).toBe(200);
    expect((await request("/api/tags/999", "PATCH", { name: "Otra" })).status).toBe(404);

    const deleted = await request(`/api/tags/${cocina.id}`, "DELETE");
    expect(deleted.body.items).toEqual([{ ...familia, conversations: 0 }]);
    const row = (await request("/api/conversations")).body.items.find((c: any) => c.externalId === "pan");
    expect(row.tags).toEqual([]);
  });

  it("la búsqueda sin filtro de ocultos los incluye, para el aviso del visor", () => {
    db.prepare(`INSERT INTO hidden_conversations VALUES ('claude-app', 'pan', '2026-10-24T00:00:00Z')`).run();
    const search = (hidden?: boolean) =>
      searchConversations(db, {
        query: "pan",
        sort: "relevance",
        mainThreadOnly: true,
        limit: 10,
        offset: 0,
        ...(hidden === undefined ? {} : { hidden }),
      }).total;
    expect([search(), search(false), search(true)]).toEqual([2, 1, 1]);
  });
});
