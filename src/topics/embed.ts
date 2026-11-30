// Embeddings con Ollama (decisión 0057): cada texto pasa a un vector, y los
// chats parecidos quedan cerca. Local y gratis, como los resúmenes.

import { ollamaHost } from "../summaries/ollama.ts";
import { ProviderError } from "../summaries/types.ts";

export const DEFAULT_EMBED_MODEL = "qwen3-embedding:4b";

/** Textos por pedido: más rápido que de a uno, sin que un pedido tarde demasiado. */
const BATCH = 8;
/** El texto de un chat ronda los 3.000 tokens; con 8.192 entra entero. */
const CONTEXT = 8_192;
const REQUEST_TIMEOUT_MS = 5 * 60_000;

/**
 * Los modelos Qwen3 Embedding rinden mejor con una instrucción que diga para
 * qué es el vector. Para agrupar, todos los textos llevan la misma.
 */
export function withInstruction(model: string, text: string): string {
  if (!/qwen3-embedding/i.test(model)) return text;
  return `Instruct: Identify the main topic of this conversation\nQuery: ${text}`;
}

export function normalize(v: ArrayLike<number>): Float32Array {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i]! * v[i]!;
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i]! / norm;
  return out;
}

export interface EmbedOptions {
  model?: string;
  host?: string;
  signal?: AbortSignal;
  /** Se llama después de cada tanda con cuántos van. */
  onProgress?: (done: number, total: number) => void;
  /** Para las pruebas. */
  fetch?: typeof fetch;
}

/** Los vectores de los textos, en el mismo orden y normalizados. */
export async function embedTexts(texts: string[], options: EmbedOptions = {}): Promise<Float32Array[]> {
  const model = options.model ?? DEFAULT_EMBED_MODEL;
  const host = options.host ?? ollamaHost();
  const doFetch = options.fetch ?? fetch;
  const out: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH).map((t) => withInstruction(model, t));
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await doFetch(`${host}/api/embed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, input: batch, truncate: true, options: { num_ctx: CONTEXT } }),
        signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (timeout.aborted) throw new ProviderError(`Ollama no respondió en ${REQUEST_TIMEOUT_MS / 60_000} minutos.`);
      throw new ProviderError(`Ollama no responde en ${host}. ¿Está abierto? Se instala desde ollama.com.`, { fatal: true });
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string; embeddings?: number[][] };
    if (!res.ok) {
      if (res.status === 404 && /not found/i.test(body.error ?? "")) {
        throw new ProviderError(`El modelo ${model} no está bajado en Ollama. Bajalo con: ollama pull ${model}`, { fatal: true });
      }
      throw new ProviderError(`Ollama respondió ${res.status}: ${body.error ?? "sin detalle"}`, { fatal: true });
    }
    if (body.embeddings?.length !== batch.length) throw new ProviderError(`Ollama devolvió ${body.embeddings?.length ?? 0} vectores para ${batch.length} textos.`, { fatal: true });
    out.push(...body.embeddings.map(normalize));
    options.onProgress?.(out.length, texts.length);
  }
  return out;
}

/**
 * Modelos de embeddings que se ofrecen para bajar (decisión 0061). Los tamaños
 * son los que muestra Ollama, aproximados.
 */
export const RECOMMENDED_EMBED_MODELS: readonly { name: string; size: string; note: string }[] = [
  { name: "qwen3-embedding:4b", size: "2,5 GB", note: "El de siempre: multilingüe y el mejor equilibrio en una placa de 12 GB" },
  { name: "qwen3-embedding:8b", size: "4,7 GB", note: "Un poco más fino y casi el doble de lento" },
  { name: "qwen3-embedding:0.6b", size: "640 MB", note: "Rápido y liviano, algo menos preciso" },
  { name: "embeddinggemma", size: "620 MB", note: "De Google, multilingüe y chico" },
  { name: "bge-m3", size: "1,2 GB", note: "Multilingüe, muy usado para buscar" },
  { name: "nomic-embed-text", size: "270 MB", note: "El más rápido; rinde mejor en inglés" },
];

/** "bge-m3" y "bge-m3:latest" son el mismo modelo para Ollama. */
export const modelKey = (name: string) => (name.includes(":") ? name : `${name}:latest`).toLowerCase();

/** Nombre de modelo aceptable: el de Ollama, con su etiqueta o su repositorio. */
export const isModelName = (name: string) => name.length <= 200 && /^[\w.\-/:@]+$/.test(name);

/**
 * Modelos de embeddings bajados en Ollama, con su tamaño en bytes, o null si
 * Ollama no responde. Se reconocen por la capacidad "embedding" que informa
 * /api/show; si una versión vieja no la informa, por el nombre.
 */
export async function listEmbeddingModels(host = ollamaHost(), doFetch: typeof fetch = fetch): Promise<{ name: string; size: number }[] | null> {
  let models: { name: string; size?: number }[];
  try {
    const res = await doFetch(`${host}/api/tags`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    models = ((await res.json()) as { models?: { name: string; size?: number }[] }).models ?? [];
  } catch {
    return null;
  }
  const checks = await Promise.all(
    models.map(async (m) => {
      try {
        const res = await doFetch(`${host}/api/show`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model: m.name }),
          signal: AbortSignal.timeout(5_000),
        });
        const body = (await res.json()) as { capabilities?: string[] };
        if (Array.isArray(body.capabilities)) return body.capabilities.includes("embedding");
      } catch {
        // Sin respuesta de /api/show: decide el nombre.
      }
      return /embed|bge|minilm|e5-/i.test(m.name);
    }),
  );
  return models.filter((_, i) => checks[i]).map((m) => ({ name: m.name, size: m.size ?? 0 }));
}
