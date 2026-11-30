// Pestaña "Grafo" de la pantalla Temas (decisión 0063): cada chat es un nodo
// unido a sus chats más parecidos, con física suave y un panel de ajustes con
// explicaciones, al estilo de la vista de grafo de Obsidian. El motor (d3 y
// canvas) está en ../graph/engine.ts; acá van los paneles.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEFAULT_GRAPH_SETTINGS, GRAPH_RANGES, GRAPH_THRESHOLD_RANGE, type GraphSettings, type TopicGraph } from "../../../src/core/api.ts";
import * as api from "../api.ts";
import { formatNumber } from "../format.ts";
import { assignSlots, toggleColor } from "../graph/colors.ts";
import { GraphEngine, titleOf, type EngineMemory, type GraphNode } from "../graph/engine.ts";

interface Props {
  graph: TopicGraph | null;
  error: string | null;
  onOpenChat: (id: number) => void;
}

/** Espera antes de guardar los ajustes en la base, para no escribir con cada paso del deslizador. */
const SAVE_MS = 400;
/** El panel de ajustes mide w-72 (288 px) y está a 12 px del borde. */
const PANEL_INSET = 288 + 24;

// Lo que se recuerda al ir a un chat (doble clic) y volver: dónde estaba
// cada nodo, la cámara, los temas elegidos, la búsqueda y el panel abierto.
const memory: EngineMemory = { positions: new Map(), transform: null };
let cachedSettings: GraphSettings | null = null;
let savedShown: Set<string> | null = null;
let savedQuery = "";
let savedPanelOpen = true;
let savedSelected: string | null = null;

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
const decimal = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
/** Clave del grupo "Sin tema" en la selección de temas. */
const NO_TOPIC = "";

export function TopicGraphView({ graph, error, onOpenChat }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GraphEngine | null>(null);
  const [settings, setSettings] = useState<GraphSettings>(cachedSettings ?? DEFAULT_GRAPH_SETTINGS);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  /** Temas que se ven, por firma ("" = sin tema); null: todos. */
  const [shown, setShown] = useState<Set<string> | null>(savedShown);
  const [query, setQuery] = useState(savedQuery);
  const [hoverGroup, setHoverGroup] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(savedSelected);
  const [tip, setTip] = useState<{
    node: GraphNode;
    x: number;
    y: number;
  } | null>(null);
  const [stats, setStats] = useState({ chats: 0, links: 0, rev: 0 });
  const [panelOpen, setPanelOpen] = useState(savedPanelOpen);
  const [notice, setNotice] = useState<string | null>(null);
  const [, setThemeRev] = useState(0);

  useEffect(() => void (savedShown = shown), [shown]);
  useEffect(() => void (savedQuery = query), [query]);
  useEffect(() => void (savedPanelOpen = panelOpen), [panelOpen]);
  useEffect(() => void (savedSelected = selected), [selected]);

  // ── Ajustes guardados ──
  useEffect(() => {
    if (cachedSettings) return;
    api.fetchGraphSettings().then(
      (s) => {
        cachedSettings = s;
        setSettings(s);
      },
      (err: unknown) => setSettingsError(err instanceof Error ? err.message : String(err)),
    );
  }, []);
  const pending = useRef<Partial<GraphSettings>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length === 0) return;
    api.saveGraphSettings(patch).then(
      () => setSettingsError(null),
      (err: unknown) => setSettingsError(err instanceof Error ? err.message : String(err)),
    );
  }, []);
  useEffect(() => flush, [flush]);
  const change = useCallback(
    (patch: Partial<GraphSettings>) => {
      setSettings((prev) => (cachedSettings = { ...prev, ...patch }));
      pending.current = { ...pending.current, ...patch };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_MS);
    },
    [flush],
  );
  const resetAll = () => {
    pending.current = {};
    if (timer.current) clearTimeout(timer.current);
    setSettings((cachedSettings = DEFAULT_GRAPH_SETTINGS));
    api.saveGraphSettings(null).then(
      (s) => setSettings((cachedSettings = s)),
      (err: unknown) => setSettingsError(err instanceof Error ? err.message : String(err)),
    );
  };

  // ── Temas ──
  const topics = graph?.topics ?? [];
  const loose = useMemo(() => graph?.nodes.filter((n) => n.topic < 0).length ?? 0, [graph]);
  const slots = useMemo(() => assignSlots(topics, settings), [topics, settings.colored, settings.uncolored]);
  const keyOf = (i: number) => (i < 0 ? NO_TOPIC : (topics[i]?.key ?? NO_TOPIC));
  const groups = useMemo(() => {
    const list = topics
      .map((t, i) => ({
        i,
        key: t.key,
        name: t.name,
        count: t.count,
        accepted: t.accepted,
      }))
      .filter((t) => t.count > 0);
    list.sort((a, b) => b.count - a.count || a.i - b.i);
    if (loose > 0)
      list.push({
        i: -1,
        key: NO_TOPIC,
        name: "Sin tema",
        count: loose,
        accepted: false,
      });
    return list;
  }, [topics, loose]);
  // Al cambiar los temas (deslizador, aceptar), la selección se queda con los que siguen; si no queda ninguno, vuelve a todos.
  useEffect(() => {
    if (!graph || shown === null) return;
    const keys = new Set(groups.map((g) => g.key));
    const kept = new Set([...shown].filter((k) => keys.has(k)));
    if (kept.size === shown.size) return;
    setShown(kept.size === 0 && shown.size > 0 ? null : kept);
  }, [groups]);
  const shownIdx = useMemo(() => {
    if (shown === null) return null;
    return new Set(groups.filter((g) => shown.has(g.key)).map((g) => g.i));
  }, [shown, groups]);

  const toggleTopic = (key: string) =>
    setShown((prev) => {
      const next = new Set(prev ?? groups.map((g) => g.key));
      if (!next.delete(key)) next.add(key);
      return next.size === groups.length ? null : next;
    });
  const solo = (key: string) => setShown((prev) => (prev?.size === 1 && prev.has(key) ? null : new Set([key])));
  const shownName = shown === null ? null : shown.size === 1 ? (groups.find((g) => shown.has(g.key))?.name ?? "") : null;

  // ── Motor ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new GraphEngine(
      canvas,
      {
        onHover: (node, x, y) => setTip(node ? { node, x, y } : null),
        onSelect: (node) => setSelected(node?.key ?? null),
        onOpen: (node) => node.chat && onOpenChat(node.chat.conversationId),
        onRebuild: (chats, links) => setStats((s) => ({ chats, links, rev: s.rev + 1 })),
      },
      memory,
    );
    engineRef.current = engine;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => {
      engine.readColors();
      setThemeRev((n) => n + 1);
    };
    media.addEventListener("change", onTheme);
    return () => {
      media.removeEventListener("change", onTheme);
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const threshold = settings.threshold ?? graph?.threshold ?? 0.8;
  const q = query.trim().toLowerCase();
  // El orden importa: los datos antes que la vista, para que el primer armado ya tenga los dos.
  useEffect(() => {
    if (graph) engineRef.current?.setGraph(graph);
  }, [graph]);
  useEffect(() => {
    engineRef.current?.setView({
      settings,
      threshold,
      shown: shownIdx,
      query: q,
      hoverGroup,
      slots,
      inset: panelOpen ? PANEL_INSET : 0,
    });
  }, [settings, threshold, shownIdx, q, hoverGroup, slots, panelOpen, graph]);
  useEffect(() => {
    engineRef.current?.select(selected);
  }, [selected, stats.rev]);

  const select = (key: string | null, center = false) => {
    setSelected(key);
    engineRef.current?.select(key);
    if (center && key) engineRef.current?.centerOn(key);
  };

  const colorDot = (i: number) => {
    const next = toggleColor(topics, settings, i);
    if (!next) {
      setNotice("Hay hasta 8 temas con color: sacale el color a otro antes.");
      return;
    }
    setNotice(null);
    change(next);
  };

  const engine = engineRef.current;
  const selectedNode = selected && engine?.has(selected) ? selected : null;
  const empty = shown !== null && shown.size === 0;

  return (
    <div className="topic-graph relative h-full min-h-[420px] overflow-hidden bg-(--g-bg)">
      <canvas ref={canvasRef} aria-label="Grafo de los chats unidos por parecido" className="block" />

      {/* Arriba a la izquierda: lo que se ve y el filtro de temas. */}
      <div className="pointer-events-none absolute top-3 left-3 flex max-w-[60%] flex-col items-start gap-1.5">
        <div className="pointer-events-auto rounded-lg border border-stone-200 bg-white/95 px-3 py-1.5 text-xs text-stone-500 shadow-sm dark:border-stone-700 dark:bg-stone-900/95 dark:text-stone-400">
          {graph ? (
            <>
              {plural(stats.chats, "chat", "chats")} · {plural(stats.links, "conexión", "conexiones")} · {graph.embedModel}
            </>
          ) : error ? (
            <span className="text-red-700 dark:text-red-400">No se pudo armar el grafo: {error}</span>
          ) : (
            "Armando el grafo…"
          )}
        </div>
        {shown !== null && (
          <div
            data-testid="grafo-filtro"
            className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-indigo-100 py-0.5 pr-1 pl-3 text-xs text-stone-800 dark:bg-indigo-500/20 dark:text-stone-100"
          >
            <span className="max-w-72 truncate">
              {shownName !== null ? `Solo: ${shownName}` : `${formatNumber(shown.size)} de ${plural(groups.length, "tema", "temas")}`}
            </span>
            <button
              onClick={() => setShown(null)}
              title="Ver todos los temas"
              aria-label="Ver todos los temas"
              className="grid h-5 w-5 place-items-center rounded-full text-stone-500 hover:bg-white/60 dark:hover:bg-stone-800"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {empty && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-stone-500">
          Ningún tema elegido: marcá alguno en «Grupos» o tocá «Ver todos».
        </div>
      )}

      <SettingsPanel
        open={panelOpen}
        onToggle={() => setPanelOpen((o) => !o)}
        settings={settings}
        threshold={threshold}
        startThreshold={graph?.threshold ?? null}
        query={query}
        onQuery={setQuery}
        change={change}
        onReheat={() => engineRef.current?.reheat()}
        onFit={() => engineRef.current?.fit()}
        onResetAll={resetAll}
        edgeColor={engine?.edgeColor() ?? "#78716c"}
        error={settingsError}
      >
        <div className="mt-2 flex items-center gap-2 text-xs">
          <button
            onClick={() => setShown(null)}
            disabled={shown === null}
            className="text-stone-500 underline hover:text-stone-800 disabled:no-underline disabled:opacity-50 dark:hover:text-stone-200"
          >
            Ver todos
          </button>
          <span className="text-stone-300 dark:text-stone-600">·</span>
          <button
            onClick={() => setShown(new Set())}
            disabled={empty}
            className="text-stone-500 underline hover:text-stone-800 disabled:no-underline disabled:opacity-50 dark:hover:text-stone-200"
          >
            Ninguno
          </button>
        </div>
        {notice && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{notice}</p>}
        <ul aria-label="Temas del grafo" className="mt-1 space-y-px">
          {groups.map((g) => {
            const slot = slots.get(g.i);
            const colored = settings.colors && slot !== undefined;
            const on = shown === null || shown.has(g.key);
            const only = shown?.size === 1 && shown.has(g.key);
            return (
              <li
                key={g.key || "sin-tema"}
                onMouseEnter={() => setHoverGroup(g.i)}
                onMouseLeave={() => setHoverGroup(null)}
                className={`group flex items-center gap-1.5 rounded-md px-0.5 text-xs hover:bg-stone-100 dark:hover:bg-stone-800 ${only ? "bg-indigo-50 dark:bg-indigo-500/15" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggleTopic(g.key)}
                  aria-label={`Ver ${g.name}`}
                  title={on ? "Ocultar este tema del grafo" : "Mostrar este tema en el grafo"}
                  className="accent-indigo-600"
                />
                <button
                  onClick={() => g.i >= 0 && colorDot(g.i)}
                  disabled={g.i < 0}
                  title={g.i < 0 ? "Los chats sin tema van en gris" : colored ? "Sacarle el color" : "Darle color"}
                  aria-label={`Color de ${g.name}`}
                  className="grid h-[18px] w-[18px] shrink-0 place-items-center"
                >
                  <i
                    className={`block h-[11px] w-[11px] rounded-full ${colored ? "" : "border-[1.5px] border-dashed border-stone-400"}`}
                    style={colored ? { background: engine?.slotColor(slot) } : undefined}
                  />
                </button>
                <button
                  onClick={(e) => (e.ctrlKey || e.metaKey ? toggleTopic(g.key) : solo(g.key))}
                  title={`${g.name}${g.accepted ? " (aceptado)" : ""}\nClic: solo este tema · Ctrl+clic: sumarlo o sacarlo`}
                  className={`min-w-0 flex-1 truncate py-[3px] text-left ${on ? "" : "text-stone-400 dark:text-stone-500"} ${g.i < 0 ? "italic" : ""}`}
                >
                  {g.name}
                  {g.accepted && <span className="ml-1 text-[10px] text-stone-400">✓</span>}
                </button>
                <span className="text-stone-400 tabular-nums">{g.count}</span>
                <button
                  onClick={() => solo(g.key)}
                  title={only ? "Volver a ver todos los temas" : "Mostrar solo este tema"}
                  className={`rounded border px-1.5 text-[11px] ${only ? "border-indigo-500 text-indigo-600 dark:text-indigo-300" : "border-transparent text-stone-400 group-hover:border-stone-300 hover:text-indigo-600 dark:group-hover:border-stone-600"}`}
                >
                  Solo
                </button>
              </li>
            );
          })}
        </ul>
      </SettingsPanel>

      {selectedNode && engine && graph && (
        <InfoPanel
          key={`${selectedNode}-${stats.rev}`}
          nodeKey={selectedNode}
          engine={engine}
          graph={graph}
          onClose={() => select(null)}
          onPick={(key) => select(key, true)}
          onOpenChat={onOpenChat}
        />
      )}

      {tip && <Tooltip tip={tip} graph={graph} />}
    </div>
  );
}

// ── Paneles ──────────────────────────────────────────────────────────────

function Tooltip({ tip, graph }: { tip: { node: GraphNode; x: number; y: number }; graph: TopicGraph | null }) {
  const { node: n } = tip;
  const t = n.topic >= 0 ? graph?.topics[n.topic] : undefined;
  const x = Math.min(tip.x + 14, window.innerWidth - 310);
  const y = Math.min(tip.y + 14, window.innerHeight - 60);
  return (
    <div
      role="tooltip"
      style={{ left: x, top: y }}
      className="pointer-events-none fixed z-30 max-w-[300px] rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs shadow-lg dark:border-stone-600 dark:bg-stone-900"
    >
      <b className="block font-semibold">{n.kind === "topic" ? n.title : titleOf(n.title)}</b>
      <span className="text-stone-500 dark:text-stone-400">
        {n.kind === "topic" ? `Tema · ${plural(n.count, "chat", "chats")}` : `${t ? t.name : "Sin tema"} · ${plural(n.deg, "conexión", "conexiones")}`}
      </span>
    </div>
  );
}

interface InfoProps {
  nodeKey: string;
  engine: GraphEngine;
  graph: TopicGraph;
  onClose: () => void;
  onPick: (key: string) => void;
  onOpenChat: (id: number) => void;
}

function InfoPanel({ nodeKey, engine, graph, onClose, onPick, onOpenChat }: InfoProps) {
  const near = engine.neighborsOf(nodeKey);
  const isTopic = nodeKey.startsWith("t");
  const topicIndex = isTopic ? Number(nodeKey.slice(1)) : -1;
  const chat = isTopic ? null : graph.nodes.find((n) => `c${n.conversationId}` === nodeKey);
  const topic = isTopic ? graph.topics[topicIndex] : chat && chat.topic >= 0 ? graph.topics[chat.topic] : undefined;
  return (
    <section
      aria-label="Chat elegido en el grafo"
      className="absolute bottom-3 left-3 max-h-[55%] w-[340px] max-w-[calc(100%-24px)] overflow-y-auto rounded-xl border border-stone-200 bg-white px-3.5 py-3 text-xs shadow-lg dark:border-stone-700 dark:bg-stone-900"
    >
      <button
        onClick={onClose}
        aria-label="Cerrar"
        className="absolute top-2 right-2 rounded-md px-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-800 dark:hover:bg-stone-800 dark:hover:text-stone-200"
      >
        ✕
      </button>
      {isTopic && topic ? (
        <>
          <h3 className="pr-6 text-sm font-semibold">{topic.name}</h3>
          <p className="text-stone-500 dark:text-stone-400">
            Tema{topic.accepted ? " aceptado" : ""} · {plural(topic.count, "chat", "chats")}
            {topic.keywords.length > 0 && ` · ${topic.keywords.join(", ")}`}
          </p>
          <ol className="mt-2 list-decimal space-y-0.5 pl-5">
            {near.map(({ node }) => (
              <li key={node.key} className="truncate">
                <button onClick={() => onPick(node.key)} className="hover:text-indigo-600 dark:hover:text-indigo-300">
                  {titleOf(node.title)}
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : chat ? (
        <>
          <h3 className="pr-6 text-sm font-semibold">{titleOf(chat.title)}</h3>
          <p className="text-stone-500 dark:text-stone-400">
            {topic ? topic.name : "Sin tema"}
            {chat.project && ` · ${chat.project}`}
          </p>
          {chat.also && <p className="text-orange-600 dark:text-orange-400">También podría ir en: {chat.also}</p>}
          <p className="mt-2 text-stone-500 dark:text-stone-400">
            {near.length ? "Conexiones (parecido):" : "Sin conexiones con el parecido mínimo de ahora."}
          </p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">
            {near.map(({ node, s }) => (
              <li key={node.key} className="truncate">
                <button onClick={() => onPick(node.key)} className="hover:text-indigo-600 dark:hover:text-indigo-300">
                  {node.kind === "topic" ? `Tema: ${node.title}` : titleOf(node.title)}
                </button>
                {node.kind === "chat" && <span className="text-stone-400 tabular-nums"> · {Math.round(s * 100)} %</span>}
              </li>
            ))}
          </ol>
          <p className="mt-2">
            <button onClick={() => onOpenChat(chat.conversationId)} className="font-medium text-indigo-600 hover:underline dark:text-indigo-300">
              Abrir el chat
            </button>
            <span className="text-stone-400"> (o doble clic en el nodo)</span>
          </p>
        </>
      ) : null}
    </section>
  );
}

interface SettingsProps {
  open: boolean;
  onToggle: () => void;
  settings: GraphSettings;
  threshold: number;
  startThreshold: number | null;
  query: string;
  onQuery: (q: string) => void;
  change: (patch: Partial<GraphSettings>) => void;
  onReheat: () => void;
  onFit: () => void;
  onResetAll: () => void;
  edgeColor: string;
  error: string | null;
  /** La lista de temas, dentro de "Grupos". */
  children: ReactNode;
}

function SettingsPanel(p: SettingsProps) {
  const { settings: s, change } = p;
  const range = (key: keyof typeof GRAPH_RANGES, label: string, help: ReactNode) => (
    <Range label={label} help={help} value={s[key]} {...GRAPH_RANGES[key]} onChange={(v) => change({ [key]: v })} />
  );
  return (
    <aside
      aria-label="Ajustes del grafo"
      className="absolute top-3 right-3 max-h-[calc(100%-24px)] w-72 overflow-y-auto rounded-xl border border-stone-200 bg-white py-1.5 text-xs shadow-lg dark:border-stone-700 dark:bg-stone-900"
    >
      <div className="flex items-center justify-between px-3 pt-0.5 pb-1">
        <b className="text-[13px] font-semibold">Ajustes del grafo</b>
        <span className="flex gap-0.5">
          <button
            onClick={p.onFit}
            title="Encuadrar todo el grafo"
            aria-label="Encuadrar"
            className="rounded-md px-1.5 py-0.5 text-sm text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            ⤢
          </button>
          <button
            onClick={p.onToggle}
            title={p.open ? "Plegar los ajustes" : "Desplegar los ajustes"}
            aria-label={p.open ? "Plegar los ajustes" : "Desplegar los ajustes"}
            aria-expanded={p.open}
            className="rounded-md px-1.5 py-0.5 text-sm text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            ⚙
          </button>
        </span>
      </div>
      {p.error && <p className="px-3 pb-1 text-red-700 dark:text-red-400">No se pudieron guardar los ajustes: {p.error}</p>}
      {p.open && (
        <>
          <Section title="Filtros" open>
            <input
              type="search"
              value={p.query}
              onChange={(e) => p.onQuery(e.target.value)}
              placeholder="Buscar chats por título…"
              aria-label="Buscar chats en el grafo"
              className="mt-1.5 w-full rounded-md border border-stone-300 bg-stone-50 px-2 py-1 outline-none focus:border-indigo-500 dark:border-stone-700 dark:bg-stone-950"
            />
            <Switch
              label="Temas como nodos"
              checked={s.topicNodes}
              onChange={(v) => change({ topicNodes: v })}
              help="Suma un nodo grande por cada tema, unido con línea punteada a todos sus chats, como las etiquetas en el grafo de Obsidian. Sirve para ver de un vistazo qué chats son de cada tema."
            />
            <Switch
              label="Chats sin conexión"
              checked={s.orphans}
              onChange={(v) => change({ orphans: v })}
              help="Son los chats que no tienen ningún otro lo bastante parecido (según «Parecido mínimo», más abajo) y quedan sueltos en el borde. Apagado, se ocultan."
            />
          </Section>

          <Section title="Conexiones" open>
            {range(
              "neighbors",
              "Vecinos por chat",
              <>
                Con cuántos de sus chats más parecidos se une cada chat. Con 3, cada chat busca sus 3 más parecidos y se une con los que pasen el «Parecido
                mínimo». Puede terminar con más líneas, porque otros chats también lo eligen a él.
                <br />
                Más vecinos: más líneas y los grupos se ven más unidos. Menos: aparecen islas más separadas.
              </>,
            )}
            <Range
              label="Parecido mínimo"
              value={p.threshold}
              {...GRAPH_THRESHOLD_RANGE}
              onChange={(v) => change({ threshold: v })}
              help={
                <>
                  Qué tan parecidos tienen que ser dos chats para unirse, de 0 a 1 (1 sería el mismo chat). No compara palabras sueltas: compara de qué trata
                  cada chat, con los mismos vectores que arman los temas. El panel de un chat muestra este valor como porcentaje.
                  <br />
                  Más alto: solo quedan las uniones muy seguras, y más chats quedan sueltos. Más bajo: más líneas, incluso entre chats que se parecen poco.
                  {p.startThreshold !== null && (
                    <> Arranca en {decimal(p.startThreshold)}, el valor con el que casi todos los chats tienen al menos una conexión.</>
                  )}
                </>
              }
            />
            {s.threshold !== null && p.startThreshold !== null && (
              <button onClick={() => change({ threshold: null })} className="mt-1 text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200">
                Volver al de arranque ({decimal(p.startThreshold)})
              </button>
            )}
          </Section>

          <Section title="Grupos" open>
            <Switch
              label="Color por tema"
              checked={s.colors}
              onChange={(v) => change({ colors: v })}
              help={
                <>
                  Pinta los chats de cada tema con su color. Hay hasta 8 colores a la vez, porque con más ya no se distinguen. Tocá el círculo de un tema para
                  darle o sacarle color.
                  <br />
                  Al pasar el mouse por un nombre se iluminan sus chats. La casilla de cada tema lo muestra u oculta: así se ve un grupo de temas. Un clic en el
                  nombre (o «Solo») deja únicamente ese tema, y Ctrl+clic lo suma o lo saca. Se vuelve a todos con «Ver todos» o con la ✕ de arriba a la
                  izquierda.
                </>
              }
            />
            {p.children}
          </Section>

          <Section title="Nodos y selección">
            {range("size", "Tamaño de los nodos", "Agranda o achica todos los nodos por igual. Igual, cada nodo es más grande cuantas más conexiones tiene.")}
            {range(
              "dim",
              "Opacidad de lo demás",
              "Cuánto se sigue viendo el resto del grafo cuando señalás o elegís un chat, buscás algo o pasás por un tema. Con 0 el resto desaparece; con 1 no se apaga nada.",
            )}
            {range(
              "labels",
              "Nombres desde el zoom",
              "Desde qué acercamiento se ven los títulos de los chats. Más bajo: se ven antes. Los nombres de los temas (con «Temas como nodos») y el del chat señalado se ven siempre.",
            )}
            <Switch
              label="Evitar que se pisen"
              checked={s.avoidOverlap}
              onChange={(v) => change({ avoidOverlap: v })}
              help="Si dos nombres se taparían, se muestra solo el más importante: el chat señalado y sus conexiones, lo que buscaste y después los chats con más conexiones. Al acercarte aparecen los demás. Apagado, se ven todos aunque se pisen."
            />
          </Section>

          <Section title="Líneas">
            {range("lineWidth", "Grosor", "El ancho de las líneas. Se mantiene igual en pantalla aunque hagas zoom.")}
            {range(
              "distance",
              "Largo",
              "La distancia que la física intenta dejar entre dos chats unidos. Los más parecidos quedan un poco más cerca que el resto. Más largo: el grafo se abre y se lee mejor; más corto: grupos más compactos.",
            )}
            {range("lineAlpha", "Intensidad", "Qué tan marcadas se ven las líneas. Las de chats más parecidos se ven un poco más fuertes.")}
            <Row
              label="Color"
              help="El color de las líneas. Uno más claro (sobre fondo oscuro) o más oscuro (sobre fondo claro) las hace más notorias. «Restablecer» vuelve al gris de cada modo."
            >
              <input
                type="color"
                value={s.lineColor ?? p.edgeColor}
                onChange={(e) => change({ lineColor: e.target.value })}
                aria-label="Color de las líneas"
                className="h-5 w-8 cursor-pointer rounded border border-stone-300 bg-transparent p-0 dark:border-stone-600"
              />
              <button
                onClick={() => change({ lineColor: null })}
                disabled={s.lineColor === null}
                title="Volver al color del modo claro u oscuro"
                className="rounded-md border border-stone-300 px-2 py-0.5 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:hover:bg-stone-800"
              >
                Restablecer
              </button>
            </Row>
            <Switch
              label="Color de los temas"
              checked={s.lineTopicColors}
              onChange={(v) => change({ lineTopicColors: v })}
              help={
                <>
                  Pinta cada punta de la línea con el color del tema de su chat. Una línea de un solo color une chats del mismo tema; una que pasa de un color a otro une dos temas distintos. Así se ven los cruces entre temas aunque los nodos queden mezclados.
                  <br />
                  Las puntas de los chats sin color usan el color de arriba. Necesita «Color por tema» prendido.
                </>
              }
            />
          </Section>

          <Section title="Fuerzas y movimiento">
            {range(
              "center",
              "Fuerza al centro",
              "Cuánto se juntan todos los nodos hacia el medio. Alto: el grafo queda compacto y redondo. Bajo: los grupos se alejan entre sí.",
            )}
            {range("repel", "Repulsión", "Cuánto se empujan los nodos entre sí. Alto: más espacio entre los nodos. Bajo: se amontonan.")}
            {range(
              "linkStrength",
              "Fuerza de las líneas",
              "Cuánto tira cada línea de los dos chats que une. Alto: los grupos se aprietan. Bajo: las líneas casi no influyen y manda la repulsión.",
            )}
            {range(
              "smooth",
              "Suavidad",
              "Cuánto frena el movimiento, como la fricción. Alto: los nodos se mueven lento y se acomodan sin saltos. Bajo: más rápido y más nervioso.",
            )}
            <button
              onClick={p.onReheat}
              title="Vuelve a acomodar el grafo desde donde está"
              className="mt-2 w-full rounded-md border border-stone-300 py-1 hover:bg-stone-100 dark:border-stone-600 dark:hover:bg-stone-800"
            >
              Reacomodar
            </button>
          </Section>

          <div className="border-t border-stone-200 px-3 pt-2 pb-1 dark:border-stone-700">
            <button
              onClick={p.onResetAll}
              title="Vuelve todos los ajustes del grafo (y los colores de los temas) a los de fábrica"
              className="text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200"
            >
              Restablecer todos los ajustes
            </button>
          </div>
        </>
      )}
    </aside>
  );
}

function Section({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group/sec border-t border-stone-200 px-3 py-1.5 dark:border-stone-700">
      <summary className="cursor-pointer list-none py-0.5 text-xs font-semibold text-stone-600 select-none dark:text-stone-300 [&::-webkit-details-marker]:hidden">
        <span className="inline-block w-3 text-stone-400 group-open/sec:hidden">▸</span>
        <span className="hidden w-3 text-stone-400 group-open/sec:inline-block">▾</span>
        {title}
      </summary>
      {children}
    </details>
  );
}

/** Una fila con su botón "?" que despliega la explicación. */
function Row({ label, help, children }: { label: string; help: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <div className="flex items-center gap-1.5 text-stone-600 dark:text-stone-400">
        <span className="min-w-0 flex-1">{label}</span>
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={`¿Qué es «${label}»?`}
          title="¿Qué es esto?"
          className={`grid h-[17px] w-[17px] shrink-0 place-items-center rounded-full border text-[10px] font-bold ${open ? "border-indigo-500 text-indigo-600 dark:text-indigo-300" : "border-stone-300 text-stone-400 hover:border-indigo-500 hover:text-indigo-600 dark:border-stone-600"}`}
        >
          ?
        </button>
        {children}
      </div>
      {open && <p className="mt-1 rounded-md bg-stone-100 px-2 py-1.5 leading-relaxed text-stone-600 dark:bg-stone-800 dark:text-stone-300">{help}</p>}
    </div>
  );
}

function Range({
  label,
  help,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  help: ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <Row label={label} help={help}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="w-[100px] accent-indigo-600"
      />
      <output className="w-8 text-right text-stone-400 tabular-nums">{decimal(value)}</output>
    </Row>
  );
}

function Switch({ label, help, checked, onChange }: { label: string; help: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={label} help={help}>
      <label className="relative inline-block h-[17px] w-[30px] shrink-0 cursor-pointer">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} className="peer sr-only" />
        <span className="absolute inset-0 rounded-full bg-stone-300 transition-colors peer-checked:bg-indigo-600 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500/40 dark:bg-stone-600 dark:peer-checked:bg-indigo-500" />
        <span className="absolute top-[2px] left-[2px] h-[13px] w-[13px] rounded-full bg-white transition-transform peer-checked:translate-x-[13px]" />
      </label>
    </Row>
  );
}
