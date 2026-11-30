// Cómo se reconoce en Descargas una exportación oficial de Claude (decisión
// 0045). La exportación llega en varios archivos, cada uno con su link: un
// `manifest-<id>.json` que lista las partes y un ZIP por categoría y parte
// (`conversations-000.zip`, `projects-000.zip`, `frames-000.zip`,
// `light_metadata-000.zip`). Se bajan de a uno, con minutos de diferencia.
//
// Los nombres de los ZIP se repiten en cada exportación: si quedó uno viejo,
// el navegador baja el nuevo como `conversations-000 (1).zip`. Por eso cada
// parte se busca con y sin el "(n)" y solo vale si se bajó después de que se
// creó la exportación. Un archivo a medio bajar no cuenta: Edge y Chrome lo
// guardan como `.crdownload` y le ponen el nombre final al terminar; Firefox
// deja el nombre final vacío y escribe al lado un `.part`. A los ZIP además se
// les busca el cierre (el registro de fin del directorio central).

import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, unlinkSync } from "node:fs";
import { basename, extname, join } from "node:path";
import type { ExportAction } from "../core/api.ts";

export interface ManifestInfo {
  /** Nombre del archivo en Descargas. */
  file: string;
  path: string;
  /** created_at del manifest, tal cual (es la fecha con que se guarda la exportación). */
  createdAt: string;
  createdMs: number;
  /** Nombres de las partes que lista el manifest. */
  parts: string[];
}

export interface LocatedPart {
  /** Nombre que le da el manifest. */
  filename: string;
  /** Archivo encontrado en Descargas (puede tener un "(n)"). */
  path: string;
}

export interface LocatedExport {
  manifest: ManifestInfo;
  received: LocatedPart[];
  missing: string[];
  /** Nombres, tamaños y fechas de todo: si no cambia entre dos miradas, terminó de bajar. */
  signature: string;
}

/**
 * Margen para la fecha de las partes: el created_at es la hora del servidor
 * y el reloj de la PC puede estar corrido.
 */
const CLOCK_SLACK_MS = 10 * 60_000;

const MANIFEST = /^manifest-.+\.json$/i;

/** Los manifests que se pueden leer, el más nuevo primero. */
export function findManifests(dir: string, names: string[]): ManifestInfo[] {
  const found: ManifestInfo[] = [];
  for (const file of names) {
    if (!MANIFEST.test(file)) continue;
    const path = join(dir, file);
    try {
      const raw = JSON.parse(readFileSync(path, "utf8")) as { created_at?: unknown; data_files?: { filename?: unknown }[] };
      const createdMs = typeof raw.created_at === "string" ? Date.parse(raw.created_at) : NaN;
      const parts = (raw.data_files ?? []).map((f) => f.filename).filter((f): f is string => typeof f === "string" && f === basename(f));
      if (Number.isNaN(createdMs) || !parts.length) continue;
      found.push({ file, path, createdAt: raw.created_at as string, createdMs, parts });
    } catch {
      // A medio bajar o no es un manifest de Claude: se vuelve a mirar con el próximo cambio.
    }
  }
  return found.sort((a, b) => b.createdMs - a.createdMs);
}

/** Busca en Descargas cada parte del manifest, ya bajada entera. */
export function locateParts(dir: string, names: string[], manifest: ManifestInfo): LocatedExport {
  const received: LocatedPart[] = [];
  const missing: string[] = [];
  const signature: string[] = [stamp(manifest.path, manifest.file)];
  const present = new Set(names);

  for (const filename of manifest.parts) {
    const ext = extname(filename);
    const pattern = new RegExp(`^${escapeRegExp(filename.slice(0, filename.length - ext.length))}(?: \\(\\d+\\))?${escapeRegExp(ext)}$`, "i");
    let best: { path: string; mtimeMs: number; name: string } | null = null;
    for (const name of names) {
      if (!pattern.test(name) || present.has(`${name}.part`)) continue;
      const path = join(dir, name);
      const stat = statSync(path, { throwIfNoEntry: false });
      if (!stat?.isFile() || stat.size === 0 || stat.mtimeMs < manifest.createdMs - CLOCK_SLACK_MS) continue;
      if (/\.zip$/i.test(name) && !hasZipEnd(path, stat.size)) continue;
      if (!best || stat.mtimeMs > best.mtimeMs) best = { path, mtimeMs: stat.mtimeMs, name };
    }
    if (best) {
      received.push({ filename, path: best.path });
      signature.push(stamp(best.path, best.name));
    } else missing.push(filename);
  }
  return { manifest, received, missing, signature: signature.join("\n") };
}

function stamp(path: string, name: string): string {
  const stat = statSync(path, { throwIfNoEntry: false });
  return `${name}:${stat?.size ?? -1}:${Math.trunc(stat?.mtimeMs ?? -1)}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Un ZIP termina con el registro de fin del directorio central (PK\x05\x06),
 * en los últimos 22 bytes más un comentario de hasta 64 KB. Si no está, el
 * archivo está cortado. Se lee solo la cola: frames pesa decenas de MB.
 */
export function hasZipEnd(path: string, size: number = statSync(path).size): boolean {
  const length = Math.min(size, 22 + 0xffff);
  if (length < 22) return false;
  const buffer = Buffer.alloc(length);
  const fd = openSync(path, "r");
  try {
    readSync(fd, buffer, 0, length, size - length);
  } finally {
    closeSync(fd);
  }
  for (let i = length - 22; i >= 0; i--) {
    if (buffer[i] === 0x50 && buffer[i + 1] === 0x4b && buffer[i + 2] === 0x05 && buffer[i + 3] === 0x06) return true;
  }
  return false;
}

/** Fecha local AAAA-MM-DD de un instante, para el nombre de la carpeta. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `exportaciones/AAAA-MM-DD`, o `AAAA-MM-DD-2`, `-3`… si ya hay una ese día. */
export function exportDirFor(exportsDir: string, createdMs: number): string {
  const day = localDay(createdMs);
  let dir = join(exportsDir, day);
  for (let n = 2; existsSync(dir); n++) dir = join(exportsDir, `${day}-${n}`);
  return dir;
}

/**
 * Pasa el manifest y las partes a `target`, con el nombre que da el manifest
 * (sin el "(n)"). Primero copia todo; si algo falla, borra lo copiado y no
 * toca Descargas. Al mover, recién después borra los originales. Copiar y
 * borrar en lugar de renombrar: Descargas suele estar en otro disco.
 * Devuelve los originales que no se pudieron borrar.
 */
export function transferExport(located: LocatedExport, target: string, action: ExportAction): string[] {
  const files = [{ from: located.manifest.path, name: located.manifest.file }, ...located.received.map((p) => ({ from: p.path, name: p.filename }))];
  mkdirSync(target, { recursive: true });
  try {
    for (const f of files) copyFileSync(f.from, join(target, f.name));
  } catch (err) {
    rmSync(target, { recursive: true, force: true });
    throw err;
  }
  if (action === "copy") return [];
  const leftover: string[] = [];
  for (const f of files) {
    try {
      unlinkSync(f.from);
    } catch {
      leftover.push(f.from);
    }
  }
  return leftover;
}
