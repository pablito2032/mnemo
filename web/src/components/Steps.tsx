// Pasos entre los mensajes del diálogo: razonamientos, herramientas, comandos
// y avisos. Cada tramo se ve plegado en una línea y trae su texto al abrirlo
// (decisión 0031).

import { Fragment, memo, useMemo, useState } from "react";
import type { StepRun, StoredMessage } from "../../../src/core/api.ts";
import type { MessageKind } from "../../../src/core/types.ts";
import { formatNumber } from "../format.ts";
import { splitMatches } from "../highlight.ts";
import { clipPoint, runLabelParts } from "../steps.ts";
import { Highlight } from "./Highlight.tsx";

export type RunState =
  | { status: "loading" }
  | { status: "ready"; messages: StoredMessage[] }
  | { status: "error"; error: string };

interface RunProps {
  run: StepRun;
  open: boolean;
  state: RunState | undefined;
  matcher: RegExp | null;
  onToggle: (firstSeq: number, open: boolean) => void;
  onRetry: (firstSeq: number) => void;
}

/** memo: en modo "Abiertos" hay miles de tramos y abrir uno no tiene que repintar el resto. */
export const StepRunView = memo(function StepRunView({ run, open, state, matcher, onToggle, onRetry }: RunProps) {
  return (
    <div className="step-run px-5 text-sm">
      <button
        onClick={() => onToggle(run.firstSeq, open)}
        aria-expanded={open}
        className="flex w-full items-baseline gap-2 rounded-md py-1 text-left text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
      >
        <span aria-hidden className="w-3 shrink-0 text-xs">
          {open ? "▾" : "▸"}
        </span>
        <span className="min-w-0 flex-1">
          {/* Cada parte entera: la línea se parte entre partes, nunca en el medio de "2 textos agregados". */}
          {runLabelParts(run).map((part, i, all) => (
            <Fragment key={i}>
              <span className="inline-block max-w-full truncate align-bottom whitespace-nowrap">
                {part}
                {i < all.length - 1 && " ·"}
              </span>
              {i < all.length - 1 && " "}
            </Fragment>
          ))}
        </span>
        <span className="shrink-0 text-xs text-stone-400 tabular-nums dark:text-stone-500">
          ~{formatNumber(run.tokenEstimate)} tokens
        </span>
      </button>
      {open && (
        <div className="mt-2 mb-1 ml-1.5 space-y-3 border-l-2 border-stone-200 pl-4 dark:border-stone-800">
          {state?.status === "ready" ? (
            state.messages.map((m) => <StepItem key={m.id} message={m} matcher={matcher} />)
          ) : state?.status === "error" ? (
            <p className="text-red-600 dark:text-red-400">
              No se pudieron traer los pasos: {state.error}.{" "}
              <button onClick={() => onRetry(run.firstSeq)} className="underline">
                Reintentar
              </button>
            </p>
          ) : (
            <p className="text-stone-500">Cargando…</p>
          )}
        </div>
      )}
    </div>
  );
});

/** Título de cada paso según su tipo. */
const STEP_TITLE: Record<MessageKind, string> = {
  text: "Diálogo",
  thinking: "Razonamiento",
  tool_use: "Llamada",
  tool_result: "Resultado",
  image: "Imagen",
  meta: "Texto agregado",
  compact_summary: "Resumen de compactación",
  command: "Comando",
  system: "Aviso",
  other: "Bloque desconocido",
};

const StepItem = memo(function StepItem({ message: m, matcher }: { message: StoredMessage; matcher: RegExp | null }) {
  const isTool = m.kind === "tool_use" || m.kind === "tool_result";
  return (
    <div data-seq={m.seq} className="message">
      <div className="mb-1 flex items-baseline gap-2 text-xs">
        <span className="font-semibold tracking-wide text-stone-500 uppercase">{STEP_TITLE[m.kind]}</span>
        {isTool && m.toolName && (
          <span className="rounded bg-stone-200/70 px-1.5 font-mono text-stone-700 dark:bg-stone-800 dark:text-stone-300">
            {m.toolName}
          </span>
        )}
      </div>
      {isTool ? (
        <Payload text={m.text} matcher={matcher} />
      ) : (
        <Clipped
          text={m.text}
          matcher={matcher}
          className={m.kind === "thinking" ? "text-stone-600 italic dark:text-stone-400" : "text-stone-600 dark:text-stone-400"}
        />
      )}
    </div>
  );
});

/** Más corto que esto, un valor de texto va en la misma línea que su nombre. */
const INLINE_MAX = 120;

/**
 * Entrada o salida de una herramienta. Si es un objeto JSON se muestra campo
 * por campo, con los textos tal cual (los saltos de línea de un comando o de
 * un archivo se leen mejor que escapados); si no, como texto.
 */
function Payload({ text, matcher }: { text: string; matcher: RegExp | null }) {
  const fields = useMemo(() => parseObject(text), [text]);
  if (!fields) return <Clipped text={text} matcher={matcher} mono />;
  if (!fields.length) return <p className="text-xs text-stone-400">(vacío)</p>;
  return (
    <div className="space-y-1.5">
      {fields.map(([key, value]) => {
        const str = typeof value === "string" ? value : JSON.stringify(value, null, 2);
        const inline = str.length <= INLINE_MAX && !str.includes("\n");
        return inline ? (
          <div key={key} className="font-mono text-xs break-words">
            <span className="text-stone-400">
              <Highlight segments={splitMatches(key, matcher)} />:{" "}
            </span>
            {str ? <Highlight segments={splitMatches(str, matcher)} /> : <span className="text-stone-400">(vacío)</span>}
          </div>
        ) : (
          <div key={key}>
            <div className="font-mono text-xs text-stone-400">
              <Highlight segments={splitMatches(key, matcher)} />:
            </div>
            <Clipped text={str} matcher={matcher} mono />
          </div>
        );
      })}
    </div>
  );
}

function parseObject(text: string): [string, unknown][] | null {
  if (!text.startsWith("{")) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value) : null;
  } catch {
    return null;
  }
}

/**
 * Texto recortado con un botón para verlo entero. Si lo buscado aparece en la
 * parte oculta, se muestra entero solo, para que la coincidencia se vea y se
 * pueda recorrer.
 */
function Clipped({
  text,
  matcher,
  mono = false,
  className = "",
}: {
  text: string;
  matcher: RegExp | null;
  mono?: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const cut = useMemo(() => clipPoint(text), [text]);
  const segments = useMemo(() => splitMatches(text, matcher), [text, matcher]);
  const matchHidden = useMemo(() => {
    if (cut === null || !matcher) return false;
    let end = 0;
    for (const s of segments) {
      end += s.text.length;
      if (s.match && end > cut) return true;
    }
    return false;
  }, [segments, cut, matcher]);

  const full = cut === null || expanded || matchHidden;
  const shown = full ? segments : splitMatches(text.slice(0, cut), matcher);
  const hiddenLines = cut === null ? 0 : text.slice(cut).split("\n").length - 1;
  const box = mono
    ? "rounded-md bg-stone-100 px-3 py-2 font-mono text-xs leading-relaxed dark:bg-stone-900"
    : "leading-relaxed";

  return (
    <div>
      <div className={`${box} break-words whitespace-pre-wrap ${className}`}>
        <Highlight segments={shown} />
        {!full && "…"}
      </div>
      {cut !== null && !matchHidden && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="mt-1 text-xs text-indigo-600 hover:underline dark:text-indigo-400"
        >
          {expanded
            ? "Ver menos"
            : `Ver todo${hiddenLines ? ` (${formatNumber(hiddenLines)} ${hiddenLines === 1 ? "línea más" : "líneas más"})` : ""}`}
        </button>
      )}
    </div>
  );
}
