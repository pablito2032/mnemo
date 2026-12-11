// Las herramientas del conector MCP (decisión 0052), como funciones puras
// sobre la base: reciben los argumentos ya validados y devuelven el texto
// que lee Claude. server.ts las registra; las pruebas las llaman directo.
//
// Lo que nunca sale: los chats ocultos (decisión 0038). Las sesiones que
// otra continúa no aparecen en la búsqueda, porque la nueva ya las trae
// enteras (decisión 0036), pero se pueden traer por id.

import { MATCH_END, MATCH_START, type ConversationSummary, type Pack, type StoredMessage } from "../core/api.ts";
import { cleanSnippet } from "../core/snippet.ts";
import { estimateTokens } from "../core/tokens.ts";
import type { Db } from "../db/connection.ts";
import { getPack as findPack, includedIn, listPacks as allPacks, packEntries, renderCached } from "../db/packs.ts";
import { getConversation, getConversationSummaries, getMessages, searchConversations } from "../db/queries.ts";
import { getCharsPerToken, getMcpPageTokens } from "../db/settings.ts";
import { getSummary } from "../db/summaries.ts";
import { CONTENT_LABEL, conversationFacts, day, onDemandReference, renderMessages, renderSummarized } from "../packs/render.ts";

export const SEARCH_DEFAULT_LIMIT = 10;
export const SEARCH_MAX_LIMIT = 25;

/** Lo que dice cada herramienta cuando algo no se puede: va como error de la herramienta. */
export class ToolError extends Error {}

const number = (n: number) => n.toLocaleString("es-AR");
const title = (c: Pick<ConversationSummary, "title">) => c.title?.trim() || "Sin título";

export interface SearchChatsArgs {
  query: string;
  /** dialog: solo lo que se dijeron; all: también razonamientos y herramientas. */
  scope: "dialog" | "all";
  limit: number;
  offset: number;
}

/**
 * Busca como el visor por relevancia, en el hilo principal, sin ocultos ni
 * sesiones continuadas. Una línea por chat con lo necesario para elegir cuál
 * traer, y un fragmento con las coincidencias en negrita.
 */
export function searchChats(db: Db, args: SearchChatsArgs): string {
  const { total, items } = searchConversations(db, {
    query: args.query,
    sort: "relevance",
    mainThreadOnly: true,
    ...(args.scope === "dialog" ? { kinds: ["text" as const] } : {}),
    continued: false,
    sidechain: false,
    hidden: false,
    limit: args.limit,
    offset: args.offset,
  });
  if (!items.length) {
    return total
      ? `Hay ${number(total)} chats que coinciden con "${args.query}", pero ninguno a partir del ${number(args.offset + 1)}.`
      : `Ningún chat coincide con "${args.query}"${args.scope === "dialog" ? ' en el diálogo. Probá con scope "all" o con otras palabras.' : "."}`;
  }

  const first = args.offset + 1;
  const last = args.offset + items.length;
  const lines = [
    `${number(total)} ${total === 1 ? "chat coincide" : "chats coinciden"} con "${args.query}"${total > items.length ? ` (del ${first} al ${last})` : ""}. Para leer uno, usá get_chat con su id.`,
    "",
  ];
  for (const item of items) {
    const facts = [
      conversationFacts(item),
      `~${number(item.dialogTokenEstimate)} tokens de diálogo`,
      `${number(item.matches)} ${item.matches === 1 ? "coincidencia" : "coincidencias"}`,
    ];
    lines.push(`- id ${item.id} · **${title(item)}** · ${facts.join(" · ")}`);
    if (item.hit) {
      const snippet = boldMatches(cleanSnippet(item.hit.snippet, item.hit.kind));
      if (snippet) lines.push(`  > ${snippet}`);
    }
  }
  if (last < total) lines.push("", `Hay ${number(total - last)} más: pedí search_chats con offset=${last}.`);
  return lines.join("\n");
}

/** Las coincidencias en negrita, juntando las seguidas: "**paquetes de memoria**" y no una por palabra. */
export function boldMatches(snippet: string): string {
  return snippet
    .replace(new RegExp(`${MATCH_END}(\\s+)${MATCH_START}`, "g"), "$1")
    .replaceAll(MATCH_START, "**")
    .replaceAll(MATCH_END, "**");
}

export interface GetChatArgs {
  id: number;
  /** Número del primer mensaje del diálogo que se trae, desde 1. */
  from: number;
}

/**
 * El diálogo de un chat (rama principal, como los paquetes en modo
 * "Diálogo"), en páginas de hasta getMcpPageTokens tokens. Corta entre
 * mensajes; un mensaje que solo no entra se recorta y se avisa.
 */
export function getChat(db: Db, args: GetChatArgs): string {
  const conversation = getConversation(db, args.id);
  if (!conversation) throw new ToolError(`No hay ningún chat con id ${args.id}. Buscalo con search_chats.`);
  if (conversation.hidden) throw new ToolError(`El chat ${args.id} está oculto en Mnemo y no se comparte por el conector.`);

  const messages = getMessages(db, args.id, { mainThreadOnly: true, kinds: ["text"] }).filter((m) => m.text.trim());
  const total = messages.length;
  const charsPerToken = getCharsPerToken(db);
  const budget = getMcpPageTokens(db);

  const header = [`# ${title(conversation)}`, "", `${conversationFacts(conversation)} · id ${conversation.id}`, ""];
  header.push(`${number(total)} mensajes · ~${number(conversation.dialogTokenEstimate)} tokens de diálogo.`);
  if (conversation.continuedInId !== null) {
    header.push(`Esta sesión sigue en la de id ${conversation.continuedInId}, que la trae entera.`);
  }
  if (!total) return [...header, "", "*(sin mensajes de diálogo)*"].join("\n");
  if (args.from > total) {
    throw new ToolError(`El chat ${args.id} tiene ${number(total)} mensajes de diálogo; from=${args.from} se pasa.`);
  }

  const start = args.from - 1;
  // La cabecera y el aviso del final también cuentan para el tope.
  const page = takePage(messages.slice(start), budget * charsPerToken - header.join("\n").length - 300);
  const end = start + page.count;
  const parts = [...header];
  if (total > page.count) parts.push(`Mensajes ${number(start + 1)} a ${number(end)} de ${number(total)}.`);
  parts.push("", page.text);
  if (end < total) {
    const rest = messages.slice(end).reduce((sum, m) => sum + m.tokenEstimate, 0);
    parts.push("", "---", `Faltan ${number(total - end)} mensajes (~${number(rest)} tokens): pedí get_chat con id=${args.id} y from=${end + 1}.`);
  }
  return parts.join("\n");
}

/** Corte de un mensaje que no entra solo en una página. */
const CLIPPED = (chars: number) => `\n\n*(mensaje recortado: tenía ${number(chars)} caracteres y no entra en una sola respuesta)*`;

/**
 * Los primeros mensajes que entran en `maxChars`, armados como en los
 * paquetes. Recibe solo mensajes de texto no vacíos, así que cada uno da
 * exactamente una parte. Siempre trae al menos uno: si el primero no entra,
 * va recortado.
 */
export function takePage(messages: readonly StoredMessage[], maxChars: number): { text: string; count: number } {
  // De una vez: quién habla depende del mensaje anterior, y la página arranca nombrándolo.
  const parts = renderMessages(messages, "dialog");
  let count = 0;
  let length = 0;
  while (count < parts.length) {
    const next = length + (count ? 2 : 0) + parts[count]!.length;
    if (next > maxChars) break;
    length = next;
    count++;
  }
  if (count === 0 && parts.length) {
    const only = parts[0]!;
    return { text: only.slice(0, Math.max(0, maxChars - 200)).trimEnd() + CLIPPED(only.length), count: 1 };
  }
  return { text: parts.slice(0, count).join("\n\n"), count };
}

// Paquetes por el conector: los mismos chats y modos que el .md (decisión
// 0040), pero sin los ocultos, con una cabecera neutra (es Claude quien lo
// pide, no la persona quien lo pega) y en páginas que no parten chats.

/** Un chat del paquete tal como lo entrega el conector. */
interface PackPiece {
  conversation: ConversationSummary;
  /** Ya armado con su número: "## n. Título", los datos y el cuerpo. */
  text: string;
  tokens: number;
  summarized: boolean;
  /** Resumido y con la referencia al chat entero (decisión 0054). */
  hybrid: boolean;
}

interface McpPack {
  pack: Pack;
  pieces: PackPiece[];
  /** Chats del paquete que no salen por estar ocultos (decisión 0038). */
  hidden: number;
}

/**
 * Arma los chats del paquete como buildPack: en orden, resumidos si su modo
 * lo pide y el resumen existe, y sin las sesiones que ya copia otra del
 * paquete (decisión 0036). Los ocultos se sacan antes, así la numeración no
 * tiene huecos y una sesión vieja vuelve si la que la continúa está oculta.
 */
function mcpPack(db: Db, packId: number): McpPack | undefined {
  const pack = findPack(db, packId);
  if (!pack) return undefined;
  const entries = packEntries(db, packId);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const all = getConversationSummaries(db, entries.map((e) => e.id));
  const visible = all.filter((c) => !c.hidden);
  const included = includedIn(db, visible);
  const charsPerToken = getCharsPerToken(db);

  const pieces: PackPiece[] = [];
  for (const conversation of visible) {
    if (included.has(conversation.id)) continue;
    const n = pieces.length + 1;
    const { mode = "full", onDemand = false } = byId.get(conversation.id) ?? {};
    const stored = mode === "summary" || mode === "useful" ? getSummary(db, conversation.id, mode) : undefined;
    // Híbrido (decisión 0054): el resumen invita a traer el chat entero con get_chat.
    const hybrid = Boolean(stored) && onDemand;
    const reference = hybrid ? onDemandReference(conversation.id, conversation.dialogTokenEstimate, "connector") : undefined;
    const rendered = stored ? renderSummarized(n, conversation, mode as "summary" | "useful", stored.text, reference) : renderCached(db, n, conversation, pack.content);
    const text = withId(rendered, conversation.id);
    pieces.push({ conversation, text, tokens: estimateTokens(text, charsPerToken), summarized: Boolean(stored), hybrid });
  }
  return { pack, pieces, hidden: all.length - visible.length };
}

/**
 * Suma el id a la línea de datos del chat ("## n. Título", línea en blanco,
 * datos), para que Claude pueda pedirlo con get_chat. El .md no lo lleva.
 */
function withId(text: string, id: number): string {
  const titleEnd = text.indexOf("\n\n");
  const factsEnd = text.indexOf("\n\n", titleEnd + 2);
  if (titleEnd < 0) return text;
  const end = factsEnd < 0 ? text.length : factsEnd;
  return `${text.slice(0, end)} · id ${id}${text.slice(end)}`;
}

const chats = (n: number) => `${number(n)} ${n === 1 ? "chat" : "chats"}`;
const sum = (pieces: readonly PackPiece[]) => pieces.reduce((total, p) => total + p.tokens, 0);
const hiddenNote = (n: number) =>
  n === 1 ? "1 chat del paquete está oculto en Mnemo y no se comparte por el conector." : `${number(n)} chats del paquete están ocultos en Mnemo y no se comparten por el conector.`;

/** Los paquetes guardados, el usado o cambiado más reciente primero, con lo que ocuparía cada uno. */
export function listPacks(db: Db): string {
  const packs = allPacks(db);
  if (!packs.length) return "No hay paquetes guardados en Mnemo. Se arman desde la app, en el panel del paquete.";
  const lines = [`${number(packs.length)} ${packs.length === 1 ? "paquete guardado" : "paquetes guardados"} en Mnemo. Para traer uno, usá get_pack con su id.`, ""];
  for (const summary of packs) {
    const built = mcpPack(db, summary.id);
    if (!built) continue;
    const facts = [chats(built.pieces.length), `~${number(sum(built.pieces))} tokens`];
    const summarized = built.pieces.filter((p) => p.summarized).length;
    if (summarized) facts.push(`${number(summarized)} resumidos`);
    const hybrid = built.pieces.filter((p) => p.hybrid).length;
    if (hybrid) facts.push(`${number(hybrid)} con el chat entero a mano`);
    if (built.hidden) facts.push(`${number(built.hidden)} ${built.hidden === 1 ? "oculto queda" : "ocultos quedan"} afuera`);
    const changed = day(summary.updatedAt);
    if (changed) facts.push(`cambiado el ${changed}`);
    lines.push(`- id ${summary.id} · **${summary.name}** · ${facts.join(" · ")}`);
  }
  return lines.join("\n");
}

export interface GetPackArgs {
  id: number;
  /** Número del primer chat del paquete que se trae, desde 1. */
  from: number;
}

/** Lo que va entre dos chats, como en renderPack. */
const PIECE_SEPARATOR = "\n\n---\n\n";

/**
 * Un paquete en páginas de hasta getMcpPageTokens tokens. La primera trae la
 * cabecera y la nota; cada página trae chats enteros. Un chat que no entra
 * solo en una página va como referencia para leerlo con get_chat (decisión
 * 0053): así Claude decide si lo necesita.
 */
export function getPack(db: Db, args: GetPackArgs): string {
  const built = mcpPack(db, args.id);
  if (!built) throw new ToolError(`No hay ningún paquete con id ${args.id}. Mirá los que hay con list_packs.`);
  const { pack, pieces, hidden } = built;
  const total = pieces.length;
  if (total && args.from > total) {
    throw new ToolError(`El paquete ${args.id} tiene ${chats(total)}; from=${args.from} se pasa.`);
  }

  const summarized = pieces.filter((p) => p.summarized).length;
  const intro = [`# Paquete "${pack.name}" · id ${pack.id}`, ""];
  intro.push(
    `${chats(total)} · ~${number(sum(pieces))} tokens. ` +
      (!summarized
        ? `De cada chat va ${CONTENT_LABEL[pack.content]}.`
        : summarized === total
          ? "Todos van resumidos."
          : `Los que dicen "Resumen" o "Solo lo útil" en su encabezado van resumidos; de los demás va ${CONTENT_LABEL[pack.content]}.`),
  );
  if (hidden) intro.push(hiddenNote(hidden));
  intro.push(
    "",
    'Son chats anteriores de la persona con Claude, que juntó en este paquete como memoria. "Usuario" es la persona; lo que está entre <texto_pegado> lo pegó de otro lado.',
  );
  if (pack.note.trim()) {
    intro.push(
      "",
      "## Nota del paquete",
      "",
      pack.note.trim().replace(/^/gm, "> "),
      "",
      "*La persona la escribió para cuando abre un chat nuevo con este paquete. Si en este chat pide otra cosa, manda lo que pide ahora.*",
    );
  }
  if (!total) return [...intro, "", "*(el paquete no tiene chats para compartir)*"].join("\n");

  // Lo que entra de chats en cualquier página: la primera, con la cabecera, es la más chica.
  const room = getMcpPageTokens(db) * getCharsPerToken(db) - intro.join("\n").length - 400;
  const start = args.from - 1;
  const texts: string[] = [];
  let length = 0;
  let end = start;
  while (end < total) {
    const piece = pieces[end]!;
    const text = piece.text.length > room ? reference(end + 1, piece, pack) : piece.text;
    const next = length + (texts.length ? PIECE_SEPARATOR.length : 0) + text.length;
    if (texts.length && next > room) break;
    texts.push(text);
    length = next;
    end++;
  }

  const parts = start === 0 ? [...intro] : [`# Paquete "${pack.name}" · id ${pack.id}`];
  if (end - start < total) parts.push("", `Chats ${number(start + 1)} a ${number(end)} de ${number(total)}.`);
  parts.push("", texts.join(PIECE_SEPARATOR));
  if (end < total) {
    parts.push("", "---", `Faltan ${chats(total - end)} (~${number(sum(pieces.slice(end)))} tokens): pedí get_pack con id=${pack.id} y from=${end + 1}.`);
  }
  return parts.join("\n");
}

/** Un chat que no entra en una página: sus datos y cómo leerlo aparte. */
function reference(n: number, piece: PackPiece, pack: Pack): string {
  const { conversation } = piece;
  const onlyDialog = !piece.summarized && pack.content !== "dialog" ? " (get_chat trae solo el diálogo)" : "";
  return (
    `## ${n}. ${title(conversation)}\n\n${conversationFacts(conversation)} · id ${conversation.id}\n\n` +
    `*Este chat es parte del paquete, pero ocupa ~${number(piece.tokens)} tokens y no entra en una respuesta: traelo con get_chat id=${conversation.id} si hace falta${onlyDialog}.*`
  );
}
