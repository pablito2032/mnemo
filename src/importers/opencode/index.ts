import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { Conversation } from "../../core/types.ts";
import type { Db } from "../../db/connection.ts";
import { upsertConversation } from "../../db/repository.ts";
import { defaultOpencodeDbPath } from "./locate.ts";
import { listSessions, parseSession, toIso } from "./parse.ts";

export interface ImportOptions {
  /** Ruta de la base de opencode; por defecto, la de esta PC. */
  dbPath?: string;
  /** Ruta que se guarda como origen cuando se lee una copia (el DB no cambia de lugar). */
  sourcePath?: string;
  /** Relee todas las sesiones, aunque no hayan cambiado. */
  force?: boolean;
  /** Importa también las sesiones archivadas. Por defecto se saltean. */
  includeArchived?: boolean;
}

export interface ImportReport {
  found: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /** No se releyeron: no cambiaron desde la última importación. */
  skipped: number;
  /** Sesiones sin mensajes. */
  empty: number;
  /** Archivadas en OpenCode: se saltean salvo con includeArchived. */
  archived: number;
  failed: { path: string; error: string }[];
  /** Sesiones nuevas o actualizadas, por sessionId. */
  changed: string[];
}

const emptyReport = (): ImportReport => ({
  found: 0,
  inserted: 0,
  updated: 0,
  unchanged: 0,
  skipped: 0,
  empty: 0,
  archived: 0,
  failed: [],
  changed: [],
});

/**
 * Importa las sesiones de opencode leyendo su base SQLite en solo lectura.
 * Si la base no existe, devuelve un reporte vacío (opencode no está instalado).
 * Las sesiones sin cambios se saltean comparando `time_updated`; las
 * archivadas se saltean salvo que se pidan.
 */
export function importOpencode(db: Db, options: ImportOptions = {}): ImportReport {
  const dbPath = options.dbPath ?? defaultOpencodeDbPath();
  const sourcePath = options.sourcePath ?? dbPath;
  const report = emptyReport();

  let stat;
  try {
    stat = statSync(sourcePath);
  } catch {
    return report;
  }
  const file = { path: sourcePath, mtimeMs: stat.mtimeMs, size: stat.size };
  const stored = db.prepare(
    `SELECT updated_at AS updatedAt FROM conversations WHERE source = 'opencode' AND external_id = ?`,
  );

  let source: Database.Database | null = null;
  try {
    source = new Database(dbPath, { readonly: true, fileMustExist: true });
    const sessions = listSessions(source);
    report.found = sessions.length;
    const pending: Conversation[] = [];

    for (const session of sessions) {
      if (!options.includeArchived && session.time_archived !== null && session.time_archived > 0) {
        report.archived++;
        continue;
      }
      const updatedAt = toIso(session.time_updated);
      if (!options.force && updatedAt) {
        const row = stored.get(session.id) as { updatedAt: string | null } | undefined;
        if (row && (row.updatedAt ?? "") >= updatedAt) {
          report.skipped++;
          continue;
        }
      }

      const conversation = parseSession(source, session);
      if (!conversation.messages.length) {
        report.empty++;
        continue;
      }
      pending.push(conversation);
    }

    // Se cierra la fuente antes de escribir en la base propia: no se retiene
    // la lectura de OpenCode más de lo necesario.
    source.close();
    source = null;

    for (const conversation of pending) {
      const result = upsertConversation(db, conversation, file);
      report[result]++;
      if (result === "inserted" || result === "updated") report.changed.push(conversation.externalId);
    }
  } catch (error) {
    report.failed.push({ path: dbPath, error: error instanceof Error ? error.message : String(error) });
  } finally {
    source?.close();
  }
  return report;
}

/** Copia la base de OpenCode a `destPath` con `db.backup()`, sin tocarla. */
export async function backupOpencodeDb(dbPath: string, destPath: string): Promise<void> {
  const source = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    await source.backup(destPath);
  } finally {
    source.close();
  }
}

/** Errores que se pueden resolver leyendo una copia: bloqueo, WAL o `-shm` faltante. */
const SNAPSHOT_ERROR = /SQLITE_BUSY|SQLITE_LOCKED|SQLITE_CANTOPEN|database is locked|unable to open database|disk I\/O|malformed|WAL|shm/i;

const needsSnapshot = (report: ImportReport): boolean => report.failed.some((f) => SNAPSHOT_ERROR.test(f.error));

/** Copia el DB a un temporal; si el backup falla, copia el archivo y sus `-wal`/`-shm`. */
async function snapshotOpencodeDb(dbPath: string): Promise<{ dir: string; path: string }> {
  const dir = mkdtempSync(join(tmpdir(), "mnemo-opencode-"));
  const path = join(dir, "opencode.db");
  try {
    await backupOpencodeDb(dbPath, path);
  } catch {
    copyFileSync(dbPath, path);
    for (const suffix of ["-wal", "-shm"]) {
      const extra = dbPath + suffix;
      if (existsSync(extra)) copyFileSync(extra, path + suffix);
    }
    // Solo en la copia: SQLite recupera el WAL y arma el -shm que falte.
    const copy = new Database(path);
    try {
      copy.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // No era WAL, o no hacía falta.
    }
    copy.close();
  }
  return { dir, path };
}

/**
 * Como importOpencode, pero si la lectura falla por un bloqueo de SQLite, el
 * WAL o un `-shm` faltante, reintenta sobre una copia temporal. Nunca escribe
 * en la base de OpenCode.
 */
export async function importOpencodeResilient(db: Db, options: ImportOptions = {}): Promise<ImportReport> {
  const first = importOpencode(db, options);
  if (!first.failed.length || !needsSnapshot(first)) return first;

  const dbPath = options.dbPath ?? defaultOpencodeDbPath();
  let snapshot: { dir: string; path: string } | null = null;
  try {
    snapshot = await snapshotOpencodeDb(dbPath);
    return importOpencode(db, {
      ...options,
      dbPath: snapshot.path,
      sourcePath: options.sourcePath ?? dbPath,
    });
  } catch (error) {
    return { ...first, failed: [{ path: dbPath, error: error instanceof Error ? error.message : String(error) }] };
  } finally {
    if (snapshot) rmSync(snapshot.dir, { recursive: true, force: true });
  }
}
