import { useCallback, useEffect, useState } from "react";
import type { SearchResult } from "../../../src/core/api.ts";
import { fetchSearch, type Order } from "../api.ts";
import { formatNumber, KIND_LABEL } from "../format.ts";
import { splitMarked } from "../highlight.ts";
import { cleanSnippet } from "../../../src/core/snippet.ts";
import { countFilters, type Filters, type Scope } from "../route.ts";
import { useLive } from "../live.ts";
import { usePacks } from "../packs.ts";
import { usePaged } from "../usePaged.ts";
import { ListFooter, ListItem } from "./ConversationList.tsx";
import { Highlight } from "./Highlight.tsx";
import { RowPackButton } from "./PackButtons.tsx";
import type { Updates } from "./Sidebar.tsx";

interface Props {
  q: string;
  scope: Scope;
  order: Order;
  filters: Filters;
  updates: Updates;
  selectedId: number | null;
  onSelect: (result: SearchResult) => void;
  onTotal: (total: number | null) => void;
  onClearFilters: () => void;
  /** Pasa el filtro de ocultos a "Mostrar". */
  onShowHidden: () => void;
}

/** Resultados de la búsqueda: un chat por fila, con el mensaje que mejor coincide. */
export function SearchResults({ q, scope, order, filters, updates, selectedId, onSelect, onTotal, onClearFilters, onShowHidden }: Props) {
  const load = useCallback(
    (offset: number, signal: AbortSignal, limit?: number) => fetchSearch(q, scope, order, filters, offset, signal, limit),
    [q, scope, order, filters],
  );
  const { open: packsOpen, tokensVersion } = usePacks();
  const { version: liveVersion } = useLive();
  const list = usePaged(load, JSON.stringify([q, scope, order, filters, tokensVersion]), liveVersion);
  useEffect(() => onTotal(list.stale ? null : list.total), [list.stale, list.total, onTotal]);
  const hiddenMatches = useHiddenMatches(q, scope, order, filters);

  return (
    <nav
      className={`flex-1 overflow-y-auto transition-opacity ${list.stale && list.items.length ? "opacity-50" : ""}`}
      aria-label="Resultados de la búsqueda"
      aria-busy={list.loading}
    >
      <ul>
        {list.items.map((r) => (
          <li key={r.id} className="group relative">
            <ListItem
              conversation={{ ...r, ...updates[r.id] }}
              sort={order.sort}
              selected={r.id === selectedId}
              onSelect={() => onSelect(r)}
              title={r.titleHighlight ? <Highlight segments={splitMarked(r.titleHighlight)} /> : undefined}
              extra={matchesLabel(r)}
              roomForAction={packsOpen}
            >
              {r.hit && <HitSnippet result={r} />}
            </ListItem>
            <RowPackButton id={r.id} title={r.title} />
          </li>
        ))}
      </ul>
      <ListFooter list={list} what="la búsqueda">
        {!list.loading && !!hiddenMatches && (
          <p className="mb-2 text-xs">
            {hiddenMatches === 1 ? "Hay 1 chat oculto que coincide" : `Hay ${formatNumber(hiddenMatches)} chats ocultos que coinciden`}
            .{" "}
            <button className="underline" onClick={onShowHidden}>
              Mostrar ocultos
            </button>
          </p>
        )}
        {list.total === 0 && (
          <>
            No hay chats con “{q}”{countFilters(filters) ? " con estos filtros" : ""}
            {countFilters(filters) > 0 && (
              <span className="mt-1 block text-xs">
                <button className="underline" onClick={onClearFilters}>
                  Quitar filtros
                </button>
              </span>
            )}
            {scope === "dialog" && (
              <span className="mt-1 block text-xs">
                Probá con “Buscar en: todo”, que suma razonamientos, herramientas y otras ramas.
              </span>
            )}
          </>
        )}
      </ListFooter>
    </nav>
  );
}

/**
 * Cuántos chats ocultos coinciden con la búsqueda, para avisarlo al final de
 * los resultados (decisión 0038). 0 si el filtro ya los muestra.
 */
function useHiddenMatches(q: string, scope: Scope, order: Order, filters: Filters): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    setCount(0);
    if (filters.hidden !== "hide") return;
    const controller = new AbortController();
    fetchSearch(q, scope, order, { ...filters, hidden: "only" }, 0, controller.signal, 1).then(
      (page) => setCount(page.total),
      () => {}, // Es solo un aviso: si falla, no se muestra.
    );
    return () => controller.abort();
  }, [q, scope, order, filters]);
  return count;
}

function matchesLabel(r: SearchResult): string {
  if (r.matches === 0) return "en el título";
  return r.matches === 1 ? "1 coincidencia" : `${formatNumber(r.matches)} coincidencias`;
}

function HitSnippet({ result }: { result: SearchResult }) {
  const hit = result.hit!;
  const where = hit.kind === "text" ? (hit.role === "user" ? "Vos" : "Claude") : KIND_LABEL[hit.kind];
  return (
    <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
      <span className="font-medium text-stone-500">{where}: </span>
      <Highlight segments={splitMarked(cleanSnippet(hit.snippet, hit.kind))} />
    </p>
  );
}
