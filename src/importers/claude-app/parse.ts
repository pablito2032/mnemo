import type { Conversation, Message, MessageKind } from "../../core/types.ts";

/*
 * Formato de `conversations.json` de la exportación oficial, según lo
 * observado en la exportación real del 2026-10-23:
 *
 * - Es un arreglo de chats con `uuid`, `name`, `summary` (resumen generado por
 *   Claude, solo en algunos), fechas y `chat_messages`.
 * - Cada mensaje trae `sender` (`human` | `assistant`), `content[]` con los
 *   bloques y un campo `text` que no sirve: repite los bloques de texto con
 *   relleno ("This block is not supported on your current device yet.") en
 *   lugar de cada herramienta. Por eso el texto se arma desde los bloques.
 * - Los mensajes forman un árbol con `parent_message_uuid`; ediciones y
 *   reintentos abren ramas. El primer mensaje cuelga de un id fijo
 *   (`00000000-0000-4000-8000-…`). Los chats anteriores a mayo de 2024 no
 *   tienen padres: son lineales.
 * - La exportación no dice qué rama estaba a la vista ni a qué proyecto
 *   pertenece cada chat.
 * - `attachments[]` trae el texto ya extraído de cada adjunto; `files[]`,
 *   solo uuid y nombre (las imágenes y los binarios no vienen).
 */

export interface RawConversation {
  uuid: string;
  name?: string | null;
  summary?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  chat_messages?: RawMessage[];
}

interface RawMessage {
  uuid: string;
  sender?: string;
  text?: string;
  content?: RawBlock[];
  attachments?: { file_name?: string; file_type?: string; extracted_content?: string }[];
  files?: { file_uuid?: string; file_name?: string | null }[];
  parent_message_uuid?: string | null;
  created_at?: string | null;
}

interface RawBlock {
  type?: string;
  text?: string;
  thinking?: string;
  truncated?: boolean;
  thinking_hidden?: boolean;
  summaries?: { summary?: string }[];
  name?: string;
  id?: string | null;
  input?: unknown;
  tool_use_id?: string | null;
  content?: unknown;
  is_error?: boolean;
  title?: string;
  file_uuid?: string;
  prompt?: string;
}

interface RawResultPart {
  type?: string;
  text?: string;
  title?: string;
  url?: string;
  name?: string;
  file_path?: string;
}

const ROOT_SENTINEL = "00000000-0000-4000-8000-";
const TITLE_FALLBACK_LENGTH = 80;

export function parseConversation(raw: RawConversation): Conversation {
  const rawMessages = raw.chat_messages ?? [];
  const mainThread = findMainThread(rawMessages);
  const fileNames = new Map<string, string>();
  for (const m of rawMessages) {
    for (const f of m.files ?? []) if (f.file_uuid && f.file_name) fileNames.set(f.file_uuid, f.file_name);
  }

  const toolNames = new Map<string, string>();
  const converted = rawMessages.map((m) => messageToMessages(m, mainThread.has(m.uuid), toolNames, fileNames));
  const parents = findParents(rawMessages, new Set(rawMessages.filter((_, i) => converted[i]?.length).map((m) => m.uuid)));
  const messages: Message[] = [];
  rawMessages.forEach((m, i) => {
    for (const message of converted[i] ?? []) messages.push({ ...message, nodeId: m.uuid, parentNodeId: parents.get(m.uuid) ?? null });
  });

  return {
    source: "claude-app",
    externalId: raw.uuid,
    title: pickTitle(raw, messages),
    projectPath: null,
    createdAt: raw.created_at ?? null,
    updatedAt: raw.updated_at ?? null,
    messages,
    metadata: buildMetadata(raw, rawMessages),
  };
}

/**
 * Hilo principal: el camino desde el mensaje más reciente hasta la raíz, que
 * es la última rama en la que se escribió. Si no hay árbol (chats viejos),
 * todo es hilo principal. Ver decisión 0022.
 */
function findMainThread(messages: RawMessage[]): Set<string> {
  const hasTree = messages.some((m) => m.parent_message_uuid);
  if (!hasTree) return new Set(messages.map((m) => m.uuid));

  const byUuid = new Map(messages.map((m) => [m.uuid, m]));
  let leaf: RawMessage | undefined;
  for (const m of messages) {
    // ISO 8601 en UTC: se puede comparar como texto. A igual fecha, gana el último.
    if (!leaf || (m.created_at ?? "") >= (leaf.created_at ?? "")) leaf = m;
  }

  const thread = new Set<string>();
  let current = leaf;
  while (current && !thread.has(current.uuid)) {
    thread.add(current.uuid);
    const parent = current.parent_message_uuid;
    current = parent && !parent.startsWith(ROOT_SENTINEL) ? byUuid.get(parent) : undefined;
  }
  return thread;
}

/**
 * Padre de cada mensaje en el árbol de ramas (decisión 0037). Los chats sin
 * árbol se encadenan en orden. Si un mensaje no dejó bloques guardados (vacío),
 * sus hijos cuelgan del ancestro más cercano que sí, para que el árbol de la
 * base no tenga huecos.
 */
function findParents(messages: RawMessage[], stored: Set<string>): Map<string, string | null> {
  const hasTree = messages.some((m) => m.parent_message_uuid);
  const rawParent = new Map<string, string | null>();
  messages.forEach((m, i) => {
    const parent = hasTree ? m.parent_message_uuid : messages[i - 1]?.uuid;
    rawParent.set(m.uuid, parent && !parent.startsWith(ROOT_SENTINEL) ? parent : null);
  });

  const parents = new Map<string, string | null>();
  for (const m of messages) {
    let parent = rawParent.get(m.uuid) ?? null;
    const seen = new Set<string>();
    while (parent !== null && !stored.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      parent = rawParent.get(parent) ?? null;
    }
    parents.set(m.uuid, parent);
  }
  return parents;
}

function messageToMessages(
  raw: RawMessage,
  inMainThread: boolean,
  toolNames: Map<string, string>,
  fileNames: Map<string, string>,
): Message[] {
  const role = raw.sender === "assistant" ? "assistant" : "user";
  const messages: Message[] = [];
  const push = (id: string, kind: MessageKind, text: string, toolName: string | null = null) => {
    if (!text.trim()) return;
    messages.push({
      externalId: `${raw.uuid}:${id}`,
      role,
      kind,
      text,
      toolName,
      createdAt: raw.created_at ?? null,
      inMainThread,
      isSidechain: false,
    });
  };

  // Los adjuntos van antes del texto, como se ven en la app.
  (raw.attachments ?? []).forEach((a, index) => {
    if (a.extracted_content?.trim()) push(`adjunto${index}`, "meta", `[adjunto: ${a.file_name ?? "sin nombre"}]\n${a.extracted_content}`);
  });

  const content = raw.content ?? [];
  if (content.length === 0) {
    // Sin bloques, el campo `text` es lo único que hay.
    push("0", "text", raw.text ?? "");
    return messages;
  }

  content.forEach((block, index) => {
    const converted = convertBlock(block, toolNames, fileNames);
    if (converted) push(String(index), converted.kind, converted.text, converted.toolName);
  });
  return messages;
}

function convertBlock(
  block: RawBlock,
  toolNames: Map<string, string>,
  fileNames: Map<string, string>,
): { kind: MessageKind; text: string; toolName: string | null } | null {
  const fileName = block.file_uuid ? fileNames.get(block.file_uuid) : undefined;
  switch (block.type) {
    case "text":
      return { kind: "text", text: block.text ?? "", toolName: null };
    case "thinking":
      // Si el razonamiento está oculto, el texto viene vacío y solo quedan
      // los resúmenes que la app muestra mientras piensa.
      if (!block.thinking?.trim() && block.summaries?.length) {
        return { kind: "thinking", text: block.summaries.map((s) => s.summary ?? "").join("\n"), toolName: null };
      }
      return { kind: "thinking", text: block.thinking ?? "", toolName: null };
    case "tool_use": {
      const name = block.name ?? null;
      if (block.id && name) toolNames.set(block.id, name);
      return { kind: "tool_use", text: JSON.stringify(block.input ?? {}), toolName: name };
    }
    case "tool_result": {
      const name = block.name ?? (block.tool_use_id ? (toolNames.get(block.tool_use_id) ?? null) : null);
      const text = renderToolResult(block.content);
      return { kind: "tool_result", text: block.is_error ? `[error] ${text}` : text, toolName: name };
    }
    case "image":
      return { kind: "image", text: `[imagen${fileName ? `: ${fileName}` : ""}]`, toolName: null };
    case "document":
      return { kind: "meta", text: `[documento: ${block.title ?? fileName ?? "sin nombre"}]`, toolName: null };
    case "injected_prompt_block":
      // Avisos que inyecta la app (por ejemplo, la fecha del día).
      return { kind: "meta", text: block.prompt ?? "", toolName: null };
    case "token_budget":
      return null;
    default:
      // Cualquier bloque nuevo: se guarda en JSON para no perderlo.
      return { kind: "other", text: JSON.stringify(block), toolName: null };
  }
}

function renderToolResult(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : JSON.stringify(content);
  return (content as RawResultPart[])
    .map((p) => {
      switch (p.type) {
        case "text":
          return p.text ?? "";
        case "knowledge":
          // Resultado de búsqueda web: título, dirección y extracto.
          return [p.title, p.url, p.text].filter(Boolean).join("\n");
        case "local_resource":
          return `[archivo: ${p.name ?? p.file_path ?? ""}]`;
        case "image":
          return "[imagen]";
        case "image_gallery":
          return "[galería de imágenes]";
        default:
          return JSON.stringify(p);
      }
    })
    .join("\n");
}

/** Nombre del chat > primer mensaje del usuario. */
function pickTitle(raw: RawConversation, messages: Message[]): string | null {
  if (raw.name?.trim()) return raw.name.trim();
  const first = messages.find((m) => m.role === "user" && m.kind === "text" && m.inMainThread);
  if (!first) return null;
  const oneLine = first.text.replace(/\s+/g, " ").trim();
  return oneLine.length > TITLE_FALLBACK_LENGTH ? `${oneLine.slice(0, TITLE_FALLBACK_LENGTH - 1)}…` : oneLine;
}

function buildMetadata(raw: RawConversation, messages: RawMessage[]): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};
  // Resumen que generó Claude: puede servir como resumen gratis en la etapa 5.
  if (raw.summary?.trim()) metadata["claudeSummary"] = raw.summary;

  const files = new Set<string>();
  let truncated = 0;
  let hidden = 0;
  for (const m of messages) {
    for (const f of m.files ?? []) if (f.file_name) files.add(f.file_name);
    for (const b of m.content ?? []) {
      if (b.type !== "thinking") continue;
      if (b.truncated) truncated++;
      if (b.thinking_hidden) hidden++;
    }
  }
  // Archivos subidos: la exportación solo trae el nombre.
  if (files.size) metadata["files"] = [...files];
  if (truncated) metadata["thinkingTruncated"] = truncated;
  if (hidden) metadata["thinkingHidden"] = hidden;
  return metadata;
}
