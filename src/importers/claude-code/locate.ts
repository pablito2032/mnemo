import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

export interface SessionFile {
  sessionId: string;
  path: string;
  mtimeMs: number;
  size: number;
}

/** Carpeta donde Claude Code guarda las sesiones (respeta CLAUDE_CONFIG_DIR). */
export function defaultProjectsDir(): string {
  const configDir = process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude");
  return join(configDir, "projects");
}

/**
 * Lista los archivos de sesión `projects/<carpeta>/<sessionId>.jsonl`. Las
 * subcarpetas por sesión (tool-results, subagents) se ignoran por ahora.
 */
export function findSessionFiles(projectsDir: string = defaultProjectsDir()): SessionFile[] {
  let projects: string[];
  try {
    projects = readdirSync(projectsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => join(projectsDir, d.name));
  } catch {
    return [];
  }

  const files: SessionFile[] = [];
  for (const dir of projects) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
      const path = join(dir, entry.name);
      const stat = statSync(path);
      files.push({
        sessionId: basename(entry.name, ".jsonl"),
        path,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
      });
    }
  }
  return files;
}

/**
 * El archivo de sesión en `relativePath` (relativo a projectsDir), si es uno:
 * `<carpeta>/<sessionId>.jsonl` y existe. Lo que está en las subcarpetas de
 * cada sesión da null, igual que en findSessionFiles.
 */
export function sessionFileAt(projectsDir: string, relativePath: string): SessionFile | null {
  const parts = relativePath.split(/[\\/]/).filter(Boolean);
  if (parts.length !== 2 || !parts[1]!.endsWith(".jsonl")) return null;
  const path = join(projectsDir, ...parts);
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  return { sessionId: basename(parts[1]!, ".jsonl"), path, mtimeMs: stat.mtimeMs, size: stat.size };
}
