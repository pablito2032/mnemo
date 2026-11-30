import { type ReactNode, useCallback, useEffect } from "react";
import type { ConversationSummary, ListSort, SearchSort } from "../../../src/core/api.ts";
import { fetchConversations, type Order } from "../api.ts";
import { dialogShare, formatDuration, formatNumber, projectName, shortDate, SOURCE_LABEL } from "../format.ts";
import { countFilters, type Filters } from "../route.ts";
import { useLive } from "../live.ts";
import { usePacks } from "../packs.ts";
import { usePaged } from "../usePaged.ts";
import { SUGGESTED_HINT, tagBorder, useLiveTags } from "../tags.ts";
import { RowPackButton } from "./PackButtons.tsx";
import type { Updates } from "./Sidebar.tsx";
import { SourceIcon } from "./SourceBadge.tsx";

interface Props {
  filters: Filters;
  order: Order<ListSort>;
  updates: Updates;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onTotal: (total: number | null) => void;
  onClearFilters: () => void;
}

/** Lista de chats en el orden elegido; carga otra página al llegar al final. */
export function ConversationList({ filters, order, updates, selectedId, onSelect, onTotal, onClearFilters }: Props) {
  const load = useCallback(
    (offset: number, signal: AbortSignal, limit?: number) => fetchConversations(filters, order, offset, signal, limit),
    [filters, order],
  );
  const { open: packsOpen, tokensVersion } = usePacks();
  const { version: liveVersion } = useLive();
  const list = usePaged(load, JSON.stringify([filters, order, tokensVersion]), liveVersion);
  useEffect(() => onTotal(list.stale ? null : list.total), [list.stale, list.total, onTotal]);

  return (
    <nav
      className={`flex-1 overflow-y-auto transition-opacity ${list.stale && list.items.length ? "opacity-50" : ""}`}
      aria-label="Chats"
      aria-busy={list.loading}
    >
      <ul>
        {list.items.map((c) => (
          <li key={c.id} className="group relative">
            <ListItem
              conversation={{ ...c, ...updates[c.id] }}
              sort={order.sort}
              selected={c.id === selectedId}
              onSelect={() => onSelect(c.id)}
              roomForAction={packsOpen}
            />
            <RowPackButton id={c.id} title={c.title} />
          </li>
        ))}
      </ul>
      <ListFooter list={list} what="la lista">
        {list.total === 0 &&
          (countFilters(filters) ? (
            <>
              No hay chats con estos filtros.{" "}
              <button className="underline" onClick={onClearFilters}>
                Quitar filtros
              </button>
            </>
          ) : (
            "Todavía no hay chats. Importalos con npm run import."
          ))}
      </ListFooter>
    </nav>
  );
}

interface FooterProps {
  list: Pick<ReturnType<typeof usePaged>, "loading" | "error" | "retry" | "sentinel">;
  what: string;
  /** Lo que se muestra cuando no carga ni falló (por ejemplo, "no hay resultados"). */
  children?: ReactNode;
}

/** Pie de lista: es el centinela que pide la página siguiente, y muestra la carga o el error. */
export function ListFooter({ list, what, children }: FooterProps) {
  return (
    <div ref={list.sentinel} className="px-4 py-3 text-center text-sm text-stone-500">
      {list.loading && "Cargando…"}
      {list.error && (
        <span className="text-red-600 dark:text-red-400">
          No se pudo cargar {what}: {list.error}.{" "}
          <button className="underline" onClick={list.retry}>
            Reintentar
          </button>
        </span>
      )}
      {!list.loading && !list.error && children}
    </div>
  );
}

interface ItemProps {
  conversation: ConversationSummary;
  /** El dato por el que se ordena va arriba a la derecha, en lugar de la fecha. */
  sort: SearchSort;
  selected: boolean;
  onSelect: () => void;
  /** Reemplaza al título (por ejemplo, con las coincidencias resaltadas). */
  title?: ReactNode;
  /** Va a la derecha de la fila de datos, antes de "faltante". */
  extra?: ReactNode;
  /** Va debajo de la fila de datos (por ejemplo, el fragmento que coincide). */
  children?: ReactNode;
  /** Deja lugar a la derecha para el botón del paquete. */
  roomForAction?: boolean;
}

/** Fila de un chat; la usan la lista y los resultados de búsqueda. */
export function ListItem({ conversation: c, sort, selected, onSelect, title, extra, children, roomForAction }: ItemProps) {
  const project = projectName(c.projectPath);
  const value = sortValue(c, sort);
  const tags = useLiveTags(c.tags);
  return (
    <button
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      title={c.missing ? "Ya no está en la última exportación de Claude" : undefined}
      className={`block w-full border-l-2 py-2.5 pl-4 text-left transition-colors ${roomForAction ? "pr-11" : "pr-4"} ${
        selected
          ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50"
          : "border-transparent hover:bg-stone-100 dark:hover:bg-stone-800/60"
      }`}
    >
      <div className="flex items-baseline gap-2">
        <span
          className={`min-w-0 flex-1 truncate text-sm font-medium ${
            c.missing ? "text-stone-400 italic dark:text-stone-500" : ""
          } ${c.title ? "" : "text-stone-400 dark:text-stone-500"}`}
        >
          {title ?? c.title ?? "Sin título"}
        </span>
        <span className="shrink-0 text-xs text-stone-500 tabular-nums" title={value.hint}>
          {value.text}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2 text-xs text-stone-500">
        <SourceIcon source={c.source} />
        {/* Sin proyecto (los chats de la app), el nombre de la fuente ocupa su lugar. */}
        <span className="min-w-0 truncate">{project ?? SOURCE_LABEL[c.source]}</span>
        <span className="ml-auto shrink-0 tabular-nums">{extra ?? `${formatNumber(c.messageCount)} msj.`}</span>
        {c.continuesId !== null && (
          <span className="shrink-0 text-indigo-600 dark:text-indigo-400" title="Trae entera, al principio, la sesión que continúa">
            continúa otra
          </span>
        )}
        {c.continuedInId !== null && (
          <span className="shrink-0 text-stone-400 dark:text-stone-500" title="Otra sesión la copia entera y sigue">
            sigue en otra
          </span>
        )}
        {c.missing && <span className="shrink-0 text-amber-600 dark:text-amber-500">faltante</span>}
        {c.hidden && (
          <span className="shrink-0 text-stone-400 dark:text-stone-500" title="Lo ocultaste: de entrada no aparece en la lista">
            oculto
          </span>
        )}
      </div>
      {tags.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1" aria-label="Etiquetas">
          {tags.map((t) => (
            <span
              key={t.id}
              title={t.origin === "suggested" ? SUGGESTED_HINT : undefined}
              className={`max-w-40 truncate rounded-full border bg-stone-100 px-1.5 text-[11px] leading-4 text-stone-600 dark:bg-stone-800 dark:text-stone-300 ${tagBorder(t)}`}
            >
              {t.name}
            </span>
          ))}
        </div>
      )}
      {children}
    </button>
  );
}

/** Lo que se muestra arriba a la derecha de cada fila según el orden. */
function sortValue(c: ConversationSummary, sort: SearchSort): { text: string; hint?: string } {
  switch (sort) {
    case "created":
      return { text: shortDate(c.createdAt), hint: "Creación" };
    case "tokens":
      return { text: `~${formatNumber(c.tokenEstimate)} tok.`, hint: "Tokens estimados del hilo principal" };
    case "duration":
      return { text: formatDuration(c.createdAt, c.updatedAt), hint: "Entre el primer y el último mensaje" };
    case "dialog": {
      const share = dialogShare(c);
      return {
        text: share === null ? "vacío" : `${Math.round(share * 100)} % diálogo`,
        hint: `~${formatNumber(c.dialogTokenEstimate)} de ~${formatNumber(c.tokenEstimate)} tokens son diálogo`,
      };
    }
    default:
      return { text: shortDate(c.updatedAt), hint: "Última actividad" };
  }
}
