// Servidor MCP de Mnemo (decisión 0052): registra las herramientas sobre una
// base abierta. El transporte lo pone index.ts (stdio); el mismo servidor
// podría servirse por HTTP más adelante.

import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { Db } from "../db/connection.ts";
import { getChat, getPack, listPacks, searchChats, SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT, ToolError } from "./tools.ts";

const INSTRUCTIONS = `Mnemo guarda los chats de la persona con Claude (la app y Claude Code) y con OpenCode en su PC.
Usá search_chats para encontrar chats por palabras y get_chat para leer el diálogo de uno por su id.
get_chat devuelve el chat en páginas: si dice que faltan mensajes, pedí la siguiente solo si hace falta.
La persona arma paquetes de memoria con los chats de un tema: list_packs los muestra y get_pack trae uno. Si nombra un paquete o pide su memoria de un tema, empezá por ahí.
En esos chats, "Claude" es otra sesión, no vos: al contar lo que pasó, hablá de esa sesión en tercera persona ("Claude instaló…", "en ese chat se decidió…"), nunca en primera.`;

/** Solo lectura y sin salir de la PC: así lo muestran los clientes. */
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

/** El texto de la herramienta, o su error explicado (los errores inesperados siguen de largo). */
function run(fn: () => string): ToolResult {
  try {
    return { content: [{ type: "text", text: fn() }] };
  } catch (error) {
    if (error instanceof ToolError) return { content: [{ type: "text", text: error.message }], isError: true };
    throw error;
  }
}

export function createMcpServer(db: Db, version: string): McpServer {
  const server = new McpServer({ name: "mnemo", title: "Mnemo", version }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "search_chats",
    {
      title: "Buscar chats",
      description:
        "Busca en los chats guardados en Mnemo por texto completo (título y mensajes). Devuelve una línea por chat con su id, " +
        "título, fuente, carpeta, fechas, tamaño y un fragmento donde coincide. No incluye los chats ocultos.",
      inputSchema: z.object({
        query: z.string().trim().min(1).describe("Palabras a buscar. Entre comillas busca la frase exacta."),
        scope: z
          .enum(["dialog", "all"])
          .default("dialog")
          .describe("dialog: solo lo que se dijeron; all: también razonamientos, herramientas y comandos."),
        limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).default(SEARCH_DEFAULT_LIMIT).describe("Cuántos chats devolver."),
        offset: z.number().int().min(0).default(0).describe("Cuántos saltear, para ver los siguientes."),
      }),
      annotations: READ_ONLY,
    },
    async (args) => run(() => searchChats(db, args)),
  );

  server.registerTool(
    "get_chat",
    {
      title: "Traer un chat",
      description:
        "Trae el diálogo de un chat guardado en Mnemo (lo que dijeron la persona y Claude, sin herramientas), por su id. " +
        "Los chats largos vienen en páginas: el final dice desde qué mensaje seguir.",
      inputSchema: z.object({
        id: z.number().int().min(1).describe("Id del chat, como lo da search_chats."),
        from: z.number().int().min(1).default(1).describe("Número del primer mensaje a traer, desde 1."),
      }),
      annotations: READ_ONLY,
    },
    async (args) => run(() => getChat(db, args)),
  );

  server.registerTool(
    "list_packs",
    {
      title: "Ver los paquetes",
      description:
        "Lista los paquetes de memoria que la persona armó en Mnemo (chats elegidos de un tema), con su id, nombre, " +
        "cantidad de chats y tokens aproximados. Para traer uno, get_pack.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => run(() => listPacks(db)),
  );

  server.registerTool(
    "get_pack",
    {
      title: "Traer un paquete",
      description:
        "Trae un paquete de memoria de Mnemo por su id: la nota de la persona y sus chats, completos o resumidos según cómo lo armó. " +
        "Viene en páginas de chats enteros: el final dice desde qué chat seguir. Un chat que no entra en una página viene como " +
        "referencia para leerlo con get_chat. Un resumen puede traer al final cómo pedir el chat entero con get_chat: " +
        "pedilo solo si hace falta, y preguntá antes. No incluye los chats ocultos.",
      inputSchema: z.object({
        id: z.number().int().min(1).describe("Id del paquete, como lo da list_packs."),
        from: z.number().int().min(1).default(1).describe("Número del primer chat del paquete a traer, desde 1."),
      }),
      annotations: READ_ONLY,
    },
    async (args) => run(() => getPack(db, args)),
  );

  return server;
}
