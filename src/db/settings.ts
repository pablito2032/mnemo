// Ajustes generales guardados en la base (decisión 0043): los caracteres
// por token con que se estiman los tokens, la lectura en vivo (0044) y la
// vigilancia de Descargas (0045).

import { existsSync } from "node:fs";
import { DEFAULT_CHARS_PER_TOKEN, estimateTokens, MAX_CHARS_PER_TOKEN, MIN_CHARS_PER_TOKEN } from "../core/tokens.ts";
import { defaultOpencodeDbPath } from "../importers/opencode/locate.ts";
import {
  cleanGraphSettings,
  OPENAI_PRESETS,
  TOPIC_COUNT_DEFAULT,
  TOPIC_COUNT_MAX,
  TOPIC_COUNT_MIN,
  type ExportAction,
  type GraphSettings,
  type OpenAiPreset,
} from "../core/api.ts";
import { DEFAULT_CLAUDE_MODEL } from "../summaries/claude-code.ts";
import { DEFAULT_OLLAMA_MODEL } from "../summaries/ollama.ts";
import { DEFAULT_SUMMARY_LANGUAGE } from "../summaries/prompts.ts";
import type { Db } from "./connection.ts";

function getSetting(db: Db, key: string): string | undefined {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as { value: string } | undefined;
  return row?.value;
}

function putSetting(db: Db, key: string, value: string): void {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(key, value);
}

/** Si la lectura en vivo de Claude Code está prendida (decisión 0044). Prendida por defecto. */
export function getLiveClaudeCode(db: Db): boolean {
  return getSetting(db, "live_claude_code") !== "0";
}

export function setLiveClaudeCode(db: Db, on: boolean): void {
  putSetting(db, "live_claude_code", on ? "1" : "0");
}

/**
 * Si la lectura en vivo de OpenCode está prendida (decisión 0070). Sin ajuste,
 * queda prendida solo si existe su base: si no está instalado, no molesta.
 */
export function getLiveOpencode(db: Db): boolean {
  const value = getSetting(db, "live_opencode");
  if (value === "0") return false;
  if (value === "1") return true;
  return existsSync(defaultOpencodeDbPath());
}

export function setLiveOpencode(db: Db, on: boolean): void {
  putSetting(db, "live_opencode", on ? "1" : "0");
}

/** Si se vigila Descargas para importar la exportación sola (decisión 0045). Prendida por defecto. */
export function getExportWatch(db: Db): boolean {
  return getSetting(db, "export_watch") !== "0";
}

export function setExportWatch(db: Db, on: boolean): void {
  putSetting(db, "export_watch", on ? "1" : "0");
}

/** Qué se hace con los archivos de la exportación: moverlos (por defecto) o copiarlos. */
export function getExportAction(db: Db): ExportAction {
  return getSetting(db, "export_action") === "copy" ? "copy" : "move";
}

export function setExportAction(db: Db, action: ExportAction): void {
  putSetting(db, "export_action", action);
}

/** Idioma en que se escriben los resúmenes (decisión 0047). Español por defecto. */
export function getSummaryLanguage(db: Db): string {
  return getSetting(db, "summary_language")?.trim() || DEFAULT_SUMMARY_LANGUAGE;
}

export function setSummaryLanguage(db: Db, language: string): void {
  putSetting(db, "summary_language", language.trim() || DEFAULT_SUMMARY_LANGUAGE);
}

/** El último modelo de Ollama elegido para resumir. */
export function getOllamaModel(db: Db): string {
  return getSetting(db, "ollama_model") || DEFAULT_OLLAMA_MODEL;
}

export function setOllamaModel(db: Db, model: string): void {
  putSetting(db, "ollama_model", model);
}

/** El último modelo de Claude elegido para resumir con `claude -p`. */
export function getClaudeModel(db: Db): string {
  return getSetting(db, "claude_model") || DEFAULT_CLAUDE_MODEL;
}

export function setClaudeModel(db: Db, model: string): void {
  putSetting(db, "claude_model", model);
}

/**
 * El proveedor compatible con OpenAI (decisión 0050). La clave queda en la
 * base, que no sale de la PC ni entra en git; la interfaz nunca la recibe.
 */
export function getOpenAiConfig(db: Db): { preset: OpenAiPreset["id"]; baseUrl: string; model: string; apiKey: string; contextTokens: number } {
  const preset = OPENAI_PRESETS.find((p) => p.id === getSetting(db, "openai_preset")) ?? OPENAI_PRESETS[0]!;
  const context = Number(getSetting(db, "openai_context"));
  return {
    preset: preset.id,
    baseUrl: getSetting(db, "openai_base_url") ?? preset.baseUrl,
    model: getSetting(db, "openai_model") ?? "",
    apiKey: getSetting(db, "openai_api_key") ?? "",
    contextTokens: Number.isInteger(context) && context >= 2048 ? context : preset.contextTokens,
  };
}

export function setOpenAiConfig(
  db: Db,
  config: { preset: OpenAiPreset["id"]; baseUrl: string; model: string; apiKey?: string; contextTokens: number },
): void {
  db.transaction(() => {
    putSetting(db, "openai_preset", config.preset);
    putSetting(db, "openai_base_url", config.baseUrl);
    putSetting(db, "openai_model", config.model);
    putSetting(db, "openai_context", String(config.contextTokens));
    if (config.apiKey !== undefined) putSetting(db, "openai_api_key", config.apiKey);
  })();
}

/**
 * Tokens que devuelve como máximo cada llamada del conector MCP al traer un
 * chat (decisión 0052). Claude Code avisa desde 10.000 y corta en 25.000.
 */
export const DEFAULT_MCP_PAGE_TOKENS = 8000;
export const MIN_MCP_PAGE_TOKENS = 1000;
export const MAX_MCP_PAGE_TOKENS = 20000;

export function getMcpPageTokens(db: Db): number {
  const value = Number(getSetting(db, "mcp_page_tokens"));
  return Number.isInteger(value) && value >= MIN_MCP_PAGE_TOKENS && value <= MAX_MCP_PAGE_TOKENS ? value : DEFAULT_MCP_PAGE_TOKENS;
}

/** Devuelve false si el valor está fuera de rango. */
export function setMcpPageTokens(db: Db, value: number): boolean {
  if (!Number.isInteger(value) || value < MIN_MCP_PAGE_TOKENS || value > MAX_MCP_PAGE_TOKENS) return false;
  putSetting(db, "mcp_page_tokens", String(value));
  return true;
}

/** Ajustes del grafo de temas (decisión 0063). Lo que no se guardó, por defecto. */
export function getGraphSettings(db: Db): GraphSettings {
  const raw = getSetting(db, "graph_settings");
  if (!raw) return cleanGraphSettings(null);
  try {
    return cleanGraphSettings(JSON.parse(raw));
  } catch {
    return cleanGraphSettings(null);
  }
}

/** Guarda los ajustes que vengan en `patch` sobre los que había; null vuelve todo a los de fábrica. */
export function setGraphSettings(db: Db, patch: unknown): GraphSettings {
  const next = patch === null ? cleanGraphSettings(null) : cleanGraphSettings(patch, getGraphSettings(db));
  putSetting(db, "graph_settings", JSON.stringify(next));
  return next;
}

/** Cuántos temas sugeridos se muestran (decisión 0058). 20 por defecto. */
export function getTopicCount(db: Db): number {
  const value = Number(getSetting(db, "topic_count"));
  return Number.isInteger(value) && value >= TOPIC_COUNT_MIN && value <= TOPIC_COUNT_MAX ? value : TOPIC_COUNT_DEFAULT;
}

/** Devuelve false si el valor está fuera de rango. */
export function setTopicCount(db: Db, value: number): boolean {
  if (!Number.isInteger(value) || value < TOPIC_COUNT_MIN || value > TOPIC_COUNT_MAX) return false;
  putSetting(db, "topic_count", String(value));
  return true;
}

/**
 * Modelo de embeddings de los temas (decisión 0061), o null si no se eligió
 * ninguno: entonces vale el de siempre. Cambia recién cuando terminan de
 * calcularse sus vectores.
 */
export function getEmbedModel(db: Db): string | null {
  return getSetting(db, "embed_model") ?? null;
}

export function setEmbedModel(db: Db, model: string): void {
  putSetting(db, "embed_model", model);
}

/**
 * Cuándo cambió Mnemo por última vez la configuración de Claude Desktop
 * (decisión 0055): si Desktop arrancó antes, todavía no tomó el cambio.
 */
export function getDesktopConfigChangedAt(db: Db): string | null {
  return getSetting(db, "desktop_config_changed_at") ?? null;
}

export function setDesktopConfigChangedAt(db: Db, iso: string): void {
  putSetting(db, "desktop_config_changed_at", iso);
}

/**
 * Cuándo cambió Mnemo por última vez la configuración de OpenCode
 * (decisión 0071): si OpenCode arrancó antes, todavía no tomó el cambio.
 */
export function getOpencodeConfigChangedAt(db: Db): string | null {
  return getSetting(db, "opencode_config_changed_at") ?? null;
}

export function setOpencodeConfigChangedAt(db: Db, iso: string): void {
  putSetting(db, "opencode_config_changed_at", iso);
}

/** El valor elegido, o el medido por defecto si no se tocó. */
export function getCharsPerToken(db: Db): number {
  const value = Number(getSetting(db, "chars_per_token"));
  return value >= MIN_CHARS_PER_TOKEN && value <= MAX_CHARS_PER_TOKEN ? value : DEFAULT_CHARS_PER_TOKEN;
}

/**
 * Cambia los caracteres por token y recalcula los tokens guardados. Devuelve
 * false si el valor está fuera de rango. Redondea a dos decimales.
 */
export function setCharsPerToken(db: Db, value: number): boolean {
  if (!Number.isFinite(value) || value < MIN_CHARS_PER_TOKEN || value > MAX_CHARS_PER_TOKEN) return false;
  db.transaction(() => {
    putSetting(db, "chars_per_token", String(Math.round(value * 100) / 100));
    syncTokenEstimates(db);
  })();
  return true;
}

/**
 * Si los tokens de la base se calcularon con otro valor, los recalcula: los
 * de cada mensaje y documento con el mismo cálculo que al importar, y los de
 * cada chat como la suma de su hilo principal. Corre al abrir la base, así
 * que una base de antes de la decisión 0043 se pone al día sola.
 */
export function syncTokenEstimates(db: Db): void {
  const charsPerToken = getCharsPerToken(db);
  if (Number(getSetting(db, "tokens_estimated_with")) === charsPerToken) return;
  db.transaction(() => {
    recount(db, "messages", "text", charsPerToken);
    recount(db, "project_docs", "content", charsPerToken);
    // Igual que applyMainThread, para todos los chats.
    db.prepare(
      `UPDATE conversations SET
         token_estimate = COALESCE((SELECT SUM(token_estimate) FROM messages
           WHERE conversation_id = conversations.id AND in_main_thread = 1), 0),
         dialog_token_estimate = COALESCE((SELECT SUM(token_estimate) FROM messages
           WHERE conversation_id = conversations.id AND in_main_thread = 1 AND kind = 'text'), 0)`,
    ).run();
    putSetting(db, "tokens_estimated_with", String(charsPerToken));
  })();
}

/**
 * Recalcula token_estimate de una tabla en tandas: no se puede escribir
 * mientras se recorre una consulta, y traer todo junto ocupa cientos de MB.
 */
function recount(db: Db, table: "messages" | "project_docs", column: "text" | "content", charsPerToken: number): void {
  const select = db.prepare(`SELECT id, ${column} AS text FROM ${table} WHERE id > ? ORDER BY id LIMIT 2000`);
  const update = db.prepare(`UPDATE ${table} SET token_estimate = ? WHERE id = ?`);
  let last = 0;
  for (;;) {
    const rows = select.all(last) as { id: number; text: string }[];
    if (!rows.length) return;
    for (const row of rows) update.run(estimateTokens(row.text, charsPerToken), row.id);
    last = rows[rows.length - 1]!.id;
  }
}
