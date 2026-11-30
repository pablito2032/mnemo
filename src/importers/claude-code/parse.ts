import { markPasted, unmarkPasted } from "../../core/pasted.ts";
import type { Conversation, Message, MessageKind } from "../../core/types.ts";

/*
 * Formato de una sesión de Claude Code (JSONL, una entrada por línea), según
 * lo observado en archivos reales de la versión 2.1:
 *
 * - `user`, `assistant` y `system` son los mensajes. Se encadenan con
 *   `parentUuid`, y la cadena pasa también por entradas `attachment`.
 * - Tras una compactación, el `compact_boundary` arranca con `parentUuid:
 *   null`. Su `logicalParentUuid` no es confiable (a veces apunta a una
 *   entrada posterior), así que el hilo anterior se retoma desde el último
 *   mensaje escrito antes del límite.
 * - Cada bloque de una respuesta del asistente viene en su propia línea, con
 *   el mismo `message.id`. Con herramientas en paralelo, esos bloques y sus
 *   resultados quedan como ramas hermanas de la cadena.
 * - Un rewind o una edición deja ramas abandonadas en el mismo archivo.
 * - `agent-name` (nombre puesto a mano) y `ai-title` dan el título;
 *   `continued-in` enlaza con la sesión que la continúa.
 * - El resto (`attachment`, `mode`, `file-history-*`, `api-request*`…) es
 *   estado interno de la app y se ignora.
 */

interface RawEntry {
  type?: string;
  subtype?: string;
  uuid?: string;
  parentUuid?: string | null;
  isSidechain?: boolean;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  timestamp?: string;
  cwd?: string;
  gitBranch?: string;
  version?: string;
  slug?: string;
  content?: unknown;
  message?: { id?: string; role?: string; model?: string; content?: unknown };
  aiTitle?: string;
  agentName?: string;
  customTitle?: string;
  continuedInSessionId?: string;
}

interface RawBlock {
  type?: string;
  text?: string;
  thinking?: string;
  name?: string;
  tool_name?: string;
  id?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
  source?: { media_type?: string };
}

const MESSAGE_TYPES = new Set(["user", "assistant", "system"]);
const COMMAND_PREFIX = /^\s*<(command-name|command-message|local-command-stdout|local-command-stderr|local-command-caveat)>/;
// Un `! comando` y su salida: los escribe el usuario, pero no son diálogo.
const BASH_PREFIX = /^\s*<(bash-input|bash-stdout|bash-stderr)>/;
// Aviso automático de una tarea en segundo plano, aunque llegue como mensaje del usuario.
const NOTIFICATION_PREFIX = /^\s*<task-notification>/;
const TITLE_FALLBACK_LENGTH = 80;

export interface ParseResult {
  conversation: Conversation;
  /** Líneas que no eran JSON válido (por ejemplo, la última a medio escribir). */
  invalidLines: number;
}

export function parseSession(sessionId: string, content: string): ParseResult {
  const entries: RawEntry[] = [];
  let invalidLines = 0;
  for (const line of content.split("\n")) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line) as RawEntry);
    } catch {
      invalidLines++;
    }
  }

  const messageEntries = entries.filter(
    (e): e is RawEntry & { uuid: string } => MESSAGE_TYPES.has(e.type ?? "") && typeof e.uuid === "string",
  );
  const mainThread = findMainThread(entries);

  const toolNames = new Map<string, string>();
  const messages: Message[] = [];
  for (const entry of messageEntries) {
    messages.push(...entryToMessages(entry, mainThread.has(entry.uuid), toolNames));
  }

  return {
    conversation: {
      source: "claude-code",
      externalId: sessionId,
      title: pickTitle(entries, messages),
      projectPath: messageEntries.find((e) => e.cwd)?.cwd ?? null,
      ...timeRange(messageEntries),
      messages,
      metadata: buildMetadata(entries, messageEntries),
    },
    invalidLines,
  };
}

/**
 * Arma el hilo principal: recorre hacia atrás desde el último mensaje y, en
 * cada compactación, sigue desde el último mensaje anterior al límite.
 * Después suma las ramas hermanas que no son rewinds: bloques de una misma
 * respuesta, resultados de herramientas en paralelo y avisos del sistema.
 * Lo que queda afuera son ramas abandonadas.
 */
function findMainThread(entries: RawEntry[]): Set<string> {
  const linked = entries.filter((e): e is RawEntry & { uuid: string } => typeof e.uuid === "string");
  const byUuid = new Map(linked.map((e) => [e.uuid, e]));
  const isDialog = (e: RawEntry) => !e.isSidechain && (e.type === "user" || e.type === "assistant");
  const thread = new Set<string>();

  let limit = linked.length;
  while (limit > 0) {
    const leaf = linked.slice(0, limit).findLast((e) => isDialog(e) && !thread.has(e.uuid));
    let current = leaf;
    let root = leaf;
    while (current && !thread.has(current.uuid)) {
      thread.add(current.uuid);
      root = current;
      current = current.parentUuid ? byUuid.get(current.parentUuid) : undefined;
    }
    if (root?.type !== "system" || root.subtype !== "compact_boundary") break;
    limit = linked.indexOf(root);
  }

  const threadMessageIds = new Set<string>();
  for (const e of linked) if (thread.has(e.uuid) && e.message?.id) threadMessageIds.add(e.message.id);

  // En orden de archivo los padres van antes que los hijos, así que una
  // pasada alcanza para encadenar bloque → resultado.
  for (const e of linked) {
    if (thread.has(e.uuid) || !e.parentUuid || !thread.has(e.parentUuid) || e.isSidechain) continue;
    const sameResponse = e.type === "assistant" && e.message?.id !== undefined && threadMessageIds.has(e.message.id);
    // Los avisos del sistema (away_summary, etc.) cuelgan del hilo sin abrir rama.
    if (sameResponse || isToolResultOnly(e) || e.type === "system") thread.add(e.uuid);
  }
  return thread;
}

function isToolResultOnly(entry: RawEntry): boolean {
  const content = entry.message?.content;
  return (
    entry.type === "user" &&
    Array.isArray(content) &&
    content.length > 0 &&
    (content as RawBlock[]).every((b) => b.type === "tool_result")
  );
}

function entryToMessages(
  entry: RawEntry & { uuid: string },
  inMainThread: boolean,
  toolNames: Map<string, string>,
): Message[] {
  const base = {
    createdAt: entry.timestamp ?? null,
    inMainThread,
    isSidechain: entry.isSidechain === true,
  };
  const make = (index: number, role: Message["role"], kind: MessageKind, text: string, toolName: string | null = null): Message => ({
    externalId: `${entry.uuid}:${index}`,
    role,
    kind,
    text,
    toolName,
    ...base,
  });

  if (entry.type === "system") {
    // `turn_duration` y similares no traen texto: no aportan.
    return typeof entry.content === "string" && entry.content.trim()
      ? [make(0, "system", "system", entry.content)]
      : [];
  }

  const role = entry.type === "assistant" ? "assistant" : "user";
  const content = entry.message?.content;

  if (typeof content === "string") {
    if (!content.trim()) return [];
    const kind = role === "user" ? userTextKind(entry, content) : "text";
    return [make(0, role, kind, role === "user" && kind === "text" ? markPasted(content) : content)];
  }
  if (!Array.isArray(content)) return [];

  const messages: Message[] = [];
  (content as RawBlock[]).forEach((block, index) => {
    const converted = convertBlock(block, entry, toolNames);
    if (converted && converted.text.trim()) {
      messages.push(make(index, role, converted.kind, converted.text, converted.toolName));
    }
  });
  return messages;
}

function userTextKind(entry: RawEntry, text: string): MessageKind {
  if (entry.isCompactSummary) return "compact_summary";
  if (entry.isMeta) return "meta";
  if (COMMAND_PREFIX.test(text) || BASH_PREFIX.test(text)) return "command";
  if (NOTIFICATION_PREFIX.test(text)) return "system";
  return "text";
}

function convertBlock(
  block: RawBlock,
  entry: RawEntry,
  toolNames: Map<string, string>,
): { kind: MessageKind; text: string; toolName: string | null } | null {
  switch (block.type) {
    case "text": {
      const text = block.text ?? "";
      const kind = entry.type === "user" ? userTextKind(entry, text) : "text";
      return { kind, text: entry.type === "user" && kind === "text" ? markPasted(text) : text, toolName: null };
    }
    case "thinking":
      return { kind: "thinking", text: block.thinking ?? "", toolName: null };
    case "redacted_thinking":
      return null;
    case "image":
      return { kind: "image", text: `[imagen${block.source?.media_type ? ` ${block.source.media_type}` : ""}]`, toolName: null };
    case "tool_use":
    case "server_tool_use": {
      const name = block.name ?? null;
      if (block.id && name) toolNames.set(block.id, name);
      return { kind: "tool_use", text: JSON.stringify(block.input ?? {}), toolName: name };
    }
    case "tool_result": {
      const name = block.tool_use_id ? (toolNames.get(block.tool_use_id) ?? null) : null;
      const text = renderToolResult(block.content);
      return { kind: "tool_result", text: block.is_error ? `[error] ${text}` : text, toolName: name };
    }
    default:
      // Resultados de herramientas del servidor (web_search_tool_result, etc.)
      // y cualquier bloque nuevo: se guarda en JSON para no perderlo.
      if (block.type?.endsWith("_tool_result")) {
        return { kind: "tool_result", text: JSON.stringify(block.content ?? block), toolName: block.type };
      }
      return { kind: "other", text: JSON.stringify(block), toolName: null };
  }
}

function renderToolResult(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : JSON.stringify(content);
  return (content as RawBlock[])
    .map((b) => {
      if (b.type === "text") return b.text ?? "";
      if (b.type === "image") return "[imagen]";
      if (b.type === "tool_reference") return `[herramienta ${b.tool_name ?? b.name ?? ""}]`;
      return JSON.stringify(b);
    })
    .join("\n");
}

/** Nombre puesto a mano > título generado > primer mensaje del usuario. */
function pickTitle(entries: RawEntry[], messages: Message[]): string | null {
  const named = entries.findLast((e) => e.type === "agent-name" && e.agentName)?.agentName
    ?? entries.findLast((e) => e.type === "custom-title" && e.customTitle)?.customTitle;
  if (named) return named;

  const aiTitle = entries.findLast((e) => e.type === "ai-title" && e.aiTitle)?.aiTitle;
  if (aiTitle) return aiTitle;

  for (const m of messages) {
    if (m.role !== "user" || !m.inMainThread) continue;
    const candidate = m.kind === "text" ? textTitle(m.text) : m.kind === "command" ? commandTitle(m.text) : null;
    if (!candidate) continue;
    const oneLine = candidate.replace(/\s+/g, " ").trim();
    if (!oneLine) continue;
    return oneLine.length > TITLE_FALLBACK_LENGTH ? `${oneLine.slice(0, TITLE_FALLBACK_LENGTH - 1)}…` : oneLine;
  }
  return null;
}

/** Del texto pegado se deja el contenido, sin las marcas. */
function textTitle(text: string): string {
  return unmarkPasted(text).trim();
}

/**
 * Un `!` se muestra como `! comando`, y su salida no sirve. Un comando con
 * argumentos (`/implement 005-stock`) describe la sesión; uno sin argumentos, no.
 */
function commandTitle(text: string): string | null {
  const bash = /^\s*<bash-input>([\s\S]*?)<\/bash-input>/.exec(text);
  if (bash) return `! ${bash[1]}`;
  const name = /<command-name>([^<]*)<\/command-name>/.exec(text)?.[1]?.trim();
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim();
  if (!name || !args) return null;
  return `${name.startsWith("/") ? name : `/${name}`} ${args}`;
}

function timeRange(entries: RawEntry[]): { createdAt: string | null; updatedAt: string | null } {
  let createdAt: string | null = null;
  let updatedAt: string | null = null;
  for (const { timestamp } of entries) {
    if (!timestamp) continue;
    // ISO 8601 en UTC: se puede comparar como texto.
    if (!createdAt || timestamp < createdAt) createdAt = timestamp;
    if (!updatedAt || timestamp > updatedAt) updatedAt = timestamp;
  }
  return { createdAt, updatedAt };
}

function buildMetadata(entries: RawEntry[], messageEntries: RawEntry[]): Record<string, unknown> {
  const models = new Set<string>();
  for (const e of messageEntries) {
    const model = e.message?.model;
    if (model && !model.startsWith("<")) models.add(model);
  }
  const last = messageEntries.at(-1);
  const metadata: Record<string, unknown> = { models: [...models] };
  if (last?.gitBranch) metadata["gitBranch"] = last.gitBranch;
  if (last?.version) metadata["claudeCodeVersion"] = last.version;
  if (last?.slug) metadata["slug"] = last.slug;
  const continuedIn = entries.findLast((e) => e.type === "continued-in")?.continuedInSessionId;
  if (continuedIn) metadata["continuedIn"] = continuedIn;
  return metadata;
}
