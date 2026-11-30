import { useEffect, useState } from "react";
import {
  CONTEXT_PRESETS,
  LINK_MAX_CHARS,
  type LaunchChannel,
  type PackContent,
  type PackDetail,
  type PackItem,
  type PackMode,
  type PackTarget,
  type SummaryMode,
} from "../../../src/core/api.ts";
import { fetchPackText, launchPack } from "../api.ts";
import { formatNumber, shortDate } from "../format.ts";
import { projectedTotal } from "../fit.ts";
import { fitsLink, measure, type MeterLevel } from "../meter.ts";
import { Dialog } from "./Dialog.tsx";
import { FitAdvisor } from "./FitAdvisor.tsx";
import {
  addTag,
  changeCharsPerToken,
  changePack,
  closePanel,
  newPack,
  reloadPack,
  removeChat,
  refreshPack,
  reorder,
  selectPack,
  setItemMode,
  usePacks,
} from "../packs.ts";
import { jobItemState, MODE_HINT, MODE_LABEL, ON_DEMAND_HINT, ON_DEMAND_LABEL, useSummariesVersion, useVisibleJob, type JobItemState } from "../summaries.ts";
import { useTags } from "../tags.ts";
import { PackJobProgress } from "./PackJobProgress.tsx";
import { PackManager } from "./PackManager.tsx";
import { SummarizeDialog } from "./SummarizeDialog.tsx";
import { SourceBadge } from "./SourceBadge.tsx";
import { Toggle } from "./Toggle.tsx";

interface Props {
  selectedChatId: number | null;
  onOpenChat: (id: number) => void;
}

const inputClass =
  "rounded-md border border-stone-300 bg-stone-50 px-2 py-1 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-stone-700 dark:bg-stone-950";
const smallButton =
  "rounded-md px-2 py-1 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800 disabled:opacity-40 dark:hover:bg-stone-800 dark:hover:text-stone-200";

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Abre un link claude://. Las pruebas de interfaz dejan una lista en
 * window.__mnemoLinks para anotarlos sin salir de la página.
 */
function openExternal(url: string) {
  const sink = (window as { __mnemoLinks?: string[] }).__mnemoLinks;
  if (sink) sink.push(url);
  else window.location.assign(url);
}

/** Columna derecha: el paquete que se está armando, el medidor y la entrega (decisión 0040). */
export function PackPanel({ selectedChatId, onOpenChat }: Props) {
  const packs = usePacks();
  const { detail, list, busy, error } = packs;
  const [managing, setManaging] = useState(false);
  const [renaming, setRenaming] = useState(false);
  useEffect(() => setRenaming(false), [packs.activeId]);

  return (
    <div className="flex h-full flex-col text-sm">
      {/* El selector va en su propia fila, a todo el ancho: en la misma fila que los botones quedaba cortado. */}
      <header className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-4 py-3 dark:border-stone-800">
        <h2 className="mr-auto text-base font-semibold">Paquete</h2>
        {list && list.length > 0 && (
          <div className="order-last flex min-w-0 basis-full items-center gap-1">
            {renaming && detail ? (
              <NameInput name={detail.pack.name} onDone={() => setRenaming(false)} />
            ) : (
              <select
                aria-label="Paquete elegido"
                value={packs.activeId ?? ""}
                onChange={(e) => void selectPack(e.target.value ? Number(e.target.value) : null)}
                title={list.find((p) => p.id === packs.activeId)?.name}
                className={`${inputClass} min-w-0 flex-1 py-0.5 text-sm`}
              >
                {packs.activeId === null && <option value="">Elegí un paquete</option>}
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.items})
                  </option>
                ))}
              </select>
            )}
            {detail && !renaming && (
              <button className={smallButton} disabled={busy} onClick={() => setRenaming(true)} aria-label="Renombrar el paquete" title="Renombrar el paquete">
                ✎
              </button>
            )}
          </div>
        )}
        {list && list.length > 0 && (
          <button className={`${smallButton} shrink-0 whitespace-nowrap`} onClick={() => setManaging(true)} title="Ver todos los paquetes y borrar los que no usás">
            Paquetes…
          </button>
        )}
        <button className={`${smallButton} shrink-0 whitespace-nowrap`} disabled={busy} onClick={() => void newPack("Paquete nuevo")} title="Armar otro paquete">
          + Nuevo
        </button>
        <button className={smallButton} aria-label="Cerrar el panel del paquete" onClick={closePanel}>
          ×
        </button>
      </header>
      {error && <p className="px-4 pt-3 text-red-600 dark:text-red-400">No se pudo: {error}.</p>}
      {detail ? (
        <PackEditor key={detail.pack.id} detail={detail} busy={busy} selectedChatId={selectedChatId} onOpenChat={onOpenChat} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {list === null ? (
            <p className="text-stone-500">Cargando…</p>
          ) : (
            <div className="space-y-2 text-stone-600 dark:text-stone-300">
              <p>Un paquete junta los chats que querés que herede un chat nuevo, como memoria.</p>
              <p>
                Abrí un chat y tocá <strong>+ Paquete</strong>, o armá uno vacío con <strong>+ Nuevo</strong>.
              </p>
            </div>
          )}
        </div>
      )}
      {managing && <PackManager onClose={() => setManaging(false)} />}
    </div>
  );
}

/** Renombra el paquete en el lugar del selector: Enter o salir guarda; Esc cancela. */
function NameInput({ name, onDone }: { name: string; onDone: () => void }) {
  const [draft, setDraft] = useState(name);
  const save = () => {
    if (draft.trim() && draft.trim() !== name) void changePack({ name: draft });
    onDone();
  };
  return (
    <input
      aria-label="Nombre del paquete"
      autoFocus
      value={draft}
      maxLength={80}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(name);
          onDone();
        }
      }}
      className={`${inputClass} min-w-0 flex-1 py-0.5 text-sm`}
    />
  );
}

/** Lo que dice el resumen de "Opciones" cuando están plegadas. */
const CONTENT_LABEL: Record<PackContent, string> = { dialog: "Diálogo", tools: "+ Herramientas", all: "Todo" };
const TARGET_LABEL: Record<PackTarget, string> = { claude: "Claude", terminal: "Code (terminal)", code: "Code (nube)" };
const OPTIONS_OPEN_KEY = "mnemo.paquete.opciones";
const readOptionsOpen = () => {
  try {
    return localStorage.getItem(OPTIONS_OPEN_KEY) === "1";
  } catch {
    return false;
  }
};

interface EditorProps {
  detail: PackDetail;
  busy: boolean;
  selectedChatId: number | null;
  onOpenChat: (id: number) => void;
}

function PackEditor({ detail, busy, selectedChatId, onOpenChat }: EditorProps) {
  const { pack, items, total } = detail;
  const [summarize, setSummarize] = useState<{ mode: SummaryMode; ids: number[] } | null>(null);
  const summariesVersion = useSummariesVersion(items.map((i) => i.conversation.id));
  useEffect(() => {
    if (summariesVersion) void refreshPack();
  }, [summariesVersion]);
  // La tanda de resúmenes, si toca chats de este paquete (decisión 0056).
  const visibleJob = useVisibleJob();
  const job = visibleJob && visibleJob.conversationIds.some((id) => items.some((i) => i.conversation.id === id)) ? visibleJob : null;
  const inRunningJob = (id: number) => job?.state === "running" && job.conversationIds.includes(id);
  // Chats en modo resumen o útil que no tienen su resumen, o lo tienen viejo, por modo. Los que la tanda está resumiendo no cuentan.
  const pending = (mode: SummaryMode) =>
    items
      .filter((i) => i.mode === mode && i.includedInId === null && i.summary && i.summary.state !== "ready" && !(i.summary.state === "stale" && i.summary.edited))
      .map((i) => i.conversation.id)
      .filter((id) => !inRunningJob(id));
  const [note, setNote] = useState(pack.note);
  const [preview, setPreview] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => setNote(pack.note), [pack.note]);
  const [optionsOpen, setOptionsOpen] = useState(readOptionsOpen);
  const preset = CONTEXT_PRESETS.find((p) => p.tokens === pack.contextLimit);
  const optionsSummary = [
    CONTENT_LABEL[pack.content],
    TARGET_LABEL[pack.target],
    preset ? preset.label : `${formatNumber(pack.contextLimit)} tokens`,
    `${pack.margin} %`,
  ].join(" · ");

  const ids = items.map((i) => i.conversation.id);
  const move = (index: number, delta: number) => {
    const next = [...ids];
    const [moved] = next.splice(index, 1);
    next.splice(index + delta, 0, moved as number);
    void reorder(next);
  };
  const titleOf = (id: number) => items.find((i) => i.conversation.id === id)?.conversation.title ?? "otra sesión";
  return (
    <>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
      <section aria-label="Chats del paquete">
        {items.length === 0 ? (
          <p className="text-stone-500">
            Todavía no tiene chats. Sumalos con <strong>+ Paquete</strong> en el chat abierto o con el <strong>+</strong> de cada fila de
            la lista.
          </p>
        ) : (
          <ol className="space-y-1">
            {items.map((item, i) => (
              <ItemRow
                key={item.conversation.id}
                item={item}
                index={i}
                last={i === items.length - 1}
                busy={busy}
                selected={item.conversation.id === selectedChatId}
                includedInTitle={item.includedInId === null ? null : titleOf(item.includedInId)}
                jobState={jobItemState(job, item.conversation.id)}
                onOpen={() => onOpenChat(item.conversation.id)}
                onMove={(delta) => move(i, delta)}
                onRemove={() => void removeChat(item.conversation.id)}
                onMode={(mode, onDemand) => void setItemMode(item.conversation.id, mode, onDemand)}
              />
            ))}
          </ol>
        )}
        {job && <PackJobProgress job={job} packIds={ids} onOpenChat={onOpenChat} />}
        {(["summary", "useful"] as const).map((mode) => {
          const ids = pending(mode);
          if (!ids.length) return null;
          return (
            <p key={mode} className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {ids.length === 1 ? "Un chat" : `${ids.length} chats`} en “{MODE_LABEL[mode]}” sin resumen al día: {ids.length === 1 ? "va" : "van"} completo{ids.length === 1 ? "" : "s"} o con el resumen viejo.
              <button className="rounded-md border border-amber-300 px-2 py-0.5 hover:bg-amber-100 dark:border-amber-800 dark:hover:bg-amber-900/40" onClick={() => setSummarize({ mode, ids })}>
                Resumir{ids.length === 1 ? "lo" : "los"}…
              </button>
            </p>
          );
        })}
        {summarize && <SummarizeDialog conversationIds={summarize.ids} mode={summarize.mode} modeFixed onClose={() => setSummarize(null)} />}
        <TagAdder busy={busy} />
      </section>

      <details
        open={optionsOpen}
        onToggle={(e) => {
          const open = e.currentTarget.open;
          setOptionsOpen(open);
          try {
            localStorage.setItem(OPTIONS_OPEN_KEY, open ? "1" : "0");
          } catch {
            // Sin almacenamiento, se pliega de nuevo al recargar.
          }
        }}
        className="group rounded-md border border-stone-200 dark:border-stone-800"
      >
        <summary className="flex cursor-pointer list-none items-baseline gap-1.5 px-2.5 py-1.5 text-xs text-stone-500 select-none [&::-webkit-details-marker]:hidden">
          <span className="text-stone-400 transition-transform group-open:rotate-90">▸</span>
          <span className="font-medium text-stone-700 dark:text-stone-200">Opciones</span>
          <span className="min-w-0 truncate" title={optionsSummary}>
            {optionsSummary}
          </span>
        </summary>
      <section aria-label="Opciones del paquete" className="space-y-2.5 border-t border-stone-200 px-2.5 py-2.5 text-xs text-stone-500 dark:border-stone-800">
        <Toggle<PackContent>
          label="De cada chat"
          value={pack.content}
          onChange={(content) => void changePack({ content })}
          options={[
            { value: "dialog", label: "Diálogo", hint: "Solo lo que se dijeron vos y Claude" },
            { value: "tools", label: "+ Herramientas", hint: "Suma las herramientas y comandos, recortados" },
            { value: "all", label: "Todo", hint: "Suma razonamientos y las herramientas enteras: ocupa mucho más" },
          ]}
        />
        <Toggle<PackTarget>
          label="Abrir en"
          value={pack.target}
          onChange={(target) => void changePack({ target })}
          options={[
            { value: "claude", label: "Claude", hint: "Un chat nuevo en Claude Desktop" },
            { value: "terminal", label: "Code (terminal)", hint: "Claude Code en una terminal de esta PC: usa tu plan, sin créditos" },
            { value: "code", label: "Code (nube)", hint: "Una sesión de Claude Code en la nube, desde Desktop: gasta créditos" },
          ]}
        />
        {pack.target === "terminal" && <WorkDirPicker workDir={pack.workDir} workDirs={detail.workDirs} />}
        <ModelPicker contextLimit={pack.contextLimit} margin={pack.margin} />
        <CharsPerTokenInput value={detail.charsPerToken} />
      </section>
      </details>

      <label className="block text-xs text-stone-500">
        Qué querés hacer en el chat nuevo (va al final; opcional)
        <textarea
          value={note}
          maxLength={4000}
          rows={2}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== pack.note && void changePack({ note })}
          placeholder="Por ejemplo: seguimos con la etapa 3; revisá lo que quedó pendiente."
          className={`${inputClass} mt-1 block w-full resize-y text-sm text-stone-900 dark:text-stone-100`}
        />
      </label>

      <footer className="flex items-center justify-between text-xs text-stone-500">
        <span>
          {detail.launches[0]
            ? `Usado ${detail.launches.length === 5 ? "5 o más veces" : detail.launches.length === 1 ? "una vez" : `${detail.launches.length} veces`}; el último, ${shortDate(detail.launches[0].createdAt)}`
            : "Todavía no lo usaste"}
        </span>
        <button
          className={`${smallButton} hover:text-red-700 dark:hover:text-red-400`}
          disabled={busy}
          onClick={() => setDeleting(true)}
        >
          Borrar paquete
        </button>
      </footer>
    </div>

    {/* Al pie, siempre a la vista: si entra y cómo mandarlo (decisión 0066). */}
    <div className="shrink-0 space-y-3 border-t border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-stone-900">
      <MeterBar
        tokens={total.tokens}
        projected={projectedTotal(detail)}
        chars={total.chars}
        contextLimit={pack.contextLimit}
        margin={pack.margin}
        inTerminal={pack.target === "terminal"}
      />
      <div className="max-h-[40vh] overflow-y-auto empty:hidden">
        <FitAdvisor detail={detail} busy={busy} />
      </div>
      <Launcher detail={detail} busy={busy} onPreview={() => setPreview(true)} />
    </div>

      {preview && <Preview packId={pack.id} onClose={() => setPreview(false)} />}
      {deleting && <PackManager confirmOnly={[pack.id]} onClose={() => setDeleting(false)} />}
    </>
  );
}

interface ItemProps {
  item: PackItem;
  index: number;
  last: boolean;
  busy: boolean;
  selected: boolean;
  includedInTitle: string | null;
  /** Si la tanda de resúmenes lo está resumiendo o lo tiene en cola (decisión 0056). */
  jobState: JobItemState;
  onOpen: () => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
  onMode: (mode: PackMode, onDemand?: boolean) => void;
}

const ITEM_MODES: { value: PackMode; label: string; hint: string }[] = [
  { value: "full", label: "Completo", hint: "El chat tal cual, con lo elegido en “De cada chat”" },
  { value: "summary", label: MODE_LABEL.summary, hint: MODE_HINT.summary },
  { value: "useful", label: MODE_LABEL.useful, hint: MODE_HINT.useful },
];

const SUMMARY_STATE: Record<"stale" | "missing", string> = {
  missing: "sin resumen: va completo",
  stale: "el resumen quedó viejo",
};

function ItemRow({ item, index, last, busy, selected, includedInTitle, jobState, onOpen, onMove, onRemove, onMode }: ItemProps) {
  const c = item.conversation;
  const title = c.title ?? "Sin título";
  // La casilla "+ entero" cambia al instante y vuelve a lo del servidor cuando
  // termina el pedido (si falló, queda como estaba).
  const [wantedOnDemand, setWantedOnDemand] = useState<boolean | null>(null);
  useEffect(() => {
    if (!busy) setWantedOnDemand(null);
  }, [busy, item.onDemand]);
  return (
    <li className={`group rounded-md px-2 py-1.5 ${selected ? "bg-indigo-50 dark:bg-indigo-950/50" : "hover:bg-stone-50 dark:hover:bg-stone-800/40"}`}>
      <div className="flex items-baseline gap-2">
        <span className="w-4 shrink-0 text-right text-xs text-stone-400 tabular-nums">{index + 1}</span>
        <button onClick={onOpen} className="min-w-0 flex-1 truncate text-left font-medium hover:underline" title={title}>
          {title}
        </button>
        <span className="shrink-0 text-xs text-stone-500 tabular-nums" title="Tokens estimados de este chat en el paquete">
          {includedInTitle === null ? `~${formatNumber(item.tokens)}` : "—"}
        </span>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 pl-6 text-xs text-stone-500">
        <SourceBadge source={c.source} />
        <select
          aria-label={`Cómo va “${title}”`}
          value={item.mode}
          disabled={busy}
          onChange={(e) => onMode(e.target.value as PackMode)}
          title={ITEM_MODES.find((m) => m.value === item.mode)?.hint}
          className="rounded border-0 bg-transparent py-0 pr-5 pl-0.5 text-xs text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
        >
          {ITEM_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        {item.mode !== "full" && (
          <label
            className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-0.5 text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
            title={ON_DEMAND_HINT + (item.onDemandTokens === null ? "" : ` El chat entero ocupa ~${formatNumber(item.onDemandTokens)} tokens y no cuenta en el medidor.`)}
          >
            <input
              type="checkbox"
              checked={wantedOnDemand ?? item.onDemand}
              disabled={busy}
              onChange={(e) => {
                setWantedOnDemand(e.target.checked);
                onMode(item.mode, e.target.checked);
              }}
              aria-label={`Además del resumen, el chat entero a mano para “${title}”`}
              className="h-3 w-3 accent-indigo-600"
            />
            {ON_DEMAND_LABEL}
            {item.onDemandTokens !== null && <span className="text-stone-400 tabular-nums">~{formatNumber(item.onDemandTokens)}</span>}
          </label>
        )}
        {jobState?.kind === "current" ? (
          <span className="flex min-w-0 items-center gap-1 text-sky-700 dark:text-sky-400" title="La tanda de resúmenes está con este chat">
            <span aria-hidden className="size-1.5 shrink-0 animate-pulse rounded-full bg-sky-500" />
            <span className="truncate">resumiendo{jobState.step ? ` · ${jobState.step}` : "…"}</span>
          </span>
        ) : jobState?.kind === "queued" ? (
          <span className="truncate text-sky-700 dark:text-sky-400" title="La tanda de resúmenes lo va a resumir">
            en cola
          </span>
        ) : (
          item.summary &&
          item.summary.state !== "ready" &&
          includedInTitle === null && <span className="truncate text-amber-700 dark:text-amber-400">{SUMMARY_STATE[item.summary.state]}</span>
        )}
        {c.hidden && <span className="text-stone-400">oculto</span>}
        {includedInTitle !== null && (
          <span className="min-w-0 truncate text-indigo-600 dark:text-indigo-400" title={`“${includedInTitle}” sigue esta sesión y ya la copia entera`}>
            va dentro de “{includedInTitle}”
          </span>
        )}
        <span className="ml-auto flex shrink-0 opacity-60 group-hover:opacity-100">
          <button className={smallButton} disabled={busy || index === 0} onClick={() => onMove(-1)} aria-label={`Subir “${title}”`}>
            ↑
          </button>
          <button className={smallButton} disabled={busy || last} onClick={() => onMove(1)} aria-label={`Bajar “${title}”`}>
            ↓
          </button>
          <button className={smallButton} disabled={busy} onClick={onRemove} aria-label={`Sacar “${title}” del paquete`}>
            ×
          </button>
        </span>
      </div>
    </li>
  );
}

/** Suma de una vez los chats de una etiqueta. */
function TagAdder({ busy }: { busy: boolean }) {
  const tags = useTags();
  if (!tags?.length) return null;
  return (
    <select
      aria-label="Sumar los chats de una etiqueta"
      value=""
      disabled={busy}
      onChange={(e) => e.target.value && void addTag(Number(e.target.value))}
      className={`${inputClass} mt-2 w-full py-0.5 text-xs text-stone-600 dark:text-stone-300`}
    >
      <option value="">Sumar los chats de una etiqueta…</option>
      {tags.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name} ({t.conversations})
        </option>
      ))}
    </select>
  );
}

/**
 * Carpeta donde arranca Claude Code en la terminal (decisión 0041): la
 * recomendada, otra de la lista o una escrita a mano.
 */
function WorkDirPicker({ workDir, workDirs }: { workDir: string | null; workDirs: string[] }) {
  const recommended = workDirs[0] ?? "";
  const listed = workDir === null || workDirs.includes(workDir);
  const [custom, setCustom] = useState(!listed);
  const [draft, setDraft] = useState(workDir ?? "");
  useEffect(() => {
    setDraft(workDir ?? "");
    if (workDir !== null && !workDirs.includes(workDir)) setCustom(true);
  }, [workDir, workDirs]);

  const choose = (dir: string) => void changePack({ workDir: dir === recommended ? null : dir });

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label className="flex min-w-0 items-center gap-1.5">
        Carpeta:
        <select
          value={custom ? "custom" : (workDir ?? recommended)}
          onChange={(e) => {
            if (e.target.value === "custom") setCustom(true);
            else {
              setCustom(false);
              choose(e.target.value);
            }
          }}
          title="Dónde arranca la sesión: Claude Code ve los archivos de esa carpeta"
          className={`${inputClass} min-w-0 max-w-72 truncate py-0.5`}
        >
          {workDirs.map((dir) => (
            <option key={dir} value={dir}>
              {dir === recommended ? `${dir} (recomendada)` : dir}
            </option>
          ))}
          <option value="custom">Otra carpeta…</option>
        </select>
      </label>
      {custom && (
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft.trim() !== (workDir ?? "") && choose(draft.trim() || recommended)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          placeholder="C:\ruta\de\la\carpeta"
          aria-label="Carpeta de la sesión"
          className={`${inputClass} w-full py-0.5`}
        />
      )}
    </div>
  );
}

/** Modelo del medidor: los límites conocidos o uno a mano, y el margen. */
function ModelPicker({ contextLimit, margin }: { contextLimit: number; margin: number }) {
  const preset = CONTEXT_PRESETS.find((p) => p.tokens === contextLimit);
  const [custom, setCustom] = useState(!preset);
  const [limitDraft, setLimitDraft] = useState(String(contextLimit));
  const [marginDraft, setMarginDraft] = useState(String(margin));
  useEffect(() => setLimitDraft(String(contextLimit)), [contextLimit]);
  useEffect(() => setMarginDraft(String(margin)), [margin]);

  const saveNumber = (draft: string, current: number, key: "contextLimit" | "margin", reset: (v: string) => void) => {
    const value = Number(draft.replace(/\D/g, ""));
    if (draft.trim() && Number.isInteger(value) && value !== current) void changePack({ [key]: value });
    else reset(String(current));
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label className="flex items-center gap-1.5">
        Modelo:
        <select
          value={custom ? "custom" : contextLimit}
          onChange={(e) => {
            if (e.target.value === "custom") setCustom(true);
            else {
              setCustom(false);
              void changePack({ contextLimit: Number(e.target.value) });
            }
          }}
          className={`${inputClass} py-0.5`}
        >
          {CONTEXT_PRESETS.map((p) => (
            <option key={p.tokens} value={p.tokens}>
              {p.label} ({formatNumber(p.tokens / 1000)} mil)
            </option>
          ))}
          <option value="custom">Otro límite…</option>
        </select>
      </label>
      {custom && (
        <label className="flex items-center gap-1.5">
          Límite:
          <input
            inputMode="numeric"
            value={limitDraft}
            onChange={(e) => setLimitDraft(e.target.value)}
            onBlur={() => saveNumber(limitDraft, contextLimit, "contextLimit", setLimitDraft)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            aria-label="Límite de contexto en tokens"
            className={`${inputClass} w-24 py-0.5 tabular-nums`}
          />
          tokens
        </label>
      )}
      <label className="flex items-center gap-1.5" title="Lo que se reserva para las respuestas y lo que suma Claude por su cuenta">
        Margen:
        <input
          inputMode="numeric"
          value={marginDraft}
          onChange={(e) => setMarginDraft(e.target.value)}
          onBlur={() => saveNumber(marginDraft, margin, "margin", setMarginDraft)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          aria-label="Margen en porcentaje"
          className={`${inputClass} w-12 py-0.5 tabular-nums`}
        />
        %
      </label>
    </div>
  );
}

/**
 * Caracteres por token (decisión 0043). Es un ajuste general: cambia el
 * medidor de todos los paquetes y los tokens de la lista. Acepta coma o punto.
 */
function CharsPerTokenInput({ value }: { value: number }) {
  const shown = (n: number) => String(n).replace(".", ",");
  const [draft, setDraft] = useState(shown(value));
  useEffect(() => setDraft(shown(value)), [value]);

  const save = () => {
    const next = Number(draft.trim().replace(",", "."));
    if (draft.trim() && Number.isFinite(next) && next !== value) void changeCharsPerToken(next);
    else setDraft(shown(value));
  };

  return (
    <label
      className="flex items-center gap-1.5"
      title="Para todos los paquetes y la lista. Se mide con /context en Claude Code: los caracteres del paquete divididos por los tokens que ocupó. En español anda cerca de 2,3; en inglés, cerca de 4"
    >
      Caracteres por token:
      <input
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        aria-label="Caracteres por token"
        className={`${inputClass} w-14 py-0.5 tabular-nums`}
      />
      <span className="text-stone-400">(general)</span>
    </label>
  );
}

const LEVEL_STYLE: Record<MeterLevel, { bar: string; text: string; label: string }> = {
  ok: { bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400", label: "Entra holgado" },
  tight: { bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-400", label: "Entra justo" },
  over: { bar: "bg-red-500", text: "text-red-700 dark:text-red-400", label: "No entra" },
};

function MeterBar({
  tokens,
  projected,
  chars,
  contextLimit,
  margin,
  inTerminal,
}: {
  tokens: number;
  /** Lo que va a ocupar cuando estén los resúmenes que faltan (decisión 0051). */
  projected: number;
  chars: number;
  contextLimit: number;
  margin: number;
  /** En la terminal siempre va como archivo: el link no cuenta. */
  inTerminal: boolean;
}) {
  const meter = measure(tokens, contextLimit, margin);
  const style = LEVEL_STYLE[meter.level];
  const percent = Math.round(meter.share * 100);
  return (
    <section aria-label="Medidor de contexto" className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className={`font-medium ${style.text}`}>{style.label}</span>
        <span className="text-stone-500 tabular-nums">
          ~{formatNumber(tokens)} de {formatNumber(meter.usable)} tokens ({percent} %)
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"
        role="meter"
        aria-label="Contexto ocupado"
        aria-valuemin={0}
        aria-valuemax={meter.usable}
        aria-valuenow={Math.min(tokens, meter.usable)}
      >
        <div className={`h-full ${style.bar}`} style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      {projected < tokens && (
        <p className="text-xs text-stone-600 tabular-nums dark:text-stone-300">
          Con los resúmenes que faltan: ~{formatNumber(projected)} tokens ({Math.round((projected / meter.usable) * 100)} %)
          {meter.level === "over" && (projected <= meter.usable ? ", y entra." : ", y todavía no entra.")}
        </p>
      )}
      <p className="text-xs text-stone-500">
        {meter.level === "over"
          ? projected <= meter.usable
            ? "Resumí los chats que faltan para que entre."
            : "Abajo, sugerencias para que entre."
          : `Ya descuenta el ${margin} % de margen. `}
        {meter.level !== "over" &&
          !inTerminal &&
          (fitsLink(chars)
            ? `Entra en el link (${formatNumber(chars)} de ${formatNumber(LINK_MAX_CHARS)} caracteres).`
            : `No entra en el link (${formatNumber(chars)} caracteres): va como archivo.`)}
      </p>
    </section>
  );
}

const DONE_MESSAGE: Record<LaunchChannel, string> = {
  link: "Se abrió un chat nuevo con el paquete precargado: revisalo y mandalo.",
  file: "",
  copy: "Copiado: pegalo en un chat nuevo.",
};

function Launcher({ detail, busy, onPreview }: { detail: PackDetail; busy: boolean; onPreview: () => void }) {
  const { pack, items, total } = detail;
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const empty = items.length === 0;
  const linkFits = fitsLink(total.chars);

  const launch = async (channel: LaunchChannel) => {
    setWorking(true);
    setError(null);
    setDone(null);
    try {
      const result = await launchPack(pack.id, channel);
      if (result.markdown !== null) await navigator.clipboard.writeText(result.markdown);
      if (result.url) openExternal(result.url);
      setDone(
        channel === "file"
          ? pack.target === "terminal"
            ? `Guardado en ${result.launch.filePath}. Se abrió una terminal con Claude Code y un mensaje que le pide leerlo.`
            : `Guardado en ${result.launch.filePath} y copiado. Se abrió un chat nuevo: pegalo con Ctrl+V (o arrastralo desde el Explorador) y mandá el mensaje.`
          : DONE_MESSAGE[channel],
      );
      void reloadPack();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setWorking(false);
    }
  };

  const disabled = busy || working || empty;
  const primary =
    "rounded-md bg-indigo-600 px-3 py-1.5 font-medium text-white transition-colors hover:bg-indigo-700 disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400";
  const secondary =
    "rounded-md border border-stone-300 px-3 py-1.5 text-stone-700 transition-colors hover:bg-stone-100 disabled:opacity-40 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800";

  return (
    <section aria-label="Abrir un chat nuevo" className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {pack.target === "terminal" ? (
          <button className={primary} disabled={disabled} onClick={() => void launch("file")} title="Guarda el .md y abre Claude Code en una terminal, en la carpeta elegida, pidiéndole que lo lea">
            Abrir en la terminal
          </button>
        ) : linkFits ? (
          <>
            <button className={primary} disabled={disabled} onClick={() => void launch("link")} title="Abre un chat nuevo con el paquete escrito, para revisarlo y mandarlo">
              Abrir con el texto
            </button>
            <button className={secondary} disabled={disabled} onClick={() => void launch("file")} title="Guarda el .md, lo copia para pegarlo con Ctrl+V, lo marca en el Explorador y abre un chat nuevo">
              Guardar .md y abrir
            </button>
          </>
        ) : (
          <button className={primary} disabled={disabled} onClick={() => void launch("file")} title="Guarda el .md, lo copia para pegarlo con Ctrl+V, lo marca en el Explorador y abre un chat nuevo">
            Guardar .md y abrir
          </button>
        )}
        <button className={secondary} disabled={disabled} onClick={() => void launch("copy")} title="Copia el texto entero del paquete">
          Copiar
        </button>
        <button className={secondary} disabled={empty} onClick={onPreview}>
          Ver texto
        </button>
      </div>
      {done && (
        <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
          {done}
        </p>
      )}
      {error && <p className="text-xs text-red-600 dark:text-red-400">No se pudo: {error}.</p>}
    </section>
  );
}

/** Hasta dónde se muestra el texto: con "Todo", un paquete puede pasar los 20 millones de caracteres. */
const PREVIEW_CHARS = 200_000;

/** El texto del paquete, tal cual va al chat nuevo. */
function Preview({ packId, onClose }: { packId: number; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchPackText(packId, controller.signal)
      .then((t) => setText(t.markdown))
      .catch((err: unknown) => controller.signal.aborted || setError(errorMessage(err)));
    return () => controller.abort();
  }, [packId]);
  return (
    <Dialog label="Texto del paquete" width="max-w-4xl" onClose={onClose} bare>
        {text !== null && text.length > PREVIEW_CHARS && (
          <p className="border-b border-stone-200 px-4 py-2 text-xs text-stone-500 dark:border-stone-800">
            Se ven los primeros {formatNumber(PREVIEW_CHARS)} caracteres de {formatNumber(text.length)}. El link, el archivo y la copia
            llevan todo.
          </p>
        )}
        <pre className="px-5 py-4 font-mono text-xs whitespace-pre-wrap">
          {error ? `No se pudo cargar: ${error}.` : text === null ? "Cargando…" : text.slice(0, PREVIEW_CHARS)}
        </pre>
    </Dialog>
  );
}
