// Limpieza de paquetes (decisión 0056): borrar varios de una vez y, si se
// elige, los .md que quedaron en la carpeta de los paquetes al abrirlos
// "como archivo".

import { existsSync, rmSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type { PackDeleteResult } from "../core/api.ts";
import type { Db } from "../db/connection.ts";
import { deletePacks, packFiles } from "../db/packs.ts";

/** En Windows las rutas no distinguen mayúsculas. */
const samePath = (a: string, b: string) =>
  process.platform === "win32" ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);

/**
 * Solo se tocan los .md que guardó Mnemo en la carpeta de los paquetes: un
 * registro viejo que apunte a otro lado (otra carpeta en `MNEMO_PACKS_DIR`, un
 * archivo movido) nunca borra nada fuera de ahí.
 */
export function isPackFile(path: string, packsDir: string): boolean {
  const name = basename(path);
  return name.startsWith("Mnemo - ") && name.toLowerCase().endsWith(".md") && samePath(dirname(path), packsDir);
}

/** Los .md de cada paquete que siguen en la carpeta. */
export function existingPackFiles(db: Db, packsDir: string, packIds?: readonly number[]): Map<number, string[]> {
  const result = new Map<number, string[]>();
  for (const [packId, paths] of packFiles(db, packIds)) {
    const alive = paths.filter((p) => isPackFile(p, packsDir) && existsSync(p));
    if (alive.length) result.set(packId, alive);
  }
  return result;
}

/**
 * Borra los paquetes y, con `deleteFiles`, sus .md. Un archivo que también
 * figura en un paquete que queda no se borra. Los archivos se borran después
 * de los paquetes: si uno está abierto, el paquete igual queda borrado y el
 * archivo vuelve en `failedFiles`.
 */
export function deletePacksAndFiles(db: Db, ids: readonly number[], deleteFiles: boolean, packsDir: string): Omit<PackDeleteResult, "items"> {
  const targets = new Set<string>();
  if (deleteFiles) {
    const keep = new Set(
      [...existingPackFiles(db, packsDir)].filter(([id]) => !ids.includes(id)).flatMap(([, paths]) => paths.map((p) => resolve(p).toLowerCase())),
    );
    for (const paths of existingPackFiles(db, packsDir, ids).values()) {
      for (const p of paths) if (!keep.has(resolve(p).toLowerCase())) targets.add(p);
    }
  }
  const deleted = deletePacks(db, ids);
  let deletedFiles = 0;
  const failedFiles: PackDeleteResult["failedFiles"] = [];
  for (const path of targets) {
    try {
      rmSync(path);
      deletedFiles++;
    } catch (error) {
      failedFiles.push({ path, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { deleted, deletedFiles, failedFiles };
}
