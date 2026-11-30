// Lectura en vivo de Claude Code (decisión 0044): mira la carpeta de sesiones
// con fs.watch recursivo y vuelve a importar cada sesión que cambia. Corre
// dentro del servidor, así que solo mientras el visor está abierto; al
// arrancar se pone al día con una importación completa.

import { existsSync, watch, type FSWatcher } from "node:fs";
import type { LiveStatus, SyncEvent } from "../core/api.ts";
import type { Db } from "../db/connection.ts";
import { importClaudeCode, importSessionFile } from "../importers/claude-code/index.ts";
import { defaultProjectsDir, sessionFileAt } from "../importers/claude-code/locate.ts";

export interface LiveOptions {
  projectsDir?: string;
  /** Silencio que se espera después del último cambio de un archivo. */
  quietMs?: number;
  /** Tope de espera: una sesión que se escribe sin parar se importa igual cada tanto. */
  maxWaitMs?: number;
  /** Espera antes de volver a intentar si la carpeta no está o el vigilante falla. */
  retryMs?: number;
}

type Listener = (event: SyncEvent) => void;
type StatusListener = (status: LiveStatus) => void;

/** Archivo con cambios sin importar todavía. */
interface Pending {
  since: number;
  timer: NodeJS.Timeout;
}

/** Pedido de importación completa: cuando el aviso no dice qué archivo cambió. */
const ALL = "*";

export class ClaudeCodeLive {
  readonly projectsDir: string;
  private readonly quietMs: number;
  private readonly maxWaitMs: number;
  private readonly retryMs: number;
  private watcher: FSWatcher | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private readonly pending = new Map<string, Pending>();
  private readonly listeners = new Set<Listener>();
  private readonly statusListeners = new Set<StatusListener>();
  private state: Omit<LiveStatus, "projectsDir"> = { enabled: false, watching: false, error: null, lastSyncAt: null };

  private readonly db: Db;

  constructor(db: Db, options: LiveOptions = {}) {
    this.db = db;
    this.projectsDir = options.projectsDir ?? defaultProjectsDir();
    this.quietMs = options.quietMs ?? 1500;
    this.maxWaitMs = options.maxWaitMs ?? 10_000;
    this.retryMs = options.retryMs ?? 30_000;
  }

  status(): LiveStatus {
    return { ...this.state, projectsDir: this.projectsDir };
  }

  /** Avisa cada vez que se importan chats nuevos o actualizados. Devuelve cómo dejar de escuchar. */
  onSync(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Avisa cada vez que cambia el estado (prendida, mirando, error). */
  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** Se pone al día y empieza a mirar. Si ya estaba prendida, no hace nada. */
  start(): void {
    if (this.state.enabled) return;
    this.setState({ enabled: true });
    this.open();
  }

  stop(): void {
    if (!this.state.enabled) return;
    this.close();
    this.setState({ enabled: false, watching: false, error: null });
  }

  private open(): void {
    if (!existsSync(this.projectsDir)) {
      this.fail(`No está la carpeta de Claude Code (${this.projectsDir})`);
      return;
    }
    try {
      // Primero se abre el vigilante: lo que cambie durante la importación inicial queda en espera.
      const watcher = watch(this.projectsDir, { recursive: true }, (_event, filename) =>
        this.schedule(filename ? filename.toString() : ALL),
      );
      watcher.on("error", (err) => this.fail(`El vigilante falló: ${err.message}`));
      this.watcher = watcher;
      this.setState({ watching: true, error: null });
      this.importAll();
    } catch (err) {
      this.fail(`No se pudo mirar la carpeta: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private close(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
  }

  /** Cierra todo, guarda el error y vuelve a probar en un rato (por ejemplo, si se borró la carpeta). */
  private fail(error: string): void {
    this.close();
    this.setState({ watching: false, error });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.state.enabled) this.open();
    }, this.retryMs);
  }

  /**
   * Espera a que el archivo quede quieto: Claude Code escribe una línea por
   * mensaje, varias por segundo mientras responde. Si no para, lo importa
   * igual al llegar a maxWaitMs, así se ve avanzar una sesión en curso.
   */
  private schedule(relativePath: string): void {
    const parts = relativePath.split(/[\\/]/).filter(Boolean);
    // Una sesión es <carpeta>/<id>.jsonl. Si cambia una carpeta de proyecto
    // (nueva, renombrada) se revisa todo; lo de las subcarpetas de cada sesión
    // (tool-results, subagents) no son sesiones.
    const key =
      relativePath === ALL || parts.length === 1
        ? ALL
        : parts.length === 2 && relativePath.endsWith(".jsonl")
          ? parts.join("/")
          : null;
    if (key === null) return;
    const now = Date.now();
    const previous = this.pending.get(key);
    if (previous) clearTimeout(previous.timer);
    const since = previous?.since ?? now;
    const delay = Math.max(0, Math.min(this.quietMs, since + this.maxWaitMs - now));
    const timer = setTimeout(() => {
      this.pending.delete(key);
      if (key === ALL) this.importAll();
      else this.importOne(key);
    }, delay);
    this.pending.set(key, { since, timer });
  }

  private importOne(relativePath: string): void {
    const file = sessionFileAt(this.projectsDir, relativePath);
    if (!file) return;
    try {
      const { result } = importSessionFile(this.db, file);
      if (result === "inserted" || result === "updated") this.emit([file.sessionId]);
    } catch (err) {
      // Un archivo a medio escribir se vuelve a leer con el próximo cambio.
      console.error(`Lectura en vivo: no se pudo importar ${file.path}:`, err);
    }
  }

  private importAll(): void {
    const report = importClaudeCode(this.db, { projectsDir: this.projectsDir });
    for (const f of report.failed) console.error(`Lectura en vivo: no se pudo importar ${f.path}: ${f.error}`);
    if (report.changed.length) this.emit(report.changed);
  }

  private emit(sessionIds: string[]): void {
    const find = this.db.prepare(`SELECT id FROM conversations WHERE source = 'claude-code' AND external_id = ?`);
    const changed = sessionIds
      .map((s) => (find.get(s) as { id: number } | undefined)?.id)
      .filter((id): id is number => id !== undefined);
    if (!changed.length) return;
    const at = new Date().toISOString();
    this.setState({ lastSyncAt: at });
    for (const listener of this.listeners) listener({ changed, at });
  }

  private setState(changes: Partial<LiveStatus>): void {
    this.state = { ...this.state, ...changes };
    const status = this.status();
    for (const listener of this.statusListeners) listener(status);
  }
}
