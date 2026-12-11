import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Base SQLite donde opencode guarda las sesiones. En Windows y Linux vive en
 * `~/.local/share/opencode/opencode.db` (o bajo `XDG_DATA_HOME`), y se puede
 * pisar con `MNEMO_OPENCODE_DB` para probar o para una instalación portable.
 */
export function defaultOpencodeDbPath(): string {
  const override = process.env["MNEMO_OPENCODE_DB"];
  if (override) return override;
  const dataHome = process.env["XDG_DATA_HOME"];
  return join(dataHome ?? join(homedir(), ".local", "share"), "opencode", "opencode.db");
}
