// Dónde está la carpeta de Descargas. En Windows se puede mover a otro disco
// (por ejemplo, D:\Usuarios\ana\Descargas), así que se lee del
// registro en lugar de suponer %USERPROFILE%\Downloads.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Identificador de la carpeta conocida "Descargas" en el registro de Windows. */
const DOWNLOADS_GUID = "{374DE290-123F-4565-9164-39C4925E467B}";
const SHELL_FOLDERS = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders`;

/** MNEMO_DOWNLOADS_DIR si está, si no la del registro de Windows, si no ~/Downloads. */
export function defaultDownloadsDir(): string {
  const fromEnv = process.env["MNEMO_DOWNLOADS_DIR"];
  if (fromEnv) return fromEnv;
  const fromRegistry = process.platform === "win32" ? readRegistryDownloads() : null;
  return fromRegistry ?? join(homedir(), "Downloads");
}

function readRegistryDownloads(): string | null {
  try {
    const out = execFileSync("reg", ["query", SHELL_FOLDERS, "/v", DOWNLOADS_GUID], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 5000,
    });
    // La línea es: "    {GUID}    REG_EXPAND_SZ    %USERPROFILE%\Downloads"
    const match = /REG_(?:EXPAND_)?SZ\s+(.+)$/m.exec(out);
    if (!match) return null;
    const dir = expandEnv(match[1]!.trim());
    return existsSync(dir) ? dir : null;
  } catch {
    return null;
  }
}

/** Reemplaza %VARIABLE% por su valor, como hace Windows con REG_EXPAND_SZ. */
export function expandEnv(value: string): string {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole);
}
