import { useEffect, useState } from "react";
import type { ProjectFolder, Tag } from "../../../src/core/api.ts";
import type { Source } from "../../../src/core/types.ts";
import { deleteTag, fetchProjects, renameTag } from "../api.ts";
import { dateRangeLabel, formatNumber, localDay, projectName, SOURCE_LABEL } from "../format.ts";
import { NO_FILTERS, type ContinuedFilter, type Filters, type HiddenFilter, type MissingFilter, type SidechainFilter } from "../route.ts";
import { setTags, useTags } from "../tags.ts";
import { Toggle } from "./Toggle.tsx";

interface Props {
  filters: Filters;
  onChange: (filters: Filters) => void;
}

/** Atajos de fechas: completan "desde" con días hacia atrás y dejan "hasta" abierto. */
const PRESETS: { label: string; from: (today: Date) => Date }[] = [
  { label: "7 días", from: (t) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6) },
  { label: "30 días", from: (t) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - 29) },
  { label: "Este año", from: (t) => new Date(t.getFullYear(), 0, 1) },
];

export const inputClass =
  "rounded-md border border-stone-300 bg-stone-50 px-2 py-1 text-xs text-stone-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-200 dark:[color-scheme:dark]";

/** Panel de filtros, debajo del cuadro de búsqueda. */
export function FilterPanel({ filters, onChange }: Props) {
  const folders = useProjectFolders();
  const set = (changes: Partial<Filters>) => onChange({ ...filters, ...changes });
  const today = localDay(new Date());

  return (
    <div className="space-y-2.5 text-xs text-stone-500" role="group" aria-label="Filtros">
      <Toggle<Source | "all">
        label="Fuente"
        value={filters.source ?? "all"}
        onChange={(v) =>
          // Los chats de la app no tienen carpeta: elegir "App" suelta el proyecto.
          set(v === "all" ? { source: null } : { source: v, ...(v === "claude-app" ? { project: null } : {}) })
        }
        options={[
          { value: "all", label: "Todas", hint: "Chats de la app, sesiones de Claude Code y de OpenCode" },
          { value: "claude-code", label: SOURCE_LABEL["claude-code"], hint: "Solo sesiones de Claude Code" },
          { value: "claude-app", label: SOURCE_LABEL["claude-app"], hint: "Solo chats de claude.ai y la app" },
          { value: "opencode", label: SOURCE_LABEL["opencode"], hint: "Solo sesiones de OpenCode" },
        ]}
      />

      <label className="flex items-center gap-1.5">
        <span>Proyecto:</span>
        <select
          value={filters.project ?? ""}
          onChange={(e) => set({ project: e.target.value || null })}
          disabled={filters.source === "claude-app"}
          title={
            filters.source === "claude-app"
              ? "Los chats de la app no traen carpeta de proyecto"
              : (filters.project ?? "Carpeta de trabajo de las sesiones de Claude Code")
          }
          className={`${inputClass} min-w-0 flex-1`}
        >
          <option value="">Todos</option>
          {/* Si la dirección trae una carpeta que ya no está, se muestra igual. */}
          {filters.project && folders && !folders.some((f) => f.path === filters.project) && (
            <option value={filters.project}>{projectName(filters.project)} (sin chats)</option>
          )}
          {folders?.map((f) => (
            <option key={f.path} value={f.path} title={f.path}>
              {projectName(f.path)} ({formatNumber(f.conversations)})
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <span>Fechas:</span>
          <input
            type="date"
            aria-label="Desde"
            value={filters.from ?? ""}
            max={filters.to ?? today}
            onChange={(e) => set({ from: e.target.value || null })}
            className={inputClass}
          />
          <span>a</span>
          <input
            type="date"
            aria-label="Hasta"
            value={filters.to ?? ""}
            min={filters.from ?? undefined}
            max={today}
            onChange={(e) => set({ to: e.target.value || null })}
            className={inputClass}
          />
        </div>
        <div className="flex flex-wrap gap-1 pl-[3.25rem]">
          {PRESETS.map((p) => {
            const from = localDay(p.from(new Date()));
            const active = filters.from === from && filters.to === null;
            return (
              <button
                key={p.label}
                onClick={() => set({ from, to: null })}
                aria-pressed={active}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  active
                    ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200"
                    : "hover:bg-stone-100 hover:text-stone-800 dark:hover:bg-stone-800 dark:hover:text-stone-200"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <Toggle<MissingFilter>
        label="Faltantes"
        value={filters.missing}
        onChange={(missing) => set({ missing })}
        options={[
          { value: "show", label: "Mostrar", hint: "Incluye los chats que ya no están en la última exportación" },
          { value: "hide", label: "Ocultar", hint: "Solo los chats que siguen en la última exportación" },
          { value: "only", label: "Solo", hint: "Solo los chats que ya no están en la última exportación" },
        ]}
      />

      <Toggle<ContinuedFilter>
        label="Continuadas"
        value={filters.continued}
        onChange={(continued) => set({ continued })}
        options={[
          {
            value: "hide",
            label: "Ocultar",
            hint: "Sin las sesiones de Claude Code que siguen en otra: la nueva las trae enteras al principio",
          },
          { value: "show", label: "Mostrar", hint: "También las sesiones que siguen en otra (lo copiado aparece dos veces)" },
          { value: "only", label: "Solo", hint: "Solo las sesiones que siguen en otra" },
        ]}
      />

      <Toggle<SidechainFilter>
        label="Subagentes"
        value={filters.sidechain}
        onChange={(sidechain) => set({ sidechain })}
        options={[
          { value: "hide", label: "Ocultar", hint: "Sin las sesiones hijas de OpenCode; el chat padre ya trae su parte" },
          { value: "show", label: "Mostrar", hint: "También las sesiones hijas de OpenCode" },
          { value: "only", label: "Solo", hint: "Solo las sesiones hijas de OpenCode" },
        ]}
      />

      <Toggle<HiddenFilter>
        label="Ocultos"
        value={filters.hidden}
        onChange={(hidden) => set({ hidden })}
        options={[
          { value: "hide", label: "Ocultar", hint: "Sin los chats que ocultaste" },
          { value: "show", label: "Mostrar", hint: "También los chats que ocultaste" },
          { value: "only", label: "Solo", hint: "Solo los chats que ocultaste" },
        ]}
      />

      <TagFilter filters={filters} onChange={onChange} />
    </div>
  );
}

const pillClass = (active: boolean) =>
  `rounded-full px-2 py-0.5 transition-colors ${
    active
      ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200"
      : "bg-stone-100 hover:bg-stone-200 hover:text-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 dark:hover:text-stone-200"
  }`;

/** Etiquetas para filtrar (los chats que tienen todas las elegidas) y, con "Editar", renombrarlas o borrarlas. */
function TagFilter({ filters, onChange }: Props) {
  const tags = useTags();
  const [editing, setEditing] = useState(false);
  const set = (changes: Partial<Filters>) => onChange({ ...filters, ...changes });
  const toggle = (tagId: number) =>
    set({
      untagged: false,
      tags: filters.tags.includes(tagId) ? filters.tags.filter((t) => t !== tagId) : [...filters.tags, tagId],
    });

  return (
    <div className="space-y-1.5" role="group" aria-label="Etiquetas">
      <div className="flex items-center gap-1.5">
        <span>Etiquetas:</span>
        {tags?.length === 0 && <span className="text-stone-400">todavía no hay; se ponen desde cada chat</span>}
        {!!tags?.length && (
          <button onClick={() => setEditing((e) => !e)} className="ml-auto underline hover:text-stone-800 dark:hover:text-stone-200">
            {editing ? "Listo" : "Editar"}
          </button>
        )}
      </div>
      {editing ? (
        <ul className="space-y-1">
          {tags?.map((t) => (
            <TagEditRow
              key={t.id}
              tag={t}
              onDeleted={() => set({ tags: filters.tags.filter((id) => id !== t.id) })}
            />
          ))}
        </ul>
      ) : (
        !!tags?.length && (
          <div className="flex flex-wrap gap-1">
            {tags.map((t) => (
              <button
                key={t.id}
                aria-pressed={filters.tags.includes(t.id)}
                onClick={() => toggle(t.id)}
                title={`Chats con la etiqueta “${t.name}”. Si elegís varias, los que tienen todas`}
                className={pillClass(filters.tags.includes(t.id))}
              >
                {t.name} <span className="tabular-nums opacity-60">{formatNumber(t.conversations)}</span>
              </button>
            ))}
            <button
              aria-pressed={filters.untagged}
              onClick={() => set({ untagged: !filters.untagged, tags: [] })}
              title="Solo los chats que todavía no tienen ninguna etiqueta"
              className={pillClass(filters.untagged)}
            >
              Sin etiqueta
            </button>
          </div>
        )
      )}
    </div>
  );
}

/** Una etiqueta en modo edición: el nombre se guarda al salir del cuadro o con Enter. */
function TagEditRow({ tag, onDeleted }: { tag: Tag; onDeleted: () => void }) {
  const [name, setName] = useState(tag.name);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setName(tag.name), [tag.name]);

  const save = () => {
    if (name.trim() === tag.name) return setName(tag.name);
    setError(null);
    renameTag(tag.id, name).then(setTags, (err: unknown) => {
      setError(err instanceof Error ? err.message : String(err));
      setName(tag.name);
    });
  };
  const remove = () =>
    deleteTag(tag.id).then(
      (items) => {
        onDeleted();
        setTags(items);
      },
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );

  return (
    <li>
      <div className="flex items-center gap-1.5">
        <input
          value={name}
          maxLength={40}
          aria-label={`Nombre de la etiqueta ${tag.name}`}
          onChange={(e) => setName(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setName(tag.name);
          }}
          className={`${inputClass} min-w-0 flex-1`}
        />
        <span className="w-8 text-right tabular-nums" title="Chats con esta etiqueta">
          {formatNumber(tag.conversations)}
        </span>
        {confirming ? (
          <>
            <button onClick={remove} className="font-medium text-red-600 underline dark:text-red-400">
              Borrar
            </button>
            <button onClick={() => setConfirming(false)} className="underline">
              No
            </button>
          </>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            aria-label={`Borrar la etiqueta ${tag.name}`}
            title="Borrar la etiqueta y sacarla de todos sus chats"
            className="px-1 text-stone-400 hover:text-red-600 dark:hover:text-red-400"
          >
            ×
          </button>
        )}
      </div>
      {error && <p className="mt-0.5 text-red-600 dark:text-red-400">{error}</p>}
    </li>
  );
}

/** Fila de filtros activos, para verlos y quitarlos con el panel cerrado. */
export function ActiveFilters({ filters, onChange }: Props) {
  const tags = useTags();
  // name: qué filtro es; label: el valor que se ve; detail: el valor completo al pasar el mouse;
  // key: para distinguir varias del mismo filtro (las etiquetas).
  const chips: { key?: string; name: string; label: string; detail?: string; clear: Partial<Filters> }[] = [];
  if (filters.source) chips.push({ name: "Fuente", label: SOURCE_LABEL[filters.source], clear: { source: null } });
  if (filters.project) {
    chips.push({
      name: "Proyecto",
      label: projectName(filters.project) ?? filters.project,
      detail: filters.project,
      clear: { project: null },
    });
  }
  if (filters.from || filters.to) {
    chips.push({ name: "Fechas", label: dateRangeLabel(filters.from, filters.to), clear: { from: null, to: null } });
  }
  if (filters.missing !== "show") {
    chips.push({
      name: "Faltantes",
      label: filters.missing === "hide" ? "Sin faltantes" : "Solo faltantes",
      clear: { missing: "show" },
    });
  }
  if (filters.continued !== "hide") {
    chips.push({
      name: "Continuadas",
      label: filters.continued === "show" ? "Con continuadas" : "Solo continuadas",
      clear: { continued: "hide" },
    });
  }
  if (filters.sidechain !== "hide") {
    chips.push({
      name: "Subagentes",
      label: filters.sidechain === "show" ? "Con subagentes" : "Solo subagentes",
      clear: { sidechain: "hide" },
    });
  }
  if (filters.hidden !== "hide") {
    chips.push({
      name: "Ocultos",
      label: filters.hidden === "show" ? "Con ocultos" : "Solo ocultos",
      clear: { hidden: "hide" },
    });
  }
  if (filters.untagged) chips.push({ name: "Etiquetas", label: "Sin etiqueta", clear: { untagged: false } });
  for (const id of filters.tags) {
    // Una etiqueta borrada que sigue en la dirección se ve igual, para poder quitarla.
    const name = tags?.find((t) => t.id === id)?.name ?? "Etiqueta borrada";
    chips.push({ key: `tag-${id}`, name: "Etiqueta", label: name, clear: { tags: filters.tags.filter((t) => t !== id) } });
  }
  if (!chips.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {chips.map((c) => (
        <button
          key={c.key ?? c.name}
          onClick={() => onChange({ ...filters, ...c.clear })}
          title={`${c.name}: ${c.detail ?? c.label}. Clic para quitarlo`}
          aria-label={`Quitar filtro ${c.name}: ${c.label}`}
          className="flex max-w-full items-center gap-1 rounded-full bg-indigo-50 py-0.5 pr-1.5 pl-2 text-indigo-800 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
        >
          <span className="truncate">{c.label}</span>
          <span aria-hidden className="text-indigo-400">
            ×
          </span>
        </button>
      ))}
      {chips.length > 1 && (
        <button onClick={() => onChange(NO_FILTERS)} className="text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200">
          Quitar todos
        </button>
      )}
    </div>
  );
}

/** Las carpetas cambian solo al importar: se piden una vez por carga del visor. */
let cachedFolders: Promise<ProjectFolder[]> | null = null;

function useProjectFolders(): ProjectFolder[] | null {
  const [folders, setFolders] = useState<ProjectFolder[] | null>(null);
  useEffect(() => {
    let alive = true;
    cachedFolders ??= fetchProjects(new AbortController().signal).then((r) => r.items);
    cachedFolders.then(
      (items) => alive && setFolders(items),
      () => {
        // Sin carpetas el filtro queda en "Todos"; se reintenta la próxima vez que se abra.
        cachedFolders = null;
        if (alive) setFolders([]);
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return folders;
}
