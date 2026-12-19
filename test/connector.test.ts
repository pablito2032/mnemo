// Registro del conector en Claude Code, Claude Desktop y OpenCode
// (decisiones 0055 y 0071), con carpetas temporales y un Claude Code falso
// que edita su propio JSON.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createConnector, parseDesktopProcesses, type ConnectorOptions } from "../src/connector/index.ts";
import { openDb, type Db } from "../src/db/connection.ts";
import { createApp } from "../src/server/app.ts";
import type { Runner } from "../src/summaries/claude-code.ts";

const SCRIPT = "C:\\mnemo\\src\\mcp\\index.ts";

describe("conector en los clientes", () => {
  let dir: string;
  let db: Db;
  let claudeJson: string;
  let desktopDir: string;
  let backupDir: string;
  let calls: string[][];

  /** Un `claude mcp add/remove` falso que edita el JSON como el de verdad. */
  const fakeClaude: Runner = async (_bin, args) => {
    calls.push(args);
    const config = existsSync(claudeJson) ? JSON.parse(readFileSync(claudeJson, "utf8")) : {};
    config.mcpServers ??= {};
    if (args[1] === "add") {
      const [command, ...rest] = args.slice(args.indexOf("--") + 1);
      config.mcpServers.mnemo = { type: "stdio", command, args: rest, env: {} };
    } else if (args[1] === "remove") {
      if (!config.mcpServers.mnemo) return { code: 1, stdout: "", stderr: "No MCP server found with name: mnemo" };
      delete config.mcpServers.mnemo;
    }
    writeFileSync(claudeJson, JSON.stringify(config));
    return { code: 0, stdout: "", stderr: "" };
  };

  const make = (options: ConnectorOptions = {}) =>
    createConnector(db, {
      paths: { script: SCRIPT, claudeJson, desktopDirs: [join(dir, "no-existe"), desktopDir], opencodeJson: join(dir, "opencode", "opencode.json"), backupDir },
      findClaude: () => "claude.exe",
      run: fakeClaude,
      desktopStartedAt: async () => null,
      findOpencode: () => true,
      opencodeStartedAt: async () => null,
      ...options,
    });

  const desktopConfig = () => JSON.parse(readFileSync(join(desktopDir, "claude_desktop_config.json"), "utf8"));
  const opencodeConfig = () => JSON.parse(readFileSync(join(dir, "opencode", "opencode.json"), "utf8"));

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "mnemo-connector-"));
    db = openDb(join(dir, "mnemo.db"));
    claudeJson = join(dir, ".claude.json");
    desktopDir = join(dir, "Claude");
    backupDir = join(dir, "respaldos");
    calls = [];
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("dice que no está instalado si falta el CLI o la carpeta de Desktop, con lo que hay que hacer a mano", async () => {
    const status = await make({ findClaude: () => null }).status();
    const [code, desktop] = status.clients;
    expect(code).toMatchObject({ id: "claude-code", installed: false, state: "disconnected" });
    expect(code!.manual).toBe("claude mcp add --scope user mnemo -- node C:/mnemo/src/mcp/index.ts");
    expect(desktop).toMatchObject({ id: "claude-desktop", installed: false, configPath: null });
    expect(JSON.parse(desktop!.manual)).toEqual({ mcpServers: { mnemo: { command: "node", args: [SCRIPT] } } });
    expect(status).toMatchObject({ pageTokens: 8000, minPageTokens: 1000, maxPageTokens: 20000 });
    await expect(make({ findClaude: () => null }).connect("claude-code")).rejects.toThrow(/No se encontró Claude Code/);
    await expect(make().connect("claude-desktop")).rejects.toThrow(/No se encontró Claude Desktop/);
  });

  it("conecta y desconecta Claude Code con el CLI, en el alcance de usuario", async () => {
    const connector = make();
    const after = await connector.connect("claude-code");
    expect(calls).toEqual([["mcp", "add", "--scope", "user", "mnemo", "--", "node", "C:/mnemo/src/mcp/index.ts"]]);
    expect(after.status.clients[0]).toMatchObject({ installed: true, state: "connected", registered: "node C:/mnemo/src/mcp/index.ts" });
    expect(after.backup).toBeNull();

    const off = await connector.disconnect("claude-code");
    expect(calls.at(-1)).toEqual(["mcp", "remove", "mnemo", "--scope", "user"]);
    expect(off.status.clients[0]!.state).toBe("disconnected");
    // Desconectar lo que no está no llama al CLI.
    await connector.disconnect("claude-code");
    expect(calls).toHaveLength(2);
  });

  it("reemplaza un mnemo que apunta a otra carpeta y muestra el error del CLI", async () => {
    writeFileSync(claudeJson, JSON.stringify({ mcpServers: { mnemo: { command: "node", args: ["D:/viejo/src/mcp/index.ts"] } } }));
    const connector = make();
    expect((await connector.status()).clients[0]).toMatchObject({ state: "other", registered: "node D:/viejo/src/mcp/index.ts" });
    await connector.connect("claude-code");
    expect(calls.map((c) => c[1])).toEqual(["remove", "add"]);
    expect((await connector.status()).clients[0]!.state).toBe("connected");

    const failing = make({ run: async () => ({ code: 1, stdout: "", stderr: "algo salió mal" }) });
    await expect(failing.connect("claude-desktop")).rejects.toThrow(/No se encontró Claude Desktop/);
    mkdirSync(desktopDir);
    rmSync(claudeJson);
    await expect(failing.connect("claude-code")).rejects.toThrow("Claude Code respondió con un error: algo salió mal");
  });

  it("en Desktop suma solo la clave mnemo, con respaldo, y al desconectar deja el resto igual", async () => {
    mkdirSync(desktopDir);
    const original = { preferences: { coworkBrowserToolsEnabled: true }, mcpServers: { otro: { command: "x" } } };
    writeFileSync(join(desktopDir, "claude_desktop_config.json"), "\uFEFF" + JSON.stringify(original));
    const connector = make();
    expect((await connector.status()).clients[1]).toMatchObject({ installed: true, state: "disconnected" });

    const on = await connector.connect("claude-desktop");
    expect(desktopConfig()).toEqual({ ...original, mcpServers: { otro: { command: "x" }, mnemo: { command: "node", args: [SCRIPT] } } });
    expect(on.status.clients[1]!.state).toBe("connected");
    expect(on.backup).toMatch(/respaldos[\\/]claude_desktop_config-\d{4}-\d{2}-\d{2}-\d{6}\.json$/);
    expect(JSON.parse(readFileSync(on.backup!, "utf8").replace(/^\uFEFF/, ""))).toEqual(original);
    expect(readdirSync(desktopDir)).toEqual(["claude_desktop_config.json"]);

    const off = await connector.disconnect("claude-desktop");
    expect(desktopConfig()).toEqual(original);
    expect(off.backup).not.toBeNull();
    // Sin nada que sacar, no escribe ni respalda.
    expect((await connector.disconnect("claude-desktop")).backup).toBeNull();
  });

  it("en Desktop crea el archivo si no está, saca mcpServers si queda vacío y guarda los últimos 10 respaldos", async () => {
    mkdirSync(desktopDir);
    const connector = make();
    expect((await connector.connect("claude-desktop")).backup).toBeNull();
    expect(desktopConfig()).toEqual({ mcpServers: { mnemo: { command: "node", args: [SCRIPT] } } });
    await connector.disconnect("claude-desktop");
    expect(desktopConfig()).toEqual({});

    mkdirSync(backupDir, { recursive: true });
    for (let i = 0; i < 12; i++) writeFileSync(join(backupDir, `claude_desktop_config-2000-01-01-0000${String(i).padStart(2, "0")}.json`), "{}");
    await connector.connect("claude-desktop");
    const kept = readdirSync(backupDir);
    expect(kept).toHaveLength(10);
    expect(kept).not.toContain("claude_desktop_config-2000-01-01-000000.json");
  });

  it("no toca un claude_desktop_config.json roto", async () => {
    mkdirSync(desktopDir);
    writeFileSync(join(desktopDir, "claude_desktop_config.json"), "{ roto");
    await expect(make().connect("claude-desktop")).rejects.toThrow(/no es un JSON válido/);
    expect(readFileSync(join(desktopDir, "claude_desktop_config.json"), "utf8")).toBe("{ roto");
    expect(existsSync(backupDir)).toBe(false);
  });

  it("avisa si Desktop está abierto y lo expone por la API", async () => {
    mkdirSync(desktopDir);
    const opened = new Date(Date.now() - 60_000);
    const app = createApp(db, { connector: make({ desktopStartedAt: async () => opened }) });
    const req = async (path: string, method = "GET") => {
      const res = await app.request(path, { method, headers: { host: "localhost:4170" } });
      return { status: res.status, body: (await res.json()) as any };
    };
    expect((await req("/api/connector")).body.clients[1]).toMatchObject({
      installed: true,
      running: true,
      startedAt: opened.toISOString(),
      pendingRestart: false,
    });
    const on = await req("/api/connector/claude-desktop/connect", "POST");
    expect(on.body.status.clients[1]).toMatchObject({ state: "connected", pendingRestart: true });
    expect((await req("/api/connector/claude-desktop/disconnect", "POST")).body.status.clients[1].state).toBe("disconnected");
    expect((await req("/api/connector/otro/connect", "POST")).status).toBe(400);

    writeFileSync(join(desktopDir, "claude_desktop_config.json"), "{ roto");
    const broken = await req("/api/connector/claude-desktop/connect", "POST");
    expect(broken.status).toBe(400);
    expect(broken.body.error).toMatch(/no es un JSON válido/);
  });

  it("dice que falta reiniciar Desktop si arrancó antes del último cambio de Mnemo", async () => {
    mkdirSync(desktopDir);
    let opened: Date | null = null;
    const connector = make({ desktopStartedAt: async () => opened });
    // Cerrado: no hay nada pendiente aunque haya cambios.
    await connector.connect("claude-desktop");
    expect((await connector.status()).clients[1]).toMatchObject({ running: false, pendingRestart: false });
    // Abierto desde antes del cambio: falta reiniciar.
    opened = new Date(Date.now() - 3_600_000);
    expect((await connector.status()).clients[1]!.pendingRestart).toBe(true);
    // Reabierto después: ya lo tomó.
    opened = new Date(Date.now() + 1000);
    expect((await connector.status()).clients[1]!.pendingRestart).toBe(false);
  });

  it("sin la hora anotada, usa la del respaldo más nuevo (cambios de antes de anotarla)", async () => {
    mkdirSync(backupDir);
    writeFileSync(join(backupDir, "claude_desktop_config-2026-11-20-213006.json"), "{}");
    mkdirSync(desktopDir);
    const before = make({ desktopStartedAt: async () => new Date(Date.now() - 3_600_000) });
    expect((await before.status()).clients[1]!.pendingRestart).toBe(true);
    const after = make({ desktopStartedAt: async () => new Date(Date.now() + 1000) });
    expect((await after.status()).clients[1]!.pendingRestart).toBe(false);
  });

  it("en OpenCode suma solo la clave mnemo de mcp, con respaldo, y al desconectar deja el resto igual", async () => {
    mkdirSync(join(dir, "opencode"));
    const original = { $schema: "https://opencode.ai/config.json", mcp: { unityMCP: { type: "remote", url: "http://127.0.0.1:8080/mcp", enabled: true } } };
    writeFileSync(join(dir, "opencode", "opencode.json"), JSON.stringify(original));
    const connector = make();
    expect((await connector.status()).clients[2]).toMatchObject({ id: "opencode", name: "OpenCode", installed: true, state: "disconnected" });

    const on = await connector.connect("opencode");
    expect(opencodeConfig()).toEqual({
      ...original,
      mcp: { unityMCP: original.mcp.unityMCP, mnemo: { type: "local", command: ["node", "C:/mnemo/src/mcp/index.ts"], enabled: true } },
    });
    expect(on.status.clients[2]).toMatchObject({ state: "connected", registered: "node C:/mnemo/src/mcp/index.ts" });
    expect(on.backup).toMatch(/respaldos[\\/]opencode-\d{4}-\d{2}-\d{2}-\d{6}\.json$/);
    expect(JSON.parse(readFileSync(on.backup!, "utf8"))).toEqual(original);

    const off = await connector.disconnect("opencode");
    expect(opencodeConfig()).toEqual(original);
    expect(off.backup).not.toBeNull();
    expect((await connector.disconnect("opencode")).backup).toBeNull();
  });

  it("en OpenCode crea el archivo si no está, y sin el comando ni la carpeta avisa con el bloque a mano", async () => {
    const connector = make();
    await connector.connect("opencode");
    expect(opencodeConfig()).toEqual({ mcp: { mnemo: { type: "local", command: ["node", "C:/mnemo/src/mcp/index.ts"], enabled: true } } });
    await connector.disconnect("opencode");
    expect(opencodeConfig()).toEqual({});

    const missing = make({ findOpencode: () => false, paths: { script: SCRIPT, claudeJson, desktopDirs: [desktopDir], opencodeJson: join(dir, "nada", "opencode.json"), backupDir } });
    const client = (await missing.status()).clients[2]!;
    expect(client).toMatchObject({ id: "opencode", installed: false, state: "disconnected" });
    expect(JSON.parse(client.manual)).toEqual({ mcp: { mnemo: { type: "local", command: ["node", "C:/mnemo/src/mcp/index.ts"], enabled: true } } });
    await expect(missing.connect("opencode")).rejects.toThrow(/No se encontró OpenCode/);
  });

  it("en OpenCode detecta un mnemo de otra carpeta, uno deshabilitado y un JSON roto", async () => {
    mkdirSync(join(dir, "opencode"));
    const file = join(dir, "opencode", "opencode.json");
    writeFileSync(file, JSON.stringify({ mcp: { mnemo: { type: "local", command: ["node", "D:/viejo/src/mcp/index.ts"], enabled: true } } }));
    expect((await make().status()).clients[2]).toMatchObject({ state: "other", registered: "node D:/viejo/src/mcp/index.ts" });
    writeFileSync(file, JSON.stringify({ mcp: { mnemo: { type: "local", command: ["node", "C:/mnemo/src/mcp/index.ts"], enabled: false } } }));
    expect((await make().status()).clients[2]!.state).toBe("disconnected");

    writeFileSync(file, "{ roto");
    await expect(make().connect("opencode")).rejects.toThrow(/no es un JSON válido/);
    expect(readFileSync(file, "utf8")).toBe("{ roto");
  });

  it("dice que falta reiniciar OpenCode si arrancó antes del último cambio", async () => {
    let opened: Date | null = null;
    const connector = make({ opencodeStartedAt: async () => opened });
    await connector.connect("opencode");
    expect((await connector.status()).clients[2]).toMatchObject({ running: false, pendingRestart: false });
    opened = new Date(Date.now() - 3_600_000);
    expect((await connector.status()).clients[2]!.pendingRestart).toBe(true);
    opened = new Date(Date.now() + 1000);
    expect((await connector.status()).clients[2]!.pendingRestart).toBe(false);
  });

  it("reconoce el proceso de Desktop por la ruta y toma el inicio más viejo", () => {
    const out = [
      "C:\\Users\\P\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe|2026-11-20T10:00:00.0000000Z",
      "C:\\Program Files\\WindowsApps\\Claude_6.2_x64__abc\\app\\claude.exe|2026-11-20T14:51:09.1234567Z",
      "C:\\Program Files\\WindowsApps\\Claude_6.2_x64__abc\\app\\claude.exe|2026-11-20T14:51:10.0000000Z",
      "",
    ].join("\r\n");
    expect(parseDesktopProcesses(out)?.toISOString()).toBe("2026-11-20T14:51:09.123Z");
    expect(parseDesktopProcesses(out.split("\r\n")[0]!)).toBeNull();
    expect(parseDesktopProcesses("C:\\Users\\P\\AppData\\Local\\AnthropicClaude\\app-1\\claude.exe|2026-11-20T09:00:00Z")).not.toBeNull();
  });
});
