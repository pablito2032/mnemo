// Vigilancia de Descargas (decisión 0045), en la cabecera de la lista al lado
// de "En vivo". El punto dice cómo está: verde mirando, azul con una
// exportación bajando, ámbar con un problema, hueco apagada. Al hacer clic se
// abre un panel con el interruptor, mover o copiar y lo último que pasó.

import { useEffect, useRef, useState } from "react";
import type { ExportAction, ExportWatchStatus } from "../../../src/core/api.ts";
import * as api from "../api.ts";
import { useLive } from "../live.ts";
import { barButton, barPopover, dotClass } from "./barStyles.ts";

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const day = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "numeric", year: "numeric" });
const chats = (n: number, word: string) => `${n} ${n === 1 ? "chat" : "chats"} ${word}${n === 1 ? "" : "s"}`;

export function ExportWatchButton() {
  const live = useLive();
  const status = live.exports;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!status) {
    return (
      <button disabled aria-busy title="Importar sola la exportación de Claude cuando llega a Descargas" className={barButton()}>
        <span aria-hidden className={dotClass("loading")} />
        Descargas
      </button>
    );
  }

  const problem = !live.connected ? "Sin conexión con el servidor de Mnemo" : (status.error ?? status.last?.error ?? null);
  const dot = dotClass(!status.enabled ? "off" : problem || !status.watching ? "warn" : status.pending ? "busy" : "on");

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="panel-descargas"
        title="Importar sola la exportación de Claude cuando llega a Descargas"
        className={barButton(open)}
      >
        <span aria-hidden className={dot} />
        Descargas
      </button>
      {open && <ExportPanel status={status} connected={live.connected} problem={problem} />}
    </div>
  );
}

function ExportPanel({ status, connected, problem }: { status: ExportWatchStatus; connected: boolean; problem: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || !connected;
  const option = (value: ExportAction, label: string, detail: string) => (
    <label className="flex gap-2">
      <input
        type="radio"
        name="export-action"
        checked={status.action === value}
        disabled={disabled}
        onChange={() => void run(() => api.saveExportAction(value))}
        className="mt-0.5"
      />
      <span>
        {label}
        <span className="block text-stone-500">{detail}</span>
      </span>
    </label>
  );

  return (
    <div id="panel-descargas" role="dialog" aria-label="Exportación de Claude" className={barPopover("right")}>
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" checked={status.enabled} disabled={disabled} onChange={(e) => void run(() => api.saveExportWatch(e.target.checked))} />
        Importar la exportación de Claude cuando llega a Descargas
      </label>
      <p className="break-all text-stone-500" title="Se lee de la configuración de Windows; MNEMO_DOWNLOADS_DIR la cambia">
        Mirando {status.downloadsDir}
      </p>

      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-stone-500">Con los archivos de la exportación:</legend>
        {option("move", "Moverlos", "Descargas queda limpia y no se confunde con la próxima.")}
        {option("copy", "Copiarlos", "Los originales quedan en Descargas; ocupa el doble.")}
      </fieldset>

      <div className="space-y-1.5 border-t border-stone-200 pt-2 dark:border-stone-700" aria-live="polite">
        {problem && <p className="text-amber-700 dark:text-amber-400">{problem}</p>}
        {status.enabled && <Pending status={status} disabled={disabled} onImport={() => void run(api.importExportNow)} />}
        {status.last && !status.last.error && <Last result={status.last} disabled={disabled} onPeriod={(p) => void run(() => api.setExportPeriod(p))} />}
        {status.enabled && !status.pending && !status.last && (
          <p className="text-stone-500">
            Esperando una exportación. Se pide en claude.ai, en Configuración → Privacidad → Exportar datos; después hay que bajar todos los archivos del mail,
            empezando por el manifest.
          </p>
        )}
        {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </div>
  );
}

function Pending({ status, disabled, onImport }: { status: ExportWatchStatus; disabled: boolean; onImport: () => void }) {
  const pending = status.pending;
  if (!pending) return null;
  const total = pending.received.length + pending.missing.length;
  if (!pending.missing.length && !status.last?.error) {
    return (
      <p>
        Llegaron las {total} partes de la exportación del {day(pending.exportedAt)}. Importando en unos segundos…
      </p>
    );
  }
  const expired = Date.parse(pending.expiresAt) < Date.now();
  return (
    <div className="space-y-1.5">
      <p>
        Exportación del {day(pending.exportedAt)}: llegaron {pending.received.length} de {total} partes.
        {pending.missing.length > 0 && <> Faltan {pending.missing.join(", ")}.</>}
      </p>
      <p className="text-stone-500">
        {expired
          ? "Los links ya vencieron: se puede pedir otra exportación o importar con lo que llegó."
          : `Los links vencen el ${dateTime(pending.expiresAt)}.`}
      </p>
      <button
        onClick={onImport}
        disabled={disabled}
        className="rounded-md border border-stone-300 px-2 py-0.5 hover:bg-stone-100 disabled:opacity-60 dark:border-stone-700 dark:hover:bg-stone-800"
      >
        Importar ahora con lo que hay
      </button>
    </div>
  );
}

const smallButton = "rounded-md border border-stone-300 px-2 py-0.5 hover:bg-stone-100 disabled:opacity-60 dark:border-stone-700 dark:hover:bg-stone-800";

function Last({ result, disabled, onPeriod }: { result: NonNullable<ExportWatchStatus["last"]>; disabled: boolean; onPeriod: (period: string) => void }) {
  return (
    <div className="space-y-1 text-stone-600 dark:text-stone-300">
      <p>
        {dateTime(result.at)}: importada la exportación del {day(result.exportedAt)}. {chats(result.inserted, "nuevo")}, {chats(result.updated, "actualizado")}.
      </p>
      {result.dir && (
        <p className="break-all text-stone-500">
          {result.action === "move" ? "Movida" : "Copiada"} a {result.dir}
        </p>
      )}
      {result.missingParts.length > 0 && <p className="text-stone-500">Sin {result.missingParts.join(", ")}.</p>}
      {result.leftover.length > 0 && <p className="text-amber-700 dark:text-amber-400">No se pudieron borrar de Descargas: {result.leftover.join(", ")}</p>}
      <Period result={result} disabled={disabled} onPeriod={onPeriod} />
    </div>
  );
}

// Período de la exportación (decisión 0060): Claude deja exportar "todo" o los
// chats creados en un rango, y el manifest no lo dice. Se deduce del chat más
// viejo que trae; acá se ve y se corrige.
function Period({ result, disabled, onPeriod }: { result: NonNullable<ExportWatchStatus["last"]>; disabled: boolean; onPeriod: (period: string) => void }) {
  const [since, setSince] = useState("");
  const how = result.periodManual ? "indicado" : "deducido";
  const asComplete = () => {
    if (window.confirm("Si era completa, se marcan como faltantes todos los chats que no vinieron. ¿Seguir?")) onPeriod("all");
  };
  return (
    <div className="space-y-1" data-testid="periodo-exportacion">
      <p>
        {result.periodStart === null
          ? `Tomada como completa (${how}).`
          : result.outside > 0
            ? `Parcial (${how}): trae los chats creados desde el ${day(result.periodStart)}. ${result.outside} anteriores no se marcan como faltantes.`
            : `Completa: trae todos los chats desde el ${day(result.periodStart)} (${how}).`}
        {result.missing > 0 && ` ${result.missing} faltantes.`}
      </p>
      <details>
        <summary className="cursor-pointer text-stone-500">Corregir el período</summary>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {result.periodManual && (
            <button onClick={() => onPeriod("auto")} disabled={disabled} className={smallButton}>
              Deducirlo
            </button>
          )}
          <button onClick={asComplete} disabled={disabled} className={smallButton}>
            Era completa
          </button>
          <input
            type="date"
            aria-label="Desde qué fecha trae los chats"
            value={since}
            onChange={(e) => setSince(e.target.value)}
            className="rounded-md border border-stone-300 bg-transparent px-1 dark:border-stone-700"
          />
          <button onClick={() => onPeriod(since)} disabled={disabled || !since} className={smallButton}>
            Desde esa fecha
          </button>
        </div>
      </details>
    </div>
  );
}
