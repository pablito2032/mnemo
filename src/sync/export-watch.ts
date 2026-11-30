// Vigilancia de Descargas (decisión 0045): cuando termina de bajar una
// exportación oficial de Claude (el manifest y todas sus partes), la pasa a
// data/exportaciones/AAAA-MM-DD/ moviéndola o copiándola, según el ajuste, y
// la importa. Corre dentro del servidor, igual que la lectura en vivo de
// Claude Code (0044): fs.watch sobre la carpeta, más una mirada cada minuto
// por si un aviso se pierde.

import { existsSync, readdirSync, watch, type FSWatcher } from "node:fs";
import type { ExportImportResult, ExportWatchStatus, PendingExport, SyncEvent } from "../core/api.ts";
import type { Db } from "../db/connection.ts";
import { hasAppExportFrom } from "../db/repository.ts";
import { getExportAction } from "../db/settings.ts";
import { defaultExportsDir } from "../importers/claude-app/locate.ts";
import { importClaudeApp, type ExportPeriod, type ImportReport } from "../importers/claude-app/index.ts";
import { defaultDownloadsDir } from "./downloads-dir.ts";
import { exportDirFor, findManifests, locateParts, transferExport, type LocatedExport } from "./export-files.ts";

export interface ExportWatchOptions {
  downloadsDir?: string;
  exportsDir?: string;
  /** Tiempo que todo tiene que quedar quieto antes de importar. */
  quietMs?: number;
  /** Cada cuánto se mira la carpeta aunque no llegue ningún aviso. */
  pollMs?: number;
  /** Espera antes de volver a intentar si la carpeta no está o el vigilante falla. */
  retryMs?: number;
}

/** Los links de descarga vencen 24 horas después de creada la exportación. */
const LINK_LIFETIME_MS = 24 * 60 * 60_000;

type Listener = (event: SyncEvent) => void;
type StatusListener = (status: ExportWatchStatus) => void;

export class ExportWatch {
  readonly downloadsDir: string;
  readonly exportsDir: string;
  private readonly quietMs: number;
  private readonly pollMs: number;
  private readonly retryMs: number;
  private readonly db: Db;
  private watcher: FSWatcher | null = null;
  private scanTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  /** La firma de la última mirada en que no faltaba nada, y cuándo se vio por primera vez. */
  private settled: { signature: string; since: number } | null = null;
  /** created_at de las exportaciones que fallaron ya pasadas a su carpeta: no se reintentan solas. */
  private readonly failed = new Set<string>();
  private readonly listeners = new Set<Listener>();
  private readonly statusListeners = new Set<StatusListener>();
  private state: Pick<ExportWatchStatus, "enabled" | "watching" | "error" | "pending" | "last"> = {
    enabled: false,
    watching: false,
    error: null,
    pending: null,
    last: null,
  };

  constructor(db: Db, options: ExportWatchOptions = {}) {
    this.db = db;
    this.downloadsDir = options.downloadsDir ?? defaultDownloadsDir();
    this.exportsDir = options.exportsDir ?? defaultExportsDir();
    this.quietMs = options.quietMs ?? 3000;
    this.pollMs = options.pollMs ?? 60_000;
    this.retryMs = options.retryMs ?? 30_000;
  }

  status(): ExportWatchStatus {
    return { ...this.state, downloadsDir: this.downloadsDir, exportsDir: this.exportsDir, action: getExportAction(this.db) };
  }

  /** Avisa con los chats que importó. Devuelve cómo dejar de escuchar. */
  onSync(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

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
    this.setState({ enabled: false, watching: false, error: null, pending: null });
  }

  /** Para avisar a la interfaz que cambió el ajuste de mover o copiar. */
  refreshStatus(): void {
    this.setState({});
  }

  /**
   * Importa la exportación pendiente con las partes que haya: para cuando
   * una no llega (venció el link o se canceló la descarga). Devuelve el
   * resultado, o null si no hay ninguna pendiente.
   */
  importNow(): ExportImportResult | null {
    const located = this.locate(true);
    if (!located) return null;
    return this.process(located);
  }

  /**
   * Corrige el período de la última exportación importada y vuelve a marcar
   * los faltantes (decisión 0060). Devuelve el resultado actualizado, o null
   * si no hay ninguna importada desde que arrancó el servidor.
   */
  setPeriod(period: ExportPeriod): ExportImportResult | null {
    const last = this.state.last;
    if (!last?.dir || last.error) return null;
    const report = importClaudeApp(this.db, { exportDir: last.dir, period });
    const result: ExportImportResult = { ...last, ...periodFields(report) };
    // Cambian las marcas de faltante: la lista y el chat abierto se actualizan sin recargar.
    this.emit(report, new Date().toISOString());
    this.setState({ last: result });
    return result;
  }

  private open(): void {
    if (!existsSync(this.downloadsDir)) {
      this.fail(`No está la carpeta de Descargas (${this.downloadsDir})`);
      return;
    }
    try {
      const watcher = watch(this.downloadsDir, () => this.schedule(this.quietMs));
      watcher.on("error", (err) => this.fail(`El vigilante falló: ${err.message}`));
      this.watcher = watcher;
      this.pollTimer = setInterval(() => this.scan(), this.pollMs);
      this.setState({ watching: true, error: null });
      this.scan();
    } catch (err) {
      this.fail(`No se pudo mirar la carpeta: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private close(): void {
    this.watcher?.close();
    this.watcher = null;
    for (const timer of [this.scanTimer, this.retryTimer]) if (timer) clearTimeout(timer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.scanTimer = this.retryTimer = this.pollTimer = null;
    this.settled = null;
  }

  private fail(error: string): void {
    this.close();
    this.setState({ watching: false, error });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.state.enabled) this.open();
    }, this.retryMs);
  }

  /** Vuelve a mirar dentro de `ms`. Mientras bajan, los avisos llegan seguidos: se juntan en una mirada. */
  private schedule(ms: number): void {
    if (this.scanTimer) clearTimeout(this.scanTimer);
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scan();
    }, ms);
  }

  /** La exportación más nueva de Descargas que todavía no se importó, con sus partes. */
  private locate(retryFailed = false): LocatedExport | null {
    const names = readdirSync(this.downloadsDir);
    const manifest = findManifests(this.downloadsDir, names).find(
      (m) => !hasAppExportFrom(this.db, m.createdAt) && (retryFailed || !this.failed.has(m.createdAt)),
    );
    return manifest ? locateParts(this.downloadsDir, names, manifest) : null;
  }

  private scan(): void {
    if (!this.state.watching) return;
    let located: LocatedExport | null;
    try {
      located = this.locate();
    } catch (err) {
      this.fail(`No se pudo leer la carpeta: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!located) {
      this.settled = null;
      if (this.state.pending) this.setState({ pending: null });
      return;
    }

    if (located.missing.length) {
      this.settled = null;
      this.setState({ pending: pendingOf(located) });
      return;
    }

    // Están todas: se importa cuando nada cambió durante quietMs, por si el
    // navegador todavía está cerrando el último archivo.
    const now = Date.now();
    if (this.settled?.signature !== located.signature) {
      this.settled = { signature: located.signature, since: now };
      this.setState({ pending: pendingOf(located) });
      this.schedule(this.quietMs);
      return;
    }
    const left = this.settled.since + this.quietMs - now;
    if (left > 0) {
      this.schedule(left);
      return;
    }
    this.process(located);
  }

  private process(located: LocatedExport): ExportImportResult {
    const action = getExportAction(this.db);
    const result: ExportImportResult = {
      at: new Date().toISOString(),
      exportedAt: located.manifest.createdAt,
      dir: null,
      action,
      inserted: 0,
      updated: 0,
      missing: 0,
      periodStart: null,
      periodManual: false,
      outside: 0,
      missingParts: located.missing,
      leftover: [],
      error: null,
    };
    try {
      const target = exportDirFor(this.exportsDir, located.manifest.createdMs);
      result.leftover = transferExport(located, target, action);
      result.dir = target;
      const report = importClaudeApp(this.db, { exportDir: target });
      Object.assign(result, periodFields(report));
      result.inserted = report.inserted;
      result.updated = report.updated;
      for (const f of report.failed) console.error(`Exportación: no se pudo importar el chat ${f.id}: ${f.error}`);
      this.emit(report, result.at);
    } catch (err) {
      result.error = err instanceof Error ? err.message : String(err);
      // Si ya quedó en su carpeta, reintentar solo armaría otra copia: se reintenta con "Importar ahora".
      if (result.dir) this.failed.add(located.manifest.createdAt);
      console.error("Exportación: no se pudo importar:", err);
    }
    this.settled = null;
    this.setState({ pending: result.error ? pendingOf(located) : null, last: result });
    return result;
  }

  /** Avisa con los chats nuevos o actualizados y con los que cambiaron de marca de faltante. */
  private emit(report: Pick<ImportReport, "changed" | "toggled">, at: string): void {
    const find = this.db.prepare(`SELECT id FROM conversations WHERE source = 'claude-app' AND external_id = ?`);
    const ids = report.changed
      .map((u) => (find.get(u) as { id: number } | undefined)?.id)
      .filter((id): id is number => id !== undefined);
    const changed = [...new Set([...ids, ...report.toggled])];
    if (!changed.length) return;
    for (const listener of this.listeners) listener({ changed, at });
  }

  private setState(changes: Partial<typeof this.state>): void {
    this.state = { ...this.state, ...changes };
    const status = this.status();
    for (const listener of this.statusListeners) listener(status);
  }
}

function periodFields(report: ImportReport): Pick<ExportImportResult, "missing" | "periodStart" | "periodManual" | "outside"> {
  return {
    missing: report.missing,
    periodStart: report.period?.start ?? null,
    periodManual: report.period?.manual ?? false,
    outside: report.outside,
  };
}

function pendingOf(located: LocatedExport): PendingExport {
  return {
    manifest: located.manifest.file,
    exportedAt: located.manifest.createdAt,
    received: located.received.map((p) => p.filename),
    missing: located.missing,
    expiresAt: new Date(located.manifest.createdMs + LINK_LIFETIME_MS).toISOString(),
  };
}
