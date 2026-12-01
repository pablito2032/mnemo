// Los proveedores de resúmenes tal como están en esta PC (decisión 0047).

import type { ProviderInfo } from "../core/api.ts";
import type { Db } from "../db/connection.ts";
import { getClaudeModel, getOllamaModel, getOpenAiConfig } from "../db/settings.ts";
import {
  CLAUDE_MAX_PER_JOB,
  CLAUDE_MODELS,
  claudeNotice,
  claudeStatus,
  claudeUnavailableReason,
  createClaudeCodeProvider,
  type ClaudeStatus,
} from "./claude-code.ts";
import type { JobInput } from "./jobs.ts";
import { createOllamaProvider, DEFAULT_OLLAMA_MODEL, listOllamaModels, ollamaHost } from "./ollama.ts";
import { createOpenAiProvider, isLocalUrl, listOpenAiModels } from "./openai.ts";
import { ProviderError, type SummaryProvider } from "./types.ts";

/** Consultar la sesión de Claude Code tarda un segundo: se recuerda un rato. */
const STATUS_TTL_MS = 60_000;
let cachedStatus: { at: number; status: Promise<ClaudeStatus> } | null = null;

function cachedClaudeStatus(): Promise<ClaudeStatus> {
  if (!cachedStatus || Date.now() - cachedStatus.at > STATUS_TTL_MS) cachedStatus = { at: Date.now(), status: claudeStatus() };
  return cachedStatus.status;
}

export interface ProviderSources {
  fetch?: typeof fetch;
  claude?: () => Promise<ClaudeStatus>;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Estado de cada proveedor, con los modelos para elegir. */
export async function providerInfo(db: Db, sources: ProviderSources = {}): Promise<ProviderInfo[]> {
  const doFetch = sources.fetch ?? fetch;
  const host = ollamaHost();
  const openai = getOpenAiConfig(db);
  const openaiReady = !!openai.baseUrl && !!openai.model && (!!openai.apiKey || isLocalUrl(openai.baseUrl));
  const [models, claude, remoteModels] = await Promise.all([
    listOllamaModels(host, doFetch),
    (sources.claude ?? cachedClaudeStatus)(),
    // Recién configurado se le pregunta qué modelos tiene: antes no hay a quién.
    openaiReady ? listOpenAiModels(openai.baseUrl, openai.apiKey, doFetch) : Promise.resolve(null),
  ]);

  const chosen = getOllamaModel(db);
  const ollama: ProviderInfo = {
    id: "ollama",
    available: !!models?.length,
    reason:
      models === null
        ? `Ollama no responde en ${host}. ¿Está abierto? Se instala desde ollama.com.`
        : models.length
          ? null
          : `No hay modelos bajados en Ollama. Bajá uno con: ollama pull ${DEFAULT_OLLAMA_MODEL}`,
    models: models ?? [],
    model: models?.includes(chosen) ? chosen : models?.includes(DEFAULT_OLLAMA_MODEL) ? DEFAULT_OLLAMA_MODEL : (models?.[0] ?? chosen),
    notice: null,
    maxPerJob: null,
    configurable: false,
  };

  const claudeReason = claudeUnavailableReason(claude);
  const claudeCode: ProviderInfo = {
    id: "claude-code",
    available: claudeReason === null,
    reason: claudeReason,
    models: [...CLAUDE_MODELS],
    model: getClaudeModel(db),
    notice: claudeReason === null ? claudeNotice(claude) : null,
    maxPerJob: CLAUDE_MAX_PER_JOB,
    configurable: false,
  };

  // Si el servidor no lista sus modelos, se ofrece solo el configurado.
  const listed = remoteModels?.length ? remoteModels : [];
  const compatible: ProviderInfo = {
    id: "openai",
    available: openaiReady,
    reason: openaiReady
      ? null
      : !openai.model
        ? "Falta configurarlo: elegí el servicio, la dirección, el modelo y la clave."
        : "Falta la clave del servicio.",
    models: openai.model && !listed.includes(openai.model) ? [openai.model, ...listed] : listed,
    model: openai.model,
    notice: openaiReady && !isLocalUrl(openai.baseUrl) ? `Los chats salen de tu PC hacia ${hostOf(openai.baseUrl)}.` : null,
    maxPerJob: null,
    configurable: true,
  };
  return [ollama, claudeCode, compatible];
}

/** Arma el proveedor de una tanda o de una traducción. */
export function makeProvider(input: Pick<JobInput, "provider" | "model">, db?: Db): SummaryProvider {
  if (input.provider === "ollama") return createOllamaProvider({ model: input.model });
  if (input.provider === "claude-code") return createClaudeCodeProvider({ model: input.model });
  if (input.provider === "openai" && db) {
    const config = getOpenAiConfig(db);
    return createOpenAiProvider({ baseUrl: config.baseUrl, apiKey: config.apiKey, contextTokens: config.contextTokens, model: input.model });
  }
  throw new ProviderError("Ese proveedor no está disponible.", { fatal: true });
}
