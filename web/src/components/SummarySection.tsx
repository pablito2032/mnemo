// Los resúmenes de un chat (decisión 0047): verlos, generarlos, corregirlos a
// mano y borrarlos. En el encabezado del chat van en dos piezas (decisión 0066):
// el menú "Resúmenes ▾" en la barra y, debajo de ella, el panel del que se abrió.
// Los que hizo Claude vienen de la exportación y se pueden traducir (decisión 0069).

import { useEffect, useState } from "react";
import { CLAUDE_SUMMARY_PROVIDER, SUMMARY_MODES, type Summary, type SummaryMode } from "../../../src/core/api.ts";
import { deleteSummary, fetchSettings, fetchSummaries, saveSummary } from "../api.ts";
import { shortDate } from "../format.ts";
import { useLive } from "../live.ts";
import { currentStep, MODE_HINT, MODE_LABEL, useSummariesVersion } from "../summaries.ts";
import { chatButton } from "./barStyles.ts";
import { Menu, menuItemClass } from "./Menu.tsx";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { SummarizeDialog } from "./SummarizeDialog.tsx";

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

const button =
  "rounded-md border border-stone-300 px-2 py-0.5 text-xs text-stone-700 transition-colors hover:bg-stone-100 disabled:opacity-40 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800";

type State = "none" | "stale" | "edited" | "ready";
const STATE_LABEL: Record<State, string> = { none: "no hay", stale: "quedó viejo", edited: "editado", ready: "listo" };
const STATE_COLOR: Record<State, string> = {
  none: "text-stone-400",
  stale: "text-amber-600 dark:text-amber-400",
  edited: "text-emerald-600 dark:text-emerald-400",
  ready: "text-emerald-600 dark:text-emerald-400",
};
/** Quién lo hizo, para el encabezado del resumen. */
const origin = (s: Summary) =>
  s.provider === "manual" ? "Escrito a mano" : s.provider === CLAUDE_SUMMARY_PROVIDER ? "Hecho por Claude (vino en la exportación)" : `Con ${s.model}`;

const stateOf = (s: Summary | null): State => (!s ? "none" : s.stale ? "stale" : s.edited ? "edited" : "ready");

/** Estado compartido entre el menú y el panel. */
export function useChatSummaries(id: number) {
  const [summaries, setSummaries] = useState<Summary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<SummaryMode | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [dialog, setDialog] = useState(false);
  /** Diálogo para traducir el resumen abierto. */
  const [translating, setTranslating] = useState(false);
  /** Idioma de los resúmenes (ajuste general): uno en otro idioma ofrece traducirse. */
  const [language, setLanguage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const version = useSummariesVersion([id]);
  const job = useLive().summaries;
  const working = job?.state === "running" && job.current?.conversationId === id ? job : null;

  useEffect(() => {
    const controller = new AbortController();
    fetchSummaries(id, controller.signal)
      .then(setSummaries)
      .catch((err: unknown) => controller.signal.aborted || setError(errorMessage(err)));
    return () => controller.abort();
  }, [id, version]);

  // El idioma puede cambiar desde el diálogo de resumir: se vuelve a pedir con cada versión.
  useEffect(() => {
    const controller = new AbortController();
    fetchSettings(controller.signal)
      .then((settings) => setLanguage(settings.summaryLanguage))
      .catch(() => {});
    return () => controller.abort();
  }, [version, dialog, translating]);

  // Al cambiar de chat se cierra lo abierto.
  useEffect(() => {
    setShown(null);
    setEditing(null);
  }, [id]);

  const run = async (task: () => Promise<Summary[]>) => {
    setBusy(true);
    setError(null);
    try {
      setSummaries(await task());
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const byMode = (mode: SummaryMode) => summaries?.find((s) => s.mode === mode) ?? null;
  return { id, summaries, setSummaries, error, shown, setShown, editing, setEditing, dialog, setDialog, translating, setTranslating, language, busy, run, working, byMode };
}

export type ChatSummaries = ReturnType<typeof useChatSummaries>;

/** "Resúmenes ▾" en la barra del chat: el estado de cada modo y "Resumir…". */
export function SummaryMenu({ s }: { s: ChatSummaries }) {
  const states = SUMMARY_MODES.map((mode) => stateOf(s.byMode(mode)));
  const ready = states.filter((st) => st === "ready" || st === "edited").length;
  const stale = states.filter((st) => st === "stale").length;
  const badge = s.working ? (
    <span className="text-sky-700 dark:text-sky-400">resumiendo…</span>
  ) : stale > 0 ? (
    <span className={STATE_COLOR.stale}>{stale === 1 ? "1 viejo" : `${stale} viejos`}</span>
  ) : ready > 0 ? (
    <span className={STATE_COLOR.ready}>{ready === 1 ? "1 listo" : `${ready} listos`}</span>
  ) : null;

  return (
    <Menu
      label={
        <>
          Resúmenes{badge && <> · {badge}</>} <span className="text-stone-400">▾</span>
        </>
      }
      ariaLabel="Resúmenes"
      buttonClass={chatButton()}
    >
      {(close) => (
        <>
          {SUMMARY_MODES.map((mode, i) => (
            <button
              key={mode}
              role="menuitem"
              title={MODE_HINT[mode]}
              onClick={() => {
                close();
                s.setShown(mode);
                s.setEditing(null);
              }}
              className={`${menuItemClass} flex justify-between gap-6`}
            >
              <span>{MODE_LABEL[mode]}</span>
              <span className={STATE_COLOR[states[i]!]}>{STATE_LABEL[states[i]!]}</span>
            </button>
          ))}
          <div className="my-1 border-t border-stone-200 dark:border-stone-700" />
          {s.working ? (
            <p role="status" className="px-3 py-1.5 text-sm text-sky-700 dark:text-sky-400">
              Resumiendo ({MODE_LABEL[s.working.mode].toLowerCase()}){currentStep(s.working) ? `: ${currentStep(s.working)}` : ""}…
            </p>
          ) : (
            <button
              role="menuitem"
              onClick={() => {
                close();
                s.setDialog(true);
              }}
              className={menuItemClass}
            >
              Resumir…
            </button>
          )}
        </>
      )}
    </Menu>
  );
}

/** El resumen abierto desde el menú, debajo de la barra, con editar, copiar y borrar. */
export function SummaryPanel({ s }: { s: ChatSummaries }) {
  const { id, shown, editing, busy } = s;
  const current = shown ? s.byMode(shown) : null;

  return (
    <section aria-label="Resúmenes" className="text-sm">
      {s.error && <p className="mt-3 text-xs text-red-600 dark:text-red-400">No se pudo: {s.error}.</p>}

      {shown && editing === null && (
        <div className="mt-4 rounded-md border border-stone-200 bg-stone-50/60 px-4 py-3 dark:border-stone-800 dark:bg-stone-900/40">
          <div className="mb-2 flex items-baseline gap-2 text-xs text-stone-500">
            <span className="font-semibold text-stone-700 dark:text-stone-200">{MODE_LABEL[shown]}</span>
            {current && (
              <span>
                {origin(current)}, {shortDate(current.updatedAt)}
                {current.chunks > 1 && ` · en ${current.chunks} tramos`}
                {current.translatedBy && ` · traducido con ${current.translatedBy}`}
                {current.edited && current.provider !== "manual" && " · corregido a mano"}
              </span>
            )}
            <button
              aria-label="Cerrar el resumen"
              title="Cerrar"
              onClick={() => s.setShown(null)}
              className="ml-auto rounded px-1 text-base leading-none text-stone-400 hover:text-stone-800 dark:hover:text-stone-100"
            >
              ×
            </button>
          </div>
          {current ? (
            <>
              {current.stale && (
                <p className="mb-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  El chat cambió después de resumirlo: puede faltarle lo último.
                  {current.edited ? " Como lo corregiste a mano, no se regenera solo." : " Se regenera la próxima vez que lo resumas."}
                </p>
              )}
              {current.provider === CLAUDE_SUMMARY_PROVIDER && !current.edited && (
                <p className="mb-2 text-xs text-stone-500">
                  Lo hizo Claude y vino en la exportación: no gastó nada. Si resumís el chat, se reemplaza por el tuyo.
                </p>
              )}
              <MessageMarkdown text={current.text} matcher={null} />
              <div className="mt-3 flex flex-wrap gap-2">
                {s.language && current.language !== s.language && (
                  <button
                    className={button}
                    disabled={busy}
                    title={`Está en ${current.language}. Se traduce con el modelo que elijas`}
                    onClick={() => s.setTranslating(true)}
                  >
                    Traducir al {s.language}
                  </button>
                )}
                <button className={button} disabled={busy} onClick={() => s.setEditing(current.text)}>
                  Editar
                </button>
                <button className={button} onClick={() => void navigator.clipboard.writeText(current.text)}>
                  Copiar
                </button>
                <button
                  className={`${button} hover:text-red-700 dark:hover:text-red-400`}
                  disabled={busy}
                  onClick={() => confirm(`¿Borrar el ${MODE_LABEL[current.mode].toLowerCase()} de este chat?`) && void s.run(() => deleteSummary(id, current.mode))}
                >
                  Borrar
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs text-stone-500">
              Todavía no hay {shown === "summary" ? "resumen" : "un “solo lo útil”"}.{" "}
              <button className="underline" onClick={() => s.setDialog(true)}>
                Resumir
              </button>{" "}
              o{" "}
              <button className="underline" onClick={() => s.setEditing("")}>
                escribirlo a mano
              </button>
              .
            </p>
          )}
        </div>
      )}

      {shown && editing !== null && (
        <div className="mt-4 space-y-2">
          <textarea
            aria-label={`Texto del ${MODE_LABEL[shown].toLowerCase()}`}
            value={editing}
            onChange={(e) => s.setEditing(e.target.value)}
            rows={14}
            className="block w-full resize-y rounded-md border border-stone-300 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-stone-700 dark:bg-stone-950"
          />
          <p className="text-xs text-stone-500">En Markdown. Queda marcado como corregido a mano y no se regenera solo.</p>
          <div className="flex gap-2">
            <button
              className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40 dark:bg-indigo-500"
              disabled={busy || !editing.trim()}
              onClick={async () => {
                if (await s.run(() => saveSummary(id, shown, editing))) s.setEditing(null);
              }}
            >
              Guardar
            </button>
            <button className={button} onClick={() => s.setEditing(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {s.translating && current && (
        <SummarizeDialog
          conversationIds={[id]}
          mode={current.mode}
          translate
          onClose={() => s.setTranslating(false)}
          onTranslated={s.setSummaries}
        />
      )}

      {s.dialog && (
        <SummarizeDialog conversationIds={[id]} mode={shown ?? "summary"} onClose={() => s.setDialog(false)} onStarted={s.setShown} />
      )}
    </section>
  );
}
