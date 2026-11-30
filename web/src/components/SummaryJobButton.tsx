// La tanda de resúmenes (decisión 0047), en la cabecera de la lista al lado
// de "Descargas". Aparece mientras resume y queda con el resultado hasta que
// se cierra. Al hacer clic se abre un panel con el avance y para cancelar.

import { useEffect, useRef, useState } from "react";
import type { SummaryJob } from "../../../src/core/api.ts";
import { cancelSummaryJob } from "../api.ts";
import { currentStep, dismissJob, MODE_LABEL, useVisibleJob } from "../summaries.ts";
import { barButton, barPopover } from "./barStyles.ts";

export function SummaryJobButton({ onOpenChat }: { onOpenChat: (id: number) => void }) {
  const job = useVisibleJob();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!job) return null;
  const running = job.state === "running";
  const dot = running ? "animate-pulse bg-sky-500" : job.failed.length || job.stopReason ? "bg-amber-500" : "bg-emerald-500";

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="panel-resumenes" title="La tanda de resúmenes" className={barButton(open)}>
        <span aria-hidden className={`size-2 rounded-full ${dot}`} />
        {running ? `Resumiendo ${job.done + 1}/${job.total}` : "Resúmenes"}
      </button>
      {open && (
        <JobPanel
          job={job}
          onOpenChat={onOpenChat}
          onDismiss={() => {
            dismissJob(job.id);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

function JobPanel({ job, onOpenChat, onDismiss }: { job: SummaryJob; onOpenChat: (id: number) => void; onDismiss: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const running = job.state === "running";
  const step = currentStep(job);

  return (
    <div id="panel-resumenes" role="dialog" aria-label="Tanda de resúmenes" className={barPopover("left")}>
      <p className="font-medium">
        {MODE_LABEL[job.mode]} con {job.model}: {job.done} de {job.total} {job.total === 1 ? "chat" : "chats"}
        {job.state === "cancelled" && " (cancelada)"}
      </p>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={job.total}
        aria-valuenow={job.done}
      >
        <div className="h-full bg-sky-500" style={{ width: `${(job.done / job.total) * 100}%` }} />
      </div>
      {running && job.current && (
        <p className="text-stone-600 dark:text-stone-300">
          Ahora:{" "}
          <button className="font-medium underline" onClick={() => onOpenChat(job.current!.conversationId)}>
            {job.current.title ?? "Sin título"}
          </button>
          {step && <span className="text-stone-500"> · {step}</span>}
        </p>
      )}
      {!running && (
        <p className="text-stone-600 dark:text-stone-300">
          {job.generated} {job.generated === 1 ? "resumido" : "resumidos"}
          {job.skipped > 0 && `, ${job.skipped} ya ${job.skipped === 1 ? "estaba" : "estaban"} al día`}
          {job.failed.length > 0 && `, ${job.failed.length} con error`}.
        </p>
      )}
      {job.stopReason && <p className="text-amber-700 dark:text-amber-400">Se frenó antes de terminar: {job.stopReason}</p>}
      {job.failed.length > 0 && (
        <ul className="space-y-1 text-amber-700 dark:text-amber-400">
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
      <div className="flex justify-end gap-2 pt-1">
        {running ? (
          <button
            onClick={() => cancelSummaryJob().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))}
            className="rounded-md border border-stone-300 px-2 py-0.5 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"
            title="Lo ya resumido queda guardado"
          >
            Cancelar
          </button>
        ) : (
          <button
            onClick={onDismiss}
            className="rounded-md border border-stone-300 px-2 py-0.5 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800"
          >
            Cerrar aviso
          </button>
        )}
      </div>
    </div>
  );
}
