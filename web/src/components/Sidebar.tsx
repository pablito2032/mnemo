import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ConversationSummary, SearchResult } from "../../../src/core/api.ts";
import { formatNumber } from "../format.ts";
import { countFilters, listSort, NO_FILTERS, searchSort, type Filters, type Route, type Scope } from "../route.ts";
import { ConversationList } from "./ConversationList.tsx";
import { ActiveFilters, FilterPanel } from "./FilterPanel.tsx";
import { SearchResults } from "./SearchResults.tsx";
import { SortControl } from "./SortControl.tsx";
import { Toggle } from "./Toggle.tsx";

/** Espera entre la última tecla y la búsqueda. */
const DEBOUNCE_MS = 250;

/** Datos nuevos de algunos chats, por id, que pisan los de la fila ya cargada. */
export type Updates = Record<number, Pick<ConversationSummary, UpdatedField>>;

/** Lo que puede cambiar con el chat abierto: los tokens al fijar una rama, el oculto y las etiquetas. */
export const UPDATED_FIELDS = ["tokenEstimate", "dialogTokenEstimate", "hidden", "tags"] as const;
type UpdatedField = (typeof UPDATED_FIELDS)[number];

interface Props {
  route: Route;
  updates: Updates;
  onSearch: (changes: Partial<Pick<Route, "q" | "scope" | "sort" | "dir" | "filters">>) => void;
  onSelect: (id: number, seq: number | null) => void;
}

/** Columna izquierda: búsqueda y filtros y, debajo, la lista de chats o los resultados. Lo de arriba de todo va en la barra (TopBar). */
export function Sidebar({ route, updates, onSearch, onSelect }: Props) {
  const [draft, setDraft] = useState(route.q);
  const [chatTotal, setChatTotal] = useState<number | null>(null);
  const [resultTotal, setResultTotal] = useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const searching = route.q !== "";
  const activeFilters = countFilters(route.filters);

  // Objetos estables: la lista y los resultados recargan cuando cambia el orden.
  const listOrder = useMemo(() => ({ sort: listSort(route), dir: route.dir }), [route.sort, route.dir]);
  const searchOrder = useMemo(() => ({ sort: searchSort(route), dir: route.dir }), [route.sort, route.dir]);

  const setFilters = useCallback((filters: Filters) => onSearch({ filters }), [onSearch]);
  const clearFilters = useCallback(() => onSearch({ filters: NO_FILTERS }), [onSearch]);

  // Si la búsqueda cambia desde afuera (Atrás, otro enlace), el cuadro la sigue.
  // Se compara sin espacios de los costados para no comerse el que se acaba de tipear.
  useEffect(() => setDraft((d) => (d.trim() === route.q ? d : route.q)), [route.q]);

  useEffect(() => {
    const q = draft.trim();
    if (q === route.q) return;
    const timer = setTimeout(() => onSearch({ q }), q ? DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [draft, route.q, onSearch]);

  // Ctrl+K o "/" (fuera de un campo de texto) llevan al cuadro de búsqueda.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const total = searching ? resultTotal : chatTotal;
  const count =
    total === null
      ? searching
        ? "buscando…"
        : ""
      : `${formatNumber(total)} ${total === 1 ? "chat" : "chats"}${activeFilters ? (total === 1 ? " filtrado" : " filtrados") : ""}`;

  return (
    <>
      <header className="space-y-3 border-b border-stone-200 px-4 py-3 dark:border-stone-800">
        <div className="flex gap-2">
          <input
            ref={input}
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setDraft("");
            }}
            placeholder="Buscar en los chats (Ctrl+K)"
            aria-label="Buscar en los chats"
            spellCheck={false}
            className="min-w-0 flex-1 rounded-md border border-stone-300 bg-stone-50 px-3 py-1.5 text-sm outline-none placeholder:text-stone-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-stone-700 dark:bg-stone-950"
          />
          <button
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
            aria-controls="filtros"
            title="Filtrar por fuente, proyecto, fechas y faltantes"
            className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-sm transition-colors ${
              filtersOpen || activeFilters
                ? "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                : "border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
            }`}
          >
            <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 fill-current">
              <path d="M1.5 2h13a.5.5 0 0 1 .4.8L10 9v4.5a.5.5 0 0 1-.7.45l-3-1.5A.5.5 0 0 1 6 12V9L1.1 2.8a.5.5 0 0 1 .4-.8Z" />
            </svg>
            Filtros
            {activeFilters > 0 && (
              <span className="rounded-full bg-indigo-600 px-1.5 text-xs leading-5 font-medium text-white tabular-nums dark:bg-indigo-500">
                {activeFilters}
              </span>
            )}
          </button>
        </div>
        {filtersOpen ? (
          <div id="filtros" className="space-y-2.5">
            <FilterPanel filters={route.filters} onChange={setFilters} />
            {activeFilters > 0 && (
              <button onClick={clearFilters} className="text-xs text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200">
                Quitar filtros
              </button>
            )}
          </div>
        ) : (
          <ActiveFilters filters={route.filters} onChange={setFilters} />
        )}
        {searching && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-stone-500">
            <Toggle<Scope>
              label="Buscar en"
              value={route.scope}
              onChange={(scope) => onSearch({ scope })}
              options={[
                { value: "dialog", label: "Diálogo", hint: "Solo lo que se ve al leer: tus mensajes y las respuestas" },
                {
                  value: "all",
                  label: "Todo",
                  hint: "Suma razonamientos, herramientas, adjuntos, otras ramas y rewinds",
                },
              ]}
            />
          </div>
        )}
        <SortControl route={route} searching={searching} onChange={onSearch} />
        <span className="block truncate text-xs text-stone-500" aria-live="polite">
          {count}
        </span>
      </header>

      {/* La lista queda montada mientras se busca: al volver conserva el scroll. */}
      <div className={searching ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
        <ConversationList
          filters={route.filters}
          order={listOrder}
          updates={updates}
          selectedId={route.chatId}
          onSelect={(id) => onSelect(id, null)}
          onTotal={setChatTotal}
          onClearFilters={clearFilters}
        />
      </div>
      {searching && (
        <SearchResults
          q={route.q}
          scope={route.scope}
          order={searchOrder}
          filters={route.filters}
          updates={updates}
          selectedId={route.chatId}
          onSelect={(r: SearchResult) => onSelect(r.id, r.hit?.seq ?? null)}
          onTotal={setResultTotal}
          onClearFilters={clearFilters}
          onShowHidden={() => onSearch({ filters: { ...route.filters, hidden: "show" } })}
        />
      )}
    </>
  );
}
