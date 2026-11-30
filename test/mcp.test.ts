import { beforeEach, describe, expect, it } from "vitest";
import { MATCH_END, MATCH_START } from "../src/core/api.ts";
import type { Conversation, Message, MessageKind, Role } from "../src/core/types.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { setHidden, upsertConversation } from "../src/db/repository.ts";
import { getMcpPageTokens, setMcpPageTokens } from "../src/db/settings.ts";
import { addToPack, createPack, setPackItemMode, updatePack } from "../src/db/packs.ts";
import { saveSummary } from "../src/db/summaries.ts";
import { boldMatches, getChat, getPack, listPacks, searchChats, ToolError } from "../src/mcp/tools.ts";

let n = 0;
const msg = (role: Role, text: string, kind: MessageKind = "text"): Message => ({
  externalId: `m${++n}`,
  role,
  kind,
  text,
  toolName: kind === "tool_use" ? "Bash" : null,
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

const search = (db: Db, query: string, extra: Partial<Parameters<typeof searchChats>[1]> = {}) =>
  searchChats(db, { query, scope: "dialog", limit: 10, offset: 0, ...extra });

describe("conector MCP", () => {
  let db: Db;
  const ids: Record<string, number> = {};
  const add = (c: Conversation) => {
    upsertConversation(db, c, null);
    ids[c.externalId] = (db.prepare(`SELECT id FROM conversations WHERE external_id = ?`).get(c.externalId) as { id: number }).id;
  };

  beforeEach(() => {
    db = openDb(":memory:");
    add(chat("girasol", [msg("user", "Hablemos del girasol"), msg("assistant", "El girasol sigue al sol.")]));
    add(chat("oculto", [msg("user", "Otro girasol secreto")]));
    setHidden(db, ids["oculto"]!, true);
    add(chat("vieja", [msg("user", "girasol en la sesión vieja")], { metadata: { continuedIn: "nueva" } }));
    add(chat("nueva", [msg("user", "girasol en la sesión vieja"), msg("user", "y sigue en la nueva")]));
    add(chat("herramientas", [msg("user", "corré las pruebas"), msg("assistant", '{"command":"npm test tulipán"}', "tool_use")]));
  });

  describe("search_chats", () => {
    it("no trae ocultos ni sesiones continuadas", () => {
      const text = search(db, "girasol");
      expect(text).toContain(`id ${ids["girasol"]} · **Chat girasol**`);
      expect(text).toContain(`id ${ids["nueva"]} · **Chat nueva**`);
      expect(text).not.toContain("Chat oculto");
      expect(text).not.toContain("Chat vieja");
      expect(text).toMatch(/^2 chats coinciden con "girasol"\./);
      expect(text).toContain("**girasol**");
    });

    it("busca en las herramientas solo con scope all", () => {
      expect(search(db, "tulipán")).toContain('Ningún chat coincide con "tulipán" en el diálogo');
      expect(search(db, "tulipán", { scope: "all" })).toContain("**Chat herramientas**");
    });

    it("pagina con offset y avisa cuántos faltan", () => {
      const first = search(db, "girasol", { limit: 1 });
      expect(first).toContain("(del 1 al 1)");
      expect(first).toContain("Hay 1 más: pedí search_chats con offset=1.");
      const second = search(db, "girasol", { limit: 1, offset: 1 });
      expect(second).toContain("(del 2 al 2)");
      expect(second).not.toContain("Hay ");
    });

    it("junta las negritas de palabras seguidas", () => {
      const marked = `${MATCH_START}paquetes${MATCH_END} ${MATCH_START}de${MATCH_END} memoria y ${MATCH_START}más${MATCH_END}`;
      expect(boldMatches(marked)).toBe("**paquetes de** memoria y **más**");
    });
  });

  describe("get_chat", () => {
    it("trae el diálogo sin herramientas, con la cabecera", () => {
      const text = getChat(db, { id: ids["herramientas"]!, from: 1 });
      expect(text).toMatch(/^# Chat herramientas\n\nClaude Code · C:\\proyectos\\demo · del \d\d\/10\/2026 al \d\d\/10\/2026 · id \d+/);
      expect(text).toContain("**Usuario:**\n\ncorré las pruebas");
      expect(text).not.toContain("tulipán");
      expect(text).not.toContain("Faltan");
    });

    it("no comparte un chat oculto ni inventa uno que no existe", () => {
      expect(() => getChat(db, { id: ids["oculto"]!, from: 1 })).toThrow(ToolError);
      expect(() => getChat(db, { id: ids["oculto"]!, from: 1 })).toThrow(/oculto/);
      expect(() => getChat(db, { id: 999999, from: 1 })).toThrow(/No hay ningún chat/);
    });

    it("trae una sesión continuada por id y dice dónde sigue", () => {
      const text = getChat(db, { id: ids["vieja"]!, from: 1 });
      expect(text).toContain(`Esta sesión sigue en la de id ${ids["nueva"]}`);
    });

    it("parte un chat largo en páginas entre mensajes", () => {
      setMcpPageTokens(db, 1000); // con 2,3 caracteres por token, ~2.300 caracteres
      const messages = Array.from({ length: 20 }, (_, i) => msg(i % 2 ? "assistant" : "user", `Mensaje ${i + 1}. ${"palabra ".repeat(40)}`));
      add(chat("largo", messages));
      const id = ids["largo"]!;

      const first = getChat(db, { id, from: 1 });
      expect(first.length).toBeLessThanOrEqual(1000 * 2.3);
      const next = Number(/from=(\d+)/.exec(first)![1]);
      expect(next).toBeGreaterThan(1);
      expect(first).toContain(`Mensajes 1 a ${next - 1} de 20.`);
      expect(first).toContain(`Mensaje ${next - 1}.`);
      expect(first).not.toContain(`Mensaje ${next}.`);

      // La página siguiente arranca nombrando a quién habla.
      const second = getChat(db, { id, from: next });
      expect(second).toMatch(new RegExp(`Mensajes ${next} a \\d+ de 20\\.\\n\\n\\*\\*(Usuario|Claude):\\*\\*\\n\\nMensaje ${next}\\.`));

      expect(() => getChat(db, { id, from: 21 })).toThrow(/se pasa/);
    });

    it("recorta un mensaje que solo no entra", () => {
      setMcpPageTokens(db, 1000);
      add(chat("enorme", [msg("user", "x".repeat(10000)), msg("assistant", "Respuesta corta")]));
      const text = getChat(db, { id: ids["enorme"]!, from: 1 });
      expect(text.length).toBeLessThanOrEqual(1000 * 2.3);
      expect(text).toContain("mensaje recortado: tenía");
      expect(text).toContain("from=2");
    });
  });

  describe("paquetes", () => {
    const pack = (name: string, keys: string[]) => {
      const p = createPack(db, name);
      addToPack(db, p.id, keys.map((k) => ids[k]!));
      return p.id;
    };

    it("list_packs dice que no hay paquetes", () => {
      expect(listPacks(db)).toMatch(/^No hay paquetes guardados/);
    });

    it("list_packs muestra cada paquete con sus chats, sin contar los ocultos", () => {
      const id = pack("Girasoles", ["girasol", "oculto", "herramientas"]);
      const text = listPacks(db);
      expect(text).toMatch(/^1 paquete guardado en Mnemo\./);
      expect(text).toMatch(new RegExp(`- id ${id} · \\*\\*Girasoles\\*\\* · 2 chats · ~\\d+ tokens · 1 oculto queda afuera · cambiado el \\d\\d/\\d\\d/\\d{4}`));
    });

    it("get_pack trae la cabecera neutra, la nota aparte y los chats sin ocultos, numerados sin huecos", () => {
      const id = pack("Girasoles", ["girasol", "oculto", "herramientas"]);
      updatePack(db, id, { note: "Seguí con el diseño" });
      const text = getPack(db, { id, from: 1 });
      expect(text).toMatch(new RegExp(`^# Paquete "Girasoles" · id ${id}\\n\\n2 chats · ~\\d+ tokens\\. De cada chat va solo el diálogo\\.`));
      expect(text).toContain("1 chat del paquete está oculto en Mnemo y no se comparte por el conector.");
      expect(text).toContain("## Nota del paquete\n\n> Seguí con el diseño");
      expect(text).toMatch(new RegExp(`## 1\\. Chat girasol\\n\\nClaude Code · .* · id ${ids["girasol"]}\\n\\n\\*\\*Usuario:\\*\\*`));
      expect(text).toContain("## 2. Chat herramientas");
      expect(text).not.toContain("secreto");
      expect(text).not.toContain("Te paso");
      expect(text).not.toContain("Lo que quiero ahora");
      expect(text).not.toContain("Faltan");
    });

    it("respeta el contenido del paquete y los resúmenes", () => {
      const id = pack("Mixto", ["girasol", "herramientas"]);
      updatePack(db, id, { content: "tools" });
      const { hash } = db.prepare(`SELECT content_hash AS hash FROM conversations WHERE id = ?`).get(ids["girasol"]) as { hash: string };
      saveSummary(db, ids["girasol"]!, { mode: "summary", text: "Se habló del girasol.", provider: "ollama", model: "x", language: "es", chunks: 1, contentHash: hash });
      setPackItemMode(db, id, ids["girasol"]!, "summary");
      const text = getPack(db, { id, from: 1 });
      expect(text).toContain('Los que dicen "Resumen" o "Solo lo útil" en su encabezado van resumidos');
      expect(text).toContain(`· Resumen · id ${ids["girasol"]}\n\nSe habló del girasol.`);
      expect(text).toContain("tulipán");
    });

    it("un híbrido trae el resumen y cómo pedir el chat entero; sin resumen va completo", () => {
      const id = pack("Híbrido", ["girasol", "herramientas"]);
      const { hash } = db.prepare(`SELECT content_hash AS hash FROM conversations WHERE id = ?`).get(ids["girasol"]) as { hash: string };
      saveSummary(db, ids["girasol"]!, { mode: "useful", text: "## Decisiones\n\nGirasol.", provider: "ollama", model: "x", language: "es", chunks: 1, contentHash: hash });
      setPackItemMode(db, id, ids["girasol"]!, "useful", true);
      setPackItemMode(db, id, ids["herramientas"]!, "summary", true);
      const text = getPack(db, { id, from: 1 });
      expect(text).toMatch(new RegExp(`### Decisiones\\n\\nGirasol\\.\\n\\n\\*Esto es un resumen\\. Si hace falta un detalle que no está acá, el chat entero \\(~\\d+ tokens\\) se trae con get_chat id=${ids["girasol"]}: preguntá antes de traerlo\\.\\*`));
      // El segundo no tiene resumen: va completo, sin la referencia.
      expect(text).toContain("corré las pruebas");
      expect(text.match(/Esto es un resumen/g)).toHaveLength(1);
      expect(listPacks(db)).toContain("1 resumidos · 1 con el chat entero a mano");
      // Apagar el híbrido saca la línea y deja el resumen.
      setPackItemMode(db, id, ids["girasol"]!, "useful", false);
      expect(getPack(db, { id, from: 1 })).not.toContain("Esto es un resumen");
    });

    it("una sesión que copia otra del paquete va una sola vez", () => {
      const id = pack("Cadena", ["vieja", "nueva"]);
      const text = getPack(db, { id, from: 1 });
      expect(text).toContain("1 chat ·");
      expect(text).toContain("## 1. Chat nueva");
      expect(text).not.toContain("Chat vieja");
    });

    it("pagina por chats enteros y deja como referencia el que no entra solo", () => {
      setMcpPageTokens(db, 1000); // ~2.300 caracteres por página
      for (const k of ["m1", "m2", "m3"]) add(chat(k, [msg("user", `Chat mediano ${k}. ${"palabra ".repeat(80)}`)]));
      add(chat("gigante", [msg("user", "y".repeat(10000))]));
      const id = pack("Grande", ["m1", "gigante", "m2", "m3"]);

      const first = getPack(db, { id, from: 1 });
      expect(first.length).toBeLessThanOrEqual(1000 * 2.3);
      expect(first).toContain("## 2. Chat gigante");
      expect(first).toContain("Este chat es parte del paquete, pero ocupa");
      expect(first).toContain(`traelo con get_chat id=${ids["gigante"]}`);
      expect(first).not.toContain("yyyy");
      const next = Number(/from=(\d+)/.exec(first)![1]);
      expect(first).toContain(`Chats 1 a ${next - 1} de 4.`);

      const second = getPack(db, { id, from: next });
      expect(second).toMatch(new RegExp(`^# Paquete "Grande" · id ${id}\\n\\nChats ${next} a`));
      expect(second).not.toContain("De cada chat va");
      expect(second).toContain(`## ${next}. Chat m`);

      expect(() => getPack(db, { id, from: 5 })).toThrow(/se pasa/);
      expect(() => getPack(db, { id: 999999, from: 1 })).toThrow(/No hay ningún paquete/);
    });
  });

  it("el tope por página es un ajuste con rango", () => {
    expect(getMcpPageTokens(db)).toBe(8000);
    expect(setMcpPageTokens(db, 500)).toBe(false);
    expect(setMcpPageTokens(db, 12000)).toBe(true);
    expect(getMcpPageTokens(db)).toBe(12000);
  });
});
