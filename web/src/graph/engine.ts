// Motor del grafo de temas (decisión 0063): la física con d3-force, el
// dibujo en <canvas>, el zoom, el arrastre y el mouse. React maneja los
// paneles; este módulo no sabe nada de React.

import {
  drag,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  select,
  zoom,
  zoomIdentity,
  type ForceLink,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
  type ZoomBehavior,
  type ZoomTransform,
} from "d3";
import type { GraphSettings, TopicGraph, TopicGraphNode } from "../../../src/core/api.ts";
import { placeLabels, type LabelBox } from "./labels.ts";

export interface GraphNode extends SimulationNodeDatum {
  /** "c<id>" para un chat, "t<índice>" para un tema. */
  key: string;
  kind: "chat" | "topic";
  /** Índice del tema, o -1 si el chat no tiene. */
  topic: number;
  title: string;
  /** Conexiones con otros chats. */
  deg: number;
  /** Chats del tema (solo en los nodos de tema). */
  count: number;
  /** El chat tal cual lo mandó el servidor (no en los nodos de tema). */
  chat: TopicGraphNode | null;
}

interface GraphLink extends SimulationLinkDatum<GraphNode> {
  source: GraphNode | string;
  target: GraphNode | string;
  s: number;
  kind: "sim" | "topic";
}

/** Lo que decide React y el motor solo dibuja. */
export interface EngineView {
  settings: GraphSettings;
  /** Parecido mínimo que se aplica (el guardado o el de arranque). */
  threshold: number;
  /** Temas que se ven, por índice (-1: los sin tema); null: todos. */
  shown: ReadonlySet<number> | null;
  query: string;
  hoverGroup: number | null;
  /** Lugar de color de cada tema. */
  slots: ReadonlyMap<number, number>;
  /** Ancho que tapa el panel de ajustes a la derecha, para encuadrar sin contarlo. */
  inset: number;
}

export interface EngineCallbacks {
  onHover: (node: GraphNode | null, clientX: number, clientY: number) => void;
  onSelect: (node: GraphNode | null) => void;
  onOpen: (node: GraphNode) => void;
  /** Se rearmaron los nodos y las líneas: cuántos chats y conexiones se ven. */
  onRebuild: (chats: number, links: number) => void;
}

/** Lo que se recuerda al ir a un chat y volver: dónde estaba cada nodo y la cámara. */
export interface EngineMemory {
  positions: Map<string, { x: number; y: number }>;
  transform: { x: number; y: number; k: number } | null;
}

interface Colors {
  bg: string;
  text: string;
  text2: string;
  node: string;
  edge: string;
  accent: string;
  accentRgb: string;
  slots: string[];
}

/** Cuánto se reactiva la física al tocar un ajuste: poco, para que se acomode sin saltos. */
const NUDGE = 0.12;
/** Cuánto sigue la cámara al grupo después de filtrar. */
const FOLLOW_MS = 3500;
/** Tamaño de letra de los nombres, en píxeles de pantalla. */
const FONT_PX = 11;
const FONT = `"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;

export const titleOf = (title: string | null | undefined) => title?.trim() || "Sin título";
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export function hexRgb(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "128,128,128";
  const v = parseInt(m[1]!, 16);
  return `${v >> 16},${(v >> 8) & 255},${v & 255}`;
}
const sameSet = (a: ReadonlySet<number> | null, b: ReadonlySet<number> | null) =>
  a === b || (a !== null && b !== null && a.size === b.size && [...a].every((x) => b.has(x)));

export class GraphEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cb: EngineCallbacks;
  private readonly memory: EngineMemory;
  private graph: TopicGraph | null = null;
  private view: EngineView | null = null;
  private chatNodes: GraphNode[] = [];
  private topicNodes: GraphNode[] = [];
  private nodes: GraphNode[] = [];
  private links: GraphLink[] = [];
  private byKey = new Map<string, GraphNode>();
  private adj = new Map<string, Map<string, number>>();
  /** Los chats de mayor a menor cantidad de conexiones: el orden de prioridad de los nombres. */
  private byDegree: GraphNode[] = [];
  private readonly widths = new Map<string, number>();
  private readonly sim: Simulation<GraphNode, GraphLink>;
  private readonly zoomer: ZoomBehavior<HTMLCanvasElement, unknown>;
  /** Cámara: pantalla = mundo × k + (x, y), con el origen arriba a la izquierda, como la usa d3-zoom. */
  private T: ZoomTransform = zoomIdentity;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private colors: Colors | null = null;
  private hover: GraphNode | null = null;
  private selected: GraphNode | null = null;
  private followUntil = 0;
  private frame = 0;
  private animation = 0;
  private readonly resizer: ResizeObserver;

  constructor(canvas: HTMLCanvasElement, callbacks: EngineCallbacks, memory: EngineMemory) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.cb = callbacks;
    this.memory = memory;
    // Mucha fricción y enfriamiento lento, para que no haya saltos.
    this.sim = forceSimulation<GraphNode, GraphLink>()
      .alphaDecay(0.012)
      .force("charge", forceManyBody<GraphNode>())
      .force(
        "link",
        forceLink<GraphNode, GraphLink>().id((d) => d.key),
      )
      .force("x", forceX<GraphNode>())
      .force("y", forceY<GraphNode>())
      .force("collide", forceCollide<GraphNode>())
      .on("tick", () => {
        this.followCamera();
        this.draw();
      })
      .stop();

    // Si la persona mueve o acerca el grafo, la cámara deja de seguir sola.
    this.zoomer = zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([0.1, 12])
      .on("zoom", (e: { transform: ZoomTransform; sourceEvent: unknown }) => {
        if (e.sourceEvent) {
          this.followUntil = 0;
          cancelAnimationFrame(this.animation);
        }
        this.T = e.transform;
        this.memory.transform = { x: this.T.x, y: this.T.y, k: this.T.k };
        this.schedule();
      });
    const sel = select(canvas);
    sel
      .call(
        drag<HTMLCanvasElement, unknown, { n: GraphNode; x: number; y: number } | null>()
          .subject((e: { x: number; y: number }) => {
            const n = this.hit(e.x, e.y);
            return n ? { n, x: e.x, y: e.y } : null;
          })
          // Al arrastrar, el resto acompaña despacio (alphaTarget bajo).
          .on("start", (e: { active: number; subject: { n: GraphNode } }) => {
            canvas.classList.add("cursor-grabbing");
            if (!e.active) this.sim.alphaTarget(0.08).restart();
            e.subject.n.fx = e.subject.n.x;
            e.subject.n.fy = e.subject.n.y;
          })
          .on("drag", (e: { x: number; y: number; subject: { n: GraphNode } }) => {
            const [wx, wy] = this.toWorld(e.x, e.y);
            e.subject.n.fx = wx;
            e.subject.n.fy = wy;
          })
          .on("end", (e: { active: number; subject: { n: GraphNode } }) => {
            canvas.classList.remove("cursor-grabbing");
            if (!e.active) this.sim.alphaTarget(0);
            e.subject.n.fx = null;
            e.subject.n.fy = null;
          }) as never,
      )
      .call(this.zoomer)
      .on("dblclick.zoom", null);

    canvas.addEventListener("mousemove", this.onMove);
    canvas.addEventListener("mouseleave", this.onLeave);
    canvas.addEventListener("click", this.onClick);
    canvas.addEventListener("dblclick", this.onDblClick);
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement ?? canvas);
    this.readColors();
    this.resize();
    const t = memory.transform;
    if (t) this.setTransform(zoomIdentity.translate(t.x, t.y).scale(t.k));
    else this.setTransform(zoomIdentity.translate(this.W / 2, this.H / 2).scale(0.7));
  }

  destroy(): void {
    this.remember();
    this.sim.stop();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.animation);
    this.resizer.disconnect();
    this.canvas.removeEventListener("mousemove", this.onMove);
    this.canvas.removeEventListener("mouseleave", this.onLeave);
    this.canvas.removeEventListener("click", this.onClick);
    this.canvas.removeEventListener("dblclick", this.onDblClick);
    select(this.canvas).on(".zoom", null).on(".drag", null);
  }

  /** Relee los colores de la página (cambió el modo claro u oscuro). */
  readColors(): void {
    const cs = getComputedStyle(this.canvas);
    const v = (n: string) => cs.getPropertyValue(n).trim();
    const accent = v("--g-accent") || "#4f46e5";
    this.colors = {
      bg: v("--g-bg") || "#fafaf9",
      text: v("--g-text") || "#1c1917",
      text2: v("--g-text-2") || "#57534e",
      node: v("--g-node") || "#a8a29e",
      edge: v("--g-edge") || "#78716c",
      accent,
      accentRgb: hexRgb(accent),
      slots: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--g-c${i}`) || "#888888"),
    };
    this.schedule();
  }

  /** El gris de las líneas del modo actual (para "Restablecer"). */
  edgeColor(): string {
    return this.colors?.edge ?? "#78716c";
  }

  slotColor(slot: number): string {
    return this.colors?.slots[slot] ?? "#888888";
  }

  /** Datos nuevos del servidor: los nodos que ya estaban quedan donde estaban. */
  setGraph(graph: TopicGraph): void {
    this.remember();
    const first = this.graph === null && this.memory.positions.size === 0;
    this.graph = graph;
    this.chatNodes = graph.nodes.map((c) => ({
      key: `c${c.conversationId}`,
      kind: "chat",
      topic: c.topic,
      title: c.title,
      deg: 0,
      count: 0,
      chat: c,
    }));
    this.topicNodes = graph.topics.map((t, i) => ({
      key: `t${i}`,
      kind: "topic",
      topic: i,
      title: t.name,
      deg: 0,
      count: t.count,
      chat: null,
    }));
    if (this.view) {
      this.rebuild(first ? 1 : 0.2);
      if (first) this.followUntil = performance.now() + FOLLOW_MS;
    }
  }

  /** Aplica lo que cambió: rearma, cambia las fuerzas o solo vuelve a dibujar. */
  setView(view: EngineView): void {
    const old = this.view;
    this.view = view;
    if (!this.graph) return;
    const s = view.settings,
      o = old?.settings;
    if (
      !old ||
      !o ||
      o.neighbors !== s.neighbors ||
      old.threshold !== view.threshold ||
      o.topicNodes !== s.topicNodes ||
      o.orphans !== s.orphans ||
      !sameSet(old.shown, view.shown)
    ) {
      const filtered = !!old && !sameSet(old.shown, view.shown);
      const first = !old && this.memory.positions.size === 0;
      this.rebuild(first ? 1 : filtered || o?.topicNodes !== s.topicNodes || o?.orphans !== s.orphans ? 0.25 : NUDGE);
      if (filtered || first) this.followUntil = performance.now() + FOLLOW_MS;
      return;
    }
    if (
      o.size !== s.size ||
      o.distance !== s.distance ||
      o.center !== s.center ||
      o.repel !== s.repel ||
      o.linkStrength !== s.linkStrength ||
      o.smooth !== s.smooth
    ) {
      this.applyForces();
      this.nudge();
    }
    this.schedule();
  }

  /** "Reacomodar": vuelve a mover el grafo desde donde está. */
  reheat(): void {
    this.nudge(0.5);
  }

  select(key: string | null): void {
    this.selected = key ? (this.byKey.get(key) ?? null) : null;
    this.schedule();
  }

  /** Lleva la cámara a un nodo, con una animación corta. */
  centerOn(key: string): void {
    const n = this.byKey.get(key);
    if (!n || n.x === undefined || n.y === undefined) return;
    const k = Math.max(this.T.k, 1.5);
    const inset = this.view?.inset ?? 0;
    this.animateTo(zoomIdentity.translate((this.W - inset) / 2 - n.x * k, this.H / 2 - n.y * k).scale(k));
  }

  /** Encuadra todo lo que se ve. */
  fit(): void {
    const t = this.frameTarget();
    if (t) this.animateTo(zoomIdentity.translate(t.x, t.y).scale(t.k));
  }

  /** Conexiones de un nodo con su parecido, de mayor a menor. */
  neighborsOf(key: string): { node: GraphNode; s: number }[] {
    return [...(this.adj.get(key)?.entries() ?? [])]
      .flatMap(([k, s]) => {
        const node = this.byKey.get(k);
        return node ? [{ node, s }] : [];
      })
      .sort((a, b) => (a.node.kind === b.node.kind ? b.s - a.s : a.node.kind === "topic" ? -1 : 1));
  }

  has(key: string): boolean {
    return this.byKey.has(key);
  }

  // ── Armado ──────────────────────────────────────────────────────────────

  private remember(): void {
    for (const n of this.nodes) if (n.x !== undefined && n.y !== undefined) this.memory.positions.set(n.key, { x: n.x, y: n.y });
  }

  private rebuild(amount = NUDGE): void {
    const graph = this.graph,
      view = this.view;
    if (!graph || !view) return;
    this.remember();
    const s = view.settings;
    const inScope = (topic: number) => view.shown === null || view.shown.has(topic);
    // De cada chat, sus k vecinos más parecidos que pasen el mínimo (dentro del filtro), sin repetir pares.
    const edges = new Map<string, GraphLink>();
    this.chatNodes.forEach((n, i) => {
      if (!inScope(n.topic)) return;
      for (const [j, sim] of graph.nodes[i]!.neighbors.slice(0, s.neighbors)) {
        const other = this.chatNodes[j];
        if (!other || sim < view.threshold || !inScope(other.topic)) continue;
        const a = n.key,
          b = other.key;
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        const before = edges.get(key);
        if (!before || before.s < sim) edges.set(key, { source: a, target: b, s: sim, kind: "sim" });
      }
    });
    const links = [...edges.values()];
    const simCount = links.length;
    if (s.topicNodes)
      for (const n of this.chatNodes)
        if (n.topic >= 0 && inScope(n.topic))
          links.push({
            source: `t${n.topic}`,
            target: n.key,
            s: 0.5,
            kind: "topic",
          });
    const adj = new Map<string, Map<string, number>>();
    const link = (a: string, b: string, sim: number) => {
      let m = adj.get(a);
      if (!m) adj.set(a, (m = new Map()));
      m.set(b, sim);
    };
    for (const l of links) {
      link(l.source as string, l.target as string, l.s);
      link(l.target as string, l.source as string, l.s);
    }
    let nodes = this.chatNodes.filter((n) => inScope(n.topic) && (s.orphans || (adj.get(n.key)?.size ?? 0) > 0));
    if (s.topicNodes) nodes = nodes.concat(this.topicNodes.filter((t) => t.count > 0 && inScope(t.topic)));
    for (const n of nodes) {
      n.deg = [...(adj.get(n.key)?.keys() ?? [])].filter((k) => k[0] === "c").length;
      const old = this.memory.positions.get(n.key);
      if (old && n.x === undefined) {
        n.x = old.x;
        n.y = old.y;
        n.vx = 0;
        n.vy = 0;
      }
    }
    this.nodes = nodes;
    this.links = links;
    this.adj = adj;
    this.byKey = new Map(nodes.map((n) => [n.key, n]));
    this.byDegree = nodes.filter((n) => n.kind === "chat").sort((a, b) => b.deg - a.deg);
    if (this.selected && !this.byKey.has(this.selected.key)) {
      this.selected = null;
      this.cb.onSelect(null);
    } else if (this.selected) this.selected = this.byKey.get(this.selected.key)!;
    if (this.hover && !this.byKey.has(this.hover.key)) this.hover = null;
    this.sim.nodes(nodes);
    this.applyForces();
    this.nudge(amount);
    this.cb.onRebuild(nodes.filter((n) => n.kind === "chat").length, simCount);
  }

  private radius(n: GraphNode): number {
    const size = this.view?.settings.size ?? 1;
    return (n.kind === "topic" ? 7 + 3.2 * Math.sqrt(n.count) : 2 + 2.4 * Math.sqrt(n.deg)) * size;
  }

  private applyForces(): void {
    const view = this.view;
    if (!view) return;
    const s = view.settings;
    this.sim.velocityDecay(s.smooth);
    (this.sim.force("charge") as ReturnType<typeof forceManyBody<GraphNode>>).strength(-s.repel).distanceMax(600);
    (this.sim.force("link") as ForceLink<GraphNode, GraphLink>)
      .links(this.links)
      .distance((l) => (l.kind === "topic" ? s.distance * 1.6 : s.distance * (1.4 - l.s)))
      .strength((l) => (l.kind === "topic" ? s.linkStrength * 0.25 : s.linkStrength * l.s));
    // Con un filtro, las islas de los temas elegidos se juntan: sin líneas entre ellas, quedarían lejos.
    const center = view.shown === null ? s.center : Math.max(s.center, 0.18);
    (this.sim.force("x") as ReturnType<typeof forceX<GraphNode>>).strength(center);
    (this.sim.force("y") as ReturnType<typeof forceY<GraphNode>>).strength(center);
    (this.sim.force("collide") as ReturnType<typeof forceCollide<GraphNode>>).radius((d) => this.radius(d) + 1.5);
  }

  private nudge(amount = NUDGE): void {
    this.sim.alpha(Math.max(this.sim.alpha(), amount)).restart();
  }

  // ── Cámara ──────────────────────────────────────────────────────────────

  private resize(): void {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.W = Math.max(1, box.width);
    this.H = Math.max(1, box.height);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.canvas.style.width = `${this.W}px`;
    this.canvas.style.height = `${this.H}px`;
    this.draw();
  }

  private setTransform(t: ZoomTransform): void {
    select(this.canvas).call(this.zoomer.transform, t);
  }

  private animateTo(target: ZoomTransform): void {
    cancelAnimationFrame(this.animation);
    this.followUntil = 0;
    const from = this.T;
    const start = performance.now();
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    const step = (now: number) => {
      const p = ease(Math.min(1, (now - start) / 750));
      const k = from.k + (target.k - from.k) * p;
      this.setTransform(zoomIdentity.translate(from.x + (target.x - from.x) * p, from.y + (target.y - from.y) * p).scale(k));
      if (p < 1) this.animation = requestAnimationFrame(step);
    };
    this.animation = requestAnimationFrame(step);
  }

  private frameTarget(): { x: number; y: number; k: number } | null {
    const placed = this.nodes.filter((n) => n.x !== undefined && n.y !== undefined);
    if (!placed.length) return null;
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const n of placed) {
      x0 = Math.min(x0, n.x!);
      x1 = Math.max(x1, n.x!);
      y0 = Math.min(y0, n.y!);
      y1 = Math.max(y1, n.y!);
    }
    const inset = this.view?.inset ?? 0;
    const k = Math.max(0.1, Math.min(3, 0.85 * Math.min((this.W - inset) / (x1 - x0 + 80), this.H / (y1 - y0 + 80))));
    return { x: (this.W - inset) / 2 - ((x0 + x1) / 2) * k, y: this.H / 2 - ((y0 + y1) / 2) * k, k };
  }

  /** Al filtrar, la cámara sigue al grupo unos segundos mientras se acomoda, acercándose de a poco. */
  private followCamera(): void {
    if (performance.now() > this.followUntil) return;
    const t = this.frameTarget();
    if (!t) return;
    const a = 0.06,
      T = this.T;
    this.setTransform(zoomIdentity.translate(T.x + (t.x - T.x) * a, T.y + (t.y - T.y) * a).scale(T.k + (t.k - T.k) * a));
  }

  private toWorld(x: number, y: number): [number, number] {
    return [(x - this.T.x) / this.T.k, (y - this.T.y) / this.T.k];
  }

  private hit(x: number, y: number): GraphNode | null {
    const [wx, wy] = this.toWorld(x, y);
    let best: GraphNode | null = null,
      bd = Infinity;
    for (const n of this.nodes) {
      if (n.x === undefined || n.y === undefined) continue;
      const d = Math.hypot(n.x - wx, n.y - wy);
      if (d < this.radius(n) + 4 / this.T.k && d < bd) {
        best = n;
        bd = d;
      }
    }
    return best;
  }

  // ── Mouse ───────────────────────────────────────────────────────────────

  private readonly onMove = (e: MouseEvent) => {
    const n = this.hit(e.offsetX, e.offsetY);
    this.canvas.classList.toggle("cursor-pointer", !!n);
    if (n !== this.hover) {
      this.hover = n;
      this.schedule();
    }
    this.cb.onHover(n, e.clientX, e.clientY);
  };

  private readonly onLeave = () => {
    this.hover = null;
    this.cb.onHover(null, 0, 0);
    this.schedule();
  };

  private readonly onClick = (e: MouseEvent) => {
    const n = this.hit(e.offsetX, e.offsetY);
    this.selected = n;
    this.cb.onSelect(n);
    this.schedule();
  };

  private readonly onDblClick = (e: MouseEvent) => {
    const n = this.hit(e.offsetX, e.offsetY);
    if (n?.kind === "chat") this.cb.onOpen(n);
  };

  // ── Dibujo ──────────────────────────────────────────────────────────────

  /** Dibuja en el próximo cuadro (si la física no está corriendo, que ya dibuja en cada paso). */
  private schedule(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  private labelWidth(n: GraphNode, text: string): number {
    const id = `${n.key}|${text}`;
    let w = this.widths.get(id);
    if (w === undefined) {
      this.ctx.font = `${n.kind === "topic" ? `600 ${FONT_PX * 1.15}` : FONT_PX}px ${FONT}`;
      w = this.ctx.measureText(text).width;
      this.widths.set(id, w);
    }
    return w;
  }

  private draw(): void {
    const C = this.colors,
      view = this.view,
      ctx = this.ctx;
    if (!C) return;
    const { W, H, T } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    if (!view) return;
    const s = view.settings;
    ctx.translate(T.x, T.y);
    ctx.scale(T.k, T.k);
    const f = this.hover ?? this.selected;
    const near = f ? (this.adj.get(f.key) ?? new Map<string, number>()) : null;
    const q = view.query;
    const match = (n: GraphNode) => !!q && titleOf(n.title).toLowerCase().includes(q);
    const groupOn = (n: GraphNode) => view.hoverGroup !== null && n.topic === view.hoverGroup;
    const lit = (n: GraphNode) => (f ? n === f || near!.has(n.key) : view.hoverGroup !== null ? groupOn(n) : q ? match(n) : true);
    const dimming = !!(f || view.hoverGroup !== null || q);
    const eRgb = hexRgb(s.lineColor ?? C.edge);
    const colorOf = (n: GraphNode) => {
      const slot = view.slots.get(n.topic);
      return s.colors && slot !== undefined ? C.slots[slot]! : n.kind === "topic" ? C.text2 : C.node;
    };
    const topicLines = s.colors && s.lineTopicColors;
    const slotRgb = C.slots.map(hexRgb);
    const lineRgb = (n: GraphNode) => {
      const slot = view.slots.get(n.topic);
      return slot !== undefined ? slotRgb[slot]! : eRgb;
    };

    // Líneas: finas en pantalla, más marcadas cuanto más parecidos.
    ctx.lineCap = "round";
    for (const l of this.links) {
      const a = l.source as GraphNode,
        b = l.target as GraphNode;
      if (a.x === undefined || b.x === undefined) continue;
      const on = !!f && (a === f || b === f);
      const base = s.lineAlpha * (0.55 + (l.s - view.threshold) * 2.5);
      const alpha = Math.min(1, Math.max(0, on ? 0.5 + s.lineAlpha : dimming ? base * s.dim : base));
      if (topicLines) {
        // Cada punta con el color de su tema (gris si no tiene): una línea que cambia de color une dos temas.
        const ca = lineRgb(a), cb = lineRgb(b);
        if (ca === cb) ctx.strokeStyle = `rgba(${ca},${alpha})`;
        else {
          const g = ctx.createLinearGradient(a.x, a.y!, b.x, b.y!);
          g.addColorStop(0, `rgba(${ca},${alpha})`);
          g.addColorStop(1, `rgba(${cb},${alpha})`);
          ctx.strokeStyle = g;
        }
      } else ctx.strokeStyle = on ? `rgba(${C.accentRgb},${alpha})` : `rgba(${eRgb},${alpha})`;
      ctx.lineWidth = ((on ? 1.6 : 0.8) * s.lineWidth) / T.k;
      if (l.kind === "topic") ctx.setLineDash([3 / T.k, 3 / T.k]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y!);
      ctx.lineTo(b.x, b.y!);
      ctx.stroke();
      if (l.kind === "topic") ctx.setLineDash([]);
    }
    // Nodos.
    for (const n of this.nodes) {
      if (n.x === undefined || n.y === undefined) continue;
      const r = this.radius(n);
      ctx.globalAlpha = dimming && !lit(n) ? s.dim : 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fillStyle = n === f ? C.accent : colorOf(n);
      ctx.fill();
      if (n.kind === "topic") {
        ctx.lineWidth = 2 / T.k;
        ctx.strokeStyle = C.bg;
        ctx.stroke();
      }
      if (match(n)) {
        ctx.lineWidth = 2.5 / T.k;
        ctx.strokeStyle = C.accent;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 3 / T.k, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    this.drawLabels(f, lit, match, dimming);
  }

  /**
   * Nombres: los temas y el chat en foco siempre; los demás desde cierto zoom.
   * Con "Evitar que se pisen", se ubican por prioridad (el señalado, sus
   * conexiones, lo buscado, después los chats con más conexiones) y se
   * saltea el que taparía a otro.
   */
  private drawLabels(f: GraphNode | null, lit: (n: GraphNode) => boolean, match: (n: GraphNode) => boolean, dimming: boolean): void {
    const C = this.colors!,
      view = this.view!,
      ctx = this.ctx,
      s = view.settings,
      T = this.T;
    const fade = Math.min(1, Math.max(0, (T.k - s.labels) / 0.5));
    const always = (n: GraphNode) => n.kind === "topic" || n === f || (!!f && lit(n) && T.k >= 1.2) || match(n);
    const rank = (n: GraphNode) => (n === f ? 0 : n.kind === "topic" ? 1 : f && lit(n) ? 2 : match(n) ? 3 : 4);
    const ordered = [...this.topicNodes.filter((n) => this.byKey.has(n.key)), ...this.byDegree];
    if (f) ordered.sort((a, b) => rank(a) - rank(b));
    else if (view.query) ordered.sort((a, b) => rank(a) - rank(b));
    const cands: {
      n: GraphNode;
      text: string;
      sx: number;
      sy: number;
      force: boolean;
    }[] = [];
    for (const n of ordered) {
      if (n.x === undefined || n.y === undefined) continue;
      const force = always(n);
      if (!force && fade <= 0) continue;
      if (dimming && !lit(n)) continue;
      const sx = n.x * T.k + T.x;
      const sy = (n.y + this.radius(n)) * T.k + T.y + 3;
      if (sx < -200 || sx > this.W + 200 || sy < -20 || sy > this.H + 20) continue;
      cands.push({
        n,
        text: short(titleOf(n.title), n === f ? 60 : 34),
        sx,
        sy,
        force,
      });
    }
    let show = cands.map(() => true);
    if (s.avoidOverlap) {
      const boxes: LabelBox[] = cands.map((c) => {
        const w = this.labelWidth(c.n, c.text);
        return { x: c.sx - w / 2, y: c.sy, w, h: FONT_PX + 3 };
      });
      show = placeLabels(
        boxes,
        cands.map((c) => c.n === f || c.n.kind === "topic"),
      );
    }
    // Se dibujan en pantalla (sin el zoom), así el tamaño de letra no cambia.
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = C.bg;
    cands.forEach((c, i) => {
      if (!show[i]) return;
      ctx.globalAlpha = c.force ? 1 : fade;
      ctx.font = `${c.n.kind === "topic" ? `600 ${FONT_PX * 1.15}` : FONT_PX}px ${FONT}`;
      ctx.strokeText(c.text, c.sx, c.sy);
      ctx.fillStyle = c.n === f ? C.accent : C.text;
      ctx.fillText(c.text, c.sx, c.sy);
    });
    ctx.globalAlpha = 1;
  }
}
