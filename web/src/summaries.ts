// Resúmenes en la interfaz (decisión 0047): nombres, pros y contras de cada
// proveedor, y la señal de que la tanda en curso terminó otro chat.

import { useEffect, useState } from "react";
import type { SummaryJob, SummaryMode, SummaryProviderId } from "../../src/core/api.ts";
import { useLive } from "./live.ts";

/**
 * La última tanda que se cerró con "Cerrar aviso", en la cabecera o en el
 * panel del paquete: cerrarla en un lugar la cierra en los dos (decisión 0056).
 */
let dismissedJobId = 0;
const dismissListeners = new Set<(id: number) => void>();

export function dismissJob(id: number) {
  dismissedJobId = Math.max(dismissedJobId, id);
  for (const listener of dismissListeners) listener(dismissedJobId);
}

/** La tanda en curso o la última, salvo que se haya cerrado el aviso. */
export function useVisibleJob(): SummaryJob | null {
  const job = useLive().summaries;
  const [dismissed, setDismissed] = useState(dismissedJobId);
  useEffect(() => {
    dismissListeners.add(setDismissed);
    setDismissed(dismissedJobId);
    return () => {
      dismissListeners.delete(setDismissed);
    };
  }, []);
  return job && job.id > dismissed ? job : null;
}

/** En qué anda la tanda con un chat: resumiéndolo (con el paso), en cola, o nada. */
export type JobItemState = { kind: "current"; step: string | null } | { kind: "queued" } | null;

export function jobItemState(job: SummaryJob | null, conversationId: number): JobItemState {
  if (!job || job.state !== "running") return null;
  if (job.current?.conversationId === conversationId) return { kind: "current", step: currentStep(job) };
  const index = job.conversationIds.indexOf(conversationId);
  // La tanda los recorre en orden: los primeros `done` ya terminaron.
  return index >= job.done ? { kind: "queued" } : null;
}

export const MODE_LABEL: Record<SummaryMode, string> = { summary: "Resumen", useful: "Solo lo útil" };

export const MODE_HINT: Record<SummaryMode, string> = {
  summary: "Objetivo, recorrido y conclusiones: conserva el hilo",
  useful: "Decisiones, código final, datos y pendientes, sin el recorrido: lo más corto",
};

/** El híbrido (decisión 0054): la casilla de un chat resumido del paquete. */
export const ON_DEMAND_LABEL = "+ entero";
export const ON_DEMAND_HINT =
  "Además del resumen, va cómo traer el chat entero con get_chat. Claude lo usa si tiene el conector de Mnemo (por ejemplo, Claude Code en la terminal) y pregunta antes de traerlo.";

export const PROVIDER_TEXT: Record<SummaryProviderId, { label: string; pros: string; cons: string }> = {
  ollama: {
    label: "Ollama, en esta PC",
    pros: "Gratis y sin límites. Los chats no salen de la PC, y anda aunque dejes de pagar Claude.",
    cons: "Más lento (uno o dos minutos por chat mediano) y algo menos fino que Claude.",
  },
  "claude-code": {
    label: "Claude Code (claude -p)",
    pros: "La mejor calidad.",
    cons: "Necesita un plan pago de Claude y gasta el mismo cupo que tus chats (el de 5 horas y el semanal).",
  },
  openai: {
    label: "API compatible con OpenAI",
    pros: "Gemini, OpenRouter o un servidor local como LM Studio.",
    cons: "Si no es local, los chats salen de tu PC; en los niveles gratuitos pueden usarlos para entrenar.",
  },
};

export const PHASE_LABEL: Record<NonNullable<SummaryJob["current"]>["phase"], string> = {
  chunk: "tramo",
  merge: "juntando notas",
  final: "armando el resumen",
};

/**
 * Cambia cada vez que la tanda termina un chat o se termina: las vistas que
 * muestran resúmenes la usan para volver a pedirlos. Con `ids`, solo si la
 * tanda incluye alguno de esos chats.
 */
export function useSummariesVersion(ids?: readonly number[]): string {
  const job = useLive().summaries;
  if (!job) return "";
  if (ids && !job.conversationIds.some((id) => ids.includes(id))) return "";
  return `${job.id}:${job.done}:${job.state}`;
}

/** Texto corto del avance dentro del chat que se está resumiendo. */
export function currentStep(job: SummaryJob): string | null {
  const c = job.current;
  if (!c) return null;
  if (c.phase === "chunk") return `tramo ${Math.min(c.done + 1, c.total)} de ${c.total}`;
  if (c.phase === "merge") return `juntando notas (${Math.min(c.done + 1, c.total)} de ${c.total})`;
  return PHASE_LABEL.final;
}
