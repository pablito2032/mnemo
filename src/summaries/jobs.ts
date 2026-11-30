// Tandas de resúmenes dentro del servidor (decisión 0047). Corre una por vez:
// los modelos locales usan la placa de video entera y en paralelo solo
// tardarían más. Avisa el avance a quien escuche (los avisos en vivo).

import type { SummaryJob, SummaryJobRequest } from "../core/api.ts";
import type { Db } from "../db/connection.ts";
import { getConversationSummaries } from "../db/queries.ts";
import { summarizeConversation } from "./summarize.ts";
import { ProviderError, type SummaryProvider } from "./types.ts";

/** Pedido de tanda ya revisado, con el proveedor armado. */
export interface JobInput extends SummaryJobRequest {
  model: string;
}

export interface SummaryJobs {
  /** Arranca una tanda. Falla si hay otra en curso. */
  start(input: JobInput): SummaryJob;
  /** Cancela la tanda en curso; lo ya resumido queda guardado. */
  cancel(): boolean;
  /** La tanda en curso o la última, o null si no hubo. */
  status(): SummaryJob | null;
  onStatus(listener: (job: SummaryJob) => void): () => void;
  /** Para las pruebas: espera a que termine la tanda en curso. */
  idle(): Promise<void>;
}

export class JobBusyError extends Error {}

export function createSummaryJobs(db: Db, makeProvider: (input: JobInput) => SummaryProvider): SummaryJobs {
  let job: SummaryJob | null = null;
  let controller: AbortController | null = null;
  let running: Promise<void> = Promise.resolve();
  let nextId = 1;
  const listeners = new Set<(job: SummaryJob) => void>();
  const emit = () => {
    if (!job) return;
    const snapshot = structuredClone(job);
    for (const l of listeners) l(snapshot);
  };

  async function run(current: SummaryJob, input: JobInput, signal: AbortSignal): Promise<void> {
    const provider = makeProvider(input);
    for (const conversationId of input.conversationIds) {
      if (signal.aborted) break;
      const title = getConversationSummaries(db, [conversationId])[0]?.title ?? null;
      current.current = { conversationId, title, phase: "final", done: 0, total: 1 };
      emit();
      try {
        const r = await summarizeConversation(db, conversationId, input.mode, provider, {
          ...(input.force ? { force: true } : {}),
          signal,
          onProgress: (p) => {
            current.current = { conversationId, title, ...p };
            emit();
          },
        });
        if (r.generated) current.generated++;
        else current.skipped++;
      } catch (error) {
        if (signal.aborted) break;
        const message = error instanceof Error ? error.message : String(error);
        // Un error que va a pasar con todos (el límite del plan, Ollama cerrado): se frena la tanda.
        if (error instanceof ProviderError && error.fatal) {
          current.stopReason = message;
          break;
        }
        current.failed.push({ conversationId, title, error: message });
      }
      current.done++;
      emit();
    }
    current.current = null;
    current.state = signal.aborted ? "cancelled" : "done";
    current.finishedAt = new Date().toISOString();
    emit();
  }

  return {
    start(input) {
      if (job?.state === "running") throw new JobBusyError("Ya hay una tanda de resúmenes en curso: esperá a que termine o cancelala.");
      controller = new AbortController();
      const current: SummaryJob = {
        id: nextId++,
        mode: input.mode,
        provider: input.provider,
        model: input.model,
        state: "running",
        conversationIds: [...input.conversationIds],
        done: 0,
        total: input.conversationIds.length,
        generated: 0,
        skipped: 0,
        failed: [],
        stopReason: null,
        current: null,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      };
      job = current;
      const signal = controller.signal;
      running = run(current, input, signal).catch((error: unknown) => {
        // Un error al armar el proveedor: la tanda entera falla.
        current.stopReason = error instanceof Error ? error.message : String(error);
        current.current = null;
        current.state = "done";
        current.finishedAt = new Date().toISOString();
        emit();
      });
      emit();
      return structuredClone(current);
    },
    cancel() {
      if (job?.state !== "running" || !controller) return false;
      controller.abort();
      return true;
    },
    status: () => (job ? structuredClone(job) : null),
    onStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    idle: () => running,
  };
}
