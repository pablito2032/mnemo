// API del visor. Se arma aparte del arranque para poder probarla sin abrir
// un puerto (app.request en los tests).

import { serveStatic } from "@hono/node-server/serve-static";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import {
  LAUNCH_CHANNELS,
  LINK_MAX_CHARS,
  LIST_SORTS,
  OPENAI_PRESETS,
  PACK_CONTENTS,
  PACK_MODES_AVAILABLE,
  SUMMARY_MODES,
  SUMMARY_PROVIDERS,
  type SummaryProviderId,
  TOPIC_COUNT_MAX,
  TOPIC_COUNT_MIN,
  type LaunchResult,
  type OpenAiSettings,
  type PackDeleteResult,
  type ProviderInfo,
  type SearchSort,
  type Settings,
  type SortDir,
} from "../core/api.ts";
import { getPacksDir } from "../core/config.ts";
import { parsePeriod, type ExportPeriod } from "../importers/claude-app/period.ts";
import { MAX_CHARS_PER_TOKEN, MIN_CHARS_PER_TOKEN } from "../core/tokens.ts";
import {
  getCharsPerToken,
  getExportAction,
  getExportWatch,
  getLiveClaudeCode,
  getLiveOpencode,
  getSummaryLanguage,
  setCharsPerToken,
  getOpenAiConfig,
  setClaudeModel,
  setOpenAiConfig,
  setOllamaModel,
  setSummaryLanguage,
  setExportAction,
  setExportWatch,
  setLiveClaudeCode,
  setLiveOpencode,
  getMcpPageTokens,
  setMcpPageTokens,
  MAX_MCP_PAGE_TOKENS,
  MIN_MCP_PAGE_TOKENS,
  getGraphSettings,
  setGraphSettings,
} from "../db/settings.ts";
import { ConnectorError, createConnector, type Connector } from "../connector/index.ts";
import { deleteSummary, editSummary, getSummaries, keepsSummary, saveSummary } from "../db/summaries.ts";
import { createSummaryJobs, JobBusyError, type JobInput, type SummaryJobs } from "../summaries/jobs.ts";
import { translateSummary } from "../summaries/translate.ts";
import type { SummaryProvider } from "../summaries/types.ts";
import { createTopicService, parseTopicUndo, TopicError, type TopicService } from "../topics/service.ts";
import { makeProvider, providerInfo } from "../summaries/providers.ts";
import { estimateSummaryInput } from "../summaries/summarize.ts";
import { isLocalUrl, normalizeBaseUrl } from "../summaries/openai.ts";
import type { ClaudeCodeLive } from "../sync/claude-code-live.ts";
import type { ExportWatch } from "../sync/export-watch.ts";
import type { OpencodeLive } from "../sync/opencode-live.ts";
import type { MessageKind, Source } from "../core/types.ts";
import type { Db } from "../db/connection.ts";
import {
  addTagToPack,
  addToPack,
  applyFitPlan,
  buildPack,
  createPack,
  getPack,
  listPacks,
  PackError,
  packsOfConversation,
  recordLaunch,
  removeFromPack,
  reorderPack,
  setPackItemMode,
  updatePack,
  type PackChanges,
} from "../db/packs.ts";
import { copyFileToClipboard, launchUrl, openTerminal, packFileName, revealInExplorer, savePackFile } from "../packs/deliver.ts";
import { fileMessage } from "../packs/render.ts";
import { deletePacksAndFiles, existingPackFiles } from "../packs/cleanup.ts";
import {
  branchPath,
  getBranches,
  getConversation,
  getConversationTags,
  getMessages,
  getStepRuns,
  listConversations,
  listProjectFolders,
  listTags,
  searchConversations,
  type ConversationFilter,
  type MessageFilter,
  type SearchOptions,
} from "../db/queries.ts";
import {
  createTag,
  deleteTag,
  getStats,
  renameTag,
  setBranchChoice,
  setConversationTag,
  setHidden,
  TagError,
} from "../db/repository.ts";

const SOURCES: readonly Source[] = ["claude-code", "claude-app", "opencode"];
const KINDS: readonly MessageKind[] = [
  "text",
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
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/** Error de parámetros: se responde 400 con el mensaje. */
class BadRequest extends Error {}

const isDirectory = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

export interface AppOptions {
  /** Carpeta con la interfaz armada (dist/web). Sin ella, solo se sirve la API. */
  webRoot?: string;
  /** Carpeta de los paquetes en .md; por defecto la de getPacksDir. */
  packsDir?: () => string;
  /** Marca el archivo guardado en el Explorador; las pruebas pasan una que no hace nada. */
  reveal?: (path: string) => void;
  /** Deja el archivo guardado en el portapapeles. */
  copyFile?: (path: string) => void;
  /** Abre Claude Code en una terminal, en esa carpeta y con ese mensaje, con permiso para leer readDir. */
  openTerminal?: (dir: string, prompt: string, readDir: string) => void;
  /** Lectura en vivo de Claude Code; el ajuste la prende y la apaga. */
  live?: ClaudeCodeLive;
  /** Lectura en vivo de OpenCode; su ajuste la prende y la apaga (decisión 0070). */
  opencode?: OpencodeLive;
  /** Vigilancia de Descargas para la exportación de Claude; el ajuste la prende y la apaga. */
  exports?: ExportWatch;
  /** Tandas de resúmenes; por defecto, las de verdad con los proveedores de esta PC. */
  summaryJobs?: SummaryJobs;
  /** Arma el proveedor elegido; las pruebas pasan uno falso. */
  summaryProvider?: (input: Pick<JobInput, "provider" | "model">) => SummaryProvider;
  /** Estado de los proveedores de resúmenes. */
  providers?: () => Promise<ProviderInfo[]>;
  /** Registro del conector MCP en Claude Code y Desktop; las pruebas pasan uno con rutas temporales. */
  connector?: Connector;
  /** Temas sugeridos (decisión 0058); las pruebas pasan uno con un Ollama falso. */
  topics?: TopicService;
}

export function createApp(db: Db, options: AppOptions = {}): Hono {
  const app = new Hono();

  // Los chats son privados: solo se responde a pedidos dirigidos a esta PC.
  // Escuchar en 127.0.0.1 no alcanza contra el DNS rebinding, por eso se
  // revisa también el Host.
  app.use(async (c, next) => {
    const host = c.req.header("host") ?? new URL(c.req.url).host;
    if (!LOCAL_HOSTS.has(host.replace(/:\d+$/, ""))) return c.json({ error: "Host no permitido" }, 403);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
    if (err instanceof TagError) return c.json({ error: err.message }, err.conflict ? 409 : 400);
    if (err instanceof PackError) return c.json({ error: err.message }, 400);
    if (err instanceof ConnectorError) return c.json({ error: err.message }, 400);
    if (err instanceof JobBusyError) return c.json({ error: err.message }, 409);
    if (err instanceof TopicError) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: "Error interno" }, 500);
  });

  // Temas (decisión 0058). El árbol se arma con los chats que entran en los
  // temas; si un pedido cambia chats o etiquetas, se vuelve a leer.
  const topics = options.topics ?? createTopicService(db);
  app.use(async (c, next) => {
    await next();
    const path = c.req.path;
    if (c.req.method !== "GET" && (path.startsWith("/api/conversations/") || path.startsWith("/api/tags"))) topics.invalidate();
  });
  options.live?.onSync(() => topics.invalidate());
  options.opencode?.onSync(() => topics.invalidate());
  options.exports?.onSync(() => topics.invalidate());

  app.get("/api/stats", (c) => c.json(getStats(db)));

  // Carpetas de Claude Code con su cantidad de chats, para el filtro por proyecto.
  app.get("/api/projects", (c) => c.json({ items: listProjectFolders(db) }));

  // ?source=claude-code|claude-app &project=<ruta> &from=<ISO> &to=<ISO>
  // &missing=true|false &continued=true|false &sidechain=true|false &hidden=true|false &tags=<id>,<id> &untagged=true
  // &limit=1..200 &offset=0..
  // &sort=updated|created|tokens|messages|title|duration|dialog &dir=asc|desc
  app.get("/api/conversations", (c) => {
    const q = c.req.query();
    const filter = parseConversationFilter(q);
    const sort = q["sort"] === undefined ? "updated" : parseEnum(q["sort"], "sort", LIST_SORTS);
    return c.json({
      ...listConversations(db, { ...filter, sort, ...parseDir(q["dir"]) }),
      limit: filter.limit,
      offset: filter.offset,
    });
  });

  // ?q=<texto> &sort=relevance|<los de la lista> &dir=asc|desc &thread=main|all &kinds=text,...
  // más los mismos filtros y la paginación de /api/conversations.
  app.get("/api/search", (c) => {
    const q = c.req.query();
    const query = q["q"]?.trim();
    if (!query) throw new BadRequest("Falta q, el texto a buscar");
    // "recent" era el único orden por fecha antes de la decisión 0032.
    const rawSort = q["sort"] === "recent" ? "updated" : (q["sort"] ?? "relevance");
    const sort = parseEnum<SearchSort>(rawSort, "sort", ["relevance", ...LIST_SORTS]);
    const kinds = parseKinds(q["kinds"]);
    const options: SearchOptions = {
      ...parseConversationFilter(q),
      query,
      sort,
      ...parseDir(q["dir"]),
      mainThreadOnly: parseThread(q["thread"]),
      ...(kinds ? { kinds } : {}),
    };
    return c.json({ ...searchConversations(db, options), limit: options.limit, offset: options.offset });
  });

  // ?thread=main|all (por defecto main) &leaf=<nodo> &kinds=text,thinking,... &fromSeq=<n> &toSeq=<n>
  // leaf elige otra rama en vez del hilo principal (decisión 0037).
  app.get("/api/conversations/:id", (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    const conversation = getConversation(db, id);
    if (!conversation) return c.json({ error: "Chat no encontrado" }, 404);

    const q = c.req.query();
    const branches = getBranches(db, id, q["leaf"] || undefined);
    const path = q["leaf"] ? branchPath(branches) : undefined;
    const filter: MessageFilter = { mainThreadOnly: parseThread(q["thread"]), ...(path ? { path } : {}) };
    const kinds = parseKinds(q["kinds"]);
    if (kinds) filter.kinds = kinds;
    if (q["fromSeq"] !== undefined) filter.fromSeq = parseInteger(q["fromSeq"], "fromSeq", 0, 0, Number.MAX_SAFE_INTEGER);
    if (q["toSeq"] !== undefined) filter.toSeq = parseInteger(q["toSeq"], "toSeq", 0, 0, Number.MAX_SAFE_INTEGER);
    return c.json({ conversation, messages: getMessages(db, id, filter), branches });
  });

  // Tramos de pasos del hilo principal, sin el texto (decisión 0031). ?leaf=<nodo> para otra rama.
  app.get("/api/conversations/:id/steps", (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    if (!getConversation(db, id)) return c.json({ error: "Chat no encontrado" }, 404);
    const leaf = c.req.query("leaf");
    const path = leaf ? branchPath(getBranches(db, id, leaf)) : undefined;
    return c.json({ items: getStepRuns(db, id, path) });
  });

  // Fija la rama principal: { "leaf": "<nodo final>" }, o { "leaf": null } para
  // volver a la automática (decisión 0037). Es PUT con JSON: desde otra página
  // el navegador pide permiso antes de mandarlo, y este servidor no lo da.
  app.put("/api/conversations/:id/branch", async (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    if (!getConversation(db, id)) return c.json({ error: "Chat no encontrado" }, 404);
    const body = (await c.req.json().catch(() => null)) as { leaf?: unknown } | null;
    const leaf = body?.leaf;
    if (!body || (leaf !== null && typeof leaf !== "string")) throw new BadRequest("Falta leaf: el nodo final de la rama, o null");
    if (!setBranchChoice(db, id, leaf)) throw new BadRequest("Ese nodo no es el final de una rama de este chat");
    return c.json({ branches: getBranches(db, id) });
  });

  // Oculta un chat o lo vuelve a mostrar: { "hidden": true|false } (decisión 0038).
  app.put("/api/conversations/:id/hidden", async (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    const body = (await c.req.json().catch(() => null)) as { hidden?: unknown } | null;
    if (typeof body?.hidden !== "boolean") throw new BadRequest("Falta hidden: true o false");
    if (!setHidden(db, id, body.hidden)) return c.json({ error: "Chat no encontrado" }, 404);
    return c.json({ hidden: body.hidden });
  });

  // Etiquetas (decisión 0039): la lista con cuántos chats tiene cada una.
  app.get("/api/tags", (c) => c.json({ items: listTags(db) }));

  // Crea una etiqueta: { "name": "..." }. Si ya existe con ese nombre, devuelve esa.
  app.post("/api/tags", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    if (typeof body?.name !== "string") throw new BadRequest("Falta name: el nombre de la etiqueta");
    return c.json({ tag: createTag(db, body.name) });
  });

  // Cambia el nombre: { "name": "..." }.
  app.patch("/api/tags/:tagId", async (c) => {
    const tagId = parseInteger(c.req.param("tagId"), "tagId", 0, 1, Number.MAX_SAFE_INTEGER);
    const body = (await c.req.json().catch(() => null)) as { name?: unknown } | null;
    if (typeof body?.name !== "string") throw new BadRequest("Falta name: el nombre nuevo");
    if (!renameTag(db, tagId, body.name)) return c.json({ error: "Etiqueta no encontrada" }, 404);
    return c.json({ items: listTags(db) });
  });

  // Borra la etiqueta y la saca de todos sus chats.
  app.delete("/api/tags/:tagId", (c) => {
    const tagId = parseInteger(c.req.param("tagId"), "tagId", 0, 1, Number.MAX_SAFE_INTEGER);
    if (!deleteTag(db, tagId)) return c.json({ error: "Etiqueta no encontrada" }, 404);
    return c.json({ items: listTags(db) });
  });

  // Pone (PUT) o saca (DELETE) una etiqueta de un chat; devuelve las etiquetas del chat.
  const tagRoute = (on: boolean) => (c: Context) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    const tagId = parseInteger(c.req.param("tagId"), "tagId", 0, 1, Number.MAX_SAFE_INTEGER);
    if (!setConversationTag(db, id, tagId, on)) return c.json({ error: "Chat o etiqueta no encontrados" }, 404);
    return c.json({ tags: getConversationTags(db, id) });
  };
  app.put("/api/conversations/:id/tags/:tagId", tagRoute(true));
  app.delete("/api/conversations/:id/tags/:tagId", tagRoute(false));

  // Resúmenes (decisión 0047).
  const summaryProvider = options.summaryProvider ?? ((input: Pick<JobInput, "provider" | "model">) => makeProvider(input, db));
  const summaryJobs = options.summaryJobs ?? createSummaryJobs(db, summaryProvider);
  const providers = options.providers ?? (() => providerInfo(db));
  const summaryMode = (c: Context) => parseEnum(c.req.param("mode") ?? "", "mode", SUMMARY_MODES);

  // Estado de cada proveedor, con los modelos para elegir.
  app.get("/api/summaries/providers", async (c) => c.json({ items: await providers() }));

  // Los resúmenes de un chat, uno por modo.
  app.get("/api/conversations/:id/summaries", (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    if (!getConversation(db, id)) return c.json({ error: "Chat no encontrado" }, 404);
    return c.json({ items: getSummaries(db, id) });
  });

  // Corrige un resumen a mano, o lo escribe si no había: { "text": "..." }. Queda marcado como editado.
  app.put("/api/conversations/:id/summaries/:mode", async (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    const mode = summaryMode(c);
    const text = (await jsonBody(c))["text"];
    if (typeof text !== "string" || !text.trim()) throw new BadRequest("Falta text: el resumen");
    if (text.length > 200_000) throw new BadRequest("El resumen puede tener hasta 200.000 caracteres");
    const hash = db.prepare(`SELECT content_hash AS hash FROM conversations WHERE id = ?`).get(id) as { hash: string } | undefined;
    if (!hash) return c.json({ error: "Chat no encontrado" }, 404);
    db.transaction(() => {
      if (editSummary(db, id, mode, text)) return;
      saveSummary(db, id, { mode, text, provider: "manual", model: "", language: getSummaryLanguage(db), chunks: 0, contentHash: hash.hash });
      editSummary(db, id, mode, text);
    })();
    return c.json({ items: getSummaries(db, id) });
  });

  app.delete("/api/conversations/:id/summaries/:mode", (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    if (!deleteSummary(db, id, summaryMode(c))) return c.json({ error: "Resumen no encontrado" }, 404);
    return c.json({ items: getSummaries(db, id) });
  });

  // La tanda en curso o la última (null si no hubo).
  app.get("/api/summaries/jobs", (c) => c.json({ job: summaryJobs.status() }));

  /** El proveedor y el modelo pedidos ({ provider, model? }), si están disponibles. */
  const chosenProvider = async (body: Record<string, unknown>) => {
    if (typeof body["provider"] !== "string") throw new BadRequest("Falta provider");
    const provider = parseEnum(body["provider"], "provider", SUMMARY_PROVIDERS);
    if (body["model"] !== undefined && typeof body["model"] !== "string") throw new BadRequest("model tiene que ser texto");
    const info = (await providers()).find((p) => p.id === provider);
    if (!info?.available) throw new BadRequest(info?.reason ?? "Ese proveedor no está disponible");
    const model = (body["model"] as string | undefined)?.trim() || info.model;
    if (info.models.length && !info.models.includes(model)) throw new BadRequest(`El modelo ${model} no está entre los disponibles`);
    return { provider, model, info };
  };

  /** Se recuerda el modelo elegido para la próxima vez; la clave de OpenAI queda como estaba. */
  const rememberModel = (provider: SummaryProviderId, model: string) => {
    if (provider === "ollama") setOllamaModel(db, model);
    if (provider === "claude-code") setClaudeModel(db, model);
    if (provider === "openai") {
      const { apiKey: _key, ...config } = getOpenAiConfig(db);
      setOpenAiConfig(db, { ...config, model });
    }
  };

  // Arranca una tanda: { conversationIds, mode, provider, model?, force? }. 409 si hay otra en curso.
  app.post("/api/summaries/jobs", async (c) => {
    const body = await jsonBody(c);
    const conversationIds = [...new Set(idList(body["conversationIds"], "conversationIds"))];
    if (!conversationIds.length) throw new BadRequest("No hay chats para resumir");
    if (typeof body["mode"] !== "string") throw new BadRequest("Falta mode: summary o useful");
    const mode = parseEnum(body["mode"], "mode", SUMMARY_MODES);
    const { provider, model, info } = await chosenProvider(body);
    if (info.maxPerJob !== null && conversationIds.length > info.maxPerJob) {
      throw new BadRequest(`Con este proveedor van hasta ${info.maxPerJob} chats por tanda: elegí menos o usá otro`);
    }
    const job = summaryJobs.start({ conversationIds, mode, provider, model, force: body["force"] === true });
    rememberModel(provider, model);
    return c.json({ job });
  });

  // Traduce un resumen al idioma de los resúmenes (decisión 0069): { provider, model? }.
  // Es una sola llamada al modelo y responde al terminar, con los resúmenes del chat.
  app.post("/api/conversations/:id/summaries/:mode/translate", async (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    const mode = summaryMode(c);
    if (!getConversation(db, id)) return c.json({ error: "Chat no encontrado" }, 404);
    if (!getSummaries(db, id).some((s) => s.mode === mode)) return c.json({ error: "Resumen no encontrado" }, 404);
    const { provider, model } = await chosenProvider(await jsonBody(c));
    try {
      await translateSummary(db, id, mode, summaryProvider({ provider, model }), getSummaryLanguage(db), c.req.raw.signal);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 502);
    }
    rememberModel(provider, model);
    topics.invalidate();
    return c.json({ items: getSummaries(db, id) });
  });

  // El proveedor compatible con OpenAI (decisión 0050): su configuración, sin la clave.
  const openAiSettings = (): OpenAiSettings => {
    const { apiKey, ...config } = getOpenAiConfig(db);
    return { ...config, hasKey: apiKey !== "", local: config.baseUrl !== "" && isLocalUrl(config.baseUrl) };
  };
  app.get("/api/summaries/openai", (c) => c.json(openAiSettings()));

  // { preset, baseUrl, model, apiKey?, contextTokens }. Sin apiKey queda la guardada; "" la borra.
  app.put("/api/summaries/openai", async (c) => {
    const body = await jsonBody(c);
    const preset = parseEnum(typeof body["preset"] === "string" ? body["preset"] : "", "preset", OPENAI_PRESETS.map((p) => p.id));
    if (typeof body["baseUrl"] !== "string" || typeof body["model"] !== "string") throw new BadRequest("Faltan baseUrl y model");
    let baseUrl: string;
    try {
      baseUrl = normalizeBaseUrl(body["baseUrl"]);
    } catch (error) {
      throw new BadRequest(error instanceof Error ? error.message : "La dirección no es válida");
    }
    const model = body["model"].trim();
    if (!model || model.length > 200) throw new BadRequest("Falta el modelo");
    const apiKey = body["apiKey"];
    if (apiKey !== undefined && (typeof apiKey !== "string" || apiKey.length > 500)) throw new BadRequest("apiKey tiene que ser texto");
    const contextTokens = body["contextTokens"];
    if (typeof contextTokens !== "number" || !Number.isInteger(contextTokens) || contextTokens < 2048 || contextTokens > 2_000_000) {
      throw new BadRequest("El contexto tiene que ser un entero entre 2.048 y 2.000.000 tokens");
    }
    setOpenAiConfig(db, { preset, baseUrl, model, contextTokens, ...(typeof apiKey === "string" ? { apiKey: apiKey.trim() } : {}) });
    return c.json(openAiSettings());
  });

  // Cuánto se va a mandar al modelo: { conversationIds, mode?, force? } → { tokens, pending }.
  // Con mode no cuenta los que ya tienen ese resumen al día y se saltearían. Sirve para avisar
  // cuánto cupo del plan gasta claude -p antes de arrancar.
  app.post("/api/summaries/estimate", async (c) => {
    const body = await jsonBody(c);
    const conversationIds = [...new Set(idList(body["conversationIds"], "conversationIds"))];
    const mode = typeof body["mode"] === "string" ? parseEnum(body["mode"], "mode", SUMMARY_MODES) : null;
    const force = body["force"] === true;
    let tokens = 0;
    let pending = 0;
    for (const id of conversationIds) {
      const existing = mode ? getSummaries(db, id).find((s) => s.mode === mode) : undefined;
      if (keepsSummary(existing, force)) continue;
      pending++;
      tokens += estimateSummaryInput(db, id);
    }
    return c.json({ tokens, pending });
  });

  // Cancela la tanda en curso; lo ya resumido queda.
  app.delete("/api/summaries/jobs", (c) => {
    if (!summaryJobs.cancel()) return c.json({ error: "No hay ninguna tanda en curso" }, 404);
    return c.json({ job: summaryJobs.status() });
  });

  // Un resumen nuevo cambia el texto del chat: cuenta como pendiente de agrupar.
  summaryJobs.onStatus((j) => {
    if (j.state !== "running") topics.invalidate();
  });

  // Temas sugeridos, aceptados y descartados, con la tanda en curso.
  // Con ?count=N corta en esa cantidad sin guardarla (el deslizador mientras se arrastra).
  app.get("/api/topics", (c) => {
    const count = c.req.query("count");
    return c.json(topics.view(count === undefined ? undefined : parseInteger(count, "count", 0, TOPIC_COUNT_MIN, TOPIC_COUNT_MAX)));
  });

  // Grafo de temas (decisión 0063): los chats con vector, su tema y sus 10 vecinos.
  // Los vecinos quedan en caché con los vectores; ?count=N corta como /api/topics.
  app.get("/api/topics/graph", (c) => {
    const count = c.req.query("count");
    return c.json(topics.graph(count === undefined ? undefined : parseInteger(count, "count", 0, TOPIC_COUNT_MIN, TOPIC_COUNT_MAX)));
  });

  // Ajustes del grafo: PUT con los que cambian (se mezclan con los guardados), o null para volver a los de fábrica.
  app.get("/api/topics/graph/settings", (c) => c.json(getGraphSettings(db)));
  app.put("/api/topics/graph/settings", async (c) => {
    const body: unknown = await c.req.json().catch(() => {
      throw new BadRequest("El cuerpo tiene que ser JSON");
    });
    if (body !== null && (typeof body !== "object" || Array.isArray(body))) throw new BadRequest("Mandá un objeto con los ajustes, o null para restablecerlos");
    return c.json(setGraphSettings(db, body));
  });

  // Cantidad de temas: { "count": 20 }. Corta al instante y nombra los que falten.
  app.put("/api/topics/count", async (c) => {
    const count = (await jsonBody(c))["count"];
    if (typeof count !== "number") throw new BadRequest("Falta count: la cantidad de temas");
    const view = topics.setCount(count);
    topics.startNames();
    return c.json({ ...view, job: topics.status() });
  });

  // { "kind": "group" } (por defecto: vectores, árbol y nombres) o { "kind": "names" }.
  // Con { "kind": "group", "model": "..." } calcula los vectores de otro modelo
  // de embeddings y recién al terminar pasa a usarlo (decisión 0061).
  app.post("/api/topics/jobs", async (c) => {
    const body = await jsonBody(c);
    const kind = body["kind"] ?? "group";
    if (kind !== "group" && kind !== "names") throw new BadRequest('kind tiene que ser "group" o "names"');
    const model = body["model"];
    if (model !== undefined && (typeof model !== "string" || kind !== "group")) throw new BadRequest("model va solo con kind \"group\", como texto");
    const job = kind === "group" ? topics.startGroup(model?.trim()) : (topics.startNames() ?? topics.status());
    return c.json({ job });
  });

  // Modelos de embeddings: los bajados en Ollama, los recomendados y los vectores guardados de cada uno.
  app.get("/api/topics/models", async (c) => c.json(await topics.models()));

  // Borra los vectores de un modelo que no está en uso: ?model=nombre.
  app.delete("/api/topics/vectors", async (c) => {
    const model = c.req.query("model");
    if (!model) throw new BadRequest("Falta model: el modelo de los vectores");
    return c.json(await topics.deleteVectors(model));
  });

  app.delete("/api/topics/jobs", (c) => {
    if (!topics.cancel()) return c.json({ error: "No hay ninguna tanda de temas en curso" }, 404);
    return c.json({ job: topics.status() });
  });

  const topicKey = (c: Context, name = "key") => {
    const key = c.req.param(name) ?? "";
    if (!/^[0-9a-f]{16}$/.test(key)) throw new BadRequest(`${name} no es la firma de un tema`);
    return key;
  };
  const bodyKey = (value: unknown, name: string) => {
    if (typeof value !== "string" || !/^[0-9a-f]{16}$/.test(value)) throw new BadRequest(`Falta ${name}: la firma de un tema`);
    return value;
  };
  const idParam = (c: Context, name: string) => parseInteger(c.req.param(name), name, 0, 1, Number.MAX_SAFE_INTEGER);

  // Renombra un tema sugerido: { "name": "..." }.
  app.patch("/api/topics/suggestions/:key", async (c) => {
    const name = (await jsonBody(c))["name"];
    if (typeof name !== "string") throw new BadRequest("Falta name: el nombre del tema");
    return c.json(topics.rename(topicKey(c), name));
  });

  // Lo vuelve etiqueta: { "name"?: "..." }.
  app.post("/api/topics/suggestions/:key/accept", async (c) => {
    const name = (await jsonBody(c))["name"];
    if (name !== undefined && typeof name !== "string") throw new BadRequest("name tiene que ser texto");
    return c.json(topics.accept(topicKey(c), name));
  });

  // Lo une con otro: { "into": "<firma>" }; queda el nombre del otro.
  app.post("/api/topics/suggestions/:key/merge", async (c) => {
    const into = bodyKey((await jsonBody(c))["into"], "into");
    return c.json(topics.merge(topicKey(c), into));
  });

  app.post("/api/topics/suggestions/:key/dismiss", (c) => c.json(topics.dismiss(topicKey(c))));

  // Recupera un tema descartado.
  app.delete("/api/topics/dismissed/:id", (c) => c.json(topics.restoreDismissed(idParam(c, "id"))));

  // Saca un chat de un tema sugerido: { "from": "<firma>" }.
  app.post("/api/topics/chats/:id/remove", async (c) => {
    const from = bodyKey((await jsonBody(c))["from"], "from");
    return c.json(topics.removeChat(idParam(c, "id"), from));
  });

  // Lo mueve a otro: { "from": "<firma>" | null, "to": "<firma>", "keep"?: true }. Con keep queda en los dos.
  app.post("/api/topics/chats/:id/move", async (c) => {
    const body = await jsonBody(c);
    const from = body["from"] === undefined || body["from"] === null ? null : bodyKey(body["from"], "from");
    const keep = body["keep"] ?? false;
    if (typeof keep !== "boolean") throw new BadRequest("keep tiene que ser true o false");
    return c.json(topics.moveChat(idParam(c, "id"), from, bodyKey(body["to"], "to"), keep));
  });

  // Temas aceptados: sumar una sugerencia (POST), no sugerirla más (DELETE),
  // sacar un chat del tema (DELETE chats) o dejar de usarlo como tema (DELETE).
  app.post("/api/topics/accepted/:tagId/candidates/:id", (c) => c.json(topics.addCandidate(idParam(c, "tagId"), idParam(c, "id"))));
  app.delete("/api/topics/accepted/:tagId/candidates/:id", (c) => c.json(topics.rejectCandidate(idParam(c, "tagId"), idParam(c, "id"))));
  app.delete("/api/topics/accepted/:tagId/chats/:id", (c) => c.json(topics.removeFromAccepted(idParam(c, "tagId"), idParam(c, "id"))));
  app.delete("/api/topics/accepted/:tagId", (c) => c.json(topics.unaccept(idParam(c, "tagId"))));

  // Deshace la última acción: { "undo": <lo que devolvió la acción> }.
  app.post("/api/topics/undo", async (c) => c.json(topics.undo(parseTopicUndo((await jsonBody(c))["undo"]))));

  // Paquetes de memoria (decisión 0040).
  const packsDir = options.packsDir ?? getPacksDir;
  const reveal = options.reveal ?? revealInExplorer;
  const copyFile = options.copyFile ?? copyFileToClipboard;
  const terminal = options.openTerminal ?? openTerminal;
  const packId = (c: Context) => parseInteger(c.req.param("packId"), "packId", 0, 1, Number.MAX_SAFE_INTEGER);
  /** El paquete armado, o 404. */
  const packDetail = (c: Context, id: number) => {
    const built = buildPack(db, id);
    return built ? c.json(built.detail) : c.json({ error: "Paquete no encontrado" }, 404);
  };
  const jsonBody = async (c: Context) => ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const idList = (value: unknown, name: string): number[] => {
    if (!Array.isArray(value) || !value.every((v) => Number.isInteger(v) && (v as number) > 0)) {
      throw new BadRequest(`${name} tiene que ser una lista de ids`);
    }
    return value as number[];
  };

  // Con ?files=1, cada paquete dice cuántos .md suyos siguen en la carpeta (decisión 0056).
  app.get("/api/packs", (c) => {
    const items = listPacks(db);
    if (c.req.query("files") !== "1") return c.json({ items });
    const files = existingPackFiles(db, packsDir());
    return c.json({ items: items.map((p) => ({ ...p, files: files.get(p.id)?.length ?? 0 })) });
  });

  // Crea un paquete: { "name": "...", "conversationIds"?: [1, 2] }.
  app.post("/api/packs", async (c) => {
    const body = await jsonBody(c);
    const name = body["name"];
    if (typeof name !== "string") throw new BadRequest("Falta name: el nombre del paquete");
    const ids = body["conversationIds"] === undefined ? [] : idList(body["conversationIds"], "conversationIds");
    const pack = db.transaction(() => {
      const created = createPack(db, name);
      addToPack(db, created.id, ids);
      return created;
    })();
    return packDetail(c, pack.id);
  });

  app.get("/api/packs/:packId", (c) => packDetail(c, packId(c)));

  // Cambia nombre, contenido, nota, destino, límite o margen (cualquiera de ellos).
  app.patch("/api/packs/:packId", async (c) => {
    const id = packId(c);
    const body = await jsonBody(c);
    const changes: PackChanges = {};
    for (const key of ["name", "content", "note", "target"] as const) {
      const value = body[key];
      if (value === undefined) continue;
      if (typeof value !== "string") throw new BadRequest(`${key} tiene que ser texto`);
      Object.assign(changes, { [key]: value });
    }
    // null (o vacía) vuelve a la carpeta recomendada.
    if (body["workDir"] !== undefined) {
      if (body["workDir"] !== null && typeof body["workDir"] !== "string") throw new BadRequest("workDir tiene que ser texto o null");
      changes.workDir = body["workDir"];
    }
    for (const key of ["contextLimit", "margin"] as const) {
      const value = body[key];
      if (value === undefined) continue;
      if (typeof value !== "number") throw new BadRequest(`${key} tiene que ser un número`);
      changes[key] = value;
    }
    if (!updatePack(db, id, changes)) return c.json({ error: "Paquete no encontrado" }, 404);
    return packDetail(c, id);
  });

  // Ajustes generales. { "charsPerToken": 2.3 } recalcula los tokens de toda
  // la base, así que la lista y el medidor cambian juntos (decisión 0043).
  // { "liveClaudeCode": false } apaga la lectura en vivo (decisión 0044).
  // { "exportWatch": false } apaga la vigilancia de Descargas y
  // { "exportAction": "copy" } deja los originales en Descargas (0045).
  // { "mcpPageTokens": 8000 } cambia el tope por respuesta del conector (0052),
  // que lo lee en cada llamada. Se puede mandar uno solo.
  const settings = (): Settings => ({
    charsPerToken: getCharsPerToken(db),
    liveClaudeCode: getLiveClaudeCode(db),
    liveOpencode: getLiveOpencode(db),
    exportWatch: getExportWatch(db),
    exportAction: getExportAction(db),
    summaryLanguage: getSummaryLanguage(db),
    mcpPageTokens: getMcpPageTokens(db),
  });
  app.get("/api/settings", (c) => c.json(settings()));
  app.put("/api/settings", async (c) => {
    const body = await jsonBody(c);
    const chars = body["charsPerToken"];
    const live = body["liveClaudeCode"];
    const liveOpencode = body["liveOpencode"];
    const watch = body["exportWatch"];
    const action = body["exportAction"];
    const language = body["summaryLanguage"];
    const pageTokens = body["mcpPageTokens"];
    if ([chars, live, liveOpencode, watch, action, language, pageTokens].every((v) => v === undefined)) {
      throw new BadRequest("Falta charsPerToken, liveClaudeCode, liveOpencode, exportWatch, exportAction, summaryLanguage o mcpPageTokens");
    }
    if (pageTokens !== undefined && (typeof pageTokens !== "number" || !setMcpPageTokens(db, pageTokens))) {
      throw new BadRequest(`mcpPageTokens tiene que ser un número entero entre ${MIN_MCP_PAGE_TOKENS} y ${MAX_MCP_PAGE_TOKENS}`);
    }
    if (language !== undefined && (typeof language !== "string" || !language.trim() || language.length > 40)) {
      throw new BadRequest("summaryLanguage tiene que ser el nombre de un idioma");
    }
    if (typeof language === "string") setSummaryLanguage(db, language);
    if (live !== undefined && typeof live !== "boolean") throw new BadRequest("liveClaudeCode tiene que ser true o false");
    if (liveOpencode !== undefined && typeof liveOpencode !== "boolean") throw new BadRequest("liveOpencode tiene que ser true o false");
    if (watch !== undefined && typeof watch !== "boolean") throw new BadRequest("exportWatch tiene que ser true o false");
    if (action !== undefined && action !== "move" && action !== "copy") throw new BadRequest('exportAction tiene que ser "move" o "copy"');
    if (chars !== undefined && (typeof chars !== "number" || !setCharsPerToken(db, chars))) {
      throw new BadRequest(`charsPerToken tiene que ser un número entre ${MIN_CHARS_PER_TOKEN} y ${MAX_CHARS_PER_TOKEN}`);
    }
    if (typeof live === "boolean") {
      setLiveClaudeCode(db, live);
      if (live) options.live?.start();
      else options.live?.stop();
    }
    if (typeof liveOpencode === "boolean") {
      setLiveOpencode(db, liveOpencode);
      if (liveOpencode) options.opencode?.start();
      else options.opencode?.stop();
    }
    if (action === "move" || action === "copy") {
      setExportAction(db, action);
      options.exports?.refreshStatus();
    }
    if (typeof watch === "boolean") {
      setExportWatch(db, watch);
      if (watch) options.exports?.start();
      else options.exports?.stop();
    }
    return c.json(settings());
  });

  // Conector MCP (decisiones 0055 y 0071): estado en Claude Code, Desktop
  // y OpenCode, y conectar o desconectar cada uno. El tope por página va en /api/settings.
  const connector = options.connector ?? createConnector(db);
  const connectorClient = (c: Context) => {
    const client = c.req.param("client");
    if (client !== "claude-code" && client !== "claude-desktop" && client !== "opencode")
      throw new BadRequest('El cliente tiene que ser "claude-code", "claude-desktop" u "opencode"');
    return client;
  };
  app.get("/api/connector", async (c) => c.json(await connector.status()));
  app.post("/api/connector/:client/connect", async (c) => c.json(await connector.connect(connectorClient(c))));
  app.post("/api/connector/:client/disconnect", async (c) => c.json(await connector.disconnect(connectorClient(c))));

  // Estado de la lectura en vivo; null si este servidor no la tiene.
  app.get("/api/live", (c) => c.json({ status: options.live?.status() ?? null }));
  // El de OpenCode va aparte: cada fuente se prende y apaga sola (decisión 0070).
  app.get("/api/live/opencode", (c) => c.json({ status: options.opencode?.status() ?? null }));

  // Estado de la vigilancia de Descargas; null si este servidor no la tiene.
  app.get("/api/exports", (c) => c.json({ status: options.exports?.status() ?? null }));

  // Importa la exportación que espera en Descargas con las partes que haya
  // (para cuando una no llega). 404 si no hay ninguna.
  app.post("/api/exports/import-now", (c) => {
    const result = options.exports?.importNow() ?? null;
    if (!result) return c.json({ error: "No hay ninguna exportación esperando en Descargas" }, 404);
    return c.json(result);
  });

  // Corrige el período de la última exportación importada: { period: "auto" | "all" | "AAAA-MM-DD" }
  // (decisión 0060). 404 si no hay ninguna importada desde que arrancó el servidor.
  app.post("/api/exports/period", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { period?: unknown } | null;
    let period: ExportPeriod;
    try {
      period = parsePeriod(typeof body?.period === "string" ? body.period : "");
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
    const result = options.exports?.setPeriod(period) ?? null;
    if (!result) return c.json({ error: "No hay ninguna exportación importada para corregir" }, 404);
    return c.json(result);
  });

  // Avisos en vivo (Server-Sent Events): "status" al conectarse y cada vez que
  // cambia el estado de la lectura en vivo, "exports" con el de la vigilancia
  // de Descargas, y "sync" con los chats que se importaron (de Claude Code o
  // de una exportación), y "summaries" con la tanda de resúmenes en curso o la
  // última (decisión 0047). El navegador se reconecta solo si se corta.
  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      const live = options.live;
      const opencode = options.opencode;
      const send = (event: string, data: unknown) => void stream.writeSSE({ event, data: JSON.stringify(data) });
      const exports = options.exports;
      send("status", live?.status() ?? null);
      send("opencode", opencode?.status() ?? null);
      send("exports", exports?.status() ?? null);
      send("summaries", summaryJobs.status());
      const unsubscribe = [
        live?.onStatus((s) => send("status", s)),
        live?.onSync((e) => send("sync", e)),
        opencode?.onStatus((s) => send("opencode", s)),
        opencode?.onSync((e) => send("sync", e)),
        exports?.onStatus((s) => send("exports", s)),
        exports?.onSync((e) => send("sync", e)),
        summaryJobs.onStatus((j) => send("summaries", j)),
        topics.onStatus((j) => send("topics", j)),
      ];
      // Un comentario cada tanto para que nada en el medio corte la conexión por inactividad.
      const ping = setInterval(() => void stream.write(": ping\n\n"), 30_000);
      await new Promise<void>((resolve) => stream.onAbort(resolve));
      clearInterval(ping);
      for (const u of unsubscribe) u?.();
    }),
  );

  // Borra un paquete; con ?files=1, también sus .md (decisión 0056).
  app.delete("/api/packs/:packId", (c) => {
    const result = deletePacksAndFiles(db, [packId(c)], c.req.query("files") === "1", packsDir());
    if (!result.deleted) return c.json({ error: "Paquete no encontrado" }, 404);
    return c.json({ ...result, items: listPacks(db) } satisfies PackDeleteResult);
  });

  // Borra varios: { "ids": [1, 2], "deleteFiles": true } (decisión 0056). Los que ya no existen se saltean.
  app.post("/api/packs/delete", async (c) => {
    const body = await jsonBody(c);
    const ids = idList(body["ids"], "ids");
    if (!ids.length) throw new BadRequest("ids no puede estar vacía");
    const result = deletePacksAndFiles(db, ids, optionalBoolean(body["deleteFiles"]) ?? false, packsDir());
    return c.json({ ...result, items: listPacks(db) } satisfies PackDeleteResult);
  });

  // Suma chats: { "conversationIds": [1, 2] } o { "tagId": 3 } (los de la etiqueta, sin ocultos ni continuadas).
  app.post("/api/packs/:packId/items", async (c) => {
    const id = packId(c);
    if (!getPack(db, id)) return c.json({ error: "Paquete no encontrado" }, 404);
    const body = await jsonBody(c);
    const tagId = body["tagId"];
    if (tagId !== undefined) {
      if (typeof tagId !== "number" || !Number.isInteger(tagId)) throw new BadRequest("tagId tiene que ser un id");
      addTagToPack(db, id, tagId);
    } else {
      addToPack(db, id, idList(body["conversationIds"], "conversationIds"));
    }
    return packDetail(c, id);
  });

  app.delete("/api/packs/:packId/items/:id", (c) => {
    const id = packId(c);
    const conversationId = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    if (!getPack(db, id)) return c.json({ error: "Paquete no encontrado" }, 404);
    removeFromPack(db, id, conversationId);
    return packDetail(c, id);
  });

  // Cómo hereda un chat: { "mode": "full" | "summary" | "useful", "onDemand"?: true } (decisiones 0047 y 0054).
  app.put("/api/packs/:packId/items/:id/mode", async (c) => {
    const id = packId(c);
    const conversationId = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    const body = await jsonBody(c);
    const mode = body["mode"];
    if (typeof mode !== "string") throw new BadRequest(`Falta mode: ${PACK_MODES_AVAILABLE.join(", ")}`);
    const onDemand = optionalBoolean(body["onDemand"]);
    if (!getPack(db, id)) return c.json({ error: "Paquete no encontrado" }, 404);
    if (!setPackItemMode(db, id, conversationId, parseEnum(mode, "mode", PACK_MODES_AVAILABLE), onDemand)) {
      return c.json({ error: "El chat no está en el paquete" }, 404);
    }
    return packDetail(c, id);
  });

  // Cambios para que el paquete entre, de una vez (decisión 0051):
  // { "content"?: "dialog", "modes"?: [{ "conversationId": 1, "mode": "summary" }], "remove"?: [2] }.
  app.post("/api/packs/:packId/fit", async (c) => {
    const id = packId(c);
    if (!getPack(db, id)) return c.json({ error: "Paquete no encontrado" }, 404);
    const body = await jsonBody(c);
    const content = body["content"];
    if (content !== undefined && typeof content !== "string") throw new BadRequest("content tiene que ser texto");
    const rawModes = body["modes"] ?? [];
    if (!Array.isArray(rawModes)) throw new BadRequest("modes tiene que ser una lista");
    const modes = rawModes.map((m: unknown) => {
      const entry = (m ?? {}) as Record<string, unknown>;
      const conversationId = entry["conversationId"];
      if (!Number.isInteger(conversationId) || (conversationId as number) <= 0) throw new BadRequest("Cada modo necesita un conversationId");
      if (typeof entry["mode"] !== "string") throw new BadRequest(`Falta mode: ${PACK_MODES_AVAILABLE.join(", ")}`);
      const onDemand = optionalBoolean(entry["onDemand"]);
      return {
        conversationId: conversationId as number,
        mode: parseEnum(entry["mode"], "mode", PACK_MODES_AVAILABLE),
        ...(onDemand === undefined ? {} : { onDemand }),
      };
    });
    const remove = body["remove"] === undefined ? [] : idList(body["remove"], "remove");
    applyFitPlan(db, id, { ...(content !== undefined ? { content: parseEnum(content, "content", PACK_CONTENTS) } : {}), modes, remove });
    return packDetail(c, id);
  });

  // Ordena los chats: { "conversationIds": [3, 1, 2] }.
  app.put("/api/packs/:packId/order", async (c) => {
    const id = packId(c);
    if (!getPack(db, id)) return c.json({ error: "Paquete no encontrado" }, 404);
    reorderPack(db, id, idList((await jsonBody(c))["conversationIds"], "conversationIds"));
    return packDetail(c, id);
  });

  // El texto entero, para la vista previa.
  app.get("/api/packs/:packId/text", (c) => {
    const built = buildPack(db, packId(c));
    return built ? c.json(built.text) : c.json({ error: "Paquete no encontrado" }, 404);
  });

  // Abre un chat nuevo con el paquete: { "channel": "link" | "file" | "copy" }.
  // link: el texto entero en el link. file: guarda el .md, lo marca en el
  // Explorador, lo copia como archivo y el link lleva solo el mensaje que lo
  // acompaña; en la terminal, en cambio, abre Claude Code con ese mensaje
  // (decisión 0041). copy: solo lo registra; el visor copia el texto.
  app.post("/api/packs/:packId/launch", async (c) => {
    const built = buildPack(db, packId(c));
    if (!built) return c.json({ error: "Paquete no encontrado" }, 404);
    const body = await jsonBody(c);
    if (typeof body["channel"] !== "string") throw new BadRequest("Falta channel: link, file o copy");
    const channel = parseEnum(body["channel"], "channel", LAUNCH_CHANNELS);
    const { pack, items, workDirs } = built.detail;
    const { markdown, chars, tokens } = built.text;
    const conversations = items.filter((i) => i.includedInId === null).length;
    if (!conversations) throw new BadRequest("El paquete no tiene chats");
    const inTerminal = pack.target === "terminal";
    if (inTerminal && channel === "link") throw new BadRequest("En la terminal el paquete va como archivo");
    const workDir = pack.workDir ?? workDirs[0] ?? homedir();
    if (inTerminal && channel === "file" && !isDirectory(workDir)) throw new BadRequest(`No existe la carpeta ${workDir}`);
    if (channel === "link" && chars > LINK_MAX_CHARS) {
      const n = (x: number) => x.toLocaleString("es-AR");
      throw new BadRequest(`El paquete tiene ${n(chars)} caracteres y el link admite unos ${n(LINK_MAX_CHARS)}: usá el archivo`);
    }

    let message = markdown;
    let filePath: string | null = null;
    if (channel === "file") {
      filePath = savePackFile(packsDir(), packFileName(pack.name), markdown);
      message = fileMessage({ filePath, conversations, note: pack.note, target: pack.target });
      if (inTerminal) {
        terminal(workDir, message, dirname(filePath));
      } else {
        reveal(filePath);
        copyFile(filePath);
      }
    }
    const launch = recordLaunch(db, pack, { channel, conversations, chars, tokens, filePath });
    const copy = channel === "copy";
    const result: LaunchResult = {
      launch,
      url: copy || pack.target === "terminal" ? null : launchUrl(pack.target, message),
      message: copy ? "" : message,
      markdown: copy ? markdown : null,
    };
    return c.json(result);
  });

  // Paquetes que tienen un chat.
  app.get("/api/conversations/:id/packs", (c) => {
    const id = parseInteger(c.req.param("id"), "id", 0, 1, Number.MAX_SAFE_INTEGER);
    return c.json({ items: packsOfConversation(db, id) });
  });

  // La interfaz armada: los archivos tal cual y, para cualquier otra ruta que
  // no sea de la API, index.html (el visor navega con #/chat/123).
  const { webRoot } = options;
  if (webRoot) {
    const index = serveStatic({ root: webRoot, path: "index.html" });
    app.use("*", serveStatic({ root: webRoot }));
    app.get("*", (c, next) => (c.req.path.startsWith("/api/") ? next() : index(c, next)));
  }

  app.notFound((c) => c.json({ error: "Ruta no encontrada" }, 404));

  return app;
}

/** Filtros y paginación comunes a la lista y a la búsqueda. */
function parseConversationFilter(q: Record<string, string>): ConversationFilter {
  const filter: ConversationFilter = {
    limit: parseInteger(q["limit"], "limit", DEFAULT_LIMIT, 1, MAX_LIMIT),
    offset: parseInteger(q["offset"], "offset", 0, 0, Number.MAX_SAFE_INTEGER),
  };
  if (q["source"] !== undefined) filter.source = parseEnum(q["source"], "source", SOURCES);
  if (q["project"]) filter.projectPath = q["project"];
  if (q["from"] !== undefined) filter.from = parseDate(q["from"], "from");
  if (q["to"] !== undefined) filter.to = endOfDay(parseDate(q["to"], "to"));
  if (q["missing"] !== undefined) filter.missing = parseBoolean(q["missing"], "missing");
  if (q["continued"] !== undefined) filter.continued = parseBoolean(q["continued"], "continued");
  if (q["sidechain"] !== undefined) filter.sidechain = parseBoolean(q["sidechain"], "sidechain");
  if (q["hidden"] !== undefined) filter.hidden = parseBoolean(q["hidden"], "hidden");
  if (q["tags"]) {
    filter.tagIds = q["tags"].split(",").map((t) => parseInteger(t, "tags", 0, 1, Number.MAX_SAFE_INTEGER));
  }
  if (q["untagged"] !== undefined) filter.untagged = parseBoolean(q["untagged"], "untagged");
  return filter;
}

/** true (por defecto) = solo el hilo principal. */
function parseThread(value: string | undefined): boolean {
  return parseEnum(value ?? "main", "thread", ["main", "all"] as const) === "main";
}

/** Sin dir, cada orden usa su sentido natural. */
function parseDir(value: string | undefined): { dir?: SortDir } {
  return value === undefined ? {} : { dir: parseEnum(value, "dir", ["asc", "desc"] as const) };
}

function parseKinds(value: string | undefined): MessageKind[] | undefined {
  const kinds = value?.split(",").filter(Boolean).map((k) => parseEnum(k, "kinds", KINDS));
  return kinds?.length ? kinds : undefined;
}

function parseInteger(value: string | undefined, name: string, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max) {
    throw new BadRequest(`${name} tiene que ser un entero entre ${min} y ${max}`);
  }
  return n;
}

function parseEnum<T extends string>(value: string, name: string, allowed: readonly T[]): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new BadRequest(`${name} tiene que ser uno de: ${allowed.join(", ")}`);
  }
  return value as T;
}

/** onDemand en un cuerpo JSON: true, false o ausente (queda como estaba). */
function optionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new BadRequest("onDemand tiene que ser true o false");
  return value;
}

function parseBoolean(value: string, name: string): boolean {
  if (value === "true") return true;
  if (value === "false") return false;
  throw new BadRequest(`${name} tiene que ser true o false`);
}

/** Con solo el día, `to` incluye ese día entero. */
const endOfDay = (date: string) => (date.length === 10 ? `${date}T23:59:59.999999Z` : date);

/**
 * Acepta AAAA-MM-DD o una fecha ISO completa. Se compara como texto contra
 * las fechas guardadas, que están en UTC: el visor convierte desde la hora local.
 */
function parseDate(value: string, name: string): string {
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z)?$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new BadRequest(`${name} tiene que ser AAAA-MM-DD o una fecha ISO en UTC (terminada en Z)`);
  }
  return value;
}
