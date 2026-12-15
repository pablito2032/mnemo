// Lectura en vivo de OpenCode (decisión 0070): mira `opencode.db` y sus
// archivos `-wal`/`-shm` con fs.watch, y cada tanto compara MAX(time_updated)
// como respaldo. Al cambiar, importa lo nuevo y avisa qué chats entraron.
// Corre dentro del servidor: solo mientras el visor está abierto.

import { existsSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname } from "node:path";
import Database from "better-sqlite3";
import type { LiveOpencodeStatus, SyncEvent } from "../core/api.ts";
import type { Db } from "../db/connection.ts";
import { importOpencodeResilient } from "../importers/opencode/index.ts";
import { defaultOpencodeDbPath } from "../importers/opencode/locate.ts";
import { maxSessionUpdated } from "../importers/opencode/parse.ts";

export interface OpencodeLiveOptions {
  dbPath?: string;
  /** Silencio que se espera después del último cambio. */
  quietMs?: number;
  /** Tope de espera: un DB que se escribe sin parar se importa igual cada tanto. */
  maxWaitMs?: number;
  /** Cada cuánto se compara MAX(time_updated) como respaldo del vigilante. */
  pollMs?: number;
  /** Espera antes de volver a intentar si la base no está o el vigilante falla. */
  retryMs?: number;
}

type Listener = (event: SyncEvent) => void;
type StatusListener = (status: LiveOpencodeStatus) => void;

export class OpencodeLive {
  readonly dbPath: string;
  private readonly quietMs: number;
  private readonly maxWaitMs: number;
  private readonly pollMs: number;
  private readonly retryMs: number;
  private watcher: FSWatcher | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private pendingSince: number | null = null;
  private lastMax: number | null = null;
  private running = false;
  private queued = false;
  private readonly listeners = new Set<Listener>();
  private readonly statusListeners = new Set<StatusListener>();
  private state: Omit<LiveOpencodeStatus, "dbPath"> = { enabled: false, watching: false, error: null, lastSyncAt: null };

  private readonly db: Db;

  constructor(db: Db, options: OpencodeLiveOptions = {}) {
    this.db = db;
    this.dbPath = options.dbPath ?? defaultOpencodeDbPath();
    this.quietMs = options.quietMs ?? 800;
    this.maxWaitMs = options.maxWaitMs ?? 5000;
    this.pollMs = options.pollMs ?? 4000;
    this.retryMs = options.retryMs ?? 30_000;
  }

  status(): LiveOpencodeStatus {
    return { ...this.state, dbPath: this.dbPath };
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

  start(): void {
    if (this.state.enabled) return;
    this.setState({ enabled: true });
    this.open();
  }

  stop(): void {
    if (!this.state.enabled) return;
    this.close();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.setState({ enabled: false, watching: false, error: null });
  }

  private open(): void {
    if (!existsSync(this.dbPath)) {
      this.fail(`No está la base de OpenCode (${this.dbPath})`);
      return;
    }
    try {
      // Se mira la carpeta y no cada archivo: el `-wal` y el `-shm` aparecen y
      // se van solos mientras OpenCode escribe.
      const dir = dirname(this.dbPath);
      const base = basename(this.dbPath);
      const watcher = watch(dir, (_event, filename) => {
        const name = filename?.toString() ?? "";
        if (!name || name === base || name === `${base}-wal` || name === `${base}-shm`) this.schedule();
      });
      watcher.on("error", (err) => this.fail(`El vigilante falló: ${err.message}`));
      this.watcher = watcher;
      this.setState({ watching: true, error: null });
      this.startPolling();
      this.enqueue();
    } catch (err) {
      this.fail(`No se pudo mirar la base: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private close(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
    this.pendingSince = null;
  }

  /** Cierra todo, guarda el error y vuelve a probar en un rato (por ejemplo, si se borró la base). */
  private fail(error: string): void {
    this.close();
    this.setState({ watching: false, error });
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.state.enabled) this.open();
    }, this.retryMs);
  }

  private startPolling(): void {
    this.pollTimer = setInterval(() => this.poll(), this.pollMs);
  }

  /** Respaldo del vigilante: si cambió la última actualización, importa. */
  private poll(): void {
    const max = this.readMaxUpdated();
    if (max === null) return;
    if (this.lastMax === null) {
      this.lastMax = max;
      // La primera importación falló: se reintenta en el próximo ciclo.
      if (this.state.error) this.schedule();
      return;
    }
    if (max !== this.lastMax || this.state.error) this.schedule();
  }

  private readMaxUpdated(): number | null {
    let source: Database.Database | null = null;
    try {
      source = new Database(this.dbPath, { readonly: true, fileMustExist: true });
      // Entre el esquema viejo y el nuevo: las sesiones de hoy solo están en session_v2.
      return maxSessionUpdated(source) ?? 0;
    } catch {
      // Un bloqueo pasa mientras OpenCode escribe: se reintenta en el próximo ciclo.
      return null;
    } finally {
      source?.close();
    }
  }

  /** Espera a que la base quede quieta; si no para, importa igual al llegar al tope. */
  private schedule(): void {
    const now = Date.now();
    if (this.pendingSince === null) this.pendingSince = now;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    const delay = Math.max(0, Math.min(this.quietMs, this.pendingSince + this.maxWaitMs - now));
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.pendingSince = null;
      this.enqueue();
    }, delay);
  }

  private enqueue(): void {
    if (this.running) {
      this.queued = true;
      return;
    }
    this.running = true;
    void this.runOnce();
  }

  private async runOnce(): Promise<void> {
    try {
      await this.importNow();
    } finally {
      this.running = false;
      if (this.queued) {
        this.queued = false;
        this.enqueue();
      }
    }
  }

  private async importNow(): Promise<void> {
    if (!this.state.enabled) return;
    if (!existsSync(this.dbPath)) {
      this.fail(`No está la base de OpenCode (${this.dbPath})`);
      return;
    }
    // La última actualización se toma antes de leer: si entra algo mientras
    // tanto, el polling lo vuelve a disparar.
    const before = this.readMaxUpdated();
    try {
      const report = await importOpencodeResilient(this.db, { dbPath: this.dbPath });
      if (!this.state.enabled) return;
      for (const f of report.failed) console.error(`Lectura en vivo: no se pudo importar ${f.path}: ${f.error}`);
      const failed = report.failed.length > 0 && !report.changed.length;
      this.setState({ error: failed ? (report.failed[0]?.error ?? null) : null });
      // Si falló, no se anota la última actualización: el polling vuelve a probar.
      if (!failed && before !== null) this.lastMax = before;
      if (report.changed.length) this.emit(report.changed);
    } catch (err) {
      console.error("Lectura en vivo: no se pudo importar OpenCode:", err);
      this.setState({ error: err instanceof Error ? err.message : String(err) });
    }
  }

  private emit(sessionIds: string[]): void {
    const find = this.db.prepare(`SELECT id FROM conversations WHERE source = 'opencode' AND external_id = ?`);
    const changed = sessionIds
      .map((s) => (find.get(s) as { id: number } | undefined)?.id)
      .filter((id): id is number => id !== undefined);
    if (!changed.length) return;
    const at = new Date().toISOString();
    this.setState({ lastSyncAt: at });
    for (const listener of this.listeners) listener({ changed, at });
  }

  private setState(changes: Partial<LiveOpencodeStatus>): void {
    this.state = { ...this.state, ...changes };
    const status = this.status();
    for (const listener of this.statusListeners) listener(status);
  }
}
