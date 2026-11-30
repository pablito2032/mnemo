import { NATURAL_DIR, type ListSort, type SearchSort, type SortDir } from "../../../src/core/api.ts";
import { effectiveDir, listSort, searchSort, type Route } from "../route.ts";
import { inputClass } from "./FilterPanel.tsx";

/** Criterios del menú, con lo que significa cada uno (decisión 0032). */
const SORT_OPTIONS: { value: SearchSort; label: string; hint: string }[] = [
  { value: "relevance", label: "Relevancia", hint: "Primero los que coinciden en el título, después los de mejor coincidencia" },
  { value: "updated", label: "Última actividad", hint: "Fecha del último mensaje" },
  { value: "created", label: "Creación", hint: "Fecha en que empezó el chat" },
  { value: "tokens", label: "Tokens", hint: "Tamaño estimado del hilo principal, con razonamientos y herramientas" },
  { value: "messages", label: "Mensajes", hint: "Cantidad de mensajes guardados, también los pasos y las ramas" },
  { value: "title", label: "Título", hint: "Alfabético, sin importar mayúsculas ni acentos" },
  { value: "duration", label: "Duración", hint: "Tiempo entre el primer y el último mensaje" },
  {
    value: "dialog",
    label: "Proporción de diálogo",
    hint: "Qué parte de los tokens es conversación; lo bajo son sesiones de trabajo con muchas herramientas",
  },
];

/** Cómo se lee cada sentido según el criterio. */
function dirLabel(sort: ListSort, dir: SortDir): string {
  if (sort === "updated" || sort === "created") return dir === "desc" ? "Los más nuevos primero" : "Los más viejos primero";
  if (sort === "title") return dir === "asc" ? "De la A a la Z" : "De la Z a la A";
  return dir === "desc" ? "De mayor a menor" : "De menor a mayor";
}

interface Props {
  route: Pick<Route, "sort" | "dir">;
  searching: boolean;
  onChange: (changes: Pick<Route, "sort" | "dir">) => void;
}

/** Menú "Ordenar por" y botón para invertir el sentido; vale para la lista y para la búsqueda. */
export function SortControl({ route, searching, onChange }: Props) {
  const sort = searching ? searchSort(route) : listSort(route);
  const dir = effectiveDir(sort, route.dir);
  const options = searching ? SORT_OPTIONS : SORT_OPTIONS.filter((o) => o.value !== "relevance");

  const pick = (value: SearchSort) =>
    // Lo de siempre se guarda como null, así al pasar de la lista a la búsqueda vuelve la relevancia.
    onChange({ sort: value === "relevance" || (!searching && value === "updated") ? null : value, dir: null });

  const flip = () => {
    if (sort === "relevance" || !dir) return;
    const next: SortDir = dir === "asc" ? "desc" : "asc";
    onChange({ sort: route.sort, dir: next === NATURAL_DIR[sort] ? null : next });
  };
  const flipLabel = sort === "relevance" || !dir ? "La relevancia no tiene sentido para invertir" : `${dirLabel(sort, dir)}. Clic para invertir`;

  return (
    <div className="flex items-center gap-1.5 text-xs text-stone-500">
      <label className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="shrink-0">Ordenar por:</span>
        <select
          value={sort}
          onChange={(e) => pick(e.target.value as SearchSort)}
          title={options.find((o) => o.value === sort)?.hint}
          className={`${inputClass} min-w-0 flex-1`}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} title={o.hint}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <button
        onClick={flip}
        disabled={sort === "relevance"}
        title={flipLabel}
        aria-label={sort === "relevance" ? "Invertir el orden" : `Invertir el orden (ahora: ${dirLabel(sort, dir ?? NATURAL_DIR[sort]).toLowerCase()})`}
        className="rounded-md border border-stone-300 px-2 py-0.5 text-sm text-stone-600 hover:bg-stone-100 disabled:opacity-40 disabled:hover:bg-transparent dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
      >
        {dir === "asc" ? "↑" : "↓"}
      </button>
    </div>
  );
}
