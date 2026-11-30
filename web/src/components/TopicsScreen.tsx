// Pantalla Temas (decisión 0058): los temas que sugiere el motor de la 0057,
// para revisarlos, nombrarlos, unirlos, aceptarlos como etiqueta y armar un
// paquete con ellos. Reemplaza el área del chat; la lista y el paquete quedan.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AcceptedTopic, TopicActionResult, TopicChat, TopicGraph, TopicJob, TopicSuggestion, TopicsView, TopicUndo } from "../../../src/core/api.ts";
import * as api from "../api.ts";
import { formatNumber } from "../format.ts";
import { useLive } from "../live.ts";
import { addChats, addTag, newPack, openPanel, usePacks } from "../packs.ts";
import { refreshTags } from "../tags.ts";
import { EmbedModelMenu } from "./EmbedModelMenu.tsx";
import { Menu, menuItemClass } from "./Menu.tsx";
import { TopicGraphView } from "./TopicGraphView.tsx";

/** El deslizador va de 5 ("más generales") a 60 ("más finos"). */
const SLIDER_MIN = 5;
/** Chats que se ven al desplegar un tema; el resto con "… N más". */
const VISIBLE_CHATS = 8;
/** Cuánto queda el aviso con "Deshacer". */
const TOAST_MS = 8000;
/** Espera mientras se arrastra el deslizador antes de pedir el corte. */
const PREVIEW_MS = 80;

interface Props {
  onOpenChat: (id: number) => void;
  /** Muestra en la lista los chats con esa etiqueta. */
  onShowTag: (tagId: number) => void;
}

interface Toast {
  id: number;
  message: string;
  undo: TopicUndo | null;
  error: boolean;
}

type Act = (run: () => Promise<TopicActionResult>) => Promise<void>;

// Lo que se recuerda al ir a un chat y volver: la última vista, lo desplegado,
// el filtro, el scroll y el aviso de la tanda que se cerró.
let cachedView: TopicsView | null = null;
let expandedKeys = new Set<string>();
let doubtfulOnly = false;
let savedScroll = 0;
let dismissedJobId = 0;
let cachedGraph: TopicGraph | null = null;

/** Pestaña de la pantalla (decisión 0063): la lista de tarjetas o el grafo. Se recuerda en este navegador. */
type Tab = "list" | "graph";
const TAB_KEY = "mnemo.temas.pestana";
function readTab(): Tab {
  try {
    return localStorage.getItem(TAB_KEY) === "graph" ? "graph" : "list";
  } catch {
    return "list";
  }
}
let savedTab: Tab = readTab();

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
const quote = (s: string) => `“${s}”`;
const titleOf = (title: string | null | undefined) => title?.trim() || "Sin título";

const buttonClass =
  "rounded-md border border-stone-300 px-2 py-0.5 text-xs whitespace-nowrap text-stone-600 transition-colors hover:bg-stone-100 disabled:opacity-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800";
const primaryClass =
  "rounded-md bg-indigo-600 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-indigo-700 disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400";
/** "Aceptar" en cada tarjeta: con borde, para que quince temas no sean quince botones llenos (decisión 0066). */
const acceptClass =
  "rounded-md border border-indigo-300 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-indigo-700 transition-colors hover:border-indigo-600 hover:bg-indigo-600 hover:text-white disabled:opacity-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:border-indigo-500 dark:hover:bg-indigo-500 dark:hover:text-white";
const iconClass =
  "rounded-md px-1.5 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-800 disabled:opacity-40 dark:hover:bg-stone-800 dark:hover:text-stone-200";
const inputClass =
  "rounded-md border border-stone-300 bg-stone-50 px-2 py-0.5 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-stone-700 dark:bg-stone-950";

export function TopicsScreen({ onOpenChat, onShowTag }: Props) {
  const [view, setView] = useState<TopicsView | null>(cachedView);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [expanded, setExpanded] = useState(expandedKeys);
  const [onlyDoubtful, setOnlyDoubtful] = useState(doubtfulOnly);
  /** La cantidad mientras se arrastra el deslizador; null si no se está moviendo. */
  const [draft, setDraft] = useState<number | null>(null);
  const draftRef = useRef<number | null>(null);
  draftRef.current = draft;
  const preview = useRef<AbortController | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const toastId = useRef(0);
  const live = useLive();
  const job = live.topics ?? view?.job ?? null;
  const [tab, setTab] = useState<Tab>(savedTab);
  const [graph, setGraph] = useState<TopicGraph | null>(cachedGraph);
  const [graphError, setGraphError] = useState<string | null>(null);
  const changeTab = (next: Tab) => {
    setTab((savedTab = next));
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Sin almacenamiento (ventana privada): la pestaña se recuerda solo mientras la página esté abierta.
    }
  };

  useEffect(() => {
    cachedView = view;
  }, [view]);
  useEffect(() => {
    expandedKeys = expanded;
  }, [expanded]);
  useEffect(() => {
    doubtfulOnly = onlyDoubtful;
  }, [onlyDoubtful]);

  // Al volver de un chat, la pantalla queda donde estaba.
  const restored = useRef(false);
  useLayoutEffect(() => {
    const main = root.current?.closest("main");
    if (!main) return;
    if (view && !restored.current) {
      restored.current = true;
      main.scrollTop = savedScroll;
    }
    const onScroll = () => (savedScroll = main.scrollTop);
    main.addEventListener("scroll", onScroll);
    return () => main.removeEventListener("scroll", onScroll);
  }, [view !== null]);

  // Durante una tanda llegan varios avisos seguidos: solo vale la respuesta del último pedido.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++loadSeq.current;
    try {
      const fresh = await api.fetchTopics(null);
      // Si mientras tanto se empezó a arrastrar el deslizador, manda el corte provisorio.
      if (mine === loadSeq.current && draftRef.current === null) setView(fresh);
      setLoadError(null);
    } catch (err) {
      if (mine === loadSeq.current) setLoadError(errorMessage(err));
    }
  }, []);

  useEffect(() => void load(), [load]);
  // La tanda cambia nombres y grupos; los chats importados entran como pendientes.
  useEffect(() => {
    if (job) void load();
  }, [job?.id, job?.state, job?.phase, job?.named, job?.embedded, live.version]);

  // El grafo se pide con cada vista nueva (acción, tanda, chats importados) y con el deslizador: los vecinos están en caché en el servidor.
  const graphCount = draft ?? view?.count ?? null;
  useEffect(() => {
    if (tab !== "graph" || !view || graphCount === null) return;
    const controller = new AbortController();
    const wait = setTimeout(() => {
      api.fetchTopicGraph(controller.signal, draft ?? undefined).then(
        (g) => {
          if (controller.signal.aborted) return;
          setGraph((cachedGraph = g));
          setGraphError(null);
        },
        (err: unknown) => !controller.signal.aborted && setGraphError(errorMessage(err)),
      );
    }, PREVIEW_MS);
    return () => {
      clearTimeout(wait);
      controller.abort();
    };
  }, [tab, view, graphCount]);

  const showToast = useCallback((message: string, undo: TopicUndo | null, error = false) => {
    setToast({ id: ++toastId.current, message, undo, error });
  }, []);

  const act: Act = useCallback(
    async (run) => {
      setBusy(true);
      try {
        const result = await run();
        loadSeq.current++;
        setView(result.view);
        showToast(result.message, result.undo);
        // Aceptar o deshacer cambia las etiquetas que muestran los filtros.
        void refreshTags();
      } catch (err) {
        showToast(errorMessage(err), null, true);
        void load();
      } finally {
        setBusy(false);
      }
    },
    [showToast, load],
  );

  const undo = (u: TopicUndo) => void act(() => api.undoTopicAction(u));
  const closeToast = useCallback(() => setToast(null), []);
  const [dismissedJob, setDismissedJob] = useState(dismissedJobId);

  // ── Deslizador ──
  const savedCount = useRef<number | null>(null);
  if (view && draft === null) savedCount.current = view.count;
  const moveSlider = (n: number) => {
    setDraft(n);
    preview.current?.abort();
    const controller = new AbortController();
    preview.current = controller;
    setTimeout(() => {
      if (controller.signal.aborted) return;
      api.fetchTopics(controller.signal, n).then(
        (v) => !controller.signal.aborted && setView(v),
        () => undefined,
      );
    }, PREVIEW_MS);
  };
  const commitSlider = async () => {
    const n = draftRef.current;
    if (n === null) return;
    preview.current?.abort();
    if (n === savedCount.current) {
      setDraft(null);
      return;
    }
    try {
      const saved = await api.saveTopicCount(n);
      loadSeq.current++;
      setView(saved);
    } catch (err) {
      showToast(errorMessage(err), null, true);
    } finally {
      setDraft(null);
    }
  };

  const startJob = async (kind: TopicJob["kind"]) => {
    try {
      await api.startTopicJob(kind);
    } catch (err) {
      showToast(errorMessage(err), null, true);
    }
  };

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  if (!view) {
    return (
      <div ref={root} className="mx-auto max-w-4xl px-8 pt-8 text-sm text-stone-500">
        {loadError ? <p className="text-red-700 dark:text-red-400">No se pudieron traer los temas: {loadError}</p> : "Cargando los temas…"}
      </div>
    );
  }

  const running = job?.state === "running";
  const sliderMax = Math.max(SLIDER_MIN, view.maxCount);
  const sliderValue = Math.min(sliderMax, Math.max(SLIDER_MIN, draft ?? view.count));
  const provisional = view.suggestions.filter((s) => s.nameSource === "keywords").length;
  const doubtful = view.suggestions.filter((s) => s.members.some((m) => m.secondary));
  const doubtfulChats = doubtful.reduce((n, s) => n + s.members.filter((m) => m.secondary).length, 0);
  const shown = onlyDoubtful ? doubtful : view.suggestions;
  const allExpanded = shown.length > 0 && shown.every((s) => expanded.has(s.key));

  const nothingYet = view.grouped === 0 && view.accepted.length === 0;
  const tabs = (
    <div role="tablist" aria-label="Vista de los temas" className="flex rounded-md border border-stone-300 p-0.5 text-xs dark:border-stone-700">
      {(
        [
          ["list", "Lista", "Las tarjetas de los temas, para revisarlos y aceptarlos"],
          ["graph", "Grafo", "Cada chat unido a sus más parecidos, al estilo del grafo de Obsidian"],
        ] as const
      ).map(([id, label, hint]) => (
        <button
          key={id}
          role="tab"
          aria-selected={tab === id}
          title={hint}
          onClick={() => changeTab(id)}
          className={`rounded px-2.5 py-0.5 transition-colors ${tab === id ? "bg-indigo-600 text-white dark:bg-indigo-500" : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const header = (
    <header className={`space-y-3 ${tab === "graph" ? "pb-4" : "mb-6 border-b border-stone-200 pb-5 dark:border-stone-800"}`}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Temas</h2>
        {tabs}
        <span className="ml-auto flex flex-wrap gap-1.5">
          {provisional > 0 && !running && view.grouped > 0 && (
            <button onClick={() => void startJob("names")} title="Gemma les pone nombre a los temas que tienen solo las palabras clave" className={buttonClass}>
              Nombrar {plural(provisional, "provisorio", "provisorios")}
            </button>
          )}
          <EmbedModelMenu
            current={view.embedModel}
            running={running}
            target={running ? (job?.model ?? null) : null}
            onStart={async (model) => void (await api.startTopicJob("group", model))}
          />
          <button
            onClick={() => void startJob("group")}
            disabled={running}
            title={`Calcula con ${view.embedModel} en Ollama los vectores que faltan, vuelve a agrupar y nombra los temas nuevos. Lo aceptado no cambia.`}
            className={primaryClass}
          >
            Agrupar
          </button>
        </span>
      </div>
      <p className="text-stone-500">
        {view.grouped > 0
          ? `${plural(view.grouped, "chat", "chats")} en ${plural(view.suggestions.length, "tema sugerido", "temas sugeridos")}`
          : "Todavía no hay chats agrupados"}
        {view.accepted.length > 0 && ` · ${plural(view.accepted.length, "aceptado", "aceptados")}`}
        {view.pending > 0 && (
          <span title="Chats nuevos o que cambiaron (por ejemplo, con un resumen nuevo): entran al tocar «Agrupar»">
            {" "}
            · {plural(view.pending, "pendiente", "pendientes")} de agrupar
          </span>
        )}
      </p>
      {view.grouped > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label htmlFor="cantidad-temas" className="text-xs text-stone-500">
            Más generales
          </label>
          <input
            id="cantidad-temas"
            type="range"
            min={SLIDER_MIN}
            max={sliderMax}
            value={sliderValue}
            disabled={view.maxCount <= SLIDER_MIN}
            aria-label="Cantidad de temas"
            aria-valuetext={plural(sliderValue, "tema", "temas")}
            onChange={(e) => moveSlider(Number(e.target.value))}
            onPointerUp={() => void commitSlider()}
            onKeyUp={() => void commitSlider()}
            onBlur={() => void commitSlider()}
            className="w-64 max-w-full accent-indigo-600"
          />
          <span className="text-xs text-stone-500">Más finos</span>
          <span className="w-16 text-xs font-medium text-stone-700 tabular-nums dark:text-stone-300">{plural(sliderValue, "tema", "temas")}</span>
        </div>
      )}
      {job && job.id > dismissedJob && <JobBox job={job} onDismiss={() => setDismissedJob((dismissedJobId = job.id))} />}
    </header>
  );

  const emptyBox = (
    <div className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-stone-500 dark:border-stone-700">
      <p>Los chats todavía no se agruparon.</p>
      <p className="mt-1">
        «Agrupar» calcula un vector por chat con <code className="text-xs">{view.embedModel}</code> en Ollama, en esta PC, y los junta por tema. La primera vez
        tarda unos minutos.
      </p>
    </div>
  );

  if (tab === "graph") {
    return (
      <div ref={root} className="flex h-full flex-col text-sm">
        <div className="mx-auto w-full max-w-4xl px-8 pt-8">{header}</div>
        {nothingYet ? (
          <div className="mx-auto w-full max-w-4xl px-8">{emptyBox}</div>
        ) : (
          <div className="min-h-0 flex-1 border-t border-stone-200 dark:border-stone-800">
            <TopicGraphView graph={graph} error={graphError} onOpenChat={onOpenChat} />
          </div>
        )}
        {toast && <ToastBox key={toast.id} toast={toast} busy={busy} onUndo={undo} onClose={closeToast} />}
      </div>
    );
  }

  return (
    <div ref={root} className="mx-auto max-w-4xl px-8 pt-8 pb-24 text-sm">
      {header}

      {nothingYet ? (
        emptyBox
      ) : (
        <>
          <section aria-label="Temas sugeridos" className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Sugeridos</h3>
              <label
                className="flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-400"
                title="Los chats que están casi igual de cerca de otro tema"
              >
                <input type="checkbox" checked={onlyDoubtful} onChange={(e) => setOnlyDoubtful(e.target.checked)} className="accent-indigo-600" />
                Solo dudosos ({plural(doubtfulChats, "chat", "chats")})
              </label>
              {shown.length > 0 && (
                <button
                  onClick={() => setExpanded(allExpanded ? new Set() : new Set(shown.map((s) => s.key)))}
                  className="ml-auto text-xs text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200"
                >
                  {allExpanded ? "Plegar todo" : "Desplegar todo"}
                </button>
              )}
            </div>
            {shown.length === 0 && (
              <p className="text-stone-500">{onlyDoubtful ? "Ningún chat está entre dos temas." : "No quedan temas sugeridos: todo está aceptado."}</p>
            )}
            {shown.map((topic) => (
              <TopicCard
                key={topic.key}
                topic={topic}
                others={view.suggestions}
                open={expanded.has(topic.key) || onlyDoubtful}
                onlyDoubtful={onlyDoubtful}
                busy={busy}
                act={act}
                onToggle={() => toggle(topic.key)}
                onOpenChat={onOpenChat}
                onPack={showToast}
              />
            ))}
          </section>

          {view.accepted.length > 0 && (
            <section aria-label="Temas aceptados" className="mt-8 space-y-3">
              <h3 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Aceptados ({formatNumber(view.accepted.length)})</h3>
              {view.accepted.map((topic) => (
                <AcceptedCard key={topic.tagId} topic={topic} busy={busy} act={act} onOpenChat={onOpenChat} onShowTag={onShowTag} onPack={showToast} />
              ))}
            </section>
          )}

          <div className="mt-8 space-y-2">
            {view.dismissed.length > 0 && (
              <Fold label="Descartados" count={view.dismissed.length}>
                {view.dismissed.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 py-1">
                    <span className="min-w-0 truncate">{d.name}</span>
                    <span className="shrink-0 text-xs text-stone-500">{plural(d.conversations, "chat", "chats")}</span>
                    {d.active && (
                      <span className="shrink-0 text-xs text-stone-400" title="Sin el descarte, este grupo aparecería entre los sugeridos">
                        · está en el corte de ahora
                      </span>
                    )}
                    <button
                      onClick={() => void act(() => api.topicAction(`dismissed/${d.id}`, "DELETE"))}
                      disabled={busy}
                      aria-label={`Recuperar ${quote(d.name)}`}
                      className={`${buttonClass} ml-auto`}
                    >
                      Recuperar
                    </button>
                  </li>
                ))}
              </Fold>
            )}
            {view.unplaced.length > 0 && (
              <Fold label="Sin tema" count={view.unplaced.length} hint="Chats que se sacaron de todos los temas">
                {view.unplaced.map((c) => (
                  <li key={c.conversationId} className="flex items-center gap-2 py-1">
                    <ChatLink id={c.conversationId} title={c.title} onOpen={onOpenChat} />
                    <select
                      aria-label={`Poner ${quote(titleOf(c.title))} en un tema`}
                      value=""
                      disabled={busy || view.suggestions.length === 0}
                      onChange={(e) =>
                        e.target.value && void act(() => api.topicAction(`chats/${c.conversationId}/move`, "POST", { from: null, to: e.target.value }))
                      }
                      className={`${inputClass} ml-auto max-w-56 text-xs`}
                    >
                      <option value="">Poner en…</option>
                      {view.suggestions.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </Fold>
            )}
            {view.empty.length > 0 && (
              <Fold label="Sin contenido" count={view.empty.length} hint="Chats sin título ni nada escrito: no se pueden ubicar">
                {view.empty.map((c) => (
                  <li key={c.conversationId} className="py-1">
                    <ChatLink id={c.conversationId} title={c.title} onOpen={onOpenChat} />
                  </li>
                ))}
              </Fold>
            )}
          </div>
        </>
      )}

      {toast && <ToastBox key={toast.id} toast={toast} busy={busy} onUndo={undo} onClose={closeToast} />}
    </div>
  );
}

// ── Tanda ────────────────────────────────────────────────────────────────

function JobBox({ job, onDismiss }: { job: TopicJob; onDismiss: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const running = job.state === "running";
  const what = job.phase === "embed" ? `Calculando vectores${job.model ? ` con ${job.model}` : ""}` : job.phase === "names" ? "Nombrando temas" : "Preparando";
  const result = [
    job.embedded > 0 && plural(job.embedded, "vector nuevo", "vectores nuevos"),
    job.named > 0 && plural(job.named, "tema nombrado", "temas nombrados"),
  ].filter(Boolean);
  const pct = job.total > 0 ? Math.round((job.done / job.total) * 100) : 0;

  return (
    <div
      role="status"
      aria-label="Avance de los temas"
      className={`rounded-lg border px-3 py-2 ${
        job.error
          ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40"
          : "border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
      }`}
    >
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          {running
            ? `${what}${job.total > 0 ? `: ${formatNumber(job.done)} de ${formatNumber(job.total)}` : "…"}`
            : job.state === "cancelled"
              ? `Cancelado${result.length ? `: ${result.join(" y ")}` : ""}.`
              : job.error
                ? "La tanda se frenó."
                : job.model
                  ? `Listo: ahora los temas usan ${job.model}${result.length ? ` (${result.join(" y ")})` : ""}.`
                  : `Listo${result.length ? `: ${result.join(" y ")}` : ": no había nada nuevo"}.`}
        </span>
        {running ? (
          <button onClick={() => api.cancelTopicJob().catch((err) => setError(errorMessage(err)))} className={buttonClass}>
            Cancelar
          </button>
        ) : (
          <button onClick={onDismiss} aria-label="Cerrar aviso" className={iconClass}>
            ×
          </button>
        )}
      </div>
      {running && job.total > 0 && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
          <div className="h-full rounded-full bg-indigo-500 transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
      {(job.error ?? error) && <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{job.error ?? error}</p>}
    </div>
  );
}

// ── Tema sugerido ────────────────────────────────────────────────────────

interface CardProps {
  topic: TopicSuggestion;
  others: TopicSuggestion[];
  open: boolean;
  onlyDoubtful: boolean;
  busy: boolean;
  act: Act;
  onToggle: () => void;
  onOpenChat: (id: number) => void;
  onPack: (message: string, undo: null, error?: boolean) => void;
}

function TopicCard({ topic, others, open, onlyDoubtful, busy, act, onToggle, onOpenChat, onPack }: CardProps) {
  const [editing, setEditing] = useState(false);
  const [all, setAll] = useState(false);
  const provisional = topic.nameSource === "keywords";
  const members = onlyDoubtful ? topic.members.filter((m) => m.secondary) : topic.members;
  const visible = all ? members : members.slice(0, VISIBLE_CHATS);
  const range = useMemo(() => fitRange(topic.members), [topic.members]);
  const ids = topic.members.map((m) => m.conversationId);

  const rename = (name: string) => {
    setEditing(false);
    if (name.trim() && name.trim() !== topic.name)
      void act(() =>
        api.topicAction(`suggestions/${topic.key}`, "PATCH", {
          name: name.trim(),
        }),
      );
  };

  return (
    <article aria-label={topic.name} className="rounded-lg border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2">
        <div className="min-w-64 flex-1">
          <div className="flex items-center gap-1.5">
            <button
              onClick={onToggle}
              aria-expanded={open}
              aria-label={`${open ? "Plegar" : "Desplegar"} ${quote(topic.name)}`}
              className="w-4 shrink-0 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
            >
              {open ? "▾" : "▸"}
            </button>
            {editing ? (
              <NameInput initial={topic.name} onDone={rename} onCancel={() => setEditing(false)} />
            ) : (
              <>
                <h4
                  onClick={onToggle}
                  className={`min-w-0 cursor-pointer truncate text-base font-medium ${provisional ? "text-stone-500 italic" : ""}`}
                  title={provisional ? "Nombre provisorio: las palabras clave. Gemma lo nombra al agrupar o con «Nombrar provisorios»" : topic.name}
                >
                  {topic.name}
                </h4>
                {provisional && <span className="shrink-0 text-xs text-stone-400">(provisorio)</span>}
                <button onClick={() => setEditing(true)} aria-label={`Renombrar ${quote(topic.name)}`} title="Renombrar" className={iconClass}>
                  ✎
                </button>
              </>
            )}
            <span className="shrink-0 text-xs text-stone-500 tabular-nums">{plural(topic.members.length, "chat", "chats")}</span>
          </div>
          <div className="mt-0.5 pl-5.5 text-xs">
            {topic.projects.length > 0 && <p className="truncate text-stone-600 dark:text-stone-400">{topic.projects.map((p) => `${p.name} (${formatNumber(p.count)})`).join(" · ")}</p>}
            {topic.keywords.length > 0 && <p className="truncate text-stone-400 dark:text-stone-500">{topic.keywords.join(" · ")}</p>}
            {topic.groups > 1 && <p className="text-stone-400 dark:text-stone-500">Une {formatNumber(topic.groups)} grupos</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() =>
              void act(() =>
                api.topicAction(`suggestions/${topic.key}/accept`, "POST", {
                  name: topic.name,
                }),
              )
            }
            disabled={busy}
            title="Crea la etiqueta con estos chats (marcados como puestos por Mnemo). Los demás temas no cambian."
            className={acceptClass}
          >
            Aceptar
          </button>
          <PackMenu name={topic.name} accepted={false} count={ids.length} onNew={() => newPack(topic.name, ids)} onAdd={() => addChats(ids)} onDone={onPack} />
          <TopicMenu topic={topic} others={others} busy={busy} act={act} onRename={() => setEditing(true)} />
        </div>
      </div>
      {open && (
        <ul aria-label={`Chats de ${quote(topic.name)}`} className="border-t border-stone-100 px-3 py-1.5 dark:border-stone-800">
          {visible.map((m) => (
            <MemberRow key={m.conversationId} topic={topic} member={m} range={range} busy={busy} act={act} onOpen={onOpenChat} />
          ))}
          {members.length > VISIBLE_CHATS && (
            <li>
              <button onClick={() => setAll((a) => !a)} className="py-1 pl-6 text-xs text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200">
                {all ? "Ver menos" : `… ${formatNumber(members.length - VISIBLE_CHATS)} más`}
              </button>
            </li>
          )}
        </ul>
      )}
    </article>
  );
}

function NameInput({ initial, onDone, onCancel }: { initial: string; onDone: (name: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  return (
    <input
      autoFocus
      value={value}
      maxLength={50}
      aria-label="Nombre del tema"
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") onDone(value);
        if (e.key === "Escape") onCancel();
      }}
      onBlur={() => onDone(value)}
      className={`${inputClass} min-w-0 flex-1 text-base`}
    />
  );
}

/** Del menos típico al más típico del tema, para la barrita de ajuste. */
function fitRange(members: readonly { fit: number }[]): [number, number] {
  const fits = members.map((m) => m.fit);
  return [Math.min(...fits), Math.max(...fits)];
}

/** Cinco tramos, relativos al tema: el más típico llena la barra. */
function FitBar({ fit, range }: { fit: number; range: [number, number] }) {
  const [min, max] = range;
  const level = max - min < 1e-6 ? 5 : 1 + Math.round(((fit - min) / (max - min)) * 4);
  return (
    <span aria-hidden title={`Qué tan típico es del tema: ${fit.toFixed(2).replace(".", ",")}`} className="flex shrink-0 gap-px">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`h-2.5 w-1 rounded-sm ${i <= level ? "bg-indigo-400 dark:bg-indigo-500" : "bg-stone-200 dark:bg-stone-700"}`} />
      ))}
    </span>
  );
}

interface MemberProps {
  topic: TopicSuggestion;
  member: TopicChat;
  range: [number, number];
  busy: boolean;
  act: Act;
  onOpen: (id: number) => void;
}

function MemberRow({ topic, member: m, range, busy, act, onOpen }: MemberProps) {
  const title = titleOf(m.title);
  return (
    <li className="group flex items-center gap-2 py-0.5">
      <FitBar fit={m.fit} range={range} />
      <ChatLink id={m.conversationId} title={m.title} onOpen={onOpen} />
      {m.project && <span className="shrink-0 text-xs text-stone-400">{m.project}</span>}
      {m.added && (
        <span className="shrink-0 text-xs text-stone-400" title="Lo sumaste vos">
          sumado
        </span>
      )}
      {m.secondary && <AlsoMenu topic={topic} member={m} busy={busy} act={act} />}
      <button
        onClick={() =>
          void act(() =>
            api.topicAction(`chats/${m.conversationId}/remove`, "POST", {
              from: topic.key,
            }),
          )
        }
        disabled={busy}
        aria-label={`Sacar ${quote(title)} de ${quote(topic.name)}`}
        title="Sacar del tema"
        className={`${iconClass} ml-auto opacity-60 group-hover:opacity-100 focus:opacity-100`}
      >
        ×
      </button>
    </li>
  );
}

function ChatLink({ id, title, onOpen }: { id: number; title: string | null; onOpen: (id: number) => void }) {
  return (
    <button
      onClick={() => onOpen(id)}
      className={`min-w-0 truncate text-left hover:text-indigo-700 hover:underline dark:hover:text-indigo-300 ${title?.trim() ? "" : "text-stone-400"}`}
    >
      {titleOf(title)}
    </button>
  );
}

/** "también: X ▾": mover el chat al otro tema o dejarlo en los dos. */
function AlsoMenu({ topic, member: m, busy, act }: { topic: TopicSuggestion; member: TopicChat; busy: boolean; act: Act }) {
  const other = m.secondary!;
  const move = (keep: boolean) =>
    void act(() =>
      api.topicAction(`chats/${m.conversationId}/move`, "POST", {
        from: topic.key,
        to: other.key,
        keep,
      }),
    );
  return (
    <Menu
      label={`también: ${other.name}`}
      ariaLabel={`${quote(titleOf(m.title))} también podría ir en ${quote(other.name)}`}
      buttonClass="max-w-48 shrink-0 truncate rounded-full border border-amber-300 bg-amber-50 px-2 text-xs text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
    >
      {(close) => (
        <>
          <button onClick={() => (close(), move(false))} disabled={busy} className={menuItemClass}>
            Mover a {quote(other.name)}
          </button>
          <button onClick={() => (close(), move(true))} disabled={busy} className={menuItemClass}>
            Dejar en los dos
          </button>
        </>
      )}
    </Menu>
  );
}

/** Qué tan parecidos son dos temas, con lo que se ve: chats dudosos entre los dos, palabras clave y proyectos. */
function similarity(a: TopicSuggestion, b: TopicSuggestion): number {
  const between = a.members.filter((m) => m.secondary?.key === b.key).length + b.members.filter((m) => m.secondary?.key === a.key).length;
  const words = a.keywords.filter((k) => b.keywords.includes(k)).length;
  const projects = a.projects.filter((p) => b.projects.some((q) => q.name === p.name)).length;
  return between * 3 + words * 2 + projects;
}

function TopicMenu({
  topic,
  others,
  busy,
  act,
  onRename,
}: {
  topic: TopicSuggestion;
  others: TopicSuggestion[];
  busy: boolean;
  act: Act;
  onRename: () => void;
}) {
  const [merging, setMerging] = useState(false);
  const [filter, setFilter] = useState("");
  const candidates = useMemo(
    () =>
      others
        .filter((o) => o.key !== topic.key)
        .map((o) => ({ topic: o, score: similarity(topic, o) }))
        .sort((x, y) => y.score - x.score || x.topic.name.localeCompare(y.topic.name, "es")),
    [topic, others],
  );
  const needle = filter.trim().toLocaleLowerCase("es");
  const matching = needle ? candidates.filter((c) => c.topic.name.toLocaleLowerCase("es").includes(needle)) : candidates;

  return (
    <Menu
      label="⋯"
      ariaLabel={`Más acciones sobre ${quote(topic.name)}`}
      buttonClass={`${iconClass} py-0.5 text-base leading-none`}
      onClose={() => (setMerging(false), setFilter(""))}
    >
      {(close) =>
        merging ? (
          <div className="w-72 p-2">
            <p className="px-1 pb-1.5 text-xs text-stone-500">Unir {quote(topic.name)} con… (queda el nombre del elegido)</p>
            <input
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Buscar un tema"
              aria-label="Buscar un tema para unir"
              className={`${inputClass} mb-1 w-full text-sm`}
            />
            <ul className="max-h-64 overflow-y-auto">
              {matching.map(({ topic: o }) => (
                <li key={o.key}>
                  <button
                    onClick={() => (close(), void act(() => api.topicAction(`suggestions/${topic.key}/merge`, "POST", { into: o.key })))}
                    disabled={busy}
                    className={`${menuItemClass} truncate rounded-md`}
                  >
                    {o.name} <span className="text-xs text-stone-400">· {formatNumber(o.members.length)}</span>
                  </button>
                </li>
              ))}
              {matching.length === 0 && <li className="px-3 py-1.5 text-xs text-stone-500">No hay otro tema con ese nombre.</li>}
            </ul>
          </div>
        ) : (
          <>
            <button onClick={() => (close(), onRename())} className={menuItemClass}>
              Renombrar
            </button>
            <button onClick={() => setMerging(true)} disabled={candidates.length === 0} className={menuItemClass}>
              Unir con…
            </button>
            <button
              onClick={() => (close(), void act(() => api.topicAction(`suggestions/${topic.key}/dismiss`)))}
              disabled={busy}
              title="Deja de sugerirlo; se recupera desde «Descartados»"
              className={menuItemClass}
            >
              Descartar
            </button>
          </>
        )
      }
    </Menu>
  );
}

// ── Tema aceptado ────────────────────────────────────────────────────────

interface AcceptedProps {
  topic: AcceptedTopic;
  busy: boolean;
  act: Act;
  onOpenChat: (id: number) => void;
  onShowTag: (tagId: number) => void;
  onPack: (message: string, undo: null, error?: boolean) => void;
}

function AcceptedCard({ topic, busy, act, onOpenChat, onShowTag, onPack }: AcceptedProps) {
  const [all, setAll] = useState(false);
  const visible = all ? topic.candidates : topic.candidates.slice(0, VISIBLE_CHATS);
  const range = useMemo(() => fitRange(topic.candidates), [topic.candidates]);
  const base = `accepted/${topic.tagId}`;

  return (
    <article aria-label={topic.name} className="rounded-lg border border-stone-200 bg-white px-3 py-2.5 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h4 className="min-w-0 truncate text-base font-medium">{topic.name}</h4>
        <span className="text-xs text-stone-500" title="Los de Mnemo son los que llegaron al aceptar el tema o al sumar una sugerencia">
          {plural(topic.conversations, "chat", "chats")}
          {topic.suggested > 0 && ` (${formatNumber(topic.suggested)} de Mnemo)`}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <button onClick={() => onShowTag(topic.tagId)} title="Filtra la lista por esta etiqueta" className={buttonClass}>
            Ver en la lista
          </button>
          <PackMenu
            name={topic.name}
            accepted
            count={topic.conversations}
            onNew={async () => {
              await newPack(topic.name);
              await addTag(topic.tagId);
            }}
            onAdd={() => addTag(topic.tagId)}
            onDone={onPack}
          />
          <Menu label="⋯" ariaLabel={`Más acciones sobre ${quote(topic.name)}`} buttonClass={`${iconClass} py-0.5 text-base leading-none`}>
            {(close) => (
              <button
                onClick={() => (close(), void act(() => api.topicAction(base, "DELETE")))}
                disabled={busy}
                title="Queda como etiqueta común y sus chats vuelven a agruparse"
                className={menuItemClass}
              >
                Dejar de usar como tema
              </button>
            )}
          </Menu>
        </span>
      </div>
      {topic.chats.length > 0 && <AcceptedChats topic={topic} busy={busy} act={act} onOpenChat={onOpenChat} />}
      {topic.candidates.length > 0 && (
        <div className="mt-2 border-t border-stone-100 pt-1.5 dark:border-stone-800">
          <p className="text-xs text-stone-500">Para sumar ({formatNumber(topic.candidates.length)}): están más cerca de este tema que del suyo</p>
          <ul aria-label={`Para sumar a ${quote(topic.name)}`}>
            {visible.map((c) => (
              <li key={c.conversationId} className="flex items-center gap-2 py-0.5">
                <FitBar fit={c.fit} range={range} />
                <ChatLink id={c.conversationId} title={c.title} onOpen={onOpenChat} />
                <span className="ml-auto flex shrink-0 gap-1">
                  <button
                    onClick={() => void act(() => api.topicAction(`${base}/candidates/${c.conversationId}`))}
                    disabled={busy}
                    aria-label={`Sumar ${quote(titleOf(c.title))} a ${quote(topic.name)}`}
                    className={buttonClass}
                  >
                    + Sumar
                  </button>
                  <button
                    onClick={() => void act(() => api.topicAction(`${base}/candidates/${c.conversationId}`, "DELETE"))}
                    disabled={busy}
                    aria-label={`No sugerir ${quote(titleOf(c.title))} para ${quote(topic.name)}`}
                    title="No sugerirlo más para este tema"
                    className={iconClass}
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {topic.candidates.length > VISIBLE_CHATS && (
            <button onClick={() => setAll((a) => !a)} className="py-1 text-xs text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200">
              {all ? "Ver menos" : `… ${formatNumber(topic.candidates.length - VISIBLE_CHATS)} más`}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * Los chats del tema aceptado, plegados: del más típico al menos, así los que
 * no van quedan abajo. Sacar uno le quita la etiqueta y no se vuelve a sugerir
 * para este tema.
 */
function AcceptedChats({ topic, busy, act, onOpenChat }: Omit<AcceptedProps, "onShowTag" | "onPack">) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const withFit = useMemo(() => topic.chats.flatMap((c) => (c.fit === null ? [] : [{ fit: c.fit }])), [topic.chats]);
  const range = useMemo(() => (withFit.length ? fitRange(withFit) : ([0, 0] as [number, number])), [withFit]);
  const visible = all ? topic.chats : topic.chats.slice(0, VISIBLE_CHATS);
  const base = `accepted/${topic.tagId}`;

  return (
    <div className="mt-2 border-t border-stone-100 pt-1.5 dark:border-stone-800">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-xs text-stone-500 hover:text-stone-800 dark:hover:text-stone-200">
        {open ? "▾" : "▸"} Chats del tema ({formatNumber(topic.chats.length)})
      </button>
      {open && (
        <>
          <ul aria-label={`Chats de ${quote(topic.name)}`}>
            {visible.map((c) => {
              const title = titleOf(c.title);
              return (
                <li key={c.conversationId} className="group flex items-center gap-2 py-0.5">
                  {c.fit === null ? (
                    <span className="w-[1.5rem] shrink-0 text-center text-xs text-stone-300" title="Le falta el vector: entra al volver a agrupar">
                      –
                    </span>
                  ) : (
                    <FitBar fit={c.fit} range={range} />
                  )}
                  <ChatLink id={c.conversationId} title={c.title} onOpen={onOpenChat} />
                  {c.origin === "suggested" && (
                    <span
                      className="shrink-0 rounded-full border border-dashed border-stone-400 px-1.5 text-[11px] leading-4 text-stone-500 dark:border-stone-500"
                      title="La etiqueta la puso Mnemo: llegó al aceptar el tema o al sumar una sugerencia"
                    >
                      Mnemo
                    </span>
                  )}
                  <button
                    onClick={() => void act(() => api.topicAction(`${base}/chats/${c.conversationId}`, "DELETE"))}
                    disabled={busy}
                    aria-label={`Sacar ${quote(title)} de ${quote(topic.name)}`}
                    title="Sacar del tema: le quita la etiqueta y no se vuelve a sugerir para este tema"
                    className={`${iconClass} ml-auto opacity-60 group-hover:opacity-100 focus:opacity-100`}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
          {topic.chats.length > VISIBLE_CHATS && (
            <button onClick={() => setAll((a) => !a)} className="py-1 text-xs text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200">
              {all ? "Ver menos" : `… ${formatNumber(topic.chats.length - VISIBLE_CHATS)} más`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ── Paquete ──────────────────────────────────────────────────────────────

interface PackMenuProps {
  name: string;
  accepted: boolean;
  count: number;
  onNew: () => Promise<unknown>;
  onAdd: () => Promise<unknown>;
  onDone: (message: string, undo: null, error?: boolean) => void;
}

/** "Paquete ▾": un paquete nuevo con los chats del tema, o sumarlos al que está abierto. */
function PackMenu({ name, accepted, count, onNew, onAdd, onDone }: PackMenuProps) {
  const packs = usePacks();
  const active = packs.detail?.pack.name ?? null;
  const run = async (task: () => Promise<unknown>, message: string) => {
    openPanel();
    await task();
    onDone(message, null);
  };
  return (
    <Menu label="Paquete ▾" ariaLabel={`Paquete con ${quote(name)}`} buttonClass={buttonClass} align="right">
      {(close) => (
        <>
          <button
            onClick={() => (close(), void run(onNew, `Paquete nuevo ${quote(name)} con ${plural(count, "chat", "chats")}`))}
            disabled={packs.busy}
            className={menuItemClass}
          >
            Nuevo paquete con este tema
          </button>
          {active !== null && (
            <button
              onClick={() => (close(), void run(onAdd, `Se sumaron los chats de ${quote(name)} a ${quote(active)}`))}
              disabled={packs.busy}
              className={`${menuItemClass} max-w-80 truncate`}
            >
              Sumar a {quote(active)}
            </button>
          )}
          {!accepted && (
            <p className="max-w-72 border-t border-stone-100 px-3 py-1.5 text-xs whitespace-normal text-stone-500 dark:border-stone-800">
              Todavía no está aceptado: van los {plural(count, "chat", "chats")} de ahora.
            </p>
          )}
        </>
      )}
    </Menu>
  );
}

// ── Piezas ───────────────────────────────────────────────────────────────

function Fold({ label, count, hint, children }: { label: string; count: number; hint?: string; children: ReactNode }) {
  return (
    <details className="rounded-lg border border-stone-200 bg-white px-3 py-2 dark:border-stone-800 dark:bg-stone-900">
      <summary className="cursor-pointer text-xs font-semibold tracking-wide text-stone-500 uppercase" title={hint}>
        {label} ({formatNumber(count)})
      </summary>
      <ul aria-label={label} className="mt-1.5">
        {children}
      </ul>
    </details>
  );
}

/** El aviso de la última acción, con "Deshacer" por unos segundos (se frena con el mouse encima). */
function ToastBox({ toast, busy, onUndo, onClose }: { toast: Toast; busy: boolean; onUndo: (u: TopicUndo) => void; onClose: () => void }) {
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (hover) return;
    const timer = setTimeout(onClose, TOAST_MS);
    return () => clearTimeout(timer);
  }, [hover, onClose]);
  return (
    <div
      role={toast.error ? "alert" : "status"}
      aria-label="Aviso"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className={`fixed bottom-5 left-1/2 z-40 flex max-w-[min(36rem,90vw)] -translate-x-1/2 items-center gap-3 rounded-lg px-4 py-2.5 text-sm shadow-lg ${
        toast.error ? "bg-red-700 text-white" : "bg-stone-900 text-stone-100 dark:bg-stone-100 dark:text-stone-900"
      }`}
    >
      <span className="min-w-0">{toast.message}</span>
      {toast.undo && (
        <button
          onClick={() => (onClose(), onUndo(toast.undo!))}
          disabled={busy}
          className="shrink-0 font-semibold text-indigo-300 hover:underline dark:text-indigo-700"
        >
          Deshacer
        </button>
      )}
      <button onClick={onClose} aria-label="Cerrar aviso" className="shrink-0 opacity-60 hover:opacity-100">
        ×
      </button>
    </div>
  );
}
