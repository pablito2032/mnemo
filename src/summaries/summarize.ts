// Resumen de un chat de punta a punta (decisión 0047): arma el texto del
// chat, lo corta en tramos si no entra en el modelo, resume y guarda.

import { getConversationSummaries, getMessages } from "../db/queries.ts";
import { getCharsPerToken, getSummaryLanguage } from "../db/settings.ts";
import { getSummary, keepsSummary, saveSummary, type StoredSummary } from "../db/summaries.ts";
import type { Db } from "../db/connection.ts";
import { CONTENT_KINDS, conversationFacts, renderMessages } from "../packs/render.ts";
import { estimateTokens } from "../core/tokens.ts";
import { chunkParts, groupByLength } from "./chunk.ts";
import { chunkPrompt, combinePrompt, fullPrompt, mergeNotesPrompt, systemPrompt } from "./prompts.ts";
import type { SummaryMode, SummaryProvider } from "./types.ts";

/** Tokens de respuesta: las notas de un tramo y el resultado final. */
const NOTES_MAX_TOKENS = 1_200;
const FINAL_MAX_TOKENS = 2_500;

/** Lugar para las instrucciones, que van aparte del texto del chat. */
const INSTRUCTIONS_TOKENS = 800;

/**
 * Qué se le pasa al modelo de cada chat: el diálogo con las herramientas
 * abreviadas. Los razonamientos y las salidas enteras ocupan mucho y
 * aportan poco a un resumen.
 */
const CONTENT = "tools" as const;

export interface SummarizeProgress {
  /** 'chunk': notas de un tramo; 'merge': juntando notas; 'final': el resultado. */
  phase: "chunk" | "merge" | "final";
  done: number;
  total: number;
}

export interface SummarizeOptions {
  /** Regenera aunque haya un resumen al día o corregido a mano. */
  force?: boolean;
  /** Si no viene, el ajuste general. */
  language?: string;
  signal?: AbortSignal;
  onProgress?: (progress: SummarizeProgress) => void;
}

export interface SummarizeResult {
  summary: StoredSummary;
  /** false si se devolvió el que ya estaba. */
  generated: boolean;
  /** Llamadas al modelo y tramos en que se cortó el chat. */
  calls: number;
  chunks: number;
}

export async function summarizeConversation(
  db: Db,
  conversationId: number,
  mode: SummaryMode,
  provider: SummaryProvider,
  options: SummarizeOptions = {},
): Promise<SummarizeResult> {
  const existing = getSummary(db, conversationId, mode);
  // Al día, o corregido a mano: no se pisa sin pedirlo. El de Claude sí (decisión 0069).
  if (existing && keepsSummary(existing, options.force ?? false)) {
    return { summary: existing, generated: false, calls: 0, chunks: existing.chunks };
  }

  const { header, parts } = summaryInput(db, conversationId);
  if (!parts.length) throw new Error("El chat no tiene mensajes para resumir.");
  const { hash } = db.prepare(`SELECT content_hash AS hash FROM conversations WHERE id = ?`).get(conversationId) as { hash: string };
  const language = options.language ?? getSummaryLanguage(db);
  const run = await runSummary({
    mode,
    provider,
    language,
    header,
    parts,
    charsPerToken: getCharsPerToken(db),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  });

  saveSummary(db, conversationId, {
    mode,
    text: run.text,
    provider: provider.id,
    model: provider.model,
    language,
    chunks: run.chunks,
    contentHash: hash,
  });
  return { summary: getSummary(db, conversationId, mode)!, generated: true, calls: run.calls, chunks: run.chunks };
}

/** Lo que se le pasa al modelo de un chat: título y datos arriba, y los mensajes armados. */
function summaryInput(db: Db, conversationId: number): { header: string; parts: string[] } {
  const conversation = getConversationSummaries(db, [conversationId])[0];
  if (!conversation) throw new Error(`No existe el chat ${conversationId}`);
  const messages = getMessages(db, conversationId, { mainThreadOnly: true, kinds: [...CONTENT_KINDS[CONTENT]] });
  const header = `# ${conversation.title?.trim() || "Sin título"}\n\n${conversationFacts(conversation)}`;
  return { header, parts: renderMessages(messages, CONTENT) };
}

/** Tokens del chat que se le mandan al modelo para resumirlo (sin las instrucciones ni las notas). */
export function estimateSummaryInput(db: Db, conversationId: number): number {
  const { header, parts } = summaryInput(db, conversationId);
  return estimateTokens([header, ...parts].join("\n\n"), getCharsPerToken(db));
}

export interface RunInput {
  mode: SummaryMode;
  provider: SummaryProvider;
  language: string;
  /** Título y datos del chat; va al principio de cada tramo. */
  header: string;
  /** Los mensajes ya armados, en orden. */
  parts: readonly string[];
  /** Para pasar de tokens a caracteres, del lado seguro. */
  charsPerToken: number;
  signal?: AbortSignal;
  onProgress?: (progress: SummarizeProgress) => void;
}

/**
 * El resumen en sí, sin la base. Si el chat entra de una vez, una sola
 * llamada; si no, notas por tramo y después el resultado con las notas,
 * juntándolas antes en grupos si tampoco entran todas juntas.
 */
export async function runSummary(input: RunInput): Promise<{ text: string; calls: number; chunks: number }> {
  const { mode, provider, signal } = input;
  const system = systemPrompt(input.language);
  const budget = (outputTokens: number) =>
    Math.floor((provider.contextTokens - INSTRUCTIONS_TOKENS - outputTokens) * input.charsPerToken);
  let calls = 0;
  const ask = async (prompt: string, maxTokens: number) => {
    signal?.throwIfAborted();
    calls++;
    return (await provider.complete({ system, prompt, maxTokens, ...(signal ? { signal } : {}) })).text;
  };

  const whole = [input.header, ...input.parts].join("\n\n");
  if (whole.length <= budget(FINAL_MAX_TOKENS)) {
    input.onProgress?.({ phase: "final", done: 0, total: 1 });
    const text = await ask(fullPrompt(mode, whole), FINAL_MAX_TOKENS);
    input.onProgress?.({ phase: "final", done: 1, total: 1 });
    return { text, calls, chunks: 1 };
  }

  const chunkBudget = budget(NOTES_MAX_TOKENS) - input.header.length - 2;
  if (chunkBudget < 1_000) throw new Error(`El contexto de ${provider.model} es demasiado chico para resumir por partes.`);
  const chunks = chunkParts(input.parts, chunkBudget);
  let notes: string[] = [];
  for (const [i, chunk] of chunks.entries()) {
    input.onProgress?.({ phase: "chunk", done: i, total: chunks.length });
    notes.push(await ask(chunkPrompt(mode, `${input.header}\n\n${chunk}`, i + 1, chunks.length), NOTES_MAX_TOKENS));
  }
  input.onProgress?.({ phase: "chunk", done: chunks.length, total: chunks.length });

  // Si las notas no entran juntas, se juntan por grupos hasta que entren.
  const finalBudget = budget(FINAL_MAX_TOKENS);
  while (notes.join("\n\n").length > finalBudget) {
    const groups = groupByLength(notes, budget(NOTES_MAX_TOKENS));
    // Un grupo por nota: juntar no achicaría nada.
    if (groups.length >= notes.length) break;
    const merged: string[] = [];
    for (const [i, group] of groups.entries()) {
      input.onProgress?.({ phase: "merge", done: i, total: groups.length });
      merged.push(group.length === 1 ? group[0]! : await ask(mergeNotesPrompt(group), NOTES_MAX_TOKENS));
    }
    notes = merged;
  }

  input.onProgress?.({ phase: "final", done: 0, total: 1 });
  const text = await ask(combinePrompt(mode, notes), FINAL_MAX_TOKENS);
  input.onProgress?.({ phase: "final", done: 1, total: 1 });
  return { text, calls, chunks: chunks.length };
}
