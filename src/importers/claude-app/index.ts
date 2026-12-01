import type { Db } from "../../db/connection.ts";
import { adoptClaudeSummaries } from "../../db/summaries.ts";
import {
  getAppExport,
  getLatestAppExportDate,
  getSourceState,
  markMissingConversations,
  saveAppExport,
  upsertConversation,
  upsertProject,
} from "../../db/repository.ts";
import { describeExport, findLatestExportDir, readExport } from "./locate.ts";
import { parseConversation } from "./parse.ts";
import { parseProject } from "./projects.ts";
import { resolvePeriod, type ExportPeriod, type ResolvedPeriod } from "./period.ts";

export type { ExportPeriod } from "./period.ts";

export interface ImportOptions {
  /** Carpeta de una exportación. Por defecto, la más reciente de `data/exportaciones/`. */
  exportDir?: string;
  /** Reprocesa aunque la exportación ya se haya importado sin cambios. */
  force?: boolean;
  /**
   * De qué período es la exportación (decisión 0060). Sin indicarlo, se usa el
   * que se eligió a mano la vez anterior o, si no hubo, se deduce.
   */
  period?: ExportPeriod;
}

export interface ImportReport {
  /** Carpeta leída, o null si no se encontró ninguna exportación. */
  dir: string | null;
  exportedAt: string | null;
  /** Salteada sin leer: es la misma exportación que la última vez. */
  skipped: boolean;
  /** Hay una exportación más nueva ya importada: solo se suman chats que no estaban. */
  older: boolean;
  /** Partes que el manifest menciona y no están en la carpeta. */
  missingParts: string[];
  found: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /** Chats sin ningún mensaje: no se guardan. */
  empty: number;
  projects: number;
  /** Chats guardados que no aparecen en esta exportación (marcados, no borrados). */
  missing: number;
  /** Período de la exportación; null si no se llegó a leer. */
  period: ResolvedPeriod | null;
  /** Chats guardados creados antes del período: no podían venir y no se marcan. */
  outside: number;
  failed: { id: string; error: string }[];
  /** uuid de los chats nuevos o actualizados. */
  changed: string[];
  /** Ids de los chats que se marcaron o desmarcaron como faltantes. */
  toggled: number[];
  /** Resúmenes de Claude guardados o renovados como "Resumen" (decisión 0069). */
  claudeSummaries: number;
}

export function importClaudeApp(db: Db, options: ImportOptions = {}): ImportReport {
  const report: ImportReport = {
    dir: null,
    exportedAt: null,
    skipped: false,
    older: false,
    missingParts: [],
    found: 0,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    empty: 0,
    projects: 0,
    missing: 0,
    period: null,
    outside: 0,
    failed: [],
    changed: [],
    toggled: [],
    claudeSummaries: 0,
  };

  const dir = options.exportDir ?? findLatestExportDir();
  if (!dir) return report;

  const files = describeExport(dir);
  report.dir = files.dir;
  report.exportedAt = files.exportedAt;
  report.missingParts = files.missingParts;

  const stored = getAppExport(db, files.dir);
  // Indicar el período también relee: puede cambiar qué chats faltan.
  if (!options.force && options.period === undefined && stored?.fingerprint === files.fingerprint) {
    report.skipped = true;
    return report;
  }

  const latest = getLatestAppExportDate(db);
  // Al reimportar la misma carpeta, su fecha guardada no cuenta como "más nueva".
  report.older = latest !== null && files.exportedAt < latest && stored?.exportedAt !== latest;

  const content = readExport(files.dir);
  report.found = content.conversations.length;
  const storedPeriod = stored ? { start: stored.periodStart, manual: stored.periodManual } : null;
  const period = resolvePeriod(options.period, storedPeriod, content.conversations, files.exportedAt);
  report.period = period;

  for (const raw of content.conversations) {
    try {
      // Una exportación vieja no pisa lo que trajo una más nueva.
      if (report.older && getSourceState(db, "claude-app", raw.uuid)) {
        report.unchanged++;
        continue;
      }
      const conversation = parseConversation(raw);
      if (conversation.messages.length === 0) {
        report.empty++;
        continue;
      }
      const result = upsertConversation(db, conversation, { path: files.dir, mtimeMs: null, size: null });
      report[result]++;
      if (result === "inserted" || result === "updated") report.changed.push(raw.uuid);
    } catch (error) {
      report.failed.push({ id: raw.uuid, error: error instanceof Error ? error.message : String(error) });
    }
  }

  if (!report.older) {
    for (const raw of content.projects) {
      try {
        upsertProject(db, parseProject(raw));
        report.projects++;
      } catch (error) {
        report.failed.push({ id: raw.uuid, error: error instanceof Error ? error.message : String(error) });
      }
    }
    // Si falta alguna parte de los chats, no se puede saber qué falta de verdad.
    const conversationsIncomplete = files.missingParts.some((p) => p.startsWith("conversations-"));
    if (!conversationsIncomplete) {
      const sinceMs = period.start === null ? null : Date.parse(period.start);
      const marks = markMissingConversations(db, "claude-app", content.conversations.map((c) => c.uuid), sinceMs);
      report.missing = marks.missing;
      report.outside = marks.outside;
      report.toggled = marks.toggled;
    }
  }

  // El resumen que hizo Claude, como "Resumen" de los chats sin uno propio (decisión 0069).
  report.claudeSummaries = adoptClaudeSummaries(db, report.changed);

  saveAppExport(
    db,
    {
      path: files.dir,
      fingerprint: files.fingerprint,
      exportedAt: files.exportedAt,
      periodStart: period.start,
      periodManual: period.manual,
    },
    report.found,
  );
  return report;
}
