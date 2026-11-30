import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultLeaf, forksOnPath, hasForks, leavesOf, mainLeaf, newestLeaf, pathTo, type ThreadNode } from "../src/core/branches.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { getBranches, getThreadNodes } from "../src/db/queries.ts";
import { getBranchChoice, setBranchChoice, upsertConversation } from "../src/db/repository.ts";
import { parseConversation, type RawConversation } from "../src/importers/claude-app/parse.ts";
import { createApp } from "../src/server/app.ts";
import { branchedChat, oldChat } from "./fixtures/claude-app-export.ts";

// El chat de prueba: el primer mensaje se editó (m1 y m3 cuelgan de la raíz) y
// la respuesta a m3 se regeneró (m4 y m5). Ramas: m1→m2, m3→m4 y m3→m5→m6→m7.

describe("árbol de ramas", () => {
  const conversation = parseConversation(branchedChat);
  const nodeOf = new Map(conversation.messages.map((m) => [m.externalId, m]));

  it("el importador guarda el mensaje de cada bloque y su padre", () => {
    expect(nodeOf.get("m3:adjunto0")).toMatchObject({ nodeId: "m3", parentNodeId: null });
    expect(nodeOf.get("m4:4")).toMatchObject({ nodeId: "m4", parentNodeId: "m3" });
    expect(nodeOf.get("m7:0")).toMatchObject({ nodeId: "m7", parentNodeId: "m6" });
  });

  it("encadena en orden los chats viejos sin árbol", () => {
    const parents = parseConversation(oldChat).messages.map((m) => m.parentNodeId);
    expect(parents[0]).toBeNull();
    expect(parents.slice(1).every((p) => typeof p === "string")).toBe(true);
  });

  it("si un mensaje no dejó bloques, sus hijos cuelgan del ancestro anterior", () => {
    const raw: RawConversation = {
      uuid: "chat-hueco",
      chat_messages: [
        { uuid: "a", parent_message_uuid: "00000000-0000-4000-8000-000000000000", sender: "human", content: [{ type: "text", text: "hola" }] },
        { uuid: "b", parent_message_uuid: "a", sender: "assistant", content: [{ type: "text", text: "  " }] },
        { uuid: "c", parent_message_uuid: "b", sender: "human", content: [{ type: "text", text: "¿seguís?" }] },
      ],
    };
    const messages = parseConversation(raw).messages;
    expect(messages.map((m) => [m.nodeId, m.parentNodeId])).toEqual([
      ["a", null],
      ["c", "a"],
    ]);
  });

  describe("funciones del árbol", () => {
    const node = (id: string, parent: string | null, n: number, inMainThread = false): ThreadNode => ({
      id,
      parent,
      role: "user",
      firstSeq: n,
      lastSeq: n,
      createdAt: `2026-10-01T12:00:0${n}Z`,
      inMainThread,
    });
    const nodes = [
      node("m1", null, 1),
      node("m2", "m1", 2),
      node("m3", null, 3, true),
      node("m4", "m3", 4),
      node("m5", "m3", 5, true),
      node("m6", "m5", 6, true),
    ];

    it("encuentra las ramas, la automática y la principal", () => {
      expect(hasForks(nodes)).toBe(true);
      expect(hasForks(nodes.slice(0, 2))).toBe(false);
      expect(leavesOf(nodes).map((n) => n.id)).toEqual(["m2", "m4", "m6"]);
      expect(defaultLeaf(nodes)).toBe("m6");
      expect(mainLeaf(nodes)).toBe("m6");
      expect(pathTo(nodes, "m4")).toEqual(["m3", "m4"]);
      expect(pathTo(nodes, "nada")).toEqual([]);
    });

    it("al elegir una versión va al final más reciente de lo que sale de ella", () => {
      expect(newestLeaf(nodes, "m3")).toBe("m6");
      expect(newestLeaf(nodes, "m1")).toBe("m2");
      expect(newestLeaf(nodes, "m4")).toBe("m4");
      expect(newestLeaf(nodes, "nada")).toBeNull();
    });

    it("dice por qué bifurcaciones pasa una rama y qué versión es", () => {
      const forks = forksOnPath(nodes, "m4");
      expect(forks.map((f) => [f.node.id, f.index, f.siblings.map((s) => s.id)])).toEqual([
        ["m3", 1, ["m1", "m3"]],
        ["m4", 0, ["m4", "m5"]],
      ]);
    });
  });
});

describe("rama principal fijada", () => {
  let db: Db;
  let id: number;

  beforeEach(() => {
    db = openDb(":memory:");
    upsertConversation(db, parseConversation(branchedChat), null);
    id = (db.prepare(`SELECT id FROM conversations WHERE external_id = 'chat-ramas'`).get() as { id: number }).id;
  });

  afterEach(() => db.close());

  const mainNodes = () =>
    (db.prepare(`SELECT DISTINCT node_id AS n FROM messages WHERE conversation_id = ? AND in_main_thread = 1 ORDER BY seq`).all(id) as {
      n: string;
    }[]).map((r) => r.n);
  const tokens = () =>
    db.prepare(`SELECT token_estimate AS total, dialog_token_estimate AS dialog FROM conversations WHERE id = ?`).get(id) as {
      total: number;
      dialog: number;
    };

  it("lee el árbol desde la base", () => {
    expect(getThreadNodes(db, id).map((n) => [n.id, n.parent, n.inMainThread])).toEqual([
      ["m1", null, false],
      ["m2", "m1", false],
      ["m3", null, true],
      ["m4", "m3", false],
      ["m5", "m3", true],
      ["m6", "m5", true],
      ["m7", "m6", true],
    ]);
    expect(getBranches(db, id)).toMatchObject({ leaf: "m7", mainLeaf: "m7", defaultLeaf: "m7", leafCount: 3, chosen: null });
  });

  it("marca la rama elegida como hilo principal y recalcula los tokens", () => {
    const before = tokens();
    expect(setBranchChoice(db, id, "m4")).toBe(true);
    expect(mainNodes()).toEqual(["m3", "m4"]);
    expect(tokens()).not.toEqual(before);
    expect(getBranches(db, id)).toMatchObject({ mainLeaf: "m4", defaultLeaf: "m7", chosen: { leaf: "m4" } });

    expect(setBranchChoice(db, id, null)).toBe(true);
    expect(mainNodes()).toEqual(["m3", "m5", "m6", "m7"]);
    expect(tokens()).toEqual(before);
    expect(getBranchChoice(db, "claude-app", "chat-ramas")).toBeNull();
  });

  it("solo acepta el final de una rama", () => {
    expect(setBranchChoice(db, id, "m3")).toBe(false);
    expect(setBranchChoice(db, id, "no-existe")).toBe(false);
    expect(setBranchChoice(db, 999, "m4")).toBe(false);
    expect(mainNodes()).toEqual(["m3", "m5", "m6", "m7"]);
  });

  it("la vuelve a aplicar al reimportar el chat con cambios", () => {
    setBranchChoice(db, id, "m2");
    const changed = parseConversation({ ...branchedChat, name: "Pan casero (renombrado)" });
    expect(upsertConversation(db, changed, null)).toBe("updated");
    expect(mainNodes()).toEqual(["m1", "m2"]);
  });
});

describe("API de ramas", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;
  let id: number;

  const request = async (path: string, init: RequestInit = {}) => {
    const res = await app.request(path, { ...init, headers: { host: "localhost:4170", ...init.headers } });
    return { status: res.status, body: (await res.json()) as any };
  };
  const put = (leaf: unknown) =>
    request(`/api/conversations/${id}/branch`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ leaf }),
    });

  beforeEach(() => {
    db = openDb(":memory:");
    upsertConversation(db, parseConversation(branchedChat), null);
    upsertConversation(db, parseConversation(oldChat), null);
    id = (db.prepare(`SELECT id FROM conversations WHERE external_id = 'chat-ramas'`).get() as { id: number }).id;
    app = createApp(db);
  });

  afterEach(() => db.close());

  const texts = (body: any) => (body.messages as { text: string }[]).map((m) => m.text);

  it("trae el hilo principal con el árbol, u otra rama con leaf", async () => {
    const main = await request(`/api/conversations/${id}?kinds=text`);
    expect(main.body.branches).toMatchObject({ leaf: "m7", leafCount: 3 });
    expect(texts(main.body)).toContain("A 200 °C durante 40 minutos.");
    expect(main.body.messages[0].nodeId).toBe("m3");

    const other = await request(`/api/conversations/${id}?kinds=text&leaf=m4`);
    expect(other.body.branches.leaf).toBe("m4");
    expect(texts(other.body)).toEqual(["Pasame una receta de pan sin TACC", "Probá con 500 g de premezcla."]);

    // Un nodo del medio lleva a la rama más reciente que sale de él; uno que no existe, a la principal.
    expect((await request(`/api/conversations/${id}?kinds=text&leaf=m1`)).body.branches.leaf).toBe("m2");
    expect((await request(`/api/conversations/${id}?kinds=text&leaf=raro`)).body.branches.leaf).toBe("m7");
  });

  it("los pasos y su texto salen de la rama pedida", async () => {
    const steps = await request(`/api/conversations/${id}/steps?leaf=m4`);
    const tools = (steps.body.items as { tools: { name: string }[] }[]).flatMap((r) => r.tools.map((t) => t.name));
    expect(tools).toEqual(["web_search"]);
    const main = await request(`/api/conversations/${id}/steps`);
    expect((main.body.items as { tools: unknown[] }[]).every((r) => r.tools.length === 0)).toBe(true);

    const thinking = await request(`/api/conversations/${id}?kinds=thinking&leaf=m4`);
    expect(texts(thinking.body)).toEqual(["Busco proporciones."]);
  });

  it("un chat sin bifurcaciones no trae árbol", async () => {
    const old = (db.prepare(`SELECT id FROM conversations WHERE external_id = 'chat-viejo'`).get() as { id: number }).id;
    expect((await request(`/api/conversations/${old}`)).body.branches).toBeNull();
  });

  it("fija la rama principal y vuelve a la automática", async () => {
    const saved = await put("m4");
    expect(saved.status).toBe(200);
    expect(saved.body.branches).toMatchObject({ mainLeaf: "m4", chosen: { leaf: "m4" } });
    expect(texts((await request(`/api/conversations/${id}?kinds=text`)).body)).toContain("Probá con 500 g de premezcla.");

    const reset = await put(null);
    expect(reset.body.branches).toMatchObject({ mainLeaf: "m7", chosen: null });
  });

  it("rechaza lo que no es el final de una rama", async () => {
    expect((await put("m3")).status).toBe(400);
    expect((await put(3)).status).toBe(400);
    expect((await request(`/api/conversations/${id}/branch`, { method: "PUT", body: "no es json" })).status).toBe(400);
    expect((await request(`/api/conversations/999/branch`, { method: "PUT", body: "{}" })).status).toBe(404);
  });
});
