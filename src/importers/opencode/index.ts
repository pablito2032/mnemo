import { statSync } from "node:fs";
import Database from "better-sqlite3";
import type { Db } from "../../db/connection.ts";
import { upsertConversation, type UpsertResult } from "../../db/repository.ts";
import { defaultOpencodeDbPath } from "./locate.ts";
import { listSessions, parseSession, toIso } from "./parse.ts";

export interface ImportOptions {
  /** Ruta de la base de opencode; por defecto, la de esta PC. */
  dbPath?: string;
  /** Relee todas las sesiones, aunque no hayan cambiado. */
  force?: boolean;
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
  failed: { path: string; error: string }[];
  /** Sesiones nuevas o actualizadas, por sessionId. */
  changed: string[];
}

/**
 * Importa las sesiones de opencode leyendo su base SQLite en solo lectura.
 * Si la base no existe, devuelve un reporte vacío (opencode no está instalado).
 * Las sesiones sin cambios se saltean comparando `time_updated`.
 */
export function importOpencode(db: Db, options: ImportOptions = {}): ImportReport {
  const dbPath = options.dbPath ?? defaultOpencodeDbPath();
  const report: ImportReport = {
    found: 0,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    skipped: 0,
    empty: 0,
    failed: [],
    changed: [],
  };

  let stat;
  try {
    stat = statSync(dbPath);
  } catch {
    return report;
  }
  const file = { path: dbPath, mtimeMs: stat.mtimeMs, size: stat.size };
  const stored = db.prepare(
    `SELECT updated_at AS updatedAt FROM conversations WHERE source = 'opencode' AND external_id = ?`,
  );

  let source: Database.Database | null = null;
  try {
    source = new Database(dbPath, { readonly: true, fileMustExist: true });
    const sessions = listSessions(source);
    report.found = sessions.length;

    for (const session of sessions) {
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

      const result = upsertConversation(db, conversation, file) as UpsertResult;
      report[result]++;
      if (result === "inserted" || result === "updated") report.changed.push(session.id);
    }
  } catch (error) {
    report.failed.push({ path: dbPath, error: error instanceof Error ? error.message : String(error) });
  } finally {
    source?.close();
  }
  return report;
}
