import type { Source } from "../../../src/core/types.ts";
import { SOURCE_LABEL } from "../format.ts";

const STYLE: Record<Source, string> = {
  "claude-code": "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  "claude-app": "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  opencode: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
};

export function SourceBadge({ source }: { source: Source }) {
  return (
    <span className={`shrink-0 rounded px-1.5 py-px text-[11px] font-medium ${STYLE[source]}`}>
      {SOURCE_LABEL[source]}
    </span>
  );
}

/**
 * En la lista (decisión 0066): un ícono gris chico en vez de la insignia de
 * color, que se repetía en cada fila y llamaba más la atención que el
 * título. El nombre de la fuente va al pasar el mouse y para el lector de pantalla.
 */
export function SourceIcon({ source }: { source: Source }) {
  return (
    <span role="img" aria-label={SOURCE_LABEL[source]} title={SOURCE_LABEL[source]} className="shrink-0 text-stone-400 dark:text-stone-500">
      {source === "claude-code" && (
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
          <path d="M4.5 6.5 6.5 8l-2 1.5M8.5 10h3" />
        </svg>
      )}
      {source === "claude-app" && (
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <path d="M3.5 2.5h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-3 2.5v-2.5H3.5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z" />
        </svg>
      )}
      {source === "opencode" && (
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect x="1.5" y="3.5" width="13" height="9" rx="2" />
          <path d="M4 7l1.75 1.5L4 10M8.5 10H12" />
        </svg>
      )}
    </span>
  );
}
