// Pedidos a la API local. Los tipos son los mismos que usa el servidor.

import type {
  ConnectorClientId,
  ConnectorResult,
  ConnectorStatus,
  Branches,
  ConversationResponse,
  ConversationSummary,
  ExportAction,
  ExportImportResult,
  LaunchChannel,
  LaunchResult,
  Pack,
  FitPlan,
  PackDetail,
  PackDeleteResult,
  OpenAiSettings,
  OpenAiSettingsChange,
  PackMode,
  PackSummary,
  ProviderInfo,
  Summary,
  SummaryJob,
  SummaryJobRequest,
  SummaryMode,
  SummaryProviderId,
  PackText,
  Page,
  ProjectFolder,
  ListSort,
  SearchResult,
  SearchSort,
  Settings,
  SortDir,
  StepsResponse,
  StoredMessage,
  Tag,
  TagRef,
  ConversationTag,
  EmbedModels,
  GraphSettings,
  TopicActionResult,
  TopicGraph,
  TopicJob,
  TopicsView,
  TopicUndo,
} from "../../src/core/api.ts";
import type { MessageKind } from "../../src/core/types.ts";
import type { Filters, Scope } from "./route.ts";

export const PAGE_SIZE = 50;

async function getJson<T>(path: string, signal: AbortSignal | null, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, signal });
  const body = (await res.json().catch(() => null)) as ({ error?: string } & T) | null;
  if (!res.ok) throw new Error(body?.error ?? `El servidor respondió ${res.status}`);
  if (body === null) throw new Error("El servidor respondió algo que no es JSON");
  return body;
}

/** Medianoche local de un día AAAA-MM-DD, más `days` días. */
function localMidnight(day: string, days = 0): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d + days);
}

/**
 * Filtros como parámetros de la API. Las fechas guardadas están en UTC y el
 * servidor las compara tal cual: acá se pasa el día local a su rango en UTC,
 * con `to` hasta el último milisegundo de ese día.
 */
export function filterParams(filters: Filters, params = new URLSearchParams()): URLSearchParams {
  if (filters.source) params.set("source", filters.source);
  if (filters.project) params.set("project", filters.project);
  if (filters.from) params.set("from", localMidnight(filters.from).toISOString());
  if (filters.to) params.set("to", new Date(localMidnight(filters.to, 1).getTime() - 1).toISOString());
  if (filters.missing !== "show") params.set("missing", String(filters.missing === "only"));
  if (filters.continued !== "show") params.set("continued", String(filters.continued === "only"));
  if (filters.sidechain !== "show") params.set("sidechain", String(filters.sidechain === "only"));
  if (filters.hidden !== "show") params.set("hidden", String(filters.hidden === "only"));
  if (filters.untagged) params.set("untagged", "true");
  else if (filters.tags.length) params.set("tags", filters.tags.join(","));
  return params;
}

/** Orden elegido; sin sentido, el servidor usa el natural de cada criterio. */
export interface Order<S extends SearchSort = SearchSort> {
  sort: S;
  dir: SortDir | null;
}

function orderParams(order: Order, params: URLSearchParams): URLSearchParams {
  params.set("sort", order.sort);
  if (order.dir && order.sort !== "relevance") params.set("dir", order.dir);
  return params;
}

export function fetchConversations(
  filters: Filters,
  order: Order<ListSort>,
  offset: number,
  signal: AbortSignal,
  limit = PAGE_SIZE,
): Promise<Page<ConversationSummary>> {
  const params = filterParams(filters, new URLSearchParams({ limit: String(limit), offset: String(offset) }));
  return getJson(`/api/conversations?${orderParams(order, params)}`, signal);
}

/**
 * "dialog" busca solo en el diálogo del hilo principal, lo mismo que muestra
 * el visor; "all" suma razonamientos, herramientas, ramas y rewinds (decisión 0025).
 */
export function fetchSearch(
  q: string,
  scope: Scope,
  order: Order,
  filters: Filters,
  offset: number,
  signal: AbortSignal,
  limit = PAGE_SIZE,
): Promise<Page<SearchResult>> {
  const params = orderParams(
    order,
    filterParams(filters, new URLSearchParams({ q, limit: String(limit), offset: String(offset) })),
  );
  if (scope === "dialog") {
    params.set("thread", "main");
    params.set("kinds", "text");
  } else {
    params.set("thread", "all");
  }
  return getJson(`/api/search?${params}`, signal);
}

export function fetchProjects(signal: AbortSignal): Promise<{ items: ProjectFolder[] }> {
  return getJson("/api/projects", signal);
}

/**
 * Por defecto solo el diálogo: el resto puede pesar decenas de MB (decisión 0024).
 * Con `leaf`, trae esa rama en vez del hilo principal (decisión 0037).
 */
export function fetchConversation(
  id: number,
  signal: AbortSignal,
  kinds: readonly MessageKind[] = ["text"],
  leaf: string | null = null,
): Promise<ConversationResponse> {
  const params = new URLSearchParams({ thread: "main", kinds: kinds.join(",") });
  if (leaf) params.set("leaf", leaf);
  return getJson(`/api/conversations/${id}?${params}`, signal);
}

/** Fija la rama principal; null vuelve a la automática (la del último mensaje). */
export async function saveBranchChoice(id: number, leaf: string | null): Promise<Branches | null> {
  const res = await getJson<{ branches: Branches | null }>(`/api/conversations/${id}/branch`, null, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ leaf }),
  });
  return res.branches;
}

const sendJson = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/** Oculta un chat o lo vuelve a mostrar (decisión 0038). */
export async function saveHidden(id: number, hidden: boolean): Promise<boolean> {
  return (await getJson<{ hidden: boolean }>(`/api/conversations/${id}/hidden`, null, sendJson("PUT", { hidden }))).hidden;
}

/** Etiquetas con cuántos chats tiene cada una (decisión 0039). */
export async function fetchTags(signal: AbortSignal | null): Promise<Tag[]> {
  return (await getJson<{ items: Tag[] }>("/api/tags", signal)).items;
}

/** Crea una etiqueta, o devuelve la que ya tiene ese nombre. */
export async function createTag(name: string): Promise<TagRef> {
  return (await getJson<{ tag: TagRef }>("/api/tags", null, sendJson("POST", { name }))).tag;
}

export async function renameTag(tagId: number, name: string): Promise<Tag[]> {
  return (await getJson<{ items: Tag[] }>(`/api/tags/${tagId}`, null, sendJson("PATCH", { name }))).items;
}

/** Borra la etiqueta y la saca de todos sus chats. */
export async function deleteTag(tagId: number): Promise<Tag[]> {
  return (await getJson<{ items: Tag[] }>(`/api/tags/${tagId}`, null, sendJson("DELETE"))).items;
}

/** Pone o saca una etiqueta de un chat; devuelve las etiquetas que le quedan. */
export async function saveConversationTag(id: number, tagId: number, on: boolean): Promise<ConversationTag[]> {
  const path = `/api/conversations/${id}/tags/${tagId}`;
  return (await getJson<{ tags: ConversationTag[] }>(path, null, sendJson(on ? "PUT" : "DELETE"))).tags;
}

/** Todo lo que no es diálogo: razonamientos, herramientas, comandos, avisos. */
export const STEP_KINDS: readonly MessageKind[] = [
  "thinking",
  "tool_use",
  "tool_result",
  "image",
  "meta",
  "compact_summary",
  "command",
  "system",
  "other",
];

/** Índice de los tramos de pasos de un chat, sin el texto (decisión 0031). */
export function fetchSteps(id: number, signal: AbortSignal, leaf: string | null = null): Promise<StepsResponse> {
  return getJson(`/api/conversations/${id}/steps${leaf ? `?${new URLSearchParams({ leaf })}` : ""}`, signal);
}

/** Pasos del hilo principal (o de la rama `leaf`) entre dos posiciones, inclusive; sin rango, todos. */
export async function fetchStepMessages(
  id: number,
  range: { fromSeq: number; toSeq: number } | null,
  signal: AbortSignal,
  leaf: string | null = null,
): Promise<StoredMessage[]> {
  const params = new URLSearchParams({ thread: "main", kinds: STEP_KINDS.join(",") });
  if (leaf) params.set("leaf", leaf);
  if (range) {
    params.set("fromSeq", String(range.fromSeq));
    params.set("toSeq", String(range.toSeq));
  }
  const res = await getJson<ConversationResponse>(`/api/conversations/${id}?${params}`, signal);
  return res.messages;
}

// Paquetes de memoria (decisión 0040).

/** Con `files`, cada paquete trae cuántos .md suyos siguen en la carpeta (decisión 0056). */
export async function fetchPacks(signal: AbortSignal | null, files = false): Promise<PackSummary[]> {
  return (await getJson<{ items: PackSummary[] }>(files ? "/api/packs?files=1" : "/api/packs", signal)).items;
}

/** Borra varios paquetes y, si se pide, sus .md (decisión 0056). */
export function deletePacks(ids: number[], deleteFiles: boolean): Promise<PackDeleteResult> {
  return getJson("/api/packs/delete", null, sendJson("POST", { ids, deleteFiles }));
}

export function fetchPack(id: number, signal: AbortSignal | null): Promise<PackDetail> {
  return getJson(`/api/packs/${id}`, signal);
}

/** Crea un paquete, con algunos chats de entrada si vienen. */
export function createPack(name: string, conversationIds: number[] = []): Promise<PackDetail> {
  return getJson("/api/packs", null, sendJson("POST", { name, conversationIds }));
}

export type PackChanges = Partial<Pick<Pack, "name" | "content" | "note" | "target" | "workDir" | "contextLimit" | "margin">>;

export function updatePack(id: number, changes: PackChanges): Promise<PackDetail> {
  return getJson(`/api/packs/${id}`, null, sendJson("PATCH", changes));
}

export function deletePack(id: number, deleteFiles = false): Promise<PackDeleteResult> {
  return getJson(`/api/packs/${id}${deleteFiles ? "?files=1" : ""}`, null, sendJson("DELETE"));
}

/** Suma chats, o los de una etiqueta (sin ocultos ni continuadas). */
export function addToPack(id: number, what: { conversationIds: number[] } | { tagId: number }): Promise<PackDetail> {
  return getJson(`/api/packs/${id}/items`, null, sendJson("POST", what));
}

export function removeFromPack(id: number, conversationId: number): Promise<PackDetail> {
  return getJson(`/api/packs/${id}/items/${conversationId}`, null, sendJson("DELETE"));
}

export function reorderPack(id: number, conversationIds: number[]): Promise<PackDetail> {
  return getJson(`/api/packs/${id}/order`, null, sendJson("PUT", { conversationIds }));
}

export function fetchPackText(id: number, signal: AbortSignal | null): Promise<PackText> {
  return getJson(`/api/packs/${id}/text`, signal);
}

export function launchPack(id: number, channel: LaunchChannel): Promise<LaunchResult> {
  return getJson(`/api/packs/${id}/launch`, null, sendJson("POST", { channel }));
}

/** Cambia los caracteres por token; el servidor recalcula los tokens de toda la base (decisión 0043). */
export async function saveCharsPerToken(charsPerToken: number): Promise<number> {
  return (await getJson<{ charsPerToken: number }>("/api/settings", null, sendJson("PUT", { charsPerToken }))).charsPerToken;
}

/** Prende o apaga la lectura en vivo de Claude Code (decisión 0044). */
export async function saveLiveClaudeCode(liveClaudeCode: boolean): Promise<Settings> {
  return getJson<Settings>("/api/settings", null, sendJson("PUT", { liveClaudeCode }));
}

/** Prende o apaga la lectura en vivo de OpenCode (decisión 0070). */
export async function saveLiveOpencode(liveOpencode: boolean): Promise<Settings> {
  return getJson<Settings>("/api/settings", null, sendJson("PUT", { liveOpencode }));
}

/** Prende o apaga la vigilancia de Descargas (decisión 0045). */
export function saveExportWatch(exportWatch: boolean): Promise<Settings> {
  return getJson<Settings>("/api/settings", null, sendJson("PUT", { exportWatch }));
}

/** Elige si la exportación se mueve o se copia de Descargas. */
export function saveExportAction(exportAction: ExportAction): Promise<Settings> {
  return getJson<Settings>("/api/settings", null, sendJson("PUT", { exportAction }));
}

// Conector MCP (decisión 0055).

/** Lo que muestra el inicio de GET /api/stats: chats y tokens por fuente. */
export interface SourceStats {
  source: "claude-code" | "claude-app" | "opencode";
  conversations: number;
  tokens: number;
  missing: number;
}

export async function fetchStats(signal: AbortSignal | null): Promise<SourceStats[]> {
  return (await getJson<{ bySource: SourceStats[] }>("/api/stats", signal)).bySource;
}

export function fetchConnector(signal: AbortSignal | null): Promise<ConnectorStatus> {
  return getJson<ConnectorStatus>("/api/connector", signal);
}

export function setConnector(client: ConnectorClientId, connected: boolean): Promise<ConnectorResult> {
  return getJson<ConnectorResult>(`/api/connector/${client}/${connected ? "connect" : "disconnect"}`, null, sendJson("POST", {}));
}

/** Cambia el tope de tokens por respuesta del conector (decisión 0052). */
export function saveMcpPageTokens(mcpPageTokens: number): Promise<Settings> {
  return getJson<Settings>("/api/settings", null, sendJson("PUT", { mcpPageTokens }));
}

/** Importa la exportación que espera en Descargas con las partes que haya. */
export function importExportNow(): Promise<ExportImportResult> {
  return getJson<ExportImportResult>("/api/exports/import-now", null, sendJson("POST", {}));
}

/** Corrige el período de la última exportación importada: "auto", "all" o AAAA-MM-DD (decisión 0060). */
export function setExportPeriod(period: string): Promise<ExportImportResult> {
  return getJson<ExportImportResult>("/api/exports/period", null, sendJson("POST", { period }));
}

// Resúmenes (decisión 0047).

export async function fetchProviders(signal: AbortSignal | null): Promise<ProviderInfo[]> {
  return (await getJson<{ items: ProviderInfo[] }>("/api/summaries/providers", signal)).items;
}

export async function fetchSummaries(conversationId: number, signal: AbortSignal | null): Promise<Summary[]> {
  return (await getJson<{ items: Summary[] }>(`/api/conversations/${conversationId}/summaries`, signal)).items;
}

/** Corrige un resumen a mano, o lo escribe si no había. */
export async function saveSummary(conversationId: number, mode: SummaryMode, text: string): Promise<Summary[]> {
  return (await getJson<{ items: Summary[] }>(`/api/conversations/${conversationId}/summaries/${mode}`, null, sendJson("PUT", { text }))).items;
}

export async function deleteSummary(conversationId: number, mode: SummaryMode): Promise<Summary[]> {
  return (await getJson<{ items: Summary[] }>(`/api/conversations/${conversationId}/summaries/${mode}`, null, sendJson("DELETE"))).items;
}

/** Traduce un resumen al idioma de los resúmenes (decisión 0069). Responde al terminar. */
export async function translateSummary(
  conversationId: number,
  mode: SummaryMode,
  request: { provider: SummaryProviderId; model?: string },
  signal: AbortSignal | null,
): Promise<Summary[]> {
  return (await getJson<{ items: Summary[] }>(`/api/conversations/${conversationId}/summaries/${mode}/translate`, signal, sendJson("POST", request))).items;
}

export async function startSummaryJob(request: SummaryJobRequest): Promise<SummaryJob> {
  return (await getJson<{ job: SummaryJob }>("/api/summaries/jobs", null, sendJson("POST", request))).job;
}

/** Cuántos chats y tokens se mandarían al modelo (sin los que ya están al día). */
export function estimateSummaries(
  request: { conversationIds: number[]; mode: SummaryMode; force: boolean },
  signal: AbortSignal | null,
): Promise<{ tokens: number; pending: number }> {
  return getJson("/api/summaries/estimate", signal, sendJson("POST", request));
}

/** La configuración del proveedor compatible con OpenAI, sin la clave. */
export function fetchOpenAiSettings(signal: AbortSignal | null): Promise<OpenAiSettings> {
  return getJson("/api/summaries/openai", signal);
}

export function saveOpenAiSettings(change: OpenAiSettingsChange): Promise<OpenAiSettings> {
  return getJson("/api/summaries/openai", null, sendJson("PUT", change));
}

export async function cancelSummaryJob(): Promise<void> {
  await getJson("/api/summaries/jobs", null, sendJson("DELETE"));
}

export function setPackItemMode(packId: number, conversationId: number, mode: PackMode, onDemand?: boolean): Promise<PackDetail> {
  return getJson(`/api/packs/${packId}/items/${conversationId}/mode`, null, sendJson("PUT", onDemand === undefined ? { mode } : { mode, onDemand }));
}

/** Aplica de una vez los cambios para que el paquete entre (decisión 0051). */
export function applyFitPlan(packId: number, plan: FitPlan): Promise<PackDetail> {
  return getJson(`/api/packs/${packId}/fit`, null, sendJson("POST", plan));
}

/** Cambia el idioma de los resúmenes. */
export function saveSummaryLanguage(summaryLanguage: string): Promise<Settings> {
  return getJson<Settings>("/api/settings", null, sendJson("PUT", { summaryLanguage }));
}

export function fetchSettings(signal: AbortSignal | null): Promise<Settings> {
  return getJson<Settings>("/api/settings", signal);
}

/** Paquetes que tienen un chat. */
export async function fetchPacksOf(conversationId: number, signal: AbortSignal | null): Promise<PackSummary[]> {
  return (await getJson<{ items: PackSummary[] }>(`/api/conversations/${conversationId}/packs`, signal)).items;
}

// ── Temas (decisión 0058) ────────────────────────────────────────────────

/** La pantalla Temas; con `count`, cortada en esa cantidad sin guardarla. */
export function fetchTopics(signal: AbortSignal | null, count?: number): Promise<TopicsView> {
  return getJson<TopicsView>(count === undefined ? "/api/topics" : `/api/topics?count=${count}`, signal);
}

/** Guarda la cantidad de temas y nombra los grupos nuevos. */
export function saveTopicCount(count: number): Promise<TopicsView> {
  return getJson<TopicsView>("/api/topics/count", null, sendJson("PUT", { count }));
}

/** Con `model`, agrupa con otro modelo de embeddings, que pasa a usarse al terminar sus vectores (decisión 0061). */
export async function startTopicJob(kind: TopicJob["kind"], model?: string): Promise<TopicJob | null> {
  const body = model === undefined ? { kind } : { kind, model };
  return (await getJson<{ job: TopicJob | null }>("/api/topics/jobs", null, sendJson("POST", body))).job;
}

export function fetchEmbedModels(): Promise<EmbedModels> {
  return getJson<EmbedModels>("/api/topics/models", null);
}

/** Borra los vectores guardados de un modelo que no está en uso. */
export function deleteEmbedVectors(model: string): Promise<EmbedModels> {
  return getJson<EmbedModels>(`/api/topics/vectors?model=${encodeURIComponent(model)}`, null, { method: "DELETE" });
}

/** El grafo de temas (decisión 0063); con `count`, cortado en esa cantidad sin guardarla. */
export function fetchTopicGraph(signal: AbortSignal | null, count?: number): Promise<TopicGraph> {
  return getJson<TopicGraph>(count === undefined ? "/api/topics/graph" : `/api/topics/graph?count=${count}`, signal);
}

export function fetchGraphSettings(): Promise<GraphSettings> {
  return getJson<GraphSettings>("/api/topics/graph/settings", null);
}

/** Guarda los ajustes que cambian; con null vuelven todos a los de fábrica. */
export function saveGraphSettings(patch: Partial<GraphSettings> | null): Promise<GraphSettings> {
  return getJson<GraphSettings>("/api/topics/graph/settings", null, sendJson("PUT", patch));
}

export async function cancelTopicJob(): Promise<void> {
  await getJson("/api/topics/jobs", null, { method: "DELETE" });
}

/** Una acción sobre los temas: la ruta, el método y el cuerpo, tal cual los pide el servidor. */
export function topicAction(path: string, method: "POST" | "PATCH" | "DELETE" = "POST", body?: unknown): Promise<TopicActionResult> {
  return getJson<TopicActionResult>(`/api/topics/${path}`, null, sendJson(method, body));
}

export function undoTopicAction(undo: TopicUndo): Promise<TopicActionResult> {
  return topicAction("undo", "POST", { undo });
}
