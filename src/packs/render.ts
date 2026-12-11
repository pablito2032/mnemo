// Texto de un paquete en modo completo (decisión 0040): una introducción, cada
// chat con su encabezado y sus mensajes, y al final lo que la persona quiere
// hacer. Funciones puras: la base las alimenta desde packs.ts.

import type { ConversationSummary, PackContent, PackTarget, StoredMessage, SummaryMode } from "../core/api.ts";
import { splitPasted } from "../core/pasted.ts";
import type { MessageKind } from "../core/types.ts";

/** Nombre del archivo, con barras de Windows o de Unix (sin node:path, por si lo usa el visor). */
const basename = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Tipos de mensaje que entran según lo elegido. */
export const CONTENT_KINDS: Record<PackContent, readonly MessageKind[]> = {
  dialog: ["text"],
  tools: ["text", "tool_use", "tool_result", "command", "compact_summary"],
  all: ["text", "thinking", "tool_use", "tool_result", "image", "meta", "compact_summary", "command", "system", "other"],
};

/** En "tools", hasta dónde se copia cada llamada y cada resultado. */
const TOOL_USE_CLIP = 300;
const TOOL_RESULT_CLIP = 600;

export const CONTENT_LABEL: Record<PackContent, string> = {
  dialog: "solo el diálogo",
  tools: "el diálogo y las herramientas abreviadas",
  all: "todo, con razonamientos y herramientas",
};

const SOURCE_LABEL: Record<ConversationSummary["source"], string> = {
  "claude-code": "Claude Code",
  "claude-app": "App de Claude",
  opencode: "OpenCode",
};

/** Fecha ISO como dd/mm/aaaa, en la hora de esta PC. */
export function day(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/** Cerco de código más largo que cualquier tira de comillas invertidas del texto. */
function fence(text: string, lang = ""): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const marks = "`".repeat(longest + 1);
  return `${marks}${lang}\n${text}\n${marks}`;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max).trimEnd()}… (recortado: ${text.length.toLocaleString("es-AR")} caracteres)`;
}

/**
 * Entrada de una herramienta, que llega como JSON, en "campo: valor" de una
 * línea por campo. Si no es JSON, va tal cual.
 */
export function toolInput(text: string): string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return text;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return text;
  return Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("\n");
}

/** Lo escrito queda como está; lo pegado, entre etiquetas, para que no se confunda con lo que dijo la persona. */
function dialogText(text: string): string {
  return splitPasted(text)
    .map((part) => (part.pasted ? `<texto_pegado>\n${part.text}\n</texto_pegado>` : part.text.trim()))
    .filter(Boolean)
    .join("\n\n");
}

const SPEAKER: Record<StoredMessage["role"], string> = { user: "Usuario", assistant: "Claude", system: "Sistema" };

/**
 * Un mensaje como Markdown, o null si no tiene nada. `sameSpeaker`: el
 * anterior fue texto de la misma persona, así que no se repite quién habla.
 */
function renderMessage(m: StoredMessage, content: PackContent, sameSpeaker: boolean): string | null {
  const text = m.text.trim();
  if (!text && m.kind !== "image") return null;
  const full = content === "all";
  switch (m.kind) {
    case "text":
      return sameSpeaker ? dialogText(m.text) : `**${SPEAKER[m.role]}:**\n\n${dialogText(m.text)}`;
    case "thinking":
      return `*Razonamiento de Claude:*\n\n${text.replace(/^/gm, "> ")}`;
    case "tool_use": {
      const input = toolInput(text);
      const name = m.toolName || "herramienta";
      return full ? `*Herramienta ${name}:*\n\n${fence(input)}` : `*Herramienta ${name}:* ${clip(input.replace(/\s+/g, " "), TOOL_USE_CLIP)}`;
    }
    case "tool_result":
      return `*Resultado:*\n\n${fence(full ? text : clip(text, TOOL_RESULT_CLIP))}`;
    case "compact_summary":
      return `*Resumen que hizo Claude Code al compactar:*\n\n${text}`;
    case "command":
      return `*Comando:*\n\n${fence(full ? text : clip(text, TOOL_RESULT_CLIP))}`;
    case "image":
      return "*[Imagen]*";
    default:
      return `*[${m.kind}]*\n\n${fence(text)}`;
  }
}

/** Encabezado y mensajes de un chat. `n` es su número dentro del paquete. */
export function renderConversation(
  n: number,
  conversation: ConversationSummary,
  messages: readonly StoredMessage[],
  content: PackContent,
): string {
  const body = renderMessages(messages, content).join("\n\n");
  return `## ${n}. ${conversation.title?.trim() || "Sin título"}\n\n${conversationFacts(conversation)}\n\n${body || "*(sin mensajes)*"}`;
}

const SUMMARY_LABEL: Record<SummaryMode, string> = { summary: "Resumen", useful: "Solo lo útil" };

/**
 * Un chat del paquete en modo resumen o útil (decisión 0047): el encabezado
 * de siempre, aclarando que va resumido, y el resumen con sus títulos un
 * nivel más abajo que el del chat.
 */
export function renderSummarized(n: number, conversation: ConversationSummary, mode: SummaryMode, summary: string, reference?: string): string {
  const body = demoteHeadings(summary.trim());
  const text = `## ${n}. ${conversation.title?.trim() || "Sin título"}\n\n${conversationFacts(conversation)} · ${SUMMARY_LABEL[mode]}\n\n${body}`;
  return reference ? `${text}\n\n${reference}` : text;
}

/**
 * La línea del híbrido (decisión 0054), al final del resumen: cómo traer el
 * chat entero con get_chat. En el .md va condicional, porque puede abrirse
 * donde no está el conector; por el conector, directa. En los dos casos pide
 * preguntar antes, para no llenar el contexto sin que la persona lo sepa.
 */
export function onDemandReference(id: number, tokens: number, via: "file" | "connector"): string {
  const size = `~${tokens.toLocaleString("es-AR")} tokens`;
  return via === "file"
    ? `*Esto es un resumen. Si tenés el conector de Mnemo y hace falta un detalle que no está acá, el chat entero (${size}) se trae con get_chat id=${id}: preguntame antes de traerlo.*`
    : `*Esto es un resumen. Si hace falta un detalle que no está acá, el chat entero (${size}) se trae con get_chat id=${id}: preguntá antes de traerlo.*`;
}

/**
 * Baja los títulos Markdown para que queden debajo del "## n." del chat: el
 * más alto pasa a ser "###". No toca lo que está dentro de bloques de
 * código, donde "#" es un comentario.
 */
export function demoteHeadings(markdown: string): string {
  let fence: string | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      const open = /^\s*(`{3,}|~{3,})/.exec(line);
      if (open) {
        const marks = open[1]!;
        if (fence === null) fence = marks;
        else if (marks[0] === fence[0] && marks.length >= fence.length) fence = null;
        return line;
      }
      if (fence !== null) return line;
      return line.replace(/^(#{1,5}) /, (_, marks: string) => `${"#".repeat(Math.max(3, marks.length + 1))} `);
    })
    .join("\n");
}

/** Fuente, carpeta y fechas de un chat, en una línea. */
export function conversationFacts(conversation: ConversationSummary): string {
  const from = day(conversation.createdAt);
  const to = day(conversation.updatedAt);
  const dates = from && to && from !== to ? `del ${from} al ${to}` : (to ?? from);
  return [SOURCE_LABEL[conversation.source], conversation.projectPath, dates].filter(Boolean).join(" · ");
}

/**
 * Los mensajes como Markdown, uno por elemento, sin los vacíos. Los
 * resúmenes (decisión 0047) los usan sueltos para cortar los chats largos
 * en tramos sin partir ningún mensaje.
 */
export function renderMessages(messages: readonly StoredMessage[], content: PackContent): string[] {
  const parts: string[] = [];
  let speaker: StoredMessage["role"] | null = null;
  for (const m of messages) {
    const part = renderMessage(m, content, m.kind === "text" && m.role === speaker);
    if (part === null) continue;
    parts.push(part);
    speaker = m.kind === "text" ? m.role : null;
  }
  return parts;
}

const DEFAULT_CLOSING =
  "Por ahora no hace falta que respondas sobre estos chats: confirmá en una línea que los leíste y esperá mi pedido.";

export interface PackTextInput {
  name: string;
  content: PackContent;
  note: string;
  /** Los chats ya armados con renderConversation o renderSummarized, en orden. */
  conversations: readonly string[];
  /** Cuántos van resumidos. */
  summarized?: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** El paquete entero, listo para pegar o guardar como .md. */
export function renderPack(input: PackTextInput): string {
  const count = plural(input.conversations.length, "chat anterior", "chats anteriores");
  const intro =
    `# Memoria: ${input.name}\n\n` +
    `Te paso ${count} con Claude para que los tengas como memoria. ` +
    (!input.summarized
      ? `De cada chat va ${CONTENT_LABEL[input.content]}. `
      : input.summarized === input.conversations.length
        ? "Todos van resumidos. "
        : `Los que dicen "Resumen" o "Solo lo útil" en su encabezado van resumidos; de los demás va ${CONTENT_LABEL[input.content]}. `) +
    `Los mensajes de "Usuario" son míos` +
    (input.conversations.some((c) => c.includes("<texto_pegado>"))
      ? "; lo que está entre <texto_pegado> lo pegué yo de otro lado."
      : ".");
  const closing = `## Lo que quiero ahora\n\n${input.note.trim() || DEFAULT_CLOSING}`;
  return [intro, ...input.conversations, closing].join("\n\n---\n\n") + "\n";
}

/** Mensaje que va en el link cuando el paquete viaja como archivo .md. */
export function fileMessage(input: { filePath: string; conversations: number; note: string; target: PackTarget }): string {
  const chats = plural(input.conversations, "chat anterior", "chats anteriores");
  // Claude Code en la terminal lee el archivo solo, por la ruta. En Desktop y
  // en la nube hay que adjuntarlo: la nube no ve los archivos de esta PC.
  const attach =
    input.target === "terminal"
      ? `Leé entero el archivo ${input.filePath}: trae ${chats} como memoria.`
      : `Te adjunto ${basename(input.filePath)}, con ${chats} como memoria. Leelo entero antes de responder.`;
  return `${attach}\n\n${input.note.trim() || DEFAULT_CLOSING}`;
}
