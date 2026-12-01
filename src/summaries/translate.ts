// Traducción de un resumen guardado al idioma de los resúmenes (decisión
// 0069). Pensada para los que hizo Claude, que vienen en inglés, pero sirve
// para cualquiera escrito en otro idioma. Es una sola llamada al modelo.

import type { Db } from "../db/connection.ts";
import { getCharsPerToken } from "../db/settings.ts";
import { getSummary, saveTranslation, type StoredSummary } from "../db/summaries.ts";
import { estimateTokens } from "../core/tokens.ts";
import { translatePrompt, translateSystemPrompt } from "./prompts.ts";
import type { SummaryMode, SummaryProvider } from "./types.ts";

/** Lugar para las instrucciones, que van aparte del texto. */
const INSTRUCTIONS_TOKENS = 300;

export async function translateSummary(
  db: Db,
  conversationId: number,
  mode: SummaryMode,
  provider: SummaryProvider,
  language: string,
  signal?: AbortSignal,
): Promise<StoredSummary> {
  const existing = getSummary(db, conversationId, mode);
  if (!existing) throw new Error("Ese chat no tiene ese resumen.");
  if (existing.language === language) return existing;

  // La traducción ocupa algo más que el original.
  const inputTokens = estimateTokens(existing.text, getCharsPerToken(db));
  const maxTokens = Math.ceil(inputTokens * 1.5) + 200;
  if (INSTRUCTIONS_TOKENS + inputTokens + maxTokens > provider.contextTokens) {
    throw new Error(`El resumen no entra en el contexto de ${provider.model}: elegí otro modelo.`);
  }

  const result = await provider.complete({
    system: translateSystemPrompt(language),
    prompt: translatePrompt(existing.text),
    maxTokens,
    ...(signal ? { signal } : {}),
  });
  const text = result.text.trim();
  if (!text) throw new Error("El modelo no devolvió la traducción.");
  saveTranslation(db, conversationId, mode, text, language, provider.model);
  return getSummary(db, conversationId, mode)!;
}
