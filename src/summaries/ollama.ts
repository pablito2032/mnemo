// Proveedor Ollama (decisión 0047): local y gratis. Habla con su API en
// http://127.0.0.1:11434, o la de OLLAMA_HOST.

import { ProviderError, type CompletionRequest, type CompletionResult, type SummaryProvider } from "./types.ts";

export const DEFAULT_OLLAMA_MODEL = "gemma4:12b";

/**
 * Contexto que se le pide al modelo. Gemma 4 acepta mucho más, pero el caché
 * crece con el contexto y en una placa de 12 GB 32.768 entra junto al modelo.
 */
export const DEFAULT_OLLAMA_CONTEXT = 32_768;

/** Una respuesta de un tramo largo puede tardar varios minutos en una placa chica. */
const REQUEST_TIMEOUT_MS = 15 * 60_000;

export interface OllamaOptions {
  model?: string;
  contextTokens?: number;
  host?: string;
  /** Para las pruebas. */
  fetch?: typeof fetch;
}

export function ollamaHost(): string {
  const host = process.env["OLLAMA_HOST"]?.trim();
  if (!host) return "http://127.0.0.1:11434";
  const withScheme = /^https?:\/\//.test(host) ? host : `http://${host}`;
  return withScheme.replace(/\/+$/, "").replace("://0.0.0.0", "://127.0.0.1");
}

export function createOllamaProvider(options: OllamaOptions = {}): SummaryProvider {
  const model = options.model ?? DEFAULT_OLLAMA_MODEL;
  const contextTokens = options.contextTokens ?? DEFAULT_OLLAMA_CONTEXT;
  const host = options.host ?? ollamaHost();
  const doFetch = options.fetch ?? fetch;

  /**
   * Los modelos que razonan (como Gemma 4) lo hacen por defecto y gastan en
   * eso el tope de tokens: la respuesta llegaba vacía. Para resumir no hace
   * falta, así que se apaga; si el modelo no lo admite, se pide sin el campo.
   */
  let sendThink = true;

  async function complete(request: CompletionRequest): Promise<CompletionResult> {
    try {
      return await completeOnce(request);
    } catch (error) {
      if (!(error instanceof ThinkUnsupported)) throw error;
      sendThink = false;
      return completeOnce(request);
    }
  }

  async function completeOnce(request: CompletionRequest): Promise<CompletionResult> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await doFetch(`${host}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          ...(sendThink ? { think: false } : {}),
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
          ],
          // Temperatura baja: un resumen tiene que ser fiel, no creativo.
          options: { num_ctx: contextTokens, num_predict: request.maxTokens, temperature: 0.2 },
        }),
        signal,
      });
    } catch (error) {
      if (request.signal?.aborted) throw error;
      if (timeout.aborted) throw new ProviderError(`Ollama no respondió en ${REQUEST_TIMEOUT_MS / 60_000} minutos.`);
      throw new ProviderError(`Ollama no responde en ${host}. ¿Está abierto? Se instala desde ollama.com.`, { fatal: true });
    }
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    if (!res.ok) {
      if (sendThink && /think/i.test(body.error ?? "")) throw new ThinkUnsupported();
      if (res.status === 404 && /not found/i.test(body.error ?? "")) {
        throw new ProviderError(`El modelo ${model} no está bajado en Ollama. Bajalo con: ollama pull ${model}`, { fatal: true });
      }
      throw new ProviderError(`Ollama respondió ${res.status}: ${body.error ?? "sin detalle"}`);
    }
    const text = stripThinking(body.message?.content ?? "");
    if (!text) throw new ProviderError(`El modelo ${model} devolvió una respuesta vacía.`);
    return {
      text,
      ...(body.prompt_eval_count !== undefined ? { inputTokens: body.prompt_eval_count } : {}),
      ...(body.eval_count !== undefined ? { outputTokens: body.eval_count } : {}),
    };
  }

  return { id: "ollama", model, contextTokens, complete };
}

class ThinkUnsupported extends Error {}

/** Algunos modelos piensan en voz alta entre <think>…</think> antes de responder. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

/** Modelos bajados en Ollama, o null si no responde. */
export async function listOllamaModels(host = ollamaHost(), doFetch: typeof fetch = fetch): Promise<string[] | null> {
  try {
    const res = await doFetch(`${host}/api/tags`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { models?: { name: string }[] };
    return (body.models ?? []).map((m) => m.name);
  } catch {
    return null;
  }
}
