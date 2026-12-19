// Contrato de la API local: lo que devuelve el servidor y lee el visor.
// Solo tipos y constantes, sin dependencias de Node, para que web/ lo importe.

import type { ThreadNode } from "./branches.ts";
import type { MessageKind, Role, Source } from "./types.ts";

export interface ConversationSummary {
  id: number;
  source: Source;
  externalId: string;
  title: string | null;
  projectPath: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  messageCount: number;
  tokenEstimate: number;
  /** Tokens solo del diálogo (texto del hilo principal). */
  dialogTokenEstimate: number;
  /** El chat ya no está en la última exportación (decisión 0023). */
  missing: boolean;
  /** Sesión que continúa a esta y la copia entera, si está en la base (decisión 0036). */
  continuedInId: number | null;
  /** Sesión anterior que esta copia y continúa, si está en la base. */
  continuesId: number | null;
  /** La persona lo ocultó: no aparece en la lista ni en la búsqueda salvo con el filtro (decisión 0038). */
  hidden: boolean;
  /** Etiquetas del chat, por nombre (decisión 0039). */
  tags: ConversationTag[];
}

/** Etiqueta puesta en un chat. */
export interface TagRef {
  id: number;
  name: string;
}

/** Quién puso la etiqueta: la persona o Mnemo, al aceptar un tema automático (etapa 7). */
export type TagOrigin = "manual" | "suggested";

/** Etiqueta en un chat, con quién la puso. */
export interface ConversationTag extends TagRef {
  origin: TagOrigin;
}

/** Etiqueta con cuántos chats la tienen, para el filtro y para elegirla. */
export interface Tag extends TagRef {
  conversations: number;
}

/** Otra sesión de la misma cadena, para enlazarla desde el visor. */
export interface ChainLink {
  id: number;
  title: string | null;
  updatedAt: string | null;
}

/** Por qué se puede ordenar la lista de chats (decisión 0032). */
export type ListSort = "updated" | "created" | "tokens" | "messages" | "title" | "duration" | "dialog";
/** La búsqueda suma la relevancia. */
export type SearchSort = "relevance" | ListSort;
export type SortDir = "asc" | "desc";

export const LIST_SORTS: readonly ListSort[] = ["updated", "created", "tokens", "messages", "title", "duration", "dialog"];

/** Sentido de cada orden si no se elige otro: el título de la A a la Z, el resto de mayor a menor. */
export const NATURAL_DIR: Record<ListSort, SortDir> = {
  updated: "desc",
  created: "desc",
  tokens: "desc",
  messages: "desc",
  title: "asc",
  duration: "desc",
  dialog: "desc",
};

export interface ConversationDetail extends ConversationSummary {
  metadata: Record<string, unknown>;
  /** Mensajes fuera del hilo principal (ramas o rewinds). */
  offThreadCount: number;
  /**
   * Sesión anterior y hasta qué posición llega la copia que esta hizo de ella;
   * lo nuevo empieza después de `copiedUntilSeq`. null si la copia no se encuentra.
   */
  previous: (ChainLink & { copiedUntilSeq: number | null }) | null;
  /** Sesión que continúa a esta. */
  next: ChainLink | null;
}

export interface StoredMessage {
  id: number;
  seq: number;
  role: Role;
  kind: MessageKind;
  text: string;
  toolName: string | null;
  createdAt: string | null;
  inMainThread: boolean;
  isSidechain: boolean;
  tokenEstimate: number;
  /** Nodo del árbol de ramas, en los chats de la app (decisión 0037). */
  nodeId: string | null;
}

/** Marcas que encierran cada coincidencia en los fragmentos (uso privado de Unicode). */
export const MATCH_START = "";
export const MATCH_END = "";

export interface SearchHit {
  messageId: number;
  seq: number;
  role: Role;
  kind: MessageKind;
  /** Fragmento con las coincidencias entre MATCH_START y MATCH_END. */
  snippet: string;
}

export interface SearchResult extends ConversationSummary {
  /** Título con las coincidencias marcadas, si coincidió. */
  titleHighlight: string | null;
  /** Cuántos mensajes coinciden. */
  matches: number;
  /** El mensaje que mejor coincide, si hay alguno. */
  hit: SearchHit | null;
}

/**
 * Carpeta de trabajo de las sesiones de Claude Code, para filtrar la lista.
 * Los chats de la app no la traen: la exportación no dice a qué proyecto
 * pertenece cada chat.
 */
export interface ProjectFolder {
  path: string;
  conversations: number;
  /** Última actualización de sus chats. */
  updatedAt: string | null;
}

/** Respuesta paginada de /api/conversations y /api/search. */
export interface Page<T> {
  total: number;
  items: T[];
  limit: number;
  offset: number;
}

/**
 * Ramas de un chat de la app con bifurcaciones (decisión 0037). Las ramas se
 * nombran por el nodo en el que terminan.
 */
export interface Branches {
  nodes: ThreadNode[];
  /** La rama que trae esta respuesta. */
  leaf: string;
  /** La rama principal guardada: la fijada o, si no hay, la automática. */
  mainLeaf: string;
  /** La rama automática: la del último mensaje (decisión 0022). */
  defaultLeaf: string;
  /** Cuántas ramas hay (finales distintos). */
  leafCount: number;
  /** La rama que fijó la persona como principal, si fijó una. */
  chosen: { leaf: string; chosenAt: string } | null;
}

/** Respuesta de /api/conversations/:id. */
export interface ConversationResponse {
  conversation: ConversationDetail;
  messages: StoredMessage[];
  /** null si el chat no tiene ramas. */
  branches: Branches | null;
}

/**
 * Tramo de pasos (todo lo que no es diálogo: razonamientos, herramientas,
 * comandos, avisos) entre dos mensajes de diálogo del hilo principal. Trae
 * solo el resumen; el texto se pide al abrirlo, con fromSeq y toSeq.
 */
export interface StepRun {
  firstSeq: number;
  lastSeq: number;
  /** Cuántos mensajes tiene el tramo. */
  count: number;
  /** Llamadas por herramienta, la más usada primero. */
  tools: { name: string; count: number }[];
  /** Cuántos hay de cada tipo, salvo las llamadas y resultados de herramientas. */
  kinds: Partial<Record<MessageKind, number>>;
  tokenEstimate: number;
}

/** Respuesta de /api/conversations/:id/steps. */
export interface StepsResponse {
  items: StepRun[];
}

// Paquetes de memoria (decisión 0040).

/** Qué se copia de cada chat en modo completo. */
export type PackContent = "dialog" | "tools" | "all";
/**
 * Dónde se abre el chat nuevo: Claude Desktop, Claude Code en la nube (desde
 * Desktop, gasta créditos) o Claude Code en una terminal de esta PC (decisión 0041).
 */
export type PackTarget = "claude" | "code" | "terminal";
/**
 * Cómo hereda cada chat (decisión 0003): completo, resumen o útil (0047). El
 * híbrido no es un modo: es la casilla PackItem.onDemand de un chat resumido (0054).
 */
export type PackMode = "full" | "summary" | "useful";
/** Cómo llegó el paquete al chat nuevo. */
export type LaunchChannel = "link" | "file" | "copy";

export const PACK_CONTENTS: readonly PackContent[] = ["dialog", "tools", "all"];
export const PACK_TARGETS: readonly PackTarget[] = ["claude", "code", "terminal"];
export const LAUNCH_CHANNELS: readonly LaunchChannel[] = ["link", "file", "copy"];

/** El link de Claude Desktop corta el texto en unos 14.000 caracteres (decisión 0004). */
export const LINK_MAX_CHARS = 14_000;

/** Límites de contexto de la app en planes pagos, para el medidor (ver 02 - Investigación). */
export const CONTEXT_PRESETS: readonly { label: string; tokens: number }[] = [
  { label: "Opus 5 · Sonnet 5", tokens: 1_000_000 },
  { label: "Opus 4.6 a 4.8 · Sonnet 4.6", tokens: 500_000 },
  { label: "Otros modelos", tokens: 200_000 },
];

export const PACK_NAME_MAX_LENGTH = 80;

/** Paquete en la lista de paquetes. */
export interface PackSummary {
  id: number;
  name: string;
  /** Cuántos chats tiene. */
  items: number;
  updatedAt: string;
  /** La última vez que se abrió un chat nuevo con él; null si nunca (decisión 0056). */
  lastUsedAt: string | null;
  /** Archivos .md suyos que siguen en la carpeta de los paquetes; solo en `GET /api/packs?files=1`. */
  files?: number;
}

/** Lo que pasó al borrar paquetes (decisión 0056). */
export interface PackDeleteResult {
  /** La lista de paquetes que queda. */
  items: PackSummary[];
  deleted: number;
  /** Archivos .md borrados. */
  deletedFiles: number;
  /** Archivos que no se pudieron borrar (abiertos o sin permiso), con el motivo. */
  failedFiles: { path: string; error: string }[];
}

export interface Pack extends PackSummary {
  content: PackContent;
  /** Lo que la persona quiere hacer en el chat nuevo; va al final. */
  note: string;
  target: PackTarget;
  /** Carpeta donde arranca Claude Code en la terminal; null usa la recomendada. */
  workDir: string | null;
  /** Tokens del modelo elegido en el medidor. */
  contextLimit: number;
  /** Porcentaje del contexto reservado para las respuestas y el resto. */
  margin: number;
  createdAt: string;
}

export interface PackItem {
  conversation: ConversationSummary;
  mode: PackMode;
  /**
   * Híbrido (decisión 0054): además del resumen va la referencia para traer
   * el chat entero con get_chat. Se guarda aunque el chat vaya completo, pero
   * solo cuenta cuando va resumido (ver onDemandTokens).
   */
  onDemand: boolean;
  /** Si va como híbrido de verdad (resumido y con la referencia), lo que ocupa el chat entero que traería get_chat; si no, null. */
  onDemandTokens: number | null;
  /**
   * Otra sesión del paquete que continúa a esta y ya la copia entera
   * (decisión 0036): esta no se suma al texto. null si va.
   */
  includedInId: number | null;
  /** Lo que ocupa este chat en el texto del paquete (0 si va incluido en otro). */
  chars: number;
  tokens: number;
  /** En modo resumen o útil, cómo está su resumen (decisión 0047); null en modo completo. */
  summary: PackItemSummary | null;
  /** Lo que ocuparía de otras formas, para sugerir cómo hacer que el paquete entre (decisión 0051). null si va incluido en otro. */
  fit: PackItemFit | null;
}

/** Tokens que ocuparía un chat resumido: los del resumen guardado o, si no hay, una estimación. */
export interface TokenGuess {
  tokens: number;
  /** true si todavía no hay resumen y es una estimación. */
  estimated: boolean;
}

/** Lo que ocuparía un chat del paquete en cada modo (decisión 0051). */
export interface PackItemFit {
  summary: TokenGuess;
  useful: TokenGuess;
  /** Lo que suma la referencia del híbrido a un chat resumido (decisión 0054). */
  reference: number;
  /**
   * Completo con "Diálogo". null si el paquete ya va con "Diálogo", si el
   * chat va resumido o si el paquete entra (no se calcula para no armar el
   * texto de más).
   */
  dialog: number | null;
}

/** Cambios para que el paquete entre, aplicados de una vez (POST /api/packs/:id/fit). */
export interface FitPlan {
  content?: PackContent;
  /** onDemand prende o apaga el híbrido; si falta, queda como estaba. */
  modes?: { conversationId: number; mode: PackMode; onDemand?: boolean }[];
  remove?: number[];
}

/** Tokens disponibles en el modelo: el límite menos el margen para las respuestas. */
export const usableTokens = (contextLimit: number, margin: number) => Math.max(1, Math.floor((contextLimit * (100 - margin)) / 100));

export interface Launch {
  id: number;
  channel: LaunchChannel;
  target: PackTarget;
  conversations: number;
  chars: number;
  tokens: number;
  filePath: string | null;
  createdAt: string;
}

/** Respuesta de /api/packs/:id. */
export interface PackDetail {
  pack: Pack;
  items: PackItem[];
  /** El texto entero, con la introducción y el cierre. */
  total: { chars: number; tokens: number };
  /** Los últimos chats abiertos con este paquete, el más nuevo primero. */
  launches: Launch[];
  /**
   * Carpetas para Claude Code en la terminal. La primera es la recomendada:
   * el proyecto con más sesiones del paquete o, si no hay, la carpeta del
   * usuario. Después, los demás proyectos del paquete y los del resto de la base.
   */
  workDirs: string[];
  /** Caracteres por token con que se estimaron los tokens; es un ajuste general (decisión 0043). */
  charsPerToken: number;
}

/** Respuesta de /api/packs/:id/text. */
export interface PackText {
  markdown: string;
  chars: number;
  tokens: number;
}

/** Respuesta de POST /api/packs/:id/launch. */
export interface LaunchResult {
  launch: Launch;
  /** Link que abre el chat nuevo con `message` precargado; null al copiar. */
  url: string | null;
  /** El texto que va en el link (con el archivo, solo el mensaje que lo acompaña). */
  message: string;
  /** El texto entero del paquete, solo al copiar (con "Todo" puede pesar decenas de MB). */
  markdown: string | null;
}

/** Ajustes generales (decisiones 0043 y 0044). */
export interface Settings {
  charsPerToken: number;
  /** Lectura en vivo de las sesiones de Claude Code. */
  liveClaudeCode: boolean;
  /** Lectura en vivo de las sesiones de OpenCode (decisión 0070). */
  liveOpencode: boolean;
  /** Vigilancia de Descargas para importar la exportación sola (decisión 0045). */
  exportWatch: boolean;
  exportAction: ExportAction;
  /** Idioma de los resúmenes (decisión 0047). */
  summaryLanguage: string;
  /** Tope de tokens por respuesta del conector MCP (decisión 0052). */
  mcpPageTokens: number;
}

/** Los clientes donde se puede registrar el conector (decisiones 0055 y 0071). */
export type ConnectorClientId = "claude-code" | "claude-desktop" | "opencode";

export interface ConnectorClient {
  id: ConnectorClientId;
  name: string;
  /** Si se encontró el cliente en esta PC (el CLI o la carpeta de Desktop). */
  installed: boolean;
  /** "other": hay un "mnemo" registrado, pero apunta a otra carpeta. */
  state: "connected" | "disconnected" | "other";
  /** El comando registrado hoy, si hay uno. */
  registered: string | null;
  /** El archivo de configuración que se lee. */
  configPath: string | null;
  /** Si el cliente está abierto (en Desktop podría pisar el archivo al cerrarse). */
  running: boolean;
  /** Desde cuándo está abierto (ISO), si lo está. */
  startedAt: string | null;
  /** Está abierto desde antes del último cambio de Mnemo y todavía no lo tomó. */
  pendingRestart: boolean;
  /** El comando o el bloque para registrarlo a mano. */
  manual: string;
}

export interface ConnectorStatus {
  clients: ConnectorClient[];
  pageTokens: number;
  minPageTokens: number;
  maxPageTokens: number;
}

export interface ConnectorResult {
  status: ConnectorStatus;
  /** Dónde quedó el respaldo de claude_desktop_config.json, si se hizo uno. */
  backup: string | null;
}

/** Qué se hace con los archivos de una exportación que llega a Descargas. */
export type ExportAction = "move" | "copy";

/** Una exportación en Descargas a la que le faltan partes. */
export interface PendingExport {
  manifest: string;
  /** created_at del manifest. */
  exportedAt: string;
  received: string[];
  missing: string[];
  /** Cuándo vencen los links de descarga (24 horas después de creada). */
  expiresAt: string;
}

/** Lo último que hizo la vigilancia de Descargas. */
export interface ExportImportResult {
  at: string;
  exportedAt: string;
  /** Carpeta donde quedó la exportación; null si falló antes de pasarla. */
  dir: string | null;
  action: ExportAction;
  inserted: number;
  updated: number;
  /** Chats de la app marcados como faltantes después de importar. */
  missing: number;
  /** Desde cuándo trae los chats (por fecha de creación); null si se tomó como completa (decisión 0060). */
  periodStart: string | null;
  /** El período lo indicó la persona en vez de deducirse. */
  periodManual: boolean;
  /** Chats guardados anteriores al período: no podían venir y no se marcaron. */
  outside: number;
  /** Partes que no llegaron (se importó igual). */
  missingParts: string[];
  /** Originales que no se pudieron borrar de Descargas al mover. */
  leftover: string[];
  error: string | null;
}

/** Cómo está la vigilancia de Descargas (decisión 0045). */
export interface ExportWatchStatus {
  enabled: boolean;
  watching: boolean;
  error: string | null;
  downloadsDir: string;
  exportsDir: string;
  action: ExportAction;
  pending: PendingExport | null;
  last: ExportImportResult | null;
}

/** Cómo está la lectura en vivo de Claude Code (decisión 0044). */
export interface LiveStatus {
  enabled: boolean;
  /** Prendida y mirando la carpeta; false mientras arranca o si falló. */
  watching: boolean;
  /** Por qué no está mirando, si prendida no puede. */
  error: string | null;
  /** Última vez que importó algo, en ISO. */
  lastSyncAt: string | null;
  projectsDir: string;
}

/** Cómo está la lectura en vivo de OpenCode (decisión 0070). */
export interface LiveOpencodeStatus {
  enabled: boolean;
  /** Prendida y mirando la base; false mientras arranca o si falló. */
  watching: boolean;
  /** Por qué no está mirando, si prendida no puede. */
  error: string | null;
  /** Última vez que importó algo, en ISO. */
  lastSyncAt: string | null;
  dbPath: string;
}

/** Aviso del servidor por /api/events: estos chats son nuevos o cambiaron. */
export interface SyncEvent {
  changed: number[];
  at: string;
}

// Resúmenes (decisión 0047).

/** 'summary': objetivo, recorrido y conclusiones. 'useful': solo lo útil, en secciones fijas. */
export type SummaryMode = "summary" | "useful";
export const SUMMARY_MODES: readonly SummaryMode[] = ["summary", "useful"];

/** Modos que se pueden elegir para un chat del paquete. */
export const PACK_MODES_AVAILABLE: readonly PackMode[] = ["full", "summary", "useful"];

/** Proveedores de resúmenes: Ollama (local), `claude -p` (plan pago) y uno compatible con OpenAI. */
export type SummaryProviderId = "ollama" | "claude-code" | "openai";
export const SUMMARY_PROVIDERS: readonly SummaryProviderId[] = ["ollama", "claude-code", "openai"];

/** Un resumen guardado. */
/** Proveedor de los resúmenes que hizo Claude y vienen en la exportación (decisión 0069). */
export const CLAUDE_SUMMARY_PROVIDER = "claude";

export interface Summary {
  mode: SummaryMode;
  text: string;
  /** Proveedor que lo generó, 'manual' si se escribió a mano o 'claude' si vino en la exportación (decisión 0069). */
  provider: string;
  model: string;
  language: string;
  /** Tramos en que se cortó el chat para resumirlo. */
  chunks: number;
  /** Corregido a mano: no se regenera solo. */
  edited: boolean;
  /** Modelo con que se tradujo al idioma de los resúmenes, o null (decisión 0069). */
  translatedBy: string | null;
  /** El chat cambió desde que se resumió. */
  stale: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Un proveedor, tal como está en esta PC. */
export interface ProviderInfo {
  id: SummaryProviderId;
  /** Se puede usar ahora. */
  available: boolean;
  /** Por qué no, si no se puede. */
  reason: string | null;
  /** Modelos para elegir (en Ollama, los bajados). */
  models: string[];
  /** El último elegido, o el recomendado. */
  model: string;
  /** Aviso para mostrar al elegirlo (por ejemplo, que gasta el cupo del plan). */
  notice: string | null;
  /** Cuántos chats se pueden mandar por tanda; null sin tope. */
  maxPerJob: number | null;
  /** Se puede elegir aunque no esté disponible, para configurarlo desde el diálogo. */
  configurable: boolean;
}

/** Cómo resume un chat del paquete en modo resumen o útil. */
export interface PackItemSummary {
  /** 'ready': al día. 'stale': el chat cambió después. 'missing': no hay; el chat va completo. */
  state: "ready" | "stale" | "missing";
  edited: boolean;
}

/** Pedido de una tanda de resúmenes (POST /api/summaries/jobs). */
export interface SummaryJobRequest {
  conversationIds: number[];
  mode: SummaryMode;
  provider: SummaryProviderId;
  model?: string;
  /** Regenera también los que están al día o corregidos a mano. */
  force?: boolean;
}

/** Una tanda de resúmenes en curso o terminada. */
export interface SummaryJob {
  id: number;
  mode: SummaryMode;
  provider: SummaryProviderId;
  model: string;
  state: "running" | "done" | "cancelled";
  conversationIds: number[];
  /** Chats terminados (resumidos, salteados o con error). */
  done: number;
  total: number;
  /** Resumidos de nuevo. */
  generated: number;
  /** Ya estaban al día o corregidos a mano. */
  skipped: number;
  failed: { conversationId: number; title: string | null; error: string }[];
  /** Por qué se frenó antes de terminar (el límite del plan, Ollama cerrado…); null si no se frenó. */
  stopReason: string | null;
  /** El chat que se está resumiendo, con el avance dentro de él. */
  current: { conversationId: number; title: string | null; phase: "chunk" | "merge" | "final"; done: number; total: number } | null;
  startedAt: string;
  finishedAt: string | null;
}

/** Servicios conocidos para el proveedor compatible con OpenAI (decisión 0050). */
export interface OpenAiPreset {
  id: "gemini" | "openrouter" | "lmstudio" | "custom";
  label: string;
  baseUrl: string;
  /** Contexto que se usa por defecto con este servicio. */
  contextTokens: number;
  /** Dónde se saca la clave, si hace falta. */
  keyUrl: string | null;
}

export const OPENAI_PRESETS: readonly OpenAiPreset[] = [
  {
    id: "gemini",
    label: "Gemini (nivel gratuito de Google)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    contextTokens: 200_000,
    keyUrl: "https://aistudio.google.com/apikey",
  },
  { id: "openrouter", label: "OpenRouter (modelos gratis)", baseUrl: "https://openrouter.ai/api/v1", contextTokens: 32_768, keyUrl: "https://openrouter.ai/keys" },
  { id: "lmstudio", label: "LM Studio (en esta PC)", baseUrl: "http://127.0.0.1:1234/v1", contextTokens: 8_192, keyUrl: null },
  { id: "custom", label: "Otro", baseUrl: "", contextTokens: 32_768, keyUrl: null },
];

/** La configuración del proveedor compatible con OpenAI, sin la clave (GET /api/summaries/openai). */
export interface OpenAiSettings {
  preset: OpenAiPreset["id"];
  baseUrl: string;
  model: string;
  /** Si hay una clave guardada; la clave nunca sale del servidor. */
  hasKey: boolean;
  contextTokens: number;
  /** El servidor está en esta PC: los chats no salen. */
  local: boolean;
}

/** Cambios a esa configuración (PUT /api/summaries/openai). apiKey: "" la borra; sin apiKey, queda la que estaba. */
export interface OpenAiSettingsChange {
  preset: OpenAiPreset["id"];
  baseUrl: string;
  model: string;
  apiKey?: string;
  contextTokens: number;
}

// ── Temas (decisiones 0057 y 0058) ────────────────────────────────────────

/** Cantidad de temas sugeridos: el control "más generales ↔ más finos". */
export const TOPIC_COUNT_MIN = 2;
export const TOPIC_COUNT_MAX = 60;
export const TOPIC_COUNT_DEFAULT = 20;

/** Un chat dentro de un tema sugerido. */
export interface TopicChat {
  conversationId: number;
  title: string;
  source: Source;
  /** Carpeta del proyecto (sin la ruta), o null. */
  project: string | null;
  /** Coseno con el centro del tema: cuanto más alto, más típico. */
  fit: number;
  /** Otro tema sugerido casi igual de cerca, si lo hay. */
  secondary: { key: string; name: string } | null;
  /** Lo sumó la persona (movido o con los dos temas). */
  added: boolean;
}

/** De dónde sale el nombre de un tema: el modelo, la persona o las palabras clave (provisorio). */
export type TopicNameSource = "model" | "edited" | "keywords";

export interface TopicSuggestion {
  /** Firma del grupo: identifica el tema entre cortes y en las acciones. */
  key: string;
  name: string;
  nameSource: TopicNameSource;
  keywords: string[];
  projects: { name: string; count: number }[];
  /** Del más típico al menos. */
  members: TopicChat[];
  /** Cuántos grupos del corte junta (más de uno si se unieron). */
  groups: number;
}

/** Un chat que parece de un tema aceptado y todavía no lo tiene. */
export interface TopicCandidate {
  conversationId: number;
  title: string;
  /** Coseno con el centro del tema aceptado. */
  fit: number;
}

/** Un chat de un tema aceptado. */
export interface AcceptedChat {
  conversationId: number;
  title: string;
  origin: TagOrigin;
  /** Coseno con el centro del tema; null si al chat le falta el vector. */
  fit: number | null;
}

export interface AcceptedTopic {
  tagId: number;
  name: string;
  /** Chats con la etiqueta, sin ocultos ni continuadas. */
  conversations: number;
  /** Cuántos de ellos puso Mnemo (origin 'suggested'). */
  suggested: number;
  /** Los mismos chats, del más típico al menos (los que no tienen vector, al final). */
  chats: AcceptedChat[];
  candidates: TopicCandidate[];
}

export interface DismissedTopic {
  id: number;
  name: string;
  conversations: number;
  /** Coincide con un grupo del corte actual (por eso no se muestra arriba). */
  active: boolean;
  dismissedAt: string;
}

/** Una tanda de temas: "group" calcula los vectores que faltan y nombra; "names" solo nombra. */
export interface TopicJob {
  id: number;
  kind: "group" | "names";
  state: "running" | "done" | "cancelled";
  phase: "embed" | "names" | null;
  done: number;
  total: number;
  /** Vectores calculados en esta tanda. */
  embedded: number;
  /** Temas nombrados por el modelo en esta tanda. */
  named: number;
  /** Por qué se frenó (Ollama cerrado, falta el modelo…); null si no se frenó. */
  error: string | null;
  /** Modelo de embeddings al que se pasa al terminar los vectores (decisión 0061); null si sigue el mismo. */
  model: string | null;
  startedAt: string;
  finishedAt: string | null;
}

/** GET /api/topics/models: para elegir el modelo de embeddings (decisión 0061). */
export interface EmbedModels {
  current: string;
  /** Chats con algo escrito: los que llevan vector. */
  chats: number;
  /** Ollama respondió; si no, `installed` va vacío. */
  ollama: boolean;
  /** Modelos de embeddings bajados en Ollama, con el tamaño en bytes. */
  installed: { name: string; size: number }[];
  /** Los que se sugieren bajar, con el tamaño aproximado. */
  recommended: { name: string; size: string; note: string; installed: boolean }[];
  /** Vectores guardados de cada modelo, al día o no. */
  stored: { model: string; vectors: number }[];
}

/** GET /api/topics: todo lo que muestra la pantalla Temas. */
export interface TopicsView {
  embedModel: string;
  count: number;
  /** Hasta cuántos temas se puede cortar con los chats que hay. */
  maxCount: number;
  /** Chats agrupados (sin los de temas aceptados ni los vacíos). */
  grouped: number;
  /** Chats sin vector o con el texto cambiado: entran al volver a agrupar. */
  pending: number;
  suggestions: TopicSuggestion[];
  accepted: AcceptedTopic[];
  dismissed: DismissedTopic[];
  /** Chats que quedaron sin tema porque se sacaron de todos. */
  unplaced: { conversationId: number; title: string }[];
  /** Chats sin título ni nada escrito: no se pueden ubicar. */
  empty: { conversationId: number; title: string }[];
  job: TopicJob | null;
}

// ── Grafo de temas (decisión 0063) ─────────────────────────────────────────

/** Cuántos vecinos más parecidos manda el servidor por chat; el grafo usa de 1 a este. */
export const GRAPH_NEIGHBORS = 10;

export interface TopicGraphTopic {
  /** La firma del tema sugerido, o "tag:<id>" si es un tema aceptado. */
  key: string;
  name: string;
  accepted: boolean;
  keywords: string[];
  /** Chats del tema que están en el grafo. */
  count: number;
}

export interface TopicGraphNode {
  conversationId: number;
  title: string;
  /** Índice en `topics`, o -1 si el chat no tiene tema (se sacó de todos o su tema se descartó). */
  topic: number;
  /** El otro tema casi igual de cerca ("también: X"), si lo hay. */
  also: string | null;
  project: string | null;
  /** Sus vecinos más parecidos: [índice en `nodes`, coseno], del más parecido al menos. */
  neighbors: [number, number][];
}

/** GET /api/topics/graph: los chats con vector y sus vecinos, para el grafo. */
export interface TopicGraph {
  embedModel: string;
  count: number;
  /** Parecido mínimo de arranque: con él, casi todos los chats tienen al menos una conexión. */
  threshold: number;
  topics: TopicGraphTopic[];
  nodes: TopicGraphNode[];
}

/** Ajustes del grafo que se guardan en la base (ajuste `graph_settings`). */
export interface GraphSettings {
  /** Vecinos por chat (1 a GRAPH_NEIGHBORS). */
  neighbors: number;
  /** Parecido mínimo; null: el de arranque que calcula el servidor. */
  threshold: number | null;
  topicNodes: boolean;
  orphans: boolean;
  colors: boolean;
  /** Temas con color elegido: firma → lugar (0 a 7). */
  colored: Record<string, number>;
  /** Temas a los que se les sacó el color: no se pintan aunque haya lugar. */
  uncolored: string[];
  size: number;
  dim: number;
  labels: number;
  /** Saltear los nombres que pisarían a otro ya dibujado. */
  avoidOverlap: boolean;
  lineWidth: number;
  distance: number;
  lineAlpha: number;
  /** Color de las líneas (#rrggbb); null: el gris del modo claro u oscuro. */
  lineColor: string | null;
  /** Pintar cada punta de la línea con el color del tema de su chat (decisión 0065). */
  lineTopicColors: boolean;
  center: number;
  repel: number;
  linkStrength: number;
  smooth: number;
}

export const GRAPH_COLOR_SLOTS = 8;

type NumericGraphSetting = { [K in keyof GraphSettings]: GraphSettings[K] extends number ? K : never }[keyof GraphSettings];

/** Rango y paso de cada ajuste numérico del grafo. */
export const GRAPH_RANGES: Record<NumericGraphSetting, { min: number; max: number; step: number }> = {
  neighbors: { min: 1, max: GRAPH_NEIGHBORS, step: 1 },
  size: { min: 0.4, max: 2.5, step: 0.1 },
  dim: { min: 0, max: 1, step: 0.02 },
  labels: { min: 0.3, max: 4, step: 0.1 },
  lineWidth: { min: 0.2, max: 4, step: 0.1 },
  distance: { min: 5, max: 200, step: 5 },
  lineAlpha: { min: 0.05, max: 1, step: 0.05 },
  center: { min: 0, max: 0.3, step: 0.01 },
  repel: { min: 5, max: 300, step: 5 },
  linkStrength: { min: 0, max: 1, step: 0.05 },
  smooth: { min: 0.2, max: 0.9, step: 0.05 },
};
/** De 0 a 0,99: con otros modelos de embeddings, los parecidos pueden ser mucho más bajos que con Qwen3. */
export const GRAPH_THRESHOLD_RANGE = { min: 0, max: 0.99, step: 0.01 };

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  neighbors: 3,
  threshold: null,
  topicNodes: false,
  orphans: true,
  colors: true,
  colored: {},
  uncolored: [],
  size: 1,
  dim: 0.12,
  labels: 1.6,
  avoidOverlap: true,
  lineWidth: 1,
  distance: 40,
  lineAlpha: 0.3,
  lineColor: null,
  lineTopicColors: false,
  center: 0.05,
  repel: 60,
  linkStrength: 0.4,
  smooth: 0.65,
};

const clampTo = (v: number, r: { min: number; max: number }) => Math.min(r.max, Math.max(r.min, v));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Arma ajustes válidos a partir de `value` (lo guardado o lo que llega por la
 * API), encima de `base`: lo que falta o no sirve queda como en `base`, y los
 * números fuera de rango se llevan al borde.
 */
export function cleanGraphSettings(value: unknown, base: GraphSettings = DEFAULT_GRAPH_SETTINGS): GraphSettings {
  const out: GraphSettings = { ...base, colored: { ...base.colored }, uncolored: [...base.uncolored] };
  if (!isRecord(value)) return out;
  for (const key of Object.keys(GRAPH_RANGES) as NumericGraphSetting[]) {
    const v = value[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = key === "neighbors" ? Math.round(clampTo(v, GRAPH_RANGES[key])) : clampTo(v, GRAPH_RANGES[key]);
  }
  for (const key of ["topicNodes", "orphans", "colors", "avoidOverlap", "lineTopicColors"] as const) {
    if (typeof value[key] === "boolean") out[key] = value[key];
  }
  if (value["threshold"] === null) out.threshold = null;
  else if (typeof value["threshold"] === "number" && Number.isFinite(value["threshold"])) out.threshold = clampTo(value["threshold"], GRAPH_THRESHOLD_RANGE);
  if (value["lineColor"] === null) out.lineColor = null;
  else if (typeof value["lineColor"] === "string" && /^#[0-9a-f]{6}$/i.test(value["lineColor"])) out.lineColor = value["lineColor"].toLowerCase();
  if (isRecord(value["colored"])) {
    const colored: Record<string, number> = {};
    const used = new Set<number>();
    for (const [k, slot] of Object.entries(value["colored"])) {
      if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 0 || slot >= GRAPH_COLOR_SLOTS || used.has(slot) || !k || k.length > 200) continue;
      colored[k] = slot;
      used.add(slot);
    }
    out.colored = colored;
  }
  if (Array.isArray(value["uncolored"])) {
    // Un tope, para que la lista no crezca sin fin con firmas viejas.
    out.uncolored = [...new Set(value["uncolored"].filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 200))].slice(-200);
  }
  return out;
}

/** Lo que deshace la última acción (POST /api/topics/undo), tal cual lo devolvió el servidor. */
export type TopicUndo =
  | { kind: "edits"; ids: number[] }
  | { kind: "name"; key: string; previous: { name: string; edited: boolean } | null }
  | { kind: "accept"; tagId: number; created: boolean; wasTopic: boolean; conversationIds: number[]; count: number }
  | { kind: "untag"; tagId: number; conversationIds: number[] }
  | { kind: "retag"; tagId: number; items: { conversationId: number; origin: "manual" | "suggested" }[]; editIds: number[] }
  | { kind: "topic"; tagId: number; topicAt: string };

/** Respuesta de cada acción sobre los temas. */
export interface TopicActionResult {
  view: TopicsView;
  undo: TopicUndo | null;
  /** Mensaje corto para el aviso con "Deshacer". */
  message: string;
}
