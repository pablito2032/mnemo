// Arranca el servidor local: npm run dev (puerto en MNEMO_PORT, 4170 por defecto).
// Solo escucha en 127.0.0.1: nada de la base sale de la PC.

import { serve } from "@hono/node-server";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getDbPath } from "../core/config.ts";
import { openDb } from "../db/connection.ts";
import { getExportWatch, getLiveClaudeCode, getLiveOpencode } from "../db/settings.ts";
import { ClaudeCodeLive } from "../sync/claude-code-live.ts";
import { ExportWatch } from "../sync/export-watch.ts";
import { OpencodeLive } from "../sync/opencode-live.ts";
import { createApp } from "./app.ts";

const HOST = "127.0.0.1";
const port = Number(process.env["MNEMO_PORT"] ?? 4170);

// La interfaz armada con npm run build. Si no está, se sirve solo la API.
const webRoot = join(import.meta.dirname, "../../dist/web");
const hasWeb = existsSync(join(webRoot, "index.html"));

const db = openDb(getDbPath());
// La lectura en vivo arranca con el servidor si está prendida (decisión 0044).
const live = new ClaudeCodeLive(db);
if (getLiveClaudeCode(db)) live.start();
// La de OpenCode, aparte: puede estar aunque Claude Code no esté instalado (0070).
const opencode = new OpencodeLive(db);
if (getLiveOpencode(db)) opencode.start();
// Y la vigilancia de Descargas, para la exportación de Claude (0045).
const exports = new ExportWatch(db);
if (getExportWatch(db)) exports.start();
const app = createApp(db, { live, opencode, exports, ...(hasWeb ? { webRoot } : {}) });
const server = serve({ fetch: app.fetch, hostname: HOST, port }, (info) => {
  // Se muestra 127.0.0.1 y no localhost: en Windows, localhost prueba primero
  // IPv6 (::1), donde no se escucha, y cada pedido tarda ~200 ms más.
  console.log(`Mnemo escuchando en http://${HOST}:${info.port}`);
  if (!hasWeb) console.log("Interfaz sin armar: npm run build (o npm run dev:web para desarrollarla).");
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") console.error(`El puerto ${port} está ocupado. Probá con otro: MNEMO_PORT=4171`);
  else console.error(err);
  db.close();
  process.exitCode = 1;
});

const shutdown = () => {
  live.stop();
  opencode.stop();
  exports.stop();
  server.close();
  // Los avisos en vivo (/api/events) dejan conexiones abiertas que close no corta.
  if ("closeAllConnections" in server) server.closeAllConnections();
  db.close();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
