// Conector MCP de Mnemo por stdio (decisión 0052). Claude Code o Claude
// Desktop lo arrancan cuando lo necesitan; lee la misma base que `npm start`
// (en WAL, así que pueden andar los dos a la vez). Nada puede escribir en
// stdout salvo el protocolo: los avisos van por stderr.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { getDbPath, PROJECT_ROOT } from "../core/config.ts";
import { openDb } from "../db/connection.ts";
import { createMcpServer } from "./server.ts";

const { version } = JSON.parse(readFileSync(join(PROJECT_ROOT, "package.json"), "utf8")) as { version: string };
const db = openDb(getDbPath());

serveStdio(() => createMcpServer(db, version), {
  onerror: (error) => console.error("[mnemo-mcp]", error),
});
console.error(`[mnemo-mcp] listo, con la base ${getDbPath()}`);
