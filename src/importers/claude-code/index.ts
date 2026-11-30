import { readFileSync } from "node:fs";
import type { Db } from "../../db/connection.ts";
import { getSourceState, upsertConversation, type UpsertResult } from "../../db/repository.ts";
import { defaultProjectsDir, findSessionFiles, type SessionFile } from "./locate.ts";
import { parseSession } from "./parse.ts";

export interface ImportOptions {
  projectsDir?: string;
  /** Reprocesa aunque el archivo no haya cambiado. */
  force?: boolean;
}

export interface ImportReport {
  found: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /** Salteados sin leer: mismo tamaño y fecha que en la última importación. */
  skipped: number;
  /** Sesiones sin ningún mensaje (por ejemplo, abiertas y cerradas). */
  empty: number;
  invalidLines: number;
  failed: { path: string; error: string }[];
  /** Sesiones nuevas o actualizadas, por sessionId. */
  changed: string[];
}

export type FileResult = UpsertResult | "skipped" | "empty";

/**
 * Importa una sesión. Sin force, saltea el archivo si tiene el mismo tamaño y
 * fecha que en la última importación. Si falla la lectura, tira el error.
 */
export function importSessionFile(db: Db, file: SessionFile, force = false): { result: FileResult; invalidLines: number } {
  const stored = getSourceState(db, "claude-code", file.sessionId);
  if (
    !force &&
    stored?.sourcePath === file.path &&
    stored.sourceSize === file.size &&
    stored.sourceMtimeMs === Math.trunc(file.mtimeMs)
  ) {
    return { result: "skipped", invalidLines: 0 };
  }

  const { conversation, invalidLines } = parseSession(file.sessionId, readFileSync(file.path, "utf8"));
  if (conversation.messages.length === 0) return { result: "empty", invalidLines };
  return { result: upsertConversation(db, conversation, file), invalidLines };
}

export function importClaudeCode(db: Db, options: ImportOptions = {}): ImportReport {
  const files = findSessionFiles(options.projectsDir ?? defaultProjectsDir());
  const report: ImportReport = {
    found: files.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    skipped: 0,
    empty: 0,
    invalidLines: 0,
    failed: [],
    changed: [],
  };

  for (const file of files) {
    try {
      const { result, invalidLines } = importSessionFile(db, file, options.force);
      report.invalidLines += invalidLines;
      report[result]++;
      if (result === "inserted" || result === "updated") report.changed.push(file.sessionId);
    } catch (error) {
      report.failed.push({ path: file.path, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return report;
}
