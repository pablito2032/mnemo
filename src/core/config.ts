import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

export const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..");

/**
 * Carpeta de datos: `data/` del proyecto por defecto, o la que indique
 * MNEMO_DATA_DIR. Ver decisión 0014.
 */
export function getDataDir(): string {
  const dir = process.env["MNEMO_DATA_DIR"] ?? join(PROJECT_ROOT, "data");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDbPath(): string {
  return join(getDataDir(), "mnemo.db");
}

/**
 * Carpeta donde se guardan los paquetes como .md: `paquetes/` dentro de la
 * carpeta de datos, o la que indique MNEMO_PACKS_DIR (decisión 0040).
 */
export function getPacksDir(): string {
  const dir = process.env["MNEMO_PACKS_DIR"] ?? join(getDataDir(), "paquetes");
  mkdirSync(dir, { recursive: true });
  return dir;
}
