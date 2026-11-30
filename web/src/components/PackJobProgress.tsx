// El avance de la tanda de resúmenes en el panel del paquete (decisión 0056):
// aparece cuando la tanda incluye chats del paquete, en lugar del aviso de
// "sin resumen al día", y deja cancelarla. Es la misma tanda que muestra la
// cabecera; cerrar el aviso en un lugar lo cierra en los dos.

import { useState } from "react";
import type { SummaryJob } from "../../../src/core/api.ts";
import { cancelSummaryJob } from "../api.ts";
import { cancelQuestion } from "../cleanup.ts";
import { currentStep, dismissJob, MODE_LABEL } from "../summaries.ts";

const button =
  "rounded-md border border-sky-300 px-2 py-0.5 hover:bg-sky-100 dark:border-sky-800 dark:hover:bg-sky-900/40";

export function PackJobProgress({ job, packIds, onOpenChat }: { job: SummaryJob; packIds: readonly number[]; onOpenChat: (id: number) => void }) {
  const [error, setError] = useState<string | null>(null);
  const running = job.state === "running";
  const step = currentStep(job);
  const mine = job.conversationIds.filter((id) => packIds.includes(id)).length;

  return (
    <div
      role="status"
      aria-label="Avance de los resúmenes"
      className="mt-2 space-y-1.5 rounded-md bg-sky-50 px-2 py-1.5 text-xs text-sky-900 dark:bg-sky-950/40 dark:text-sky-200"
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {running && <span aria-hidden className="size-2 animate-pulse rounded-full bg-sky-500" />}
        <span className="font-medium">
          {running ? "Resumiendo" : job.state === "cancelled" ? "Tanda cancelada" : "Tanda terminada"}: {job.done} de {job.total}
          {mine < job.total && <span className="font-normal"> ({mine} de este paquete)</span>}
        </span>
        <span className="text-sky-700 dark:text-sky-400">
          {MODE_LABEL[job.mode]} con {job.model}
        </span>
        <span className="ml-auto flex gap-1.5">
          {running ? (
            <button
              className={button}
              onClick={() => {
                if (!confirm(cancelQuestion(job, packIds))) return;
                cancelSummaryJob().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
              }}
            >
              Cancelar
            </button>
          ) : (
            <button className={button} onClick={() => dismissJob(job.id)}>
              Cerrar aviso
            </button>
          )}
        </span>
      </p>
      <div className="h-1 overflow-hidden rounded-full bg-sky-200 dark:bg-sky-900" role="progressbar" aria-valuemin={0} aria-valuemax={job.total} aria-valuenow={job.done}>
        <div className="h-full bg-sky-500 transition-[width]" style={{ width: `${(job.done / job.total) * 100}%` }} />
      </div>
      {running && job.current && (
        <p className="truncate">
          Ahora:{" "}
          <button className="font-medium underline" onClick={() => onOpenChat(job.current!.conversationId)}>
            {job.current.title ?? "Sin título"}
          </button>
          {step && <span className="text-sky-700 dark:text-sky-400"> · {step}</span>}
        </p>
      )}
      {!running && (
        <p>
          {job.generated} {job.generated === 1 ? "resumido" : "resumidos"}
          {job.skipped > 0 && `, ${job.skipped} ya ${job.skipped === 1 ? "estaba" : "estaban"} al día`}
          {job.failed.length > 0 && `, ${job.failed.length} con error`}.
        </p>
      )}
      {job.stopReason && <p className="text-amber-700 dark:text-amber-400">Se frenó antes de terminar: {job.stopReason}</p>}
      {job.failed.length > 0 && (
        <ul className="space-y-0.5 text-amber-700 dark:text-amber-400">
          {job.failed.map((f) => (
            <li key={f.conversationId}>
              <button className="underline" onClick={() => onOpenChat(f.conversationId)}>
                {f.title ?? "Sin título"}
              </button>
              : {f.error}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
