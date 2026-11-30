// El conector de punta a punta por stdio: si algo escribe en stdout fuera del
// protocolo, el JSON se rompe y esta prueba falla.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";

const dataDir = mkdtempSync(join(tmpdir(), "mnemo-mcp-"));
afterAll(() => rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

it("responde initialize, tools/list y tools/call por stdio", async () => {
  const child = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "mcp", "index.ts")], {
    env: { ...process.env, MNEMO_DATA_DIR: dataDir },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const lines: string[] = [];
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    const parts = buffer.split("\n");
    buffer = parts.pop()!;
    lines.push(...parts.filter((l) => l.trim()));
  });
  const responses = async (count: number) => {
    for (let i = 0; i < 200 && lines.length < count; i++) await new Promise((r) => setTimeout(r, 50));
    return lines.map((l) => JSON.parse(l) as { id?: number; result?: any });
  };
  const send = (message: object) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");

  try {
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prueba", version: "0" } } });
    send({ method: "notifications/initialized" });
    send({ id: 2, method: "tools/list", params: {} });
    send({ id: 3, method: "tools/call", params: { name: "search_chats", arguments: { query: "girasol" } } });
    const [init, list, call] = await responses(3);
    expect(init?.result.serverInfo.name).toBe("mnemo");
    expect(list?.result.tools.map((t: { name: string }) => t.name)).toEqual(["search_chats", "get_chat", "list_packs", "get_pack"]);
    expect(call?.result.content[0].text).toContain('Ningún chat coincide con "girasol"');
  } finally {
    // En Windows la carpeta no se puede borrar mientras el proceso tenga la base abierta.
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await exited;
  }
}, 20000);
