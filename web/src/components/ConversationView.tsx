import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { forksOnPath, newestLeaf, pathTo, type Fork, type ThreadNode } from "../../../src/core/branches.ts";
import type {
  Branches,
  ChainLink,
  ConversationResponse,
  ConversationSummary,
  StepRun,
  StoredMessage,
} from "../../../src/core/api.ts";
import { splitPasted } from "../../../src/core/pasted.ts";
import type { Role } from "../../../src/core/types.ts";
import { fetchConversation, fetchStepMessages, fetchSteps, saveBranchChoice } from "../api.ts";
import { useLive } from "../live.ts";
import { formatNumber, fullDate, projectName } from "../format.ts";
import { buildMatcher, splitMatches } from "../highlight.ts";
import { ChatMoreMenu, ChatOrganizer } from "./ChatOrganizer.tsx";
import { Highlight } from "./Highlight.tsx";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { ChatPackButton } from "./PackButtons.tsx";
import { SourceBadge } from "./SourceBadge.tsx";
import { StepRunView, type RunState } from "./Steps.tsx";
import { SummaryMenu, SummaryPanel, useChatSummaries } from "./SummarySection.tsx";
import { Toggle } from "./Toggle.tsx";

const ROLE_LABEL: Record<Role, string> = { user: "Vos", assistant: "Claude", system: "Sistema" };

/** Qué mensajes se muestran con formato Markdown. */
type Format = "claude" | "all" | "plain";

const FORMAT_OPTIONS: { value: Format; label: string; hint: string }[] = [
  { value: "claude", label: "Claude", hint: "Las respuestas de Claude con formato; lo tuyo, tal cual lo escribiste" },
  { value: "all", label: "Todo", hint: "Todos los mensajes con formato, también los tuyos" },
  { value: "plain", label: "Texto plano", hint: "Todo tal cual está guardado, sin interpretar el Markdown" },
];

/** Cómo se ven los pasos (razonamientos, herramientas…) entre el diálogo. */
type StepsMode = "hidden" | "collapsed" | "open";

const STEPS_OPTIONS: { value: StepsMode; label: string; hint: string }[] = [
  { value: "hidden", label: "Ocultos", hint: "Solo el diálogo" },
  { value: "collapsed", label: "Plegados", hint: "Una línea por tramo entre los mensajes; se abre con un clic" },
  {
    value: "open",
    label: "Abiertos",
    hint: "Todos los tramos abiertos. En chats con miles de pasos puede tardar unos segundos",
  },
];

/** Más tramos que esto por abrir: se piden todos los pasos juntos en vez de uno por tramo. */
const BULK_RUNS = 5;

/** La opción elegida se recuerda en este navegador; si no se puede leer, va la de siempre. */
function useStoredChoice<T extends string>(key: string, options: { value: T }[], fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return options.find((o) => o.value === saved)?.value ?? fallback;
    } catch {
      return fallback;
    }
  });
  const change = (v: T) => {
    setValue(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      // Sin almacenamiento, la opción dura hasta recargar.
    }
  };
  return [value, change];
}

interface Props {
  id: number;
  /** Mensaje al que saltar (el mejor resultado de la búsqueda). */
  focusSeq: number | null;
  /** Rama elegida en la dirección, por su nodo final; null: la principal (decisión 0037). */
  leaf: string | null;
  /** Cambia de rama; replace no suma una entrada al historial (cuando el visor la elige solo). */
  onLeafChange: (leaf: string | null, replace: boolean) => void;
  /** Lo buscado, para resaltarlo en el chat. */
  query: string;
  /** Dirección de otro chat, conservando la búsqueda y los filtros. */
  chatHref: (id: number) => string;
  /**
   * Avisa los datos del chat recién traídos o cambiados, para que la lista
   * corrija su fila: los tokens al fijar una rama, el oculto y las etiquetas.
   */
  onLoaded: (conversation: ConversationSummary) => void;
}

interface Loaded extends ConversationResponse {
  runs: StepRun[];
  /** Si no se pudo traer el índice de pasos, el chat se muestra igual, solo con el diálogo. */
  stepsError: string | null;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Lectura de un chat: el diálogo del hilo principal y, entre sus mensajes, los pasos. */
export function ConversationView({ id, focusSeq, leaf, onLeafChange, query, chatHref, onLoaded }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Sube para volver a pedir el chat (después de fijar una rama). */
  const [reload, setReload] = useState(0);
  const summaries = useChatSummaries(id);
  /** Sube cuando la lectura en vivo vuelve a importar este chat (decisión 0044). */
  const revision = useLive().revisions[id] ?? 0;
  const matcher = useMemo(() => buildMatcher(query), [query]);
  const [format, setFormat] = useStoredChoice<Format>("mnemo.format", FORMAT_OPTIONS, "claude");
  const [stepsMode, setStepsMode] = useStoredChoice<StepsMode>("mnemo.steps", STEPS_OPTIONS, "collapsed");

  // Al cambiar de rama se sigue viendo la anterior hasta que llega la nueva.
  useEffect(() => {
    const controller = new AbortController();
    const steps = fetchSteps(id, controller.signal, leaf).then(
      (res) => ({ runs: res.items, stepsError: null }),
      (err: unknown) => ({ runs: [], stepsError: errorMessage(err) }),
    );
    Promise.all([fetchConversation(id, controller.signal, ["text"], leaf), steps])
      .then(([conversation, s]) => setData({ ...conversation, ...s }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      });
    return () => controller.abort();
  }, [id, leaf, reload, revision]);

  // Los datos del chat son siempre los de la rama principal, aunque se esté viendo otra.
  const loaded = data?.conversation ?? null;
  useEffect(() => {
    if (loaded) onLoaded(loaded);
  }, [loaded, onLoaded]);

  // Si el resultado de la búsqueda está en otra rama, se abre esa rama.
  const branches = data?.branches ?? null;
  useEffect(() => {
    if (!branches || leaf !== null || focusSeq === null) return;
    const node = branches.nodes.find((n) => n.firstSeq <= focusSeq && focusSeq <= n.lastSeq);
    if (node && !pathTo(branches.nodes, branches.leaf).includes(node.id)) {
      const target = newestLeaf(branches.nodes, node.id);
      if (target) onLeafChange(target, true);
    }
  }, [branches, leaf, focusSeq, onLeafChange]);

  // Cambio de rama desde las flechas: la versión elegida queda a la misma altura de la pantalla.
  const anchor = useRef<{ node: ThreadNode; top: number } | null>(null);
  const switchVersion = useCallback(
    (target: ThreadNode, from: HTMLElement) => {
      if (!branches) return;
      const next = newestLeaf(branches.nodes, target.id);
      if (!next) return;
      anchor.current = { node: target, top: from.getBoundingClientRect().top };
      onLeafChange(next === branches.mainLeaf ? null : next, false);
    },
    [branches, onLeafChange],
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveChoice = useCallback(
    (choice: string | null) => {
      setSaving(true);
      setSaveError(null);
      saveBranchChoice(id, choice)
        .then(() => {
          onLeafChange(null, true);
          setReload((n) => n + 1);
        })
        .catch((err: unknown) => setSaveError(errorMessage(err)))
        .finally(() => setSaving(false));
    },
    [id, onLeafChange],
  );

  if (error) return <p className="p-8 text-red-600 dark:text-red-400">No se pudo abrir el chat: {error}.</p>;
  if (!data) return <p className="p-8 text-stone-500">Cargando…</p>;

  const { conversation: c, messages, runs, stepsError } = data;
  const viewLeaf = branches && branches.leaf !== branches.mainLeaf ? branches.leaf : null;
  const stepCount = runs.reduce((sum, r) => sum + r.count, 0);
  return (
    <article className="mx-auto max-w-3xl px-8 pt-8 pb-24">
      <header className="mb-6 border-b border-stone-200 pb-5 dark:border-stone-800">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <h2 className={`min-w-64 flex-1 text-2xl font-semibold tracking-tight ${c.title ? "" : "text-stone-400"}`}>
            {c.title ?? "Sin título"}
          </h2>
          <div className="mt-0.5 flex shrink-0 items-center gap-1.5" role="toolbar" aria-label="Acciones del chat">
            <SummaryMenu s={summaries} />
            <ChatPackButton id={c.id} title={c.title} />
            <ChatMoreMenu id={c.id} hidden={c.hidden} onChange={(changes) => setData((d) => d && { ...d, conversation: { ...d.conversation, ...changes } })} />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-stone-500">
          <SourceBadge source={c.source} />
          {c.projectPath && (
            <span title={c.projectPath} className="font-medium text-stone-600 dark:text-stone-400">
              {projectName(c.projectPath)}
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span>{fullDate(c.updatedAt)}</span>
        </div>
        <p className="mt-1 text-sm text-stone-500">
          {formatNumber(c.messageCount)} mensajes
          {!stepsError && (
            <span title="Los mensajes de diálogo son lo que escribieron vos y Claude; los pasos, sus razonamientos, herramientas y comandos">
              {" "}
              · {formatNumber(messages.length)} de diálogo · {formatNumber(stepCount)} {stepCount === 1 ? "paso" : "pasos"}
            </span>
          )}{" "}
          · ~{formatNumber(c.tokenEstimate)} tokens
          {branches ? (
            <span title="Las flechas ‹ › de los mensajes pasan de una rama a otra">
              {" "}
              · {formatNumber(branches.leafCount)} ramas
            </span>
          ) : c.offThreadCount > 0 ? (
            <span> · {c.offThreadCount === 1 ? "1 mensaje en otra rama" : `${formatNumber(c.offThreadCount)} mensajes en otras ramas`}</span>
          ) : null}
        </p>
        <ChatOrganizer
          id={c.id}
          hidden={c.hidden}
          tags={c.tags}
          onChange={(changes) => setData((d) => d && { ...d, conversation: { ...d.conversation, ...changes } })}
        />
        <SummaryPanel s={summaries} />
        {c.missing && (
          <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            Este chat ya no está en la última exportación de Claude: puede que lo hayas borrado allá. Mnemo conserva la
            copia.
          </p>
        )}
        {c.next && (
          <p className="mt-4 rounded-md bg-indigo-50 px-3 py-2 text-sm text-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
            Esta sesión sigue en otra, que la trae entera al principio.{" "}
            <a href={chatHref(c.next.id)} className="font-medium underline">
              Abrir la continuación
            </a>{" "}
            <span className="text-indigo-700/70 dark:text-indigo-300/70">({fullDate(c.next.updatedAt)})</span>
          </p>
        )}
        {c.previous && (
          <p className="mt-4 text-sm text-stone-500">
            Continúa la sesión{" "}
            <a href={chatHref(c.previous.id)} className="font-medium text-indigo-700 underline dark:text-indigo-300">
              {c.previous.title ?? "Sin título"}
            </a>{" "}
            ({fullDate(c.previous.updatedAt)}).
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-stone-500" role="group" aria-label="Vista del chat">
          {!stepsError && <Toggle label="Pasos" value={stepsMode} onChange={setStepsMode} options={STEPS_OPTIONS} />}
          <Toggle label="Formato" value={format} onChange={setFormat} options={FORMAT_OPTIONS} />
        </div>
        {branches && (
          <BranchNotice
            branches={branches}
            saving={saving}
            error={saveError}
            onSave={saveChoice}
            onBackToMain={() => onLeafChange(null, false)}
          />
        )}
        {stepsError && (
          <p role="alert" className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            No se pudieron traer los razonamientos y las herramientas ({stepsError}), así que se ve solo el diálogo. Si
            actualizaste Mnemo, reiniciá <code>npm start</code>.
          </p>
        )}
      </header>

      {messages.length === 0 && (stepsMode === "hidden" || runs.length === 0) ? (
        <p className="text-stone-500">Este chat no tiene diálogo en el hilo principal.</p>
      ) : (
        <Dialog
          key={branches?.leaf ?? "main"}
          id={id}
          leaf={viewLeaf}
          branches={branches}
          onSwitch={switchVersion}
          anchor={anchor}
          messages={messages}
          runs={runs}
          stepsMode={stepsMode}
          matcher={matcher}
          focusSeq={focusSeq}
          format={format}
          history={
            c.previous?.copiedUntilSeq != null ? { previous: c.previous, untilSeq: c.previous.copiedUntilSeq } : null
          }
          chatHref={chatHref}
        />
      )}
    </article>
  );
}

interface DialogProps {
  id: number;
  /** Rama que se ve, si no es la principal: los pasos se piden de esa rama. */
  leaf: string | null;
  branches: Branches | null;
  onSwitch: (target: ThreadNode, from: HTMLElement) => void;
  /** Versión elegida con las flechas y a qué altura estaba, para dejarla en el mismo lugar. */
  anchor: { current: { node: ThreadNode; top: number } | null };
  messages: StoredMessage[];
  runs: StepRun[];
  stepsMode: StepsMode;
  matcher: RegExp | null;
  focusSeq: number | null;
  format: Format;
  /** Lo copiado de la sesión anterior, hasta `untilSeq` inclusive (decisión 0036). */
  history: { previous: ChainLink; untilSeq: number } | null;
  chatHref: (id: number) => string;
}

/** Por qué no se pudo saltar al mensaje exacto del resultado. */
type Missed = "hidden" | "elsewhere" | null;

/**
 * El diálogo con los tramos de pasos, lo buscado resaltado, el salto al
 * mensaje y la barra para recorrer las coincidencias.
 */
function Dialog({
  id,
  leaf,
  branches,
  onSwitch,
  anchor,
  messages,
  runs: allRuns,
  stepsMode,
  matcher,
  focusSeq,
  format,
  history,
  chatHref,
}: DialogProps) {
  const container = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLElement[]>([]);
  const [count, setCount] = useState(0);
  const [current, setCurrent] = useState(-1);
  const [missed, setMissed] = useState<Missed>(null);
  /** Solo se desplaza la pantalla al recorrer o saltar, no cuando se abre un tramo. */
  const scrollToCurrent = useRef(false);

  // Flechas de versiones: cada bifurcación de la rama va en su primer mensaje de diálogo.
  const forks = useMemo(() => {
    const bySeq = new Map<number, Fork[]>();
    if (!branches) return bySeq;
    for (const fork of forksOnPath(branches.nodes, branches.leaf)) {
      const first = messages.find((m) => m.seq >= fork.node.firstSeq);
      if (!first) continue;
      const list = bySeq.get(first.seq);
      if (list) list.push(fork);
      else bySeq.set(first.seq, [fork]);
    }
    return bySeq;
  }, [branches, messages]);

  // Después de cambiar de versión, la elegida queda donde estaban las flechas.
  const anchoredAtMount = useRef(anchor.current !== null);
  useLayoutEffect(() => {
    const target = anchor.current;
    anchor.current = null;
    const root = container.current;
    if (!target || !root) return;
    const el = root.querySelector<HTMLElement>(`[data-fork="${CSS.escape(target.node.id)}"]`);
    const scroller = root.closest("main");
    if (!el || !scroller) return;
    const align = () => (scroller.scrollTop += el.getBoundingClientRect().top - target.top);
    align();
    // Los mensajes usan content-visibility: al pintarse los de arriba, la altura cambia.
    requestAnimationFrame(() => requestAnimationFrame(align));
  }, [anchor, messages]);

  // La historia copiada va plegada, salvo que el resultado de la búsqueda caiga ahí.
  const cut = history?.untilSeq ?? null;
  const focusInHistory = cut !== null && focusSeq !== null && focusSeq <= cut;
  const [historyOpen, setHistoryOpen] = useState(focusInHistory);
  useEffect(() => {
    if (focusInHistory) setHistoryOpen(true);
  }, [focusInHistory, focusSeq]);
  const inHistory = useCallback((seq: number) => cut !== null && seq <= cut, [cut]);
  // Con la historia plegada, sus tramos no se piden aunque el modo sea "Abiertos".
  const runs = useMemo(
    () => (historyOpen ? allRuns : allRuns.filter((r) => !inHistory(r.firstSeq))),
    [allRuns, historyOpen, inHistory],
  );

  const { historyItems, items } = useMemo(() => {
    const shownRuns = stepsMode === "hidden" ? [] : allRuns;
    return {
      historyItems: buildItems(
        messages.filter((m) => inHistory(m.seq)),
        shownRuns.filter((r) => inHistory(r.firstSeq)),
      ),
      items: buildItems(
        messages.filter((m) => !inHistory(m.seq)),
        shownRuns.filter((r) => !inHistory(r.firstSeq)),
      ),
    };
  }, [messages, allRuns, stepsMode, inHistory]);
  const historyDialogCount = useMemo(() => messages.filter((m) => inHistory(m.seq)).length, [messages, inHistory]);

  // Tramo donde está el resultado de la búsqueda, si cae en un paso.
  const focusRun = useMemo(
    () => (focusSeq === null ? null : (runs.find((r) => r.firstSeq <= focusSeq && focusSeq <= r.lastSeq) ?? null)),
    [runs, focusSeq],
  );

  // Abierto o cerrado: lo que diga el modo, salvo los que la persona tocó y el tramo del resultado.
  const [overrides, setOverrides] = useState<Map<number, boolean>>(new Map());
  const [forcedRun, setForcedRun] = useState<number | null>(() => focusRun?.firstSeq ?? null);
  useEffect(() => setOverrides(new Map()), [stepsMode]);
  useEffect(() => setForcedRun(focusRun?.firstSeq ?? null), [focusRun]);
  const isOpen = useCallback(
    (run: StepRun) =>
      stepsMode !== "hidden" && (forcedRun === run.firstSeq || (overrides.get(run.firstSeq) ?? stepsMode === "open")),
    [stepsMode, forcedRun, overrides],
  );
  const toggle = useCallback((firstSeq: number, open: boolean) => {
    setForcedRun((f) => (f === firstSeq ? null : f));
    setOverrides((o) => new Map(o).set(firstSeq, !open));
  }, []);

  // Texto de los tramos abiertos, pedido al abrirlos y guardado mientras el chat siga abierto.
  const [runStates, setRunStates] = useState<Record<number, RunState>>({});
  const loadSignal = useRef<AbortSignal | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadSignal.current = controller.signal;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const signal = loadSignal.current;
    const pending = runs.filter((r) => isOpen(r) && !runStates[r.firstSeq]);
    if (!signal || !pending.length) return;
    setRunStates((s) => ({ ...s, ...Object.fromEntries(pending.map((r) => [r.firstSeq, { status: "loading" }])) }));

    const fail = (targets: StepRun[]) => (err: unknown) => {
      if (signal.aborted) return;
      const error = err instanceof Error ? err.message : String(err);
      setRunStates((s) => ({ ...s, ...Object.fromEntries(targets.map((r) => [r.firstSeq, { status: "error", error }])) }));
    };
    if (pending.length > BULK_RUNS) {
      // Se reparten todos los pasos del chat entre sus tramos, también los que siguen cerrados.
      fetchStepMessages(id, null, signal, leaf)
        .then((all) => {
          const byRun = splitByRun(runs, all);
          setRunStates((s) => {
            const next = { ...s };
            for (const r of runs) if (next[r.firstSeq]?.status !== "ready") next[r.firstSeq] = { status: "ready", messages: byRun.get(r.firstSeq) ?? [] };
            return next;
          });
        })
        .catch(fail(pending));
    } else {
      for (const r of pending) {
        fetchStepMessages(id, { fromSeq: r.firstSeq, toSeq: r.lastSeq }, signal, leaf)
          .then((list) => setRunStates((s) => ({ ...s, [r.firstSeq]: { status: "ready", messages: list } })))
          .catch(fail([r]));
      }
    }
  }, [id, leaf, runs, isOpen, runStates]);

  // Si el chat se volvió a importar en vivo, el último tramo pudo crecer: se
  // descarta lo cargado de los tramos que ya no tienen la misma cantidad.
  useEffect(() => {
    setRunStates((s) => {
      const stale = runs.filter((r) => {
        const loaded = s[r.firstSeq];
        return loaded?.status === "ready" && loaded.messages.length !== r.count;
      });
      if (!stale.length) return s;
      const next = { ...s };
      for (const r of stale) delete next[r.firstSeq];
      return next;
    });
  }, [runs]);

  const retry = useCallback((firstSeq: number) => {
    setRunStates(({ [firstSeq]: _, ...rest }) => rest);
  }, []);

  // Salto pendiente: se hace cuando el mensaje del resultado ya está en pantalla.
  // Recién cambiada la versión no se salta: la pantalla queda en las flechas.
  const pendingJump = useRef(!anchoredAtMount.current);
  const jumpKey = useRef([focusSeq, matcher, format, stepsMode]);
  useEffect(() => {
    const key = [focusSeq, matcher, format, stepsMode];
    if (key.some((v, i) => v !== jumpKey.current[i])) pendingJump.current = true;
    jumpKey.current = key;
  }, [focusSeq, matcher, format, stepsMode]);

  // Junta las coincidencias pintadas y, si hay un salto pendiente, va al mensaje del resultado.
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const previous = marks.current;
    marks.current = [...root.querySelectorAll<HTMLElement>("mark[data-match]")];
    setCount(marks.current.length);

    if (!pendingJump.current) {
      // Cambió lo que se ve (se abrió o cerró un tramo): sigue en la misma coincidencia.
      setCurrent((i) => {
        const mark = previous[i];
        return mark ? marks.current.indexOf(mark) : -1;
      });
      return;
    }

    if (focusSeq === null) {
      pendingJump.current = false;
      setMissed(null);
      setCurrent(marks.current.length ? 0 : -1);
      scrollToCurrent.current = true;
      return;
    }

    // Si el resultado está en un tramo de pasos, se espera a que llegue su texto.
    const runState = focusRun && runStates[focusRun.firstSeq];
    if (focusRun && stepsMode !== "hidden" && (!runState || runState.status === "loading")) return;
    pendingJump.current = false;

    const exact = root.querySelector<HTMLElement>(`[data-seq="${focusSeq}"]`);
    const targetEl = exact ?? nearestBefore(root, focusSeq);
    setMissed(exact ? null : focusRun && stepsMode === "hidden" ? "hidden" : "elsewhere");
    if (!targetEl) {
      setCurrent(marks.current.length ? 0 : -1);
      return;
    }
    const first = marks.current.findIndex(
      (m) => targetEl.contains(m) || !!(targetEl.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
    const firstMark = marks.current[first];
    if (exact && firstMark && targetEl.contains(firstMark)) {
      setCurrent(first);
      scrollToCurrent.current = true;
    } else {
      setCurrent(-1);
      scrollToElement(targetEl);
      flash(targetEl);
    }
  }, [items, historyItems, historyOpen, matcher, format, runStates, isOpen, focusSeq, focusRun, stepsMode]);

  // La coincidencia actual se marca y, si se llegó recorriendo o saltando, se lleva al centro.
  useEffect(() => {
    const mark = marks.current[current];
    if (!mark) return;
    mark.dataset["current"] = "";
    if (scrollToCurrent.current) {
      scrollToCurrent.current = false;
      scrollToElement(mark);
    }
    return () => {
      delete mark.dataset["current"];
    };
  }, [current, count]);

  const step = useCallback(
    (delta: number) => {
      scrollToCurrent.current = true;
      setCurrent((i) => (count ? (Math.max(i, delta > 0 ? -1 : 0) + delta + count) % count : -1));
    },
    [count],
  );

  const renderItem = (item: Item) =>
    item.type === "run" ? (
      <StepRunView
        key={`run-${item.run.firstSeq}`}
        run={item.run}
        open={isOpen(item.run)}
        state={runStates[item.run.firstSeq]}
        matcher={matcher}
        onToggle={toggle}
        onRetry={retry}
      />
    ) : (
      <MessageGroup
        key={item.messages[0]?.id}
        role={item.role}
        messages={item.messages}
        continued={item.continued}
        matcher={matcher}
        markdown={format === "all" || (format === "claude" && item.role === "assistant")}
        forks={forks}
        onSwitch={onSwitch}
      />
    );

  return (
    <>
      {matcher && <MatchBar count={count} current={current} onStep={step} missed={missed} />}
      <div ref={container} className="space-y-6">
        {history && historyItems.length > 0 && (
          <section className="previous-history rounded-xl border border-dashed border-stone-300 dark:border-stone-700">
            <button
              onClick={() => setHistoryOpen((o) => !o)}
              aria-expanded={historyOpen}
              className="flex w-full items-baseline gap-2 rounded-xl px-5 py-3 text-left text-sm text-stone-600 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800/60"
            >
              <span aria-hidden className="w-3 shrink-0 text-xs">
                {historyOpen ? "▾" : "▸"}
              </span>
              <span className="min-w-0 flex-1">
                Historia de la sesión anterior: {formatNumber(historyDialogCount)}{" "}
                {historyDialogCount === 1 ? "mensaje" : "mensajes"} de diálogo, copiados al continuarla
              </span>
            </button>
            {historyOpen && (
              <div className="space-y-6 px-2 pt-2 pb-5">
                <p className="px-5 text-xs text-stone-500">
                  Es lo mismo que tiene{" "}
                  <a href={chatHref(history.previous.id)} className="underline">
                    la sesión anterior
                  </a>
                  . Lo nuevo de esta sesión empieza después.
                </p>
                {historyItems.map(renderItem)}
              </div>
            )}
          </section>
        )}
        {history && historyItems.length > 0 && items.length > 0 && (
          <p className="text-center text-xs font-medium tracking-wide text-stone-400 uppercase dark:text-stone-500">
            Acá empieza esta sesión
          </p>
        )}
        {items.map(renderItem)}
      </div>
    </>
  );
}

/** El elemento con posición más cercana antes de `seq` (o el primero), para cuando el exacto no se muestra. */
function nearestBefore(root: HTMLElement, seq: number): HTMLElement | null {
  let nearest: HTMLElement | null = null;
  for (const el of root.querySelectorAll<HTMLElement>("[data-seq]")) {
    if (Number(el.dataset["seq"]) > seq) break;
    nearest = el;
  }
  return nearest ?? root.querySelector<HTMLElement>("[data-seq]");
}

/** Reparte los pasos (en orden) entre sus tramos. */
function splitByRun(runs: StepRun[], messages: StoredMessage[]): Map<number, StoredMessage[]> {
  const byRun = new Map<number, StoredMessage[]>();
  let i = 0;
  for (const m of messages) {
    while (i < runs.length && (runs[i] as StepRun).lastSeq < m.seq) i++;
    const run = runs[i];
    if (!run || run.firstSeq > m.seq) continue;
    const list = byRun.get(run.firstSeq);
    if (list) list.push(m);
    else byRun.set(run.firstSeq, [m]);
  }
  return byRun;
}

interface MatchBarProps {
  count: number;
  current: number;
  onStep: (delta: number) => void;
  /** Por qué el salto no llegó al mensaje exacto del resultado. */
  missed: Missed;
}

/** Barra fija arriba del chat: cuántas coincidencias se ven y botones para recorrerlas (también con F3 y Mayús+F3). */
function MatchBar({ count, current, onStep, missed }: MatchBarProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F3") {
        e.preventDefault();
        onStep(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStep]);

  return (
    <div className="sticky top-0 z-10 -mx-3 mb-6 rounded-b-lg border-b border-stone-200 bg-stone-50/95 px-3 py-2 text-sm text-stone-600 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95 dark:text-stone-400">
      <div className="flex items-center gap-3">
        <span className="tabular-nums" aria-live="polite">
          {count === 0
            ? "No hay coincidencias a la vista"
            : current === -1
              ? `${formatNumber(count)} ${count === 1 ? "coincidencia" : "coincidencias"} a la vista`
              : `Coincidencia ${formatNumber(current + 1)} de ${formatNumber(count)}`}
        </span>
        {count > 0 && (
          <span className="ml-auto flex gap-1">
            <StepButton label="Anterior (Mayús+F3)" onClick={() => onStep(-1)}>
              ↑
            </StepButton>
            <StepButton label="Siguiente (F3)" onClick={() => onStep(1)}>
              ↓
            </StepButton>
          </span>
        )}
      </div>
      {missed && (
        <p className="mt-1 text-xs text-stone-500">
          {missed === "hidden"
            ? "La coincidencia más fuerte está en un paso, y los pasos están ocultos: elegí “Plegados” o “Abiertos” para verla. Te dejo en el diálogo más cercano."
            : "La coincidencia más fuerte está en un mensaje que quedó fuera del hilo (un rewind de Claude Code), y el visor no lo muestra. Te dejo en el mensaje más cercano."}
        </p>
      )}
    </div>
  );
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded px-2 py-0.5 hover:bg-stone-200 dark:hover:bg-stone-800"
    >
      {children}
    </button>
  );
}

/**
 * Lleva el elemento al centro. Los mensajes usan content-visibility: los que
 * estaban fuera de pantalla tienen una altura estimada, y al pintarse corren
 * todo; por eso se repite en el cuadro siguiente.
 */
function scrollToElement(el: HTMLElement) {
  el.scrollIntoView({ block: "center" });
  requestAnimationFrame(() => requestAnimationFrame(() => el.scrollIntoView({ block: "center" })));
}

function flash(el: HTMLElement) {
  el.classList.remove("flash");
  void el.offsetWidth; // reinicia la animación
  el.classList.add("flash");
}

type Item =
  | { type: "group"; role: Role; messages: StoredMessage[]; continued: boolean }
  | { type: "run"; run: StepRun };

/**
 * Junta los mensajes de diálogo seguidos del mismo rol (Claude Code parte una
 * respuesta en varios bloques) y mete los tramos de pasos entre ellos. Si un
 * tramo corta una respuesta, la parte que sigue no repite el encabezado.
 */
function buildItems(messages: StoredMessage[], runs: StepRun[]): Item[] {
  const items: Item[] = [];
  let lastRole: Role | null = null;
  let r = 0;
  for (const m of messages) {
    while (r < runs.length && (runs[r] as StepRun).firstSeq < m.seq) items.push({ type: "run", run: runs[r++] as StepRun });
    const last = items.at(-1);
    if (last?.type === "group" && last.role === m.role) last.messages.push(m);
    else items.push({ type: "group", role: m.role, messages: [m], continued: lastRole === m.role });
    lastRole = m.role;
  }
  while (r < runs.length) items.push({ type: "run", run: runs[r++] as StepRun });
  return items;
}

/** memo: los chats largos tienen miles de grupos y no hace falta repintarlos al recorrer coincidencias. */
const MessageGroup = memo(function MessageGroup({
  role,
  messages,
  continued,
  matcher,
  markdown,
  forks,
  onSwitch,
}: {
  role: Role;
  messages: StoredMessage[];
  continued: boolean;
  matcher: RegExp | null;
  markdown: boolean;
  /** Flechas de versiones, por la posición del mensaje donde van. */
  forks: Map<number, Fork[]>;
  onSwitch: (target: ThreadNode, from: HTMLElement) => void;
}) {
  const isUser = role === "user";
  const switches = (seq: number | undefined) =>
    seq === undefined ? null : forks.get(seq)?.map((fork) => <VersionSwitch key={fork.node.id} fork={fork} onSwitch={onSwitch} />);
  return (
    <section className={isUser ? "rounded-xl bg-stone-200/60 px-5 py-4 dark:bg-stone-800/60" : "px-5"}>
      {!continued && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3">
          <h3
            className={`text-xs font-semibold tracking-wide uppercase ${
              isUser ? "text-stone-500" : "text-indigo-600 dark:text-indigo-400"
            }`}
          >
            {ROLE_LABEL[role]}
          </h3>
          {switches(messages[0]?.seq)}
        </div>
      )}
      <div className="space-y-3">
        {messages.map((m, i) => (
          <div key={m.id} data-seq={m.seq} className="message space-y-3 leading-relaxed break-words">
            {(continued || i > 0) && forks.has(m.seq) && <div className="flex flex-wrap gap-x-3">{switches(m.seq)}</div>}
            {splitPasted(m.text).map((part, i) =>
              part.pasted ? (
                <figure key={i} className="pasted rounded-lg border border-stone-300 bg-stone-50 px-4 py-3 dark:border-stone-700 dark:bg-stone-900">
                  <figcaption className="mb-1.5 text-xs font-semibold tracking-wide text-stone-500 uppercase">Texto pegado</figcaption>
                  <MessageText text={part.text} matcher={matcher} markdown={markdown} />
                </figure>
              ) : (
                <MessageText key={i} text={part.text} matcher={matcher} markdown={markdown} />
              ),
            )}
          </div>
        ))}
      </div>
    </section>
  );
});

/** "‹ 2 / 3 ›": pasa a otra versión de un mensaje editado o de una respuesta regenerada. */
function VersionSwitch({ fork, onSwitch }: { fork: Fork; onSwitch: (target: ThreadNode, from: HTMLElement) => void }) {
  const { siblings, index, node } = fork;
  const total = siblings.length;
  const what = node.role === "user" ? "Editaste este mensaje" : "Claude respondió esto de nuevo";
  const go = (delta: number) => (e: ReactMouseEvent<HTMLButtonElement>) => {
    const target = siblings[index + delta];
    const from = e.currentTarget.closest<HTMLElement>("[data-fork]");
    if (target && from) onSwitch(target, from);
  };
  const button =
    "rounded px-1.5 leading-5 hover:bg-stone-300/70 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-stone-700";
  return (
    <span
      data-fork={node.id}
      className="version-switch inline-flex items-center gap-0.5 text-xs text-stone-500 tabular-nums"
      title={`${what}: hay ${total} versiones. Cada una sigue su propia rama.`}
    >
      <button onClick={go(-1)} disabled={index === 0} aria-label="Versión anterior" className={button}>
        ‹
      </button>
      <span aria-label={`Versión ${index + 1} de ${total}`}>
        {index + 1} / {total}
      </span>
      <button onClick={go(1)} disabled={index === total - 1} aria-label="Versión siguiente" className={button}>
        ›
      </button>
    </span>
  );
}

interface BranchNoticeProps {
  branches: Branches;
  saving: boolean;
  error: string | null;
  /** Fija una rama como principal; null vuelve a la automática. */
  onSave: (leaf: string | null) => void;
  onBackToMain: () => void;
}

/** Qué rama se ve y si es la principal, con los botones para fijarla. */
function BranchNotice({ branches, saving, error, onSave, onBackToMain }: BranchNoticeProps) {
  const other = branches.leaf !== branches.mainLeaf;
  const button =
    "rounded-md border border-current/30 px-2.5 py-1 font-medium hover:bg-white/60 disabled:opacity-50 dark:hover:bg-white/10";
  if (!other && !branches.chosen) return error ? <BranchError error={error} /> : null;
  return (
    <div
      className={`mt-4 rounded-md px-3 py-2 text-sm ${
        other
          ? "bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:text-sky-200"
          : "bg-stone-100 text-stone-600 dark:bg-stone-800/60 dark:text-stone-300"
      }`}
    >
      <p>
        {other
          ? "Estás viendo otra rama, no la principal. La principal es la que cuentan los tokens, la búsqueda en el diálogo y los paquetes."
          : `Esta rama la elegiste como principal el ${fullDate(branches.chosen?.chosenAt ?? null)}. La automática es la del último mensaje.`}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {other ? (
          <>
            <button className={button} disabled={saving} onClick={() => onSave(branches.leaf)}>
              {saving ? "Guardando…" : "Usar esta rama como principal"}
            </button>
            <button className={button} disabled={saving} onClick={onBackToMain}>
              Volver a la principal
            </button>
          </>
        ) : (
          <button className={button} disabled={saving} onClick={() => onSave(null)}>
            {saving ? "Guardando…" : "Volver a la automática"}
          </button>
        )}
      </div>
      {error && <BranchError error={error} />}
    </div>
  );
}

function BranchError({ error }: { error: string }) {
  return (
    <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
      No se pudo guardar la rama: {error}.
    </p>
  );
}

function MessageText({ text, matcher, markdown }: { text: string; matcher: RegExp | null; markdown: boolean }) {
  if (markdown) return <MessageMarkdown text={text} matcher={matcher} />;
  return <div className="whitespace-pre-wrap">{matcher ? <Highlight segments={splitMatches(text, matcher)} /> : text}</div>;
}
