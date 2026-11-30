import Database from "better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { syncTokenEstimates } from "./settings.ts";

export type Db = Database.Database;

const MIGRATIONS_DIR = join(import.meta.dirname, "migrations");

/** Abre la base (o una en memoria con ":memory:") y aplica las migraciones. */
export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // Para ordenar por título sin que las mayúsculas ni los acentos cambien el lugar
  // ("Ábaco" junto a "abaco", no después de la "z"). NOCASE de SQLite solo pliega ASCII.
  db.function("fold", { deterministic: true }, (text: unknown) =>
    typeof text === "string" ? text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() : null,
  );
  migrate(db);
  syncTokenEstimates(db);
  return db;
}

/** Primera línea de las migraciones que rehacen una tabla con hijos. */
const NO_FOREIGN_KEYS = "-- mnemo:sin-claves-foraneas";

/**
 * Aplica en orden los archivos `NNN_nombre.sql` cuyo número supera
 * `user_version`. Cada migración corre en su propia transacción.
 *
 * Las que empiezan con NO_FOREIGN_KEYS corren con las claves foráneas
 * apagadas (el procedimiento de SQLite para rehacer una tabla: con ellas
 * prendidas, borrar la vieja borraría en cascada a los hijos). Al terminar se
 * revisa que no haya quedado ninguna referencia rota.
 */
function migrate(db: Db): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();

  for (const file of files) {
    const version = Number(file.slice(0, 3));
    if (version <= current) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    const noForeignKeys = sql.startsWith(NO_FOREIGN_KEYS);
    // El pragma no hace nada dentro de una transacción: va antes y después.
    if (noForeignKeys) db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(sql);
        if (noForeignKeys && (db.pragma("foreign_key_check") as unknown[]).length) {
          throw new Error(`La migración ${file} dejó referencias rotas`);
        }
        db.pragma(`user_version = ${version}`);
      })();
    } finally {
      if (noForeignKeys) db.pragma("foreign_keys = ON");
    }
  }
}
