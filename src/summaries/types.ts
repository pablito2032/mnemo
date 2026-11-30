// Tipos de los resúmenes (decisión 0047). Los que ve la interfaz están en core/api.ts.

export { SUMMARY_MODES, type SummaryMode } from "../core/api.ts";

export interface CompletionRequest {
  system: string;
  prompt: string;
  /** Tope de tokens de la respuesta. */
  maxTokens: number;
  signal?: AbortSignal;
}

export interface CompletionResult {
  text: string;
  /** Tokens leídos y escritos, si el proveedor los informa. */
  inputTokens?: number;
  outputTokens?: number;
}

/**
 * Error con un mensaje para mostrarle a la persona tal cual. `fatal`: no
 * tiene sentido seguir con los demás chats de la tanda (se llegó al límite
 * del plan, no hay sesión, falta el programa).
 */
export class ProviderError extends Error {
  readonly fatal: boolean;
  constructor(message: string, options: { fatal?: boolean } = {}) {
    super(message);
    this.fatal = options.fatal ?? false;
  }
}

/** Un modelo que resume: Ollama, `claude -p` o uno compatible con OpenAI. */
export interface SummaryProvider {
  /** 'ollama', 'claude-code' u 'openai'. */
  id: string;
  model: string;
  /** Tokens que el modelo lee de una vez, contando las instrucciones y la respuesta. */
  contextTokens: number;
  complete(request: CompletionRequest): Promise<CompletionResult>;
}
