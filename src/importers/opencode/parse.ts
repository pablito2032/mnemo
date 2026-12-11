import type { Conversation, Message, MessageKind, Role } from "../../core/types.ts";
import type { Db } from "../../db/connection.ts";

/*
 * Formato de la base de opencode (SQLite, versión 1.19), según lo observado en
 * una instalación real:
 *
 * - `session`: una fila por sesión. `parent_id` marca las sesiones hijas
 *   (subagentes); `directory` es la carpeta de trabajo y `time_created` /
 *   `time_updated` vienen en milisegundos.
 * - `message`: una fila por paso, con `data` en JSON: `role` y el modelo.
 * - `part`: el contenido de cada mensaje, también en JSON. Los tipos que se
 *   ven son `text`, `reasoning`, `tool`, `step-start` y `step-finish`; los
 *   `tool` traen la llamada y el resultado juntos (`state.input` y
 *   `state.output`). Lo que no se conoce se guarda como `other`.
 *
 * Se lee en solo lectura: Mnemo nunca escribe en la base de opencode.
 */

interface SessionRow {
  id: string;
  project_id: string | null;
  parent_id: string | null;
  title: string | null;
  slug: string | null;
  directory: string | null;
  path: string | null;
  version: string | null;
  model: string | null;
  agent: string | null;
  cost: number | null;
  time_created: number | null;
  time_updated: number | null;
  time_archived: number | null;
  project_worktree: string | null;
}

interface MessageRow {
  id: string;
  data: string;
}

interface PartRow {
  message_id: string;
  data: string;
}

interface MessageData {
  role?: string;
  modelID?: string;
  providerID?: string;
  agent?: string;
  time?: { created?: number; completed?: number };
}

interface PartData {
  type?: string;
  id?: string;
  text?: string;
  tool?: string;
  synthetic?: boolean;
  ignored?: boolean;
  filename?: string;
  url?: string;
  mime?: string;
  time?: { created?: number };
  state?: {
    status?: string;
    input?: unknown;
    output?: unknown;
    error?: string;
    metadata?: { output?: unknown };
  };
}

const SESSION_COLUMNS = `s.id, s.project_id, s.parent_id, s.title, s.slug, s.directory, s.path,
  s.version, s.model, s.agent, s.cost, s.time_created, s.time_updated, s.time_archived,
  p.worktree AS project_worktree`;

/** Sesiones de opencode, la más reciente primero. */
export function listSessions(db: Db): SessionRow[] {
  return db
    .prepare(
      `SELECT ${SESSION_COLUMNS}
       FROM session s LEFT JOIN project p ON p.id = s.project_id
       ORDER BY s.time_updated DESC, s.id`,
    )
    .all() as SessionRow[];
}

/** Convierte una sesión de opencode al formato común. Nunca escribe en la base de origen. */
export function parseSession(db: Db, session: SessionRow): Conversation {
  const messageRows = db
    .prepare(`SELECT id, data FROM message WHERE session_id = ? ORDER BY time_created, id`)
    .all(session.id) as MessageRow[];
  const partRows = db
    .prepare(`SELECT message_id, data FROM part WHERE session_id = ? ORDER BY time_created, id`)
    .all(session.id) as PartRow[];

  const partsByMessage = new Map<string, PartRow[]>();
  for (const part of partRows) {
    const list = partsByMessage.get(part.message_id);
    if (list) list.push(part);
    else partsByMessage.set(part.message_id, [part]);
  }

  const messages: Message[] = [];
  const models = new Set<string>();
  const providers = new Set<string>();

  for (const row of messageRows) {
    const message = parseJson<MessageData>(row.data);
    if (!message) continue;
    if (message.modelID) models.add(message.modelID);
    if (message.providerID) providers.add(message.providerID);

    const role = toRole(message.role);
    const messageCreatedAt = toIso(message.time?.created) ?? toIso(session.time_created);
    const isSidechain = session.parent_id !== null;

    (partsByMessage.get(row.id) ?? []).forEach((partRow, index) => {
      const part = parseJson<PartData>(partRow.data);
      if (!part) return;
      const partId = part.id ?? `${row.id}:${index}`;
      const createdAt = toIso(part.time?.created) ?? messageCreatedAt;
      messages.push(...convertPart(part, partId, { role, createdAt, isSidechain }));
    });
  }

  return {
    source: "opencode",
    externalId: session.id,
    title: session.title?.trim() || null,
    projectPath: session.directory?.trim() || session.project_worktree?.trim() || null,
    createdAt: toIso(session.time_created),
    updatedAt: toIso(session.time_updated),
    messages,
    metadata: buildMetadata(session, models, providers),
  };
}

/** Todas las sesiones, ya convertidas. */
export function readConversations(db: Db): Conversation[] {
  return listSessions(db).map((session) => parseSession(db, session));
}

interface MessageBase {
  role: Role;
  createdAt: string | null;
  isSidechain: boolean;
}

const toRole = (role?: string): Role =>
  role === "assistant" ? "assistant" : role === "user" ? "user" : "system";

/** Un tipo de mensaje de opencode puede dar más de uno acá (llamada y resultado de herramienta). */
function convertPart(part: PartData, partId: string, base: MessageBase): Message[] {
  const make = (externalId: string, kind: MessageKind, text: string, toolName: string | null = null): Message => ({
    externalId,
    role: base.role,
    kind,
    text,
    toolName,
    createdAt: base.createdAt,
    inMainThread: true,
    isSidechain: base.isSidechain,
  });

  switch (part.type) {
    case "text": {
      const text = part.text ?? "";
      if (!text.trim()) return [];
      // Lo inyectado por la app o descartado del contexto no es diálogo.
      return [make(partId, part.synthetic || part.ignored ? "meta" : "text", text)];
    }
    case "reasoning": {
      const text = part.text ?? "";
      return text.trim() ? [make(partId, "thinking", text)] : [];
    }
    case "tool":
      return convertTool(part, partId, make);
    case "file": {
      const label = part.filename ?? part.url ?? "";
      const isImage = (part.mime ?? "").startsWith("image/") || /^data:image\//.test(part.url ?? "");
      return [make(partId, isImage ? "image" : "other", label ? `[archivo ${label}]` : "[archivo]")];
    }
    // Estado interno de opencode: no aporta al visor.
    case "step-start":
    case "step-finish":
    case "snapshot":
    case "patch":
    case "agent":
    case "retry":
      return [];
    default:
      return [make(partId, "other", JSON.stringify(part))];
  }
}

function convertTool(
  part: PartData,
  partId: string,
  make: (externalId: string, kind: MessageKind, text: string, toolName?: string | null) => Message,
): Message[] {
  const toolName = part.tool ?? null;
  const state = part.state ?? {};
  const messages = [make(`${partId}:use`, "tool_use", JSON.stringify(state.input ?? {}), toolName)];

  if (state.status === "completed") {
    const output = renderOutput(state.output, state.metadata?.output);
    if (output.trim()) messages.push(make(`${partId}:result`, "tool_result", output, toolName));
  } else if (state.status === "error") {
    messages.push(make(`${partId}:result`, "tool_result", `[error] ${state.error ?? ""}`.trim(), toolName));
  }
  return messages;
}

/** La salida de una herramienta: el texto tal cual o, si es un objeto, en JSON. */
function renderOutput(value: unknown, fallback: unknown): string {
  if (typeof value === "string") return value;
  if (typeof fallback === "string") return fallback;
  if (value == null) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function buildMetadata(
  session: SessionRow,
  models: Set<string>,
  providers: Set<string>,
): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};
  if (models.size) metadata["models"] = [...models];
  if (providers.size) metadata["providers"] = [...providers];
  if (session.version) metadata["opencodeVersion"] = session.version;
  if (session.slug) metadata["slug"] = session.slug;
  if (session.agent) metadata["agent"] = session.agent;
  if (session.model) metadata["model"] = session.model;
  if (session.parent_id) metadata["parentId"] = session.parent_id;
  if (session.cost != null) metadata["cost"] = session.cost;
  const archived = toIso(session.time_archived);
  if (archived) metadata["archivedAt"] = archived;
  return metadata;
}

function parseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Milisegundos de opencode a ISO en UTC; null si no hay fecha válida. */
export function toIso(ms: number | null | undefined): string | null {
  return typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
