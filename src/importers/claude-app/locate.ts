import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { getDataDir } from "../../core/config.ts";
import type { RawConversation } from "./parse.ts";
import type { RawProject } from "./projects.ts";

/*
 * Una exportación es una carpeta `data/exportaciones/AAAA-MM-DD/` con un
 * `manifest-*.json` y un ZIP por categoría y parte (`conversations-000.zip`,
 * `projects-000.zip`, `frames-000.zip`, `light_metadata-000.zip`). Una cuenta
 * grande puede traer más partes (`-001`…). Los ZIP se leen en memoria con
 * fflate, sin descomprimir a disco (decisión 0018). También se acepta el
 * formato viejo: un ZIP o la carpeta con `conversations.json` y
 * `projects.json` sueltos.
 *
 * Solo se leen chats y proyectos. `frames` (artefactos publicados) queda para
 * más adelante (decisión 0021) y `light_metadata` (mail, teléfono, IP de cada
 * ingreso) no se lee nunca.
 */

export interface ExportFiles {
  dir: string;
  /** Cambia si cambia cualquier ZIP o JSON de la carpeta. */
  fingerprint: string;
  /** Fecha de la exportación: la del manifest o, si no hay, la del archivo más nuevo. */
  exportedAt: string;
  /** Partes que el manifest menciona y no están en la carpeta. */
  missingParts: string[];
}

export interface ExportContent {
  conversations: RawConversation[];
  projects: RawProject[];
}

interface Manifest {
  created_at?: string;
  data_files?: { filename?: string; category?: string }[];
}

const SKIPPED_CATEGORIES = /^(frames|light_metadata)-\d+\.zip$/;
const WANTED_ENTRY = /^(conversations\.json|projects\.json|projects\/[^/]+\.json)$/;

export function defaultExportsDir(): string {
  return join(getDataDir(), "exportaciones");
}

/** La exportación más reciente: la subcarpeta con el nombre (fecha) más alto. */
export function findLatestExportDir(exportsDir: string = defaultExportsDir()): string | null {
  if (!existsSync(exportsDir)) return null;
  const dirs = readdirSync(exportsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const last = dirs.at(-1);
  return last ? join(exportsDir, last) : null;
}

export function describeExport(dir: string): ExportFiles {
  const absolute = resolve(dir);
  const names = readdirSync(absolute).filter((n) => /\.(zip|json)$/i.test(n)).sort();
  const hash = createHash("sha256");
  let newest = 0;
  for (const name of names) {
    const stat = statSync(join(absolute, name));
    hash.update(`${name}:${stat.size}:${Math.trunc(stat.mtimeMs)}\n`);
    newest = Math.max(newest, stat.mtimeMs);
  }

  const manifest = readManifest(absolute, names);
  const missingParts = (manifest?.data_files ?? [])
    .map((f) => f.filename)
    .filter((f): f is string => typeof f === "string" && !names.includes(f));

  return {
    dir: absolute,
    fingerprint: hash.digest("hex"),
    exportedAt: manifest?.created_at ?? new Date(newest).toISOString(),
    missingParts,
  };
}

export function readExport(dir: string): ExportContent {
  const content: ExportContent = { conversations: [], projects: [] };
  const names = readdirSync(dir).sort();

  for (const name of names) {
    const path = join(dir, name);
    if (name === "conversations.json") content.conversations.push(...parseArray<RawConversation>(readFileSync(path, "utf8")));
    else if (name === "projects.json") content.projects.push(...parseArray<RawProject>(readFileSync(path, "utf8")));
    else if (/\.zip$/i.test(name) && !SKIPPED_CATEGORIES.test(name)) readZip(path, content);
  }
  return content;
}

function readZip(path: string, content: ExportContent): void {
  const entries = unzipSync(readFileSync(path), { filter: (f) => WANTED_ENTRY.test(f.name) });
  for (const [name, data] of Object.entries(entries)) {
    const text = strFromU8(data);
    if (name === "conversations.json") content.conversations.push(...parseArray<RawConversation>(text));
    else if (name === "projects.json") content.projects.push(...parseArray<RawProject>(text));
    else content.projects.push(JSON.parse(text) as RawProject);
  }
}

function parseArray<T>(text: string): T[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error("se esperaba un arreglo JSON");
  return parsed as T[];
}

function readManifest(dir: string, names: string[]): Manifest | null {
  const file = names.find((n) => n.startsWith("manifest-") && n.endsWith(".json"));
  if (!file) return null;
  try {
    return JSON.parse(readFileSync(join(dir, file), "utf8")) as Manifest;
  } catch {
    return null;
  }
}
