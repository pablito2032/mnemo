import type { Conversation, Message, MessageKind, Role } from "../../core/types.ts";
import type { Db } from "../../db/connection.ts";

/*
 * Formato de la base de opencode (SQLite), según lo observado en una
 * instalación real. Hay dos esquemas conviviendo:
 *
 * - El de la versión 1.19: `session`, `message` y `part`, con `data` en JSON
 *   (`role`, `modelID`, `providerID`); los `tool` traen la llamada y el
 *   resultado juntos (`state.input` y `state.output`).
 * - El de la versión 2.5: `session_v2`, `session_message` y `session_part`.
 *   El rol va en la columna `type` del mensaje, el modelo en
 *   `data.model.{id,providerID}`, el texto del usuario en `data.text` (sin
 *   fila en `session_part`) y las herramientas nombran con `name` y traen la
 *   salida en `state.content`. Las sesiones migradas están en los dos
 *   esquemas: se juntan por id y, por mensaje, valen primero las partes
 *   viejas (más completas) y después las nuevas.
 *
 * En los dos, `parent_id` marca las sesiones hijas (subagentes); `directory`
 * es la carpeta de trabajo y `time_created` / `time_updated` vienen en
 * milisegundos. Los tipos de parte que se ven son `text`, `reasoning`,
 * `tool`, `step-start` y `step-finish`; lo que no se conoce se guarda como
 * `other`.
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

interface V2MessageRow extends MessageRow {
  type: string;
  seq: number;
  time_created: number | null;
}

interface PartRow {
  message_id: string;
  data: string;
  /** Solo en el esquema nuevo: tipo y llamada, por si el JSON no los trae. */
  type?: string | null;
  call_id?: string | null;
}

interface MessageData {
  role?: string;
  modelID?: string;
  providerID?: string;
  model?: { id?: string; providerID?: string };
  agent?: string;
  text?: string;
  summary?: string;
  files?: unknown[];
  time?: { created?: number; completed?: number };
}

interface PartData {
  type?: string;
  id?: string;
  text?: string;
  tool?: string;
  /** En el esquema nuevo el nombre de la herramienta va en `name`. */
  name?: string;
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
    /** En el esquema nuevo la salida va como contenidos: `[{type:"text",text}]`. */
    content?: unknown;
    error?: string;
    metadata?: { output?: unknown };
  };
}

const SESSION_COLUMNS = `s.id, s.project_id, s.parent_id, s.title, s.slug, s.directory, s.path,
  s.version, s.model, s.agent, s.cost, s.time_created, s.time_updated, s.time_archived,
  p.worktree AS project_worktree`;

const hasTable = (db: Db, name: string): boolean =>
  db.prepare(`SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) !== undefined;

/** Sesiones de opencode, la más reciente primero. Junta el esquema viejo y el nuevo por id. */
export function listSessions(db: Db): SessionRow[] {
  const byId = new Map<string, SessionRow>();
  const put = (row: SessionRow, overlay: boolean) => {
    const current = byId.get(row.id);
    if (!current) {
      byId.set(row.id, { ...row });
      return;
    }
    if (overlay) {
      for (const [key, value] of Object.entries(row)) {
        if (value !== null && value !== undefined) (current as unknown as Record<string, unknown>)[key] = value;
      }
    }
    current.time_updated = Math.max(current.time_updated ?? 0, row.time_updated ?? 0) || null;
    const created = [current.time_created, row.time_created].filter((n): n is number => typeof n === "number" && n > 0);
    if (created.length) current.time_created = Math.min(...created);
  };
  const read = (table: string, overlay: boolean) => {
    const rows = db
      .prepare(
        `SELECT ${SESSION_COLUMNS}
         FROM ${table} s LEFT JOIN project p ON p.id = s.project_id`,
      )
      .all() as SessionRow[];
    for (const row of rows) put(row, overlay);
  };
  if (hasTable(db, "session")) read("session", false);
  if (hasTable(db, "session_v2")) read("session_v2", true);
  return [...byId.values()].sort((a, b) => (b.time_updated ?? 0) - (a.time_updated ?? 0) || a.id.localeCompare(b.id));
}

/** La última actualización entre los dos esquemas; null si no hay ninguno. */
export function maxSessionUpdated(db: Db): number | null {
  let max: number | null = null;
  for (const table of ["session", "session_v2"]) {
    if (!hasTable(db, table)) continue;
    const row = db.prepare(`SELECT MAX(time_updated) AS max FROM ${table}`).get() as { max: number | null } | undefined;
    if (typeof row?.max === "number") max = max === null ? row.max : Math.max(max, row.max);
  }
  return max;
}

interface MergedMessage {
  id: string;
  legacy?: MessageRow;
  v2?: V2MessageRow;
}

/** Convierte una sesión de opencode al formato común. Nunca escribe en la base de origen. */
export function parseSession(db: Db, session: SessionRow): Conversation {
  const legacyMessages: MessageRow[] = hasTable(db, "message")
    ? (db.prepare(`SELECT id, data FROM message WHERE session_id = ? ORDER BY time_created, id`).all(session.id) as MessageRow[])
    : [];
  const v2Messages: V2MessageRow[] = hasTable(db, "session_message")
    ? (db
        .prepare(`SELECT id, type, seq, time_created, data FROM session_message WHERE session_id = ? ORDER BY seq, time_created, id`)
        .all(session.id) as V2MessageRow[])
    : [];
  const legacyParts: PartRow[] = hasTable(db, "part")
    ? (db.prepare(`SELECT message_id, data FROM part WHERE session_id = ? ORDER BY time_created, id`).all(session.id) as PartRow[])
    : [];
  const v2Parts: PartRow[] = hasTable(db, "session_part")
    ? (db
        .prepare(`SELECT message_id, type, call_id, data FROM session_part WHERE session_id = ? ORDER BY time_created, ordinal`)
        .all(session.id) as PartRow[])
    : [];

  const partsByMessage = (rows: PartRow[]): Map<string, PartRow[]> => {
    const map = new Map<string, PartRow[]>();
    for (const part of rows) {
      const list = map.get(part.message_id);
      if (list) list.push(part);
      else map.set(part.message_id, [part]);
    }
    return map;
  };
  const legacyPartsByMessage = partsByMessage(legacyParts);
  const v2PartsByMessage = partsByMessage(v2Parts);

  const merged = new Map<string, MergedMessage>();
  for (const row of legacyMessages) merged.set(row.id, { id: row.id, legacy: row });
  for (const row of v2Messages) {
    const entry = merged.get(row.id) ?? { id: row.id };
    entry.v2 = row;
    merged.set(row.id, entry);
  }
  const messageTime = (entry: MergedMessage): number => {
    const data = parseJson<MessageData>(entry.v2?.data ?? entry.legacy?.data ?? "");
    return data?.time?.created ?? entry.v2?.time_created ?? session.time_created ?? 0;
  };
  const entries = [...merged.values()].sort(
    (a, b) => messageTime(a) - messageTime(b) || (a.v2?.seq ?? 0) - (b.v2?.seq ?? 0) || a.id.localeCompare(b.id),
  );

  const messages: Message[] = [];
  const models = new Set<string>();
  const providers = new Set<string>();
  const isSidechain = session.parent_id !== null;

  for (const entry of entries) {
    const legacyData = entry.legacy ? parseJson<MessageData>(entry.legacy.data) : null;
    const v2Data = entry.v2 ? parseJson<MessageData>(entry.v2.data) : null;
    const message: MessageData = { ...legacyData, ...v2Data };
    const modelId = message.modelID ?? message.model?.id;
    const providerId = message.providerID ?? message.model?.providerID;
    if (modelId) models.add(modelId);
    if (providerId) providers.add(providerId);

    const role = toRole(legacyData?.role ?? entry.v2?.type);
    const messageCreatedAt = toIso(message.time?.created) ?? toIso(entry.v2?.time_created) ?? toIso(session.time_created);

    const partRows = legacyPartsByMessage.get(entry.id)?.length ? legacyPartsByMessage.get(entry.id)! : (v2PartsByMessage.get(entry.id) ?? []);
    partRows.forEach((partRow, index) => {
      const part = parseJson<PartData>(partRow.data);
      if (!part) return;
      if (!part.type && partRow.type) part.type = partRow.type;
      const partId = part.id ?? partRow.call_id ?? `${entry.id}:${index}`;
      const createdAt = toIso(part.time?.created) ?? messageCreatedAt;
      messages.push(...convertPart(part, partId, { role, createdAt, isSidechain }));
    });

    // En el esquema nuevo, el texto del usuario y los avisos del sistema van
    // en el propio mensaje, sin fila en session_part.
    if (!partRows.length) messages.push(...convertMessageText(message, entry.v2?.type, entry.id, { role, createdAt: messageCreatedAt, isSidechain }));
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

/**
 * Mensaje del esquema nuevo sin partes: el texto viene en `data.text` (el
 * usuario, el sistema y los sintéticos) o en `data.summary` (la compactación).
 * Los avisos internos (cambios de agente o de modelo, "idle") no traen texto
 * y quedan afuera.
 */
function convertMessageText(message: MessageData, type: string | undefined, messageId: string, base: MessageBase): Message[] {
  const make = (externalId: string, kind: MessageKind, text: string, role: Role): Message => ({
    externalId,
    role,
    kind,
    text,
    toolName: null,
    createdAt: base.createdAt,
    inMainThread: true,
    isSidechain: base.isSidechain,
  });
  const out: Message[] = [];
  if (type === "compaction") {
    if (message.summary?.trim()) out.push(make(`${messageId}:text`, "compact_summary", message.summary, "assistant"));
    return out;
  }
  if (message.text?.trim()) {
    const kind: MessageKind = type === "user" || type === "assistant" ? "text" : "meta";
    out.push(make(`${messageId}:text`, kind, message.text, base.role));
  }
  if (Array.isArray(message.files)) {
    message.files.forEach((file, index) => {
      const f = (file ?? {}) as { filename?: string; url?: string; mime?: string; path?: string };
      const label = f.filename ?? f.path ?? f.url ?? "";
      const isImage = (f.mime ?? "").startsWith("image/");
      out.push(make(`${messageId}:file:${index}`, isImage ? "image" : "other", label ? `[archivo ${label}]` : "[archivo]", base.role));
    });
  }
  return out;
}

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
  const toolName = part.tool ?? part.name ?? null;
  const state = part.state ?? {};
  const messages = [make(`${partId}:use`, "tool_use", JSON.stringify(state.input ?? {}), toolName)];
  const contentText = renderContent(state.content);

  if (state.status === "completed") {
    const output = renderOutput(state.output, state.metadata?.output) || contentText;
    if (output.trim()) messages.push(make(`${partId}:result`, "tool_result", output, toolName));
  } else if (state.status === "error") {
    messages.push(make(`${partId}:result`, "tool_result", `[error] ${state.error ?? contentText}`.trim(), toolName));
  }
  return messages;
}

/** La salida del esquema nuevo: los textos de `state.content`, uno por renglón. */
function renderContent(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      const text = (item as { text?: unknown } | null)?.text;
      return typeof text === "string" ? text : "";
    })
    .filter(Boolean)
    .join("\n");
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
  if (session.model) {
    // En el esquema nuevo el modelo de la sesión es un JSON ({id, providerID}).
    let model = session.model;
    try {
      const parsed = JSON.parse(model) as { id?: unknown };
      if (parsed && typeof parsed.id === "string") model = parsed.id;
    } catch {
      // No es JSON: queda como está.
    }
    metadata["model"] = model;
  }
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
