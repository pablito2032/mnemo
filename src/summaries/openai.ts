// Proveedor compatible con OpenAI (decisión 0047): cualquier servidor con
// /chat/completions. Sirve para Gemini (nivel gratuito), OpenRouter (modelos
// gratis) o un servidor local como LM Studio. Si la dirección no es de esta
// PC, los chats salen de la PC: la app lo avisa y pide confirmarlo.

import { stripThinking } from "./ollama.ts";
import { ProviderError, type CompletionRequest, type CompletionResult, type SummaryProvider } from "./types.ts";

export { OPENAI_PRESETS, type OpenAiPreset } from "../core/api.ts";

export interface OpenAiConfig {
  baseUrl: string;
  model: string;
  /** Vacía si el servidor no pide clave (los locales). */
  apiKey: string;
  contextTokens: number;
}

const REQUEST_TIMEOUT_MS = 10 * 60_000;

/** La dirección sin barras al final. Tira error si no es http o https. */
export function normalizeBaseUrl(url: string): string {
  const clean = url.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new ProviderError("La dirección no es válida: tiene que empezar con http:// o https://");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ProviderError("La dirección no es válida: tiene que empezar con http:// o https://");
  }
  return clean;
}

/** Si el servidor está en esta PC: entonces los chats no salen. */
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\./.test(host);
  } catch {
    return false;
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

function headers(apiKey: string): Record<string, string> {
  return { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) };
}

export function createOpenAiProvider(config: OpenAiConfig, doFetch: typeof fetch = fetch): SummaryProvider {
  const base = normalizeBaseUrl(config.baseUrl);
  const where = hostOf(base);
  /**
   * Los modelos que razonan gastan en eso el tope de la respuesta (con Gemma 4,
   * 74 tokens para decir "Hola"). `reasoning_effort: "none"` lo apaga en Ollama,
   * Gemini y OpenRouter; si un servidor no lo admite, se pide sin el campo.
   */
  let sendReasoning = true;

  async function complete(request: CompletionRequest): Promise<CompletionResult> {
    const first = await completeOnce(request, sendReasoning);
    if (first !== RETRY_WITHOUT_REASONING) return first;
    sendReasoning = false;
    return (await completeOnce(request, false)) as CompletionResult;
  }

  async function completeOnce(request: CompletionRequest, withReasoning: boolean): Promise<CompletionResult | typeof RETRY_WITHOUT_REASONING> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await doFetch(`${base}/chat/completions`, {
        method: "POST",
        headers: headers(config.apiKey),
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
          ],
          max_tokens: request.maxTokens,
          temperature: 0.2,
          stream: false,
          ...(withReasoning ? { reasoning_effort: "none" } : {}),
        }),
        signal,
      });
    } catch (error) {
      if (request.signal?.aborted) throw error;
      if (timeout.aborted) throw new ProviderError(`${where} no respondió en ${REQUEST_TIMEOUT_MS / 60_000} minutos.`);
      throw new ProviderError(`No se pudo conectar con ${where}. ¿Está bien la dirección${isLocalUrl(base) ? " y el servidor abierto" : ""}?`, { fatal: true });
    }
    const body = (await res.json().catch(() => ({}))) as {
      error?: { message?: string } | string;
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    if (!res.ok) {
      const message = errorText(body.error);
      if (withReasoning && res.status === 400 && /reasoning/i.test(message)) return RETRY_WITHOUT_REASONING;
      throw explainHttpError(res.status, message, config.model, where);
    }
    const text = stripThinking(body.choices?.[0]?.message?.content ?? "");
    if (!text) {
      const cut = body.choices?.[0]?.finish_reason === "length";
      throw new ProviderError(
        cut
          ? `${config.model} se quedó sin lugar para responder: puede que esté razonando antes. Probá con otro modelo.`
          : `${config.model} devolvió una respuesta vacía.`,
      );
    }
    return {
      text,
      ...(body.usage?.prompt_tokens !== undefined ? { inputTokens: body.usage.prompt_tokens } : {}),
      ...(body.usage?.completion_tokens !== undefined ? { outputTokens: body.usage.completion_tokens } : {}),
    };
  }

  return { id: "openai", model: config.model, contextTokens: config.contextTokens, complete };
}

const RETRY_WITHOUT_REASONING = Symbol("sin reasoning_effort");

function errorText(error: { message?: string } | string | undefined): string {
  if (!error) return "sin detalle";
  return typeof error === "string" ? error : (error.message ?? "sin detalle");
}

/** Un error del servidor, explicado. La clave, el modelo y el límite frenan la tanda. */
export function explainHttpError(status: number, message: string, model: string, where: string): ProviderError {
  const short = message.length > 300 ? `${message.slice(0, 300)}…` : message;
  if (status === 401 || status === 403) return new ProviderError(`${where} no aceptó la clave. Revisala en la configuración. (${short})`, { fatal: true });
  if (status === 404) return new ProviderError(`${where} no encontró el modelo ${model}, o la dirección está mal. (${short})`, { fatal: true });
  if (status === 429) {
    return new ProviderError(`Llegaste al límite de ${where} (en los niveles gratuitos hay un tope por minuto y por día). Esperá un rato o seguí con Ollama. (${short})`, { fatal: true });
  }
  if (status === 400 && /context|too long|maximum|tokens/i.test(message)) {
    return new ProviderError(`El chat no entra en ${model}: bajá el contexto en la configuración. (${short})`, { fatal: true });
  }
  return new ProviderError(`${where} respondió ${status}: ${short}`);
}

/** Modelos que ofrece el servidor (GET /models), o null si no responde. */
export async function listOpenAiModels(baseUrl: string, apiKey: string, doFetch: typeof fetch = fetch): Promise<string[] | null> {
  try {
    const res = await doFetch(`${normalizeBaseUrl(baseUrl)}/models`, { headers: headers(apiKey), signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { id: string }[] };
    // Gemini antepone "models/" al nombre; para pedirlo va sin eso.
    return (body.data ?? []).map((m) => m.id.replace(/^models\//, "")).sort();
  } catch {
    return null;
  }
}
