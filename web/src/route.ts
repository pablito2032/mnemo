// Estado del visor en la dirección: sobrevive a recargar y a Atrás.
// Formato: #/chat/12?m=45&rama=<nodo>&q=texto&scope=all&sort=tokens&dir=asc&source=code&project=C%3A%5C...
// &from=2026-10-01&to=2026-10-23&missing=hide&continued=show&sidechain=show&hidden=show&tags=3,7 (todo opcional).
// La pantalla Temas (decisión 0058) es #/temas, y un chat abierto desde ahí lleva &desde=temas.

import { LIST_SORTS, NATURAL_DIR, type ListSort, type SearchSort, type SortDir } from "../../src/core/api.ts";
import type { Source } from "../../src/core/types.ts";

export type Scope = "dialog" | "all";
/** show: todos; hide: sin los que ya no están en la exportación; only: solo esos. */
export type MissingFilter = "show" | "hide" | "only";
/**
 * Sesiones que otra continúa y copia entera: de entrada se ocultan, para no ver
 * dos veces lo mismo (decisión 0036). show: todas; only: solo esas.
 */
export type ContinuedFilter = "hide" | "show" | "only";
/** Chats que la persona ocultó (decisión 0038): de entrada no se ven. */
export type HiddenFilter = "hide" | "show" | "only";
/** Sesiones hijas de OpenCode (subagentes): de entrada se ocultan (decisión 0070). */
export type SidechainFilter = HiddenFilter;

/** Filtros de la lista; valen igual para la lista de chats y para la búsqueda. */
export interface Filters {
  source: Source | null;
  /** Carpeta de trabajo de Claude Code, tal cual está guardada. */
  project: string | null;
  /** Días locales AAAA-MM-DD, inclusive; comparan contra la última actualización. */
  from: string | null;
  to: string | null;
  missing: MissingFilter;
  continued: ContinuedFilter;
  sidechain: SidechainFilter;
  hidden: HiddenFilter;
  /** Ids de etiquetas: los chats que tienen todas (decisión 0039). */
  tags: number[];
  /** Solo los chats sin etiquetas; no se combina con `tags`. */
  untagged: boolean;
}

export interface Route {
  chatId: number | null;
  /** La pantalla Temas: sin chat la muestra; con chat, el chat lleva "← Temas". */
  topics: boolean;
  /** Mensaje al que saltar al abrir el chat (el mejor resultado de la búsqueda). */
  seq: number | null;
  /** Rama que se ve en un chat con ramas, por su nodo final; null: la principal (decisión 0037). */
  leaf: string | null;
  q: string;
  scope: Scope;
  /** null: el de siempre (relevancia al buscar, última actividad en la lista). */
  sort: ListSort | null;
  /** null: el sentido natural del orden. */
  dir: SortDir | null;
  filters: Filters;
}

export const NO_FILTERS: Filters = { source: null, project: null, from: null, to: null, missing: "show",
  continued: "hide",
  sidechain: "hide",
  hidden: "hide",
  tags: [],
  untagged: false,
};

/** En la dirección van cortos: "code", "app" y "opencode". */
const SOURCE_PARAM: Record<Source, string> = { "claude-code": "code", "claude-app": "app", opencode: "opencode" };

const isDay = (value: string | null): value is string =>
  value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** "recent" es el orden por fecha de las direcciones viejas; "relevance", el de siempre. */
function parseSort(value: string | null): ListSort | null {
  if (value === "recent") return "updated";
  return LIST_SORTS.find((s) => s === value) ?? null;
}

/** Orden de la lista: sin elegir, por última actividad. */
export const listSort = (route: Pick<Route, "sort">): ListSort => route.sort ?? "updated";

/** Orden de la búsqueda: sin elegir, por relevancia. */
export const searchSort = (route: Pick<Route, "sort">): SearchSort => route.sort ?? "relevance";

/** Sentido que se aplica: el elegido o el natural; la relevancia no tiene. */
export function effectiveDir(sort: SearchSort, dir: SortDir | null): SortDir | null {
  return sort === "relevance" ? null : (dir ?? NATURAL_DIR[sort]);
}

export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?", 2);
  const params = new URLSearchParams(query);
  const chat = /^\/chat\/(\d+)$/.exec(path);
  const seq = params.get("m");
  const source = (Object.keys(SOURCE_PARAM) as Source[]).find((s) => SOURCE_PARAM[s] === params.get("source"));
  const missing = params.get("missing");
  const continued = params.get("continued");
  const sidechain = params.get("sidechain");
  const hidden = params.get("hidden");
  const tags = params.get("tags") ?? "";
  const from = params.get("from");
  const to = params.get("to");
  const dirParam = params.get("dir");
  return {
    chatId: chat ? Number(chat[1]) : null,
    topics: chat ? params.get("desde") === "temas" : path === "/temas",
    seq: chat && seq && /^\d+$/.test(seq) ? Number(seq) : null,
    leaf: (chat && params.get("rama")) || null,
    q: params.get("q") ?? "",
    scope: params.get("scope") === "all" ? "all" : "dialog",
    sort: parseSort(params.get("sort")),
    dir: dirParam === "asc" || dirParam === "desc" ? dirParam : null,
    filters: {
      source: source ?? null,
      project: params.get("project") || null,
      from: isDay(from) ? from : null,
      to: isDay(to) ? to : null,
      missing: missing === "hide" || missing === "only" ? missing : "show",
      continued: continued === "show" || continued === "only" ? continued : "hide",
      sidechain: sidechain === "show" || sidechain === "only" ? sidechain : "hide",
      hidden: hidden === "show" || hidden === "only" ? hidden : "hide",
      tags: tags === "none" ? [] : [...new Set(tags.split(",").filter((t) => /^\d+$/.test(t)).map(Number))],
      untagged: tags === "none",
    },
  };
}

export function formatRoute(route: Route): string {
  const params = new URLSearchParams();
  if (route.chatId !== null && route.seq !== null) params.set("m", String(route.seq));
  if (route.chatId !== null && route.leaf !== null) params.set("rama", route.leaf);
  if (route.chatId !== null && route.topics) params.set("desde", "temas");
  if (route.q) params.set("q", route.q);
  if (route.scope !== "dialog") params.set("scope", route.scope);
  if (route.sort) params.set("sort", route.sort);
  if (route.dir) params.set("dir", route.dir);
  const f = route.filters;
  if (f.source) params.set("source", SOURCE_PARAM[f.source]);
  if (f.project) params.set("project", f.project);
  if (f.from) params.set("from", f.from);
  if (f.to) params.set("to", f.to);
  if (f.missing !== "show") params.set("missing", f.missing);
  if (f.continued !== "hide") params.set("continued", f.continued);
  if (f.sidechain !== "hide") params.set("sidechain", f.sidechain);
  if (f.hidden !== "hide") params.set("hidden", f.hidden);
  if (f.untagged) params.set("tags", "none");
  else if (f.tags.length) params.set("tags", f.tags.join(","));
  const query = params.size ? `?${params}` : "";
  const path = route.chatId !== null ? `chat/${route.chatId}` : route.topics ? "temas" : "";
  return `#/${path}${query}`;
}

/** Cuántos filtros están activos (el rango de fechas y las etiquetas cuentan como uno). */
export function countFilters(f: Filters): number {
  return [
    f.source,
    f.project,
    f.from ?? f.to,
    f.missing !== "show",
    f.continued !== "hide",
    f.sidechain !== "hide",
    f.hidden !== "hide",
    f.untagged || f.tags.length > 0,
  ].filter(Boolean).length;
}
