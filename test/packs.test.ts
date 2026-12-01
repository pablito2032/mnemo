import Database from "better-sqlite3";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PASTE_END, PASTE_START } from "../src/core/pasted.ts";
import type { Conversation, Message, MessageKind, Role } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { upsertConversation } from "../src/db/repository.ts";
import { saveSummary } from "../src/db/summaries.ts";
import { launchUrl, packFileName, terminalScript } from "../src/packs/deliver.ts";
import { renderConversation, toolInput } from "../src/packs/render.ts";
import type { ConversationSummary, StoredMessage } from "../src/core/api.ts";
import { createApp } from "../src/server/app.ts";

let n = 0;
const msg = (role: Role, text: string, kind: MessageKind = "text", toolName: string | null = null): Message => ({
  externalId: `m${++n}`,
  role,
  kind,
  text,
  toolName,
  createdAt: null,
  inMainThread: true,
  isSidechain: false,
});

const chat = (externalId: string, messages: Message[], extra: Partial<Conversation> = {}): Conversation => ({
  source: "claude-code",
  externalId,
  title: `Chat ${externalId}`,
  projectPath: "C:\\proyectos\\demo",
  createdAt: "2026-10-20T12:00:00.000Z",
  updatedAt: "2026-10-21T12:00:00.000Z",
  messages,
  metadata: {},
  ...extra,
});

describe("paquetes", () => {
  let db: Db;
  let dir: string;
  let revealed: string[];
  let copied: string[];
  let terminals: { dir: string; prompt: string; readDir: string }[];
  let app: ReturnType<typeof createApp>;
  const ids: Record<string, number> = {};

  const request = async (path: string, method = "GET", body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { host: "localhost:4170", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as any };
  };

  const add = (c: Conversation) => {
    upsertConversation(db, c, null);
    ids[c.externalId] = (db.prepare(`SELECT id FROM conversations WHERE external_id = ?`).get(c.externalId) as { id: number }).id;
  };

  beforeEach(() => {
    db = openDb(":memory:");
    dir = mkdtempSync(join(tmpdir(), "mnemo-packs-"));
    revealed = [];
    copied = [];
    terminals = [];
    app = createApp(db, {
      packsDir: () => dir,
      reveal: (p) => revealed.push(p),
      copyFile: (p) => copied.push(p),
      openTerminal: (workDir, prompt, readDir) => terminals.push({ dir: workDir, prompt, readDir }),
    });
    add(
      chat("a", [
        msg("user", `Mirá esto: ${PASTE_START}error raro${PASTE_END}`),
        msg("assistant", "Pensando…", "thinking"),
        msg("assistant", JSON.stringify({ command: "npm test", description: "" }), "tool_use", "Bash"),
        msg("user", "x".repeat(2000), "tool_result"),
        msg("assistant", "Listo, era el puerto."),
      ]),
    );
    add(chat("b", [msg("user", "Otra cosa"), msg("assistant", "Dale")]));
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("crea un paquete, suma chats y arma el texto con solo el diálogo", async () => {
    const created = await request("/api/packs", "POST", { name: "  Demo  ", conversationIds: [ids["a"]] });
    expect(created.status).toBe(200);
    expect(created.body.pack.name).toBe("Demo");
    expect(created.body.pack.content).toBe("dialog");
    const id = created.body.pack.id;

    const added = await request(`/api/packs/${id}/items`, "POST", { conversationIds: [ids["b"], ids["a"]] });
    expect(added.body.items.map((i: any) => i.conversation.id)).toEqual([ids["a"], ids["b"]]);

    const { body: text } = await request(`/api/packs/${id}/text`);
    expect(text.markdown).toContain("# Memoria: Demo");
    expect(text.markdown).toContain("## 1. Chat a");
    expect(text.markdown).toContain("## 2. Chat b");
    expect(text.markdown).toContain("<texto_pegado>\nerror raro\n</texto_pegado>");
    expect(text.markdown).not.toContain(PASTE_START);
    expect(text.markdown).not.toContain("npm test");
    expect(text.markdown).not.toContain("Pensando");
    expect(text.chars).toBe(text.markdown.length);
    expect(added.body.total.chars).toBe(text.chars);

    const list = await request("/api/packs");
    expect(list.body.items).toEqual([expect.objectContaining({ id, name: "Demo", items: 2 })]);
    const ofChat = await request(`/api/conversations/${ids["b"]}/packs`);
    expect(ofChat.body.items.map((p: any) => p.id)).toEqual([id]);
  });

  it("con herramientas las abrevia y con todo las copia enteras", async () => {
    const { body } = await request("/api/packs", "POST", { name: "Demo", conversationIds: [ids["a"]] });
    const id = body.pack.id;

    await request(`/api/packs/${id}`, "PATCH", { content: "tools" });
    const tools = (await request(`/api/packs/${id}/text`)).body.markdown as string;
    expect(tools).toContain("*Herramienta Bash:* command: npm test");
    expect(tools).toContain("(recortado: 2.000 caracteres)");
    expect(tools).not.toContain("Pensando");

    await request(`/api/packs/${id}`, "PATCH", { content: "all" });
    const all = (await request(`/api/packs/${id}/text`)).body.markdown as string;
    expect(all).toContain("> Pensando…");
    expect(all).toContain("x".repeat(2000));
  });

  it("no suma dos veces una sesión que otra del paquete ya continúa", async () => {
    add(chat("vieja", [msg("user", "Primera parte")], { metadata: { continuedIn: "nueva" } }));
    add(chat("nueva", [msg("user", "Primera parte"), msg("user", "Segunda parte")]));
    const { body } = await request("/api/packs", "POST", { name: "Cadena", conversationIds: [ids["vieja"], ids["nueva"]] });
    const [vieja, nueva] = body.items;
    expect(vieja.includedInId).toBe(ids["nueva"]);
    expect(vieja.tokens).toBe(0);
    expect(nueva.includedInId).toBeNull();
    const text = (await request(`/api/packs/${body.pack.id}/text`)).body.markdown as string;
    expect(text).not.toContain("Chat vieja");
    expect(text).toContain("## 1. Chat nueva");
  });

  it("ordena, saca chats y suma los de una etiqueta", async () => {
    const { body } = await request("/api/packs", "POST", { name: "Demo", conversationIds: [ids["a"], ids["b"]] });
    const id = body.pack.id;
    const ordered = await request(`/api/packs/${id}/order`, "PUT", { conversationIds: [ids["b"]] });
    expect(ordered.body.items.map((i: any) => i.conversation.id)).toEqual([ids["b"], ids["a"]]);

    const removed = await request(`/api/packs/${id}/items/${ids["b"]}`, "DELETE");
    expect(removed.body.items.map((i: any) => i.conversation.id)).toEqual([ids["a"]]);

    const tag = (await request("/api/tags", "POST", { name: "Varios" })).body.tag;
    await request(`/api/conversations/${ids["b"]}/tags/${tag.id}`, "PUT");
    const byTag = await request(`/api/packs/${id}/items`, "POST", { tagId: tag.id });
    expect(byTag.body.items.map((i: any) => i.conversation.id)).toEqual([ids["a"], ids["b"]]);
  });

  it("valida los cambios", async () => {
    const { body } = await request("/api/packs", "POST", { name: "Demo" });
    const id = body.pack.id;
    expect((await request("/api/packs", "POST", { name: "   " })).status).toBe(400);
    expect((await request(`/api/packs/${id}`, "PATCH", { content: "nada" })).status).toBe(400);
    expect((await request(`/api/packs/${id}`, "PATCH", { margin: 95 })).status).toBe(400);
    expect((await request(`/api/packs/${id}`, "PATCH", { contextLimit: 10 })).status).toBe(400);
    const ok = await request(`/api/packs/${id}`, "PATCH", { contextLimit: 200000, margin: 10, target: "code", note: "Seguimos" });
    expect(ok.body.pack).toMatchObject({ contextLimit: 200000, margin: 10, target: "code", note: "Seguimos" });
    expect((await request(`/api/packs/999`)).status).toBe(404);
    expect((await request(`/api/packs/${id}/launch`, "POST", { channel: "link" })).status).toBe(400);
  });

  it("entrega por link, por archivo y copiado, y lo registra", async () => {
    const { body } = await request("/api/packs", "POST", { name: "Mi: paquete?", conversationIds: [ids["b"]] });
    const id = body.pack.id;
    await request(`/api/packs/${id}`, "PATCH", { note: "Ahora quiero X" });

    const { markdown } = (await request(`/api/packs/${id}/text`)).body;
    expect(markdown).toMatch(/## Lo que quiero ahora\n\nAhora quiero X\n$/);

    const link = await request(`/api/packs/${id}/launch`, "POST", { channel: "link" });
    expect(link.status).toBe(200);
    expect(link.body.url).toBe(launchUrl("claude", markdown));
    expect(link.body.markdown).toBeNull();

    const file = await request(`/api/packs/${id}/launch`, "POST", { channel: "file" });
    const path = file.body.launch.filePath as string;
    expect(path.startsWith(dir)).toBe(true);
    expect(path).toMatch(/Mnemo - Mi paquete - \d{4}-\d{2}-\d{2} \d{4}\.md$/);
    expect(readFileSync(path, "utf8")).toBe(markdown);
    expect(revealed).toEqual([path]);
    expect(copied).toEqual([path]);
    expect(terminals).toEqual([]);
    expect(file.body.message).toContain("Te adjunto Mnemo - Mi paquete");
    expect(file.body.message).toContain("Ahora quiero X");
    expect(decodeURIComponent(file.body.url)).toContain("claude://claude.ai/new?q=Te adjunto");

    const copy = await request(`/api/packs/${id}/launch`, "POST", { channel: "copy" });
    expect(copy.body.url).toBeNull();
    expect(copy.body.markdown).toBe(markdown);

    const detail = await request(`/api/packs/${id}`);
    expect(detail.body.launches.map((l: any) => l.channel)).toEqual(["copy", "file", "link"]);
  });

  it("en la nube pide adjuntar el archivo: no ve las rutas de esta PC", async () => {
    const { body } = await request("/api/packs", "POST", { name: "Nube", conversationIds: [ids["b"]] });
    await request(`/api/packs/${body.pack.id}`, "PATCH", { target: "code" });
    const file = await request(`/api/packs/${body.pack.id}/launch`, "POST", { channel: "file" });
    expect(file.body.message).toContain("Te adjunto Mnemo - Nube");
    expect(decodeURIComponent(file.body.url)).toContain("claude://code/new?q=Te adjunto");
    expect(copied).toEqual([file.body.launch.filePath]);
  });

  it("abre Claude Code en la terminal, en la carpeta recomendada o la elegida", async () => {
    add(chat("otro", [msg("user", "Hola")], { projectPath: "C:\\proyectos\\otro" }));
    const { body } = await request("/api/packs", "POST", { name: "Terminal", conversationIds: [ids["a"], ids["b"], ids["otro"]] });
    const id = body.pack.id;
    const changed = await request(`/api/packs/${id}`, "PATCH", { target: "terminal" });
    expect(changed.body.pack.workDir).toBeNull();
    // Primero el proyecto con más sesiones del paquete, después los otros y la carpeta del usuario.
    expect(changed.body.workDirs.slice(0, 3)).toEqual(["C:\\proyectos\\demo", "C:\\proyectos\\otro", homedir()]);

    // La recomendada no existe en esta PC: no abre nada.
    const missing = await request(`/api/packs/${id}/launch`, "POST", { channel: "file" });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toContain("C:\\proyectos\\demo");
    expect((await request(`/api/packs/${id}/launch`, "POST", { channel: "link" })).status).toBe(400);

    const chosen = await request(`/api/packs/${id}`, "PATCH", { workDir: `  ${dir}  ` });
    expect(chosen.body.pack.workDir).toBe(dir);
    const file = await request(`/api/packs/${id}/launch`, "POST", { channel: "file" });
    expect(file.status).toBe(200);
    expect(file.body.url).toBeNull();
    // La carpeta de los paquetes (acá la misma que la de trabajo) va con permiso de lectura.
    expect(terminals).toEqual([{ dir, prompt: file.body.message, readDir: dirname(file.body.launch.filePath) }]);
    expect(dirname(file.body.launch.filePath)).toBe(dir);
    expect(file.body.message).toContain(`Leé entero el archivo ${file.body.launch.filePath}`);
    expect(revealed).toEqual([]);
    expect(copied).toEqual([]);

    const reset = await request(`/api/packs/${id}`, "PATCH", { workDir: "" });
    expect(reset.body.pack.workDir).toBeNull();
    expect((await request(`/api/packs/${id}`, "PATCH", { workDir: 5 })).status).toBe(400);
  });

  it("el script de la terminal deja el mensaje entero entre comillas simples", () => {
    const script = terminalScript("C:\\Mis cosas\\O'Brien", "Leé esto; y aquello.\n\nNada más.", "C:\\Datos\\paquetes de O'Brien");
    expect(script.startsWith("\ufeff")).toBe(true);
    // --add-dir después del mensaje: si fuera antes, se lo tragaría como otra carpeta.
    expect(script).toBe(
      "\ufeffSet-Location -LiteralPath 'C:\\Mis cosas\\O''Brien'\r\nclaude 'Leé esto; y aquello.\n\nNada más.' --add-dir 'C:\\Datos\\paquetes de O''Brien'\r\n",
    );
  });

  it("la migración de la terminal no borra los chats ni los usos de los paquetes", () => {
    const path = join(dir, "vieja.db");
    const old = openDb(path);
    old.close();
    // Una base como la de antes: hasta la migración 8, con un paquete que tiene un chat y un uso.
    const raw = new Database(path);
    raw.exec(`DROP TABLE packs; CREATE TABLE packs (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, content TEXT NOT NULL DEFAULT 'dialog', note TEXT NOT NULL DEFAULT '',
      target TEXT NOT NULL DEFAULT 'claude' CHECK (target IN ('claude', 'code')), context_limit INTEGER NOT NULL DEFAULT 1000000,
      margin INTEGER NOT NULL DEFAULT 20, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    raw.exec(`INSERT INTO packs (id, name, target, created_at, updated_at) VALUES (1, 'Viejo', 'code', 'x', 'x')`);
    raw.exec(`ALTER TABLE pack_items DROP COLUMN on_demand`); // llega con la 012
    raw.exec(`ALTER TABLE tags DROP COLUMN topic_at; DROP TABLE topic_edits; DROP TABLE topic_names`); // llegan con la 014
    raw.exec(`ALTER TABLE app_exports DROP COLUMN period_start; ALTER TABLE app_exports DROP COLUMN period_manual`); // llegan con la 015
    raw.exec(`ALTER TABLE summaries DROP COLUMN translated_by`); // llega con la 016
    raw.exec(`INSERT INTO pack_items (pack_id, source, external_id, position, added_at) VALUES (1, 'claude-code', 'a', 0, 'x')`);
    raw.exec(`INSERT INTO launches (pack_id, pack_name, channel, target, conversations, chars, tokens, created_at) VALUES (1, 'Viejo', 'copy', 'code', 1, 1, 1, 'x')`);
    raw.pragma("user_version = 8");
    raw.close();

    const migrated = openDb(path);
    expect(migrated.prepare(`SELECT name, target, work_dir AS workDir FROM packs`).all()).toEqual([{ name: "Viejo", target: "code", workDir: null }]);
    expect(migrated.prepare(`SELECT COUNT(*) AS n FROM pack_items`).get()).toEqual({ n: 1 });
    expect(migrated.prepare(`SELECT pack_id AS packId FROM launches`).get()).toEqual({ packId: 1 });
    expect(migrated.pragma("foreign_keys", { simple: true })).toBe(1);
    migrated.prepare(`UPDATE packs SET target = 'terminal'`).run();
    migrated.close();
  });

  it("no manda por link un paquete que no entra", async () => {
    add(chat("largo", [msg("user", "palabra ".repeat(3000))]));
    const { body } = await request("/api/packs", "POST", { name: "Largo", conversationIds: [ids["largo"]] });
    const res = await request(`/api/packs/${body.pack.id}/launch`, "POST", { channel: "link" });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("usá el archivo");
  });

  it("cuando no entra, dice cuánto ocuparía cada chat y aplica los cambios de una vez", async () => {
    add(chat("largo", [msg("user", "palabra ".repeat(3000)), msg("assistant", "x", "tool_use", "Bash"), msg("user", "y".repeat(20_000), "tool_result")]));
    const { body } = await request("/api/packs", "POST", { name: "Largo", conversationIds: [ids["largo"], ids["b"]] });
    const id = body.pack.id;

    // Entra: no arma el texto con "Diálogo" de más.
    let detail = (await request(`/api/packs/${id}`, "PATCH", { content: "all" })).body;
    let largo = detail.items[0];
    expect(largo.fit.summary).toEqual({ tokens: expect.any(Number), estimated: true });
    expect(largo.fit.summary.tokens).toBeLessThan(largo.tokens);
    expect(largo.fit.useful.tokens).toBeGreaterThan(largo.fit.summary.tokens);
    expect(largo.fit.dialog).toBeNull();
    // Un chat chico no ocupa más resumido que completo.
    expect(detail.items[1].fit.summary.tokens).toBe(detail.items[1].tokens);

    // No entra: suma lo que ocuparía con "Diálogo".
    detail = (await request(`/api/packs/${id}`, "PATCH", { contextLimit: 5000, margin: 0 })).body;
    largo = detail.items[0];
    expect(largo.fit.dialog).toBeGreaterThan(0);
    expect(largo.fit.dialog).toBeLessThan(largo.tokens);

    // Con un resumen guardado, cuenta el de verdad.
    saveSummary(db, ids["largo"]!, { mode: "summary", text: "Corto.", provider: "manual", model: "", language: "es", chunks: 0, contentHash: "h" });
    detail = (await request(`/api/packs/${id}`)).body;
    expect(detail.items[0].fit.summary.estimated).toBe(false);

    const applied = await request(`/api/packs/${id}/fit`, "POST", {
      content: "dialog",
      modes: [{ conversationId: ids["largo"], mode: "summary" }],
      remove: [ids["b"]],
    });
    expect(applied.status).toBe(200);
    expect(applied.body.pack.content).toBe("dialog");
    expect(applied.body.items).toEqual([expect.objectContaining({ mode: "summary" })]);

    const bad = await request(`/api/packs/${id}/fit`, "POST", { modes: [{ conversationId: ids["largo"], mode: "hybrid" }] });
    expect(bad.status).toBe(400);
    expect((await request(`/api/packs/${id}/fit`, "POST", { content: "nada" })).status).toBe(400);
  });

  it("borra el paquete y deja el registro de lo que se abrió", async () => {
    const { body } = await request("/api/packs", "POST", { name: "Demo", conversationIds: [ids["b"]] });
    await request(`/api/packs/${body.pack.id}/launch`, "POST", { channel: "copy" });
    const res = await request(`/api/packs/${body.pack.id}`, "DELETE");
    expect(res.body.items).toEqual([]);
    expect(db.prepare(`SELECT pack_id AS packId, pack_name AS name FROM launches`).all()).toEqual([{ packId: null, name: "Demo" }]);
  });
});

describe("armado del texto", () => {
  it("no repite quién habla en mensajes seguidos, salvo después de una herramienta", () => {
    const stored = (seq: number, role: Role, text: string, kind: MessageKind = "text"): StoredMessage => ({
      id: seq,
      seq,
      role,
      kind,
      text,
      toolName: kind === "tool_use" ? "Read" : null,
      createdAt: null,
      inMainThread: true,
      isSidechain: false,
      tokenEstimate: 1,
      nodeId: null,
    });
    const summary = { title: "T", source: "claude-code", projectPath: null, createdAt: null, updatedAt: null } as ConversationSummary;
    const messages = [stored(1, "user", "Hola"), stored(2, "assistant", "Uno"), stored(3, "assistant", "Dos")];
    expect(renderConversation(1, summary, messages, "dialog")).toBe(
      "## 1. T\n\nClaude Code\n\n**Usuario:**\n\nHola\n\n**Claude:**\n\nUno\n\nDos",
    );
    const withTool = [...messages.slice(0, 2), stored(4, "assistant", '{"file_path":"a.ts"}', "tool_use"), messages[2]!];
    expect(renderConversation(1, summary, withTool, "tools")).toContain("*Herramienta Read:* file_path: a.ts\n\n**Claude:**\n\nDos");
  });

  it("pasa el JSON de una herramienta a campo: valor", () => {
    expect(toolInput('{"file_path":"a.ts","limit":null,"lines":[1,2]}')).toBe("file_path: a.ts\nlines: [1,2]");
    expect(toolInput("no es json")).toBe("no es json");
  });

  it("arma nombres de archivo válidos en Windows", () => {
    const date = new Date(2026, 9, 24, 9, 5);
    expect(packFileName('a<b>c:"d"/e\\f|g?h*', date)).toBe("Mnemo - a b c d e f g h - 2026-10-24 0905.md");
    expect(packFileName("...", date)).toBe("Mnemo - Paquete - 2026-10-24 0905.md");
  });

  it("arma el link de Desktop y el de Claude Code", () => {
    expect(launchUrl("claude", "hola y chau&")).toBe("claude://claude.ai/new?q=hola%20y%20chau%26");
    expect(launchUrl("code", "x")).toBe("claude://code/new?q=x");
  });
});
