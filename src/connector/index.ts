// Registro del conector MCP en Claude Code, Claude Desktop y OpenCode desde
// la app (decisiones 0055 y 0071). El estado se lee de los archivos de cada
// cliente, que es instantáneo; para escribir, Claude Code usa su CLI oficial
// (`claude mcp add/remove --scope user`) y Desktop y OpenCode, su JSON, con
// un respaldo con fecha antes de cada cambio y una escritura atómica.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ConnectorClient, ConnectorClientId, ConnectorResult, ConnectorStatus } from "../core/api.ts";
import { getDataDir, PROJECT_ROOT } from "../core/config.ts";
import type { Db } from "../db/connection.ts";
import {
  getDesktopConfigChangedAt,
  getMcpPageTokens,
  getOpencodeConfigChangedAt,
  MAX_MCP_PAGE_TOKENS,
  MIN_MCP_PAGE_TOKENS,
  setDesktopConfigChangedAt,
  setOpencodeConfigChangedAt,
} from "../db/settings.ts";
import { findClaude, runProcess, type Runner } from "../summaries/claude-code.ts";

export const SERVER_NAME = "mnemo";
const DESKTOP_CONFIG = "claude_desktop_config.json";
const BACKUP_PREFIX = "claude_desktop_config-";
const OPENCODE_BACKUP_PREFIX = "opencode-";
const BACKUPS_KEPT = 10;
const CLI_TIMEOUT_MS = 30_000;

export class ConnectorError extends Error {}

export interface ConnectorPaths {
  /** El script del conector que se registra. */
  script: string;
  /** El ~/.claude.json de Claude Code (o el de CLAUDE_CONFIG_DIR). */
  claudeJson: string;
  /** Carpetas donde puede estar la configuración de Desktop, en orden. */
  desktopDirs: string[];
  /** El opencode.json global de OpenCode (o el que nombre OPENCODE_CONFIG). */
  opencodeJson: string;
  /** Dónde van los respaldos de los archivos de configuración. */
  backupDir: string;
}

export interface ConnectorOptions {
  paths?: Partial<ConnectorPaths>;
  /** El ejecutable de Claude Code; null si no está. */
  findClaude?: () => string | null;
  run?: Runner;
  /** Desde cuándo está abierto Claude Desktop; null si no lo está. */
  desktopStartedAt?: () => Promise<Date | null>;
  /** Si está el comando opencode en esta PC. */
  findOpencode?: () => boolean;
  /** Desde cuándo está abierto OpenCode; null si no lo está. */
  opencodeStartedAt?: () => Promise<Date | null>;
}

export interface Connector {
  status(): Promise<ConnectorStatus>;
  connect(client: ConnectorClientId): Promise<ConnectorResult>;
  disconnect(client: ConnectorClientId): Promise<ConnectorResult>;
}

/**
 * Las carpetas posibles de Desktop: MNEMO_CLAUDE_DESKTOP_DIR, la de siempre
 * (%APPDATA%\Claude) y, para la versión de la Tienda, la que Windows
 * virtualiza dentro de su paquete.
 */
function defaultDesktopDirs(): string[] {
  const forced = process.env["MNEMO_CLAUDE_DESKTOP_DIR"]?.trim();
  if (forced) return [forced];
  const dirs: string[] = [];
  const appData = process.env["APPDATA"];
  if (appData) dirs.push(join(appData, "Claude"));
  const packages = process.env["LOCALAPPDATA"] && join(process.env["LOCALAPPDATA"], "Packages");
  if (packages && existsSync(packages)) {
    for (const name of readdirSync(packages)) {
      if (/^Claude_/i.test(name)) dirs.push(join(packages, name, "LocalCache", "Roaming", "Claude"));
    }
  }
  if (process.platform === "darwin") dirs.push(join(homedir(), "Library", "Application Support", "Claude"));
  return dirs;
}

/**
 * La configuración global de OpenCode: OPENCODE_CONFIG si está; si no,
 * opencode.json en OPENCODE_CONFIG_DIR o en ~/.config (XDG_CONFIG_HOME),
 * prefiriendo el .json que ya exista y después el .jsonc.
 */
function defaultOpencodeConfig(): string {
  const forcedFile = process.env["OPENCODE_CONFIG"]?.trim();
  if (forcedFile) return forcedFile;
  const dir =
    process.env["OPENCODE_CONFIG_DIR"]?.trim() ||
    join(process.env["XDG_CONFIG_HOME"]?.trim() || join(homedir(), ".config"), "opencode");
  const json = join(dir, "opencode.json");
  if (existsSync(json)) return json;
  const jsonc = join(dir, "opencode.jsonc");
  return existsSync(jsonc) ? jsonc : json;
}

/** Si el comando `opencode` está en el PATH de esta PC. */
export function findOpencodeOnPath(): boolean {
  const names = process.platform === "win32" ? ["opencode.exe", "opencode.cmd", "opencode.bat", "opencode"] : ["opencode"];
  for (const dir of (process.env["PATH"] ?? "").split(process.platform === "win32" ? ";" : ":")) {
    if (!dir) continue;
    if (names.some((n) => existsSync(join(dir, n)))) return true;
  }
  return false;
}

function defaultPaths(): ConnectorPaths {
  const configDir = process.env["CLAUDE_CONFIG_DIR"]?.trim();
  return {
    script: join(PROJECT_ROOT, "src", "mcp", "index.ts"),
    claudeJson: join(configDir || homedir(), ".claude.json"),
    desktopDirs: defaultDesktopDirs(),
    opencodeJson: defaultOpencodeConfig(),
    backupDir: join(getDataDir(), "respaldos"),
  };
}

/**
 * Desde cuándo está abierto Claude Desktop: el claude.exe más viejo que no es
 * el de Claude Code (se distinguen por la ruta). null si no está abierto.
 * MNEMO_NO_DESKTOP_CHECK lo saltea (las pruebas de interfaz).
 */
/** Líneas "ruta|inicio" de los procesos con ese nombre, por PowerShell. */
function queryProcessStarts(name: string): Promise<string> {
  if (process.platform !== "win32") return Promise.resolve("");
  const script = `Get-Process -Name ${name} -ErrorAction SilentlyContinue | ForEach-Object { $_.Path + '|' + $_.StartTime.ToUniversalTime().ToString('o') }`;
  return new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 10_000 });
    let out = "";
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.on("error", () => resolve(out));
    child.on("close", () => resolve(out));
  });
}

export async function desktopStartedAt(): Promise<Date | null> {
  if (process.env["MNEMO_NO_DESKTOP_CHECK"]) return null;
  return parseDesktopProcesses(await queryProcessStarts("claude"));
}

/** Desde cuándo está abierto OpenCode (el proceso más viejo); null si no está. */
export async function opencodeStartedAt(): Promise<Date | null> {
  if (process.env["MNEMO_NO_DESKTOP_CHECK"]) return null;
  return parseProcessStarts(await queryProcessStarts("opencode"));
}

/** El inicio más viejo de las líneas "ruta|inicio", sin filtrar por ruta. */
export function parseProcessStarts(out: string): Date | null {
  const starts = out
    .split(/\r?\n/)
    .map((line) => line.trim().split("|")[1])
    .map((s) => Date.parse(s ?? ""))
    .filter((t) => Number.isFinite(t));
  return starts.length ? new Date(Math.min(...starts)) : null;
}

/** De las líneas "ruta|inicio" de PowerShell, el inicio más viejo de Desktop. */
export function parseDesktopProcesses(out: string): Date | null {
  const starts = out
    .split(/\r?\n/)
    .map((line) => line.trim().split("|"))
    .filter(([path]) => path && /\\WindowsApps\\Claude_|\\AnthropicClaude\\/i.test(path))
    .map(([, start]) => Date.parse(start ?? ""))
    .filter((t) => Number.isFinite(t));
  return starts.length ? new Date(Math.min(...starts)) : null;
}

/** Para comparar rutas sin importar barras ni mayúsculas. */
const samePath = (a: string, b: string) => {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

interface ServerEntry {
  command?: unknown;
  args?: unknown;
}

function describeEntry(entry: ServerEntry | undefined): string | null {
  if (!entry || typeof entry !== "object") return null;
  const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
  return [String(entry.command ?? ""), ...args].join(" ").trim() || null;
}

function entryState(entry: ServerEntry | undefined, script: string): ConnectorClient["state"] {
  if (!entry || typeof entry !== "object") return "disconnected";
  const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
  return args.some((a) => samePath(a, script)) ? "connected" : "other";
}

/** Lee un JSON; null si no existe. Si está roto, avisa en vez de pisarlo. */
function readJson(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8").replace(/^﻿/, "");
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Abajo.
  }
  throw new ConnectorError(`${path} no es un JSON válido: no se toca. Revisalo a mano.`);
}

const pad = (n: number) => String(n).padStart(2, "0");
function stamp(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function createConnector(db: Db, options: ConnectorOptions = {}): Connector {
  const paths = { ...defaultPaths(), ...options.paths };
  // MNEMO_CLAUDE_BIN puede nombrar un archivo que no existe (las pruebas lo usan así).
  const find = options.findClaude ?? (() => {
    const bin = findClaude();
    return bin && existsSync(bin) ? bin : null;
  });
  const run = options.run ?? runProcess;
  const startedAt = options.desktopStartedAt ?? desktopStartedAt;
  const findOc = options.findOpencode ?? findOpencodeOnPath;
  const startedAtOc = options.opencodeStartedAt ?? opencodeStartedAt;

  /**
   * Cuándo cambió Mnemo la configuración de Desktop. Si no quedó anotado
   * (cambios de antes de guardarlo), la hora del respaldo más nuevo.
   */
  function newestBackup(prefix: string): number | null {
    if (!existsSync(paths.backupDir)) return null;
    const times = readdirSync(paths.backupDir)
      .filter((f) => f.startsWith(prefix) && f.endsWith(".json"))
      .map((f) => statSync(join(paths.backupDir, f)).mtimeMs);
    return times.length ? Math.max(...times) : null;
  }

  function desktopChangedAt(): number | null {
    const saved = getDesktopConfigChangedAt(db);
    return saved ? Date.parse(saved) : newestBackup(BACKUP_PREFIX);
  }

  function opencodeChangedAt(): number | null {
    const saved = getOpencodeConfigChangedAt(db);
    return saved ? Date.parse(saved) : newestBackup(OPENCODE_BACKUP_PREFIX);
  }

  // Claude Code guarda las rutas con barras normales, como se registró a mano.
  const codeScript = paths.script.replace(/\\/g, "/");
  const codeManual = `claude mcp add --scope user ${SERVER_NAME} -- node ${codeScript}`;
  const desktopBlock = { command: "node", args: [paths.script] };
  const desktopManual = JSON.stringify({ mcpServers: { [SERVER_NAME]: desktopBlock } }, null, 2);
  const opencodeBlock = { type: "local", command: ["node", codeScript], enabled: true };
  const opencodeManual = JSON.stringify({ mcp: { [SERVER_NAME]: opencodeBlock } }, null, 2);

  /** La carpeta de Desktop: la primera con el archivo, o la primera que existe. */
  function desktopDir(): string | null {
    return (
      paths.desktopDirs.find((d) => existsSync(join(d, DESKTOP_CONFIG))) ??
      paths.desktopDirs.find((d) => statSync(d, { throwIfNoEntry: false })?.isDirectory()) ??
      null
    );
  }

  function codeClient(): ConnectorClient {
    const installed = find() !== null;
    let entry: ServerEntry | undefined;
    try {
      const servers = readJson(paths.claudeJson)?.["mcpServers"] as Record<string, ServerEntry> | undefined;
      entry = servers?.[SERVER_NAME];
    } catch {
      entry = undefined;
    }
    return {
      id: "claude-code",
      name: "Claude Code",
      installed,
      state: entryState(entry, paths.script),
      registered: describeEntry(entry),
      configPath: paths.claudeJson,
      running: false,
      startedAt: null,
      pendingRestart: false,
      manual: codeManual,
    };
  }

  async function desktopClient(): Promise<ConnectorClient> {
    const dir = desktopDir();
    const configPath = dir ? join(dir, DESKTOP_CONFIG) : null;
    let entry: ServerEntry | undefined;
    if (configPath) {
      const servers = readJson(configPath)?.["mcpServers"] as Record<string, ServerEntry> | undefined;
      entry = servers?.[SERVER_NAME];
    }
    const since = dir ? await startedAt() : null;
    const changed = desktopChangedAt();
    return {
      id: "claude-desktop",
      name: "Claude Desktop",
      installed: dir !== null,
      state: entryState(entry, paths.script),
      registered: describeEntry(entry),
      configPath,
      running: since !== null,
      startedAt: since?.toISOString() ?? null,
      pendingRestart: since !== null && changed !== null && since.getTime() < changed,
      manual: desktopManual,
    };
  }

  interface OpencodeEntry {
    command?: unknown;
    enabled?: unknown;
  }

  /** La entrada de OpenCode: `mcp.mnemo`, con el comando como arreglo. */
  function opencodeEntry(): OpencodeEntry | undefined {
    try {
      const mcp = readJson(paths.opencodeJson)?.["mcp"] as Record<string, OpencodeEntry> | undefined;
      const entry = mcp?.[SERVER_NAME];
      return entry && typeof entry === "object" ? entry : undefined;
    } catch {
      return undefined;
    }
  }

  function opencodeEntryState(entry: OpencodeEntry | undefined): ConnectorClient["state"] {
    if (!entry || typeof entry !== "object" || entry.enabled === false) return "disconnected";
    const command = Array.isArray(entry.command) ? entry.command.map(String) : [];
    return command.some((a) => samePath(a, paths.script)) ? "connected" : "other";
  }

  function describeOpencodeEntry(entry: OpencodeEntry | undefined): string | null {
    if (!entry || !Array.isArray(entry.command)) return null;
    return entry.command.map(String).join(" ").trim() || null;
  }

  async function opencodeClient(): Promise<ConnectorClient> {
    const entry = opencodeEntry();
    const since = await startedAtOc();
    const changed = opencodeChangedAt();
    return {
      id: "opencode",
      name: "OpenCode",
      installed: findOc() || existsSync(paths.opencodeJson),
      state: opencodeEntryState(entry),
      registered: describeOpencodeEntry(entry),
      configPath: paths.opencodeJson,
      running: since !== null,
      startedAt: since?.toISOString() ?? null,
      pendingRestart: since !== null && changed !== null && since.getTime() < changed,
      manual: opencodeManual,
    };
  }

  async function status(): Promise<ConnectorStatus> {
    return {
      clients: [codeClient(), await desktopClient(), await opencodeClient()],
      pageTokens: getMcpPageTokens(db),
      minPageTokens: MIN_MCP_PAGE_TOKENS,
      maxPageTokens: MAX_MCP_PAGE_TOKENS,
    };
  }

  async function cli(args: string[]): Promise<void> {
    const bin = find();
    if (!bin) throw new ConnectorError(`No se encontró Claude Code en esta PC. Instalalo y registralo con: ${codeManual}`);
    const r = await run(bin, args, "", { timeoutMs: CLI_TIMEOUT_MS });
    if (r.code !== 0) {
      const detail = (r.stderr || r.stdout).trim().split(/\r?\n/).slice(-3).join(" ");
      throw new ConnectorError(`Claude Code respondió con un error${detail ? `: ${detail}` : ""}`);
    }
  }

  /** Copia el archivo a la carpeta de respaldos y deja solo los últimos de ese prefijo. */
  function backup(file: string, prefix = BACKUP_PREFIX): string {
    mkdirSync(paths.backupDir, { recursive: true });
    let target = join(paths.backupDir, `${prefix}${stamp()}.json`);
    for (let n = 2; existsSync(target); n++) target = join(paths.backupDir, `${prefix}${stamp()}-${n}.json`);
    writeFileSync(target, readFileSync(file));
    const old = readdirSync(paths.backupDir)
      .filter((f) => f.startsWith(prefix) && f.endsWith(".json"))
      .sort()
      .slice(0, -BACKUPS_KEPT);
    for (const f of old) rmSync(join(paths.backupDir, f), { force: true });
    return target;
  }

  /** Cambia solo la clave "mnemo" de mcpServers; el resto del archivo queda igual. */
  function editDesktop(change: (servers: Record<string, unknown>) => void): string | null {
    const dir = desktopDir();
    if (!dir) {
      throw new ConnectorError(
        "No se encontró Claude Desktop en esta PC. Si lo tenés instalado, abrilo una vez y volvé a probar, o sumá el bloque a mano.",
      );
    }
    const file = join(dir, DESKTOP_CONFIG);
    const config = readJson(file);
    const saved = config ? backup(file) : null;
    const next = config ?? {};
    const current = next["mcpServers"];
    const servers = current && typeof current === "object" && !Array.isArray(current) ? { ...(current as Record<string, unknown>) } : {};
    change(servers);
    if (Object.keys(servers).length) next["mcpServers"] = servers;
    else delete next["mcpServers"];
    const tmp = `${file}.mnemo-tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    renameSync(tmp, file);
    setDesktopConfigChangedAt(db, new Date().toISOString());
    return saved;
  }

  /** Cambia solo la clave "mnemo" de `mcp` en el opencode.json global. */
  function editOpencode(change: (servers: Record<string, unknown>) => void): string | null {
    const file = paths.opencodeJson;
    if (!findOc() && !existsSync(dirname(file))) {
      throw new ConnectorError(
        "No se encontró OpenCode en esta PC. Si lo tenés instalado, abrilo una vez y volvé a probar, o sumá el bloque a mano en ~/.config/opencode/opencode.json.",
      );
    }
    mkdirSync(dirname(file), { recursive: true });
    const config = readJson(file);
    const saved = config ? backup(file, OPENCODE_BACKUP_PREFIX) : null;
    const next = config ?? {};
    const current = next["mcp"];
    const servers = current && typeof current === "object" && !Array.isArray(current) ? { ...(current as Record<string, unknown>) } : {};
    change(servers);
    if (Object.keys(servers).length) next["mcp"] = servers;
    else delete next["mcp"];
    const tmp = `${file}.mnemo-tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    renameSync(tmp, file);
    setOpencodeConfigChangedAt(db, new Date().toISOString());
    return saved;
  }

  async function connect(client: ConnectorClientId): Promise<ConnectorResult> {
    let saved: string | null = null;
    if (client === "claude-code") {
      // Si había otro "mnemo" (de otra carpeta), se reemplaza.
      if (codeClient().state !== "disconnected") await cli(["mcp", "remove", SERVER_NAME, "--scope", "user"]);
      await cli(["mcp", "add", "--scope", "user", SERVER_NAME, "--", "node", codeScript]);
    } else if (client === "opencode") {
      saved = editOpencode((servers) => {
        servers[SERVER_NAME] = opencodeBlock;
      });
    } else {
      saved = editDesktop((servers) => {
        servers[SERVER_NAME] = desktopBlock;
      });
    }
    return { status: await status(), backup: saved };
  }

  async function disconnect(client: ConnectorClientId): Promise<ConnectorResult> {
    let saved: string | null = null;
    if (client === "claude-code") {
      if (codeClient().state !== "disconnected") await cli(["mcp", "remove", SERVER_NAME, "--scope", "user"]);
    } else if (client === "opencode") {
      if ((await opencodeClient()).state !== "disconnected") {
        saved = editOpencode((servers) => {
          delete servers[SERVER_NAME];
        });
      }
    } else if ((await desktopClient()).state !== "disconnected") {
      saved = editDesktop((servers) => {
        delete servers[SERVER_NAME];
      });
    }
    return { status: await status(), backup: saved };
  }

  return { status, connect, disconnect };
}
