import { useMemo, useState } from "react";
import type { PackDetail, SummaryMode } from "../../../src/core/api.ts";
import { adviseFit, planSaves, toPlan, type FitAction } from "../fit.ts";
import { formatNumber } from "../format.ts";
import { applyFit } from "../packs.ts";
import { MODE_HINT, MODE_LABEL, ON_DEMAND_HINT, ON_DEMAND_LABEL } from "../summaries.ts";
import { Toggle } from "./Toggle.tsx";

const MODE_KEY = "mnemo.paquete.resumirCon";
/** Cuántas sugerencias sueltas se ven antes de "Ver más". */
const VISIBLE = 5;

function rememberedMode(): SummaryMode {
  try {
    return localStorage.getItem(MODE_KEY) === "useful" ? "useful" : "summary";
  } catch {
    return "summary";
  }
}

function rememberMode(mode: SummaryMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Sin almacenamiento, la próxima vez arranca en "Resumen".
  }
}

/** Si los chats que se sugiere resumir van además como híbridos (decisión 0054). Arranca prendido. */
const ON_DEMAND_KEY = "mnemo.paquete.resumirConEntero";

function rememberedOnDemand(): boolean {
  try {
    return localStorage.getItem(ON_DEMAND_KEY) !== "no";
  } catch {
    return true;
  }
}

function rememberOnDemand(onDemand: boolean) {
  try {
    localStorage.setItem(ON_DEMAND_KEY, onDemand ? "si" : "no");
  } catch {
    // Sin almacenamiento, la próxima vez arranca prendido.
  }
}

const quoted = (title: string | null) => `“${title?.trim() || "Sin título"}”`;

function describe(action: FitAction): { label: string; detail: string | null; hint: string } {
  switch (action.kind) {
    case "dialog":
      return {
        label: "Pasar a “Diálogo”",
        detail: "en los chats que van completos",
        hint: "Copia solo lo que se dijeron vos y Claude, sin herramientas ni razonamientos. Vale para todo el paquete.",
      };
    case "summarize":
      return {
        label: `${quoted(action.title)} → ${MODE_LABEL[action.mode]}${action.onDemand ? ` ${ON_DEMAND_LABEL}` : ""}`,
        detail: `~${formatNumber(action.from)} → ~${formatNumber(action.to)}${action.estimated ? " (estimado)" : ""}`,
        hint: action.estimated
          ? "Todavía no tiene este resumen: lo que ocuparía es una estimación, y va completo hasta que lo resumas."
          : "Ya tiene este resumen: se usa el guardado.",
      };
    case "remove":
      return { label: `Sacar ${quoted(action.title)}`, detail: null, hint: "Lo saca del paquete; el chat no se toca." };
  }
}

/**
 * Cuando el paquete no entra, sugiere qué hacer (decisión 0051): pasar chats
 * largos a "Resumen" o "Solo lo útil", pasar a "Diálogo" o sacar chats. Cada
 * sugerencia se aplica con un clic, o todas las necesarias de una vez.
 */
export function FitAdvisor({ detail, busy }: { detail: PackDetail; busy: boolean }) {
  const [mode, setMode] = useState<SummaryMode>(rememberedMode);
  const [onDemand, setOnDemand] = useState(rememberedOnDemand);
  const [showAll, setShowAll] = useState(false);
  const advice = useMemo(() => adviseFit(detail, mode, onDemand), [detail, mode, onDemand]);
  if (advice.excess <= 0) return null;

  const shown = showAll ? advice.actions : advice.actions.slice(0, VISIBLE);
  const saves = planSaves(advice);
  const planFits = advice.projected - saves <= advice.usable;
  const summarizes = advice.plan.some((a) => a.kind === "summarize" && a.estimated);

  return (
    <section aria-label="Sugerencias para que entre" className="space-y-2 rounded-md border border-red-200 bg-red-50/60 p-3 text-xs dark:border-red-900/60 dark:bg-red-950/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-red-800 dark:text-red-300">Para que entre: sobran ~{formatNumber(advice.excess)} tokens</h3>
        <Toggle<SummaryMode>
          label="Resumir con"
          value={mode}
          onChange={(m) => {
            setMode(m);
            rememberMode(m);
          }}
          options={[
            { value: "summary", label: MODE_LABEL.summary, hint: MODE_HINT.summary },
            { value: "useful", label: MODE_LABEL.useful, hint: MODE_HINT.useful },
          ]}
        />
        <label className="flex cursor-pointer items-center gap-1 text-stone-700 dark:text-stone-300" title={ON_DEMAND_HINT}>
          <input
            type="checkbox"
            checked={onDemand}
            onChange={(e) => {
              setOnDemand(e.target.checked);
              rememberOnDemand(e.target.checked);
            }}
            className="h-3 w-3 accent-indigo-600"
          />
          {ON_DEMAND_LABEL}
        </label>
      </div>

      {advice.actions.length === 0 ? (
        <p className="text-stone-600 dark:text-stone-300">No hay nada para achicar: probá con un modelo de más contexto.</p>
      ) : (
        <ul className="space-y-1">
          {shown.map((action) => {
            const { label, detail: info, hint } = describe(action);
            return (
              <li key={`${action.kind}-${"id" in action ? action.id : ""}`} className="flex items-center gap-2" title={hint}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-stone-800 dark:text-stone-200">{label}</span>
                  {info && <span className="block text-stone-500 tabular-nums">{info}</span>}
                </span>
                <span className="shrink-0 font-medium text-emerald-700 tabular-nums dark:text-emerald-400">−{formatNumber(action.saves)}</span>
                <button
                  className="shrink-0 rounded-md border border-stone-300 px-2 py-0.5 text-stone-700 hover:bg-white disabled:opacity-40 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
                  disabled={busy}
                  onClick={() => void applyFit(toPlan([action]))}
                >
                  Aplicar
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {advice.actions.length > VISIBLE && (
        <button className="text-indigo-700 hover:underline dark:text-indigo-400" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Ver menos" : `Ver ${advice.actions.length - VISIBLE} más`}
        </button>
      )}

      {advice.plan.length > 0 && (
        <div className="space-y-1 border-t border-red-200 pt-2 dark:border-red-900/60">
          <button
            className="rounded-md bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-700 disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            disabled={busy}
            onClick={() => void applyFit(toPlan(advice.plan))}
            title={advice.plan.map((a) => describe(a).label).join("\n")}
          >
            {planFits ? "Aplicar lo justo para que entre" : "Aplicar todo lo que se puede"}
          </button>
          <p className="text-stone-500">
            {advice.plan.length === 1 ? "Un cambio" : `${advice.plan.length} cambios`}, −{formatNumber(saves)} tokens
            {planFits ? "" : ": igual no alcanza"}.
            {summarizes && " Los chats sin resumen van completos hasta que los resumas: arriba, en la lista, aparece el botón para hacerlo."}
          </p>
        </div>
      )}
    </section>
  );
}
