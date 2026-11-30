// Pruebas de la interfaz con el Edge instalado en Windows (no se baja ningún
// navegador). Corren contra una base de demostración: npm run test:e2e.

import { defineConfig } from "@playwright/test";

const port = 4180;
/**
 * Las pruebas que ocultan chats o les ponen etiquetas cambian lo que ven las
 * demás: van contra otra copia de la demo, en otro puerto, de a una.
 */
const organizePort = 4181;
/** La lectura en vivo suma chats: va contra otra copia, con una carpeta de Claude Code que la prueba escribe. */
const livePort = 4182;
const liveClaudeDir = "test-results/e2e-vivo/claude";
/** La vigilancia de Descargas también suma chats: otra copia, con una carpeta de Descargas que la prueba escribe. */
const downloadsPort = 4183;
const downloadsDir = "test-results/e2e-descargas/Descargas";
/** Los resúmenes guardan resúmenes, arman paquetes y cambian ajustes: otra copia, para no pisar a paquetes.spec.ts. */
const summariesPort = 4184;
/** Los temas crean etiquetas y paquetes: otra copia, con el Ollama falso de e2e/server.ts. */
const topicsPort = 4185;

const server = (p: number, env: Record<string, string> = {}) => ({
  command: "node e2e/server.ts",
  url: `http://127.0.0.1:${p}/api/stats`,
  env: { MNEMO_PORT: String(p), ...env },
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  reporter: [["list"], ["html", { open: "never", outputFolder: "test-results/report" }]],
  outputDir: "test-results/artifacts",
  use: {
    channel: "msedge",
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "visor", testIgnore: /(organizar|paquetes|resumenes|vivo|descargas|temas)\.spec\.ts/, use: { baseURL: `http://127.0.0.1:${port}` } },
    {
      name: "organizar",
      testMatch: /(organizar|paquetes)\.spec\.ts/,
      fullyParallel: false,
      use: { baseURL: `http://127.0.0.1:${organizePort}` },
    },
    { name: "vivo", testMatch: /vivo\.spec\.ts/, fullyParallel: false, use: { baseURL: `http://127.0.0.1:${livePort}` } },
    { name: "descargas", testMatch: /descargas\.spec\.ts/, fullyParallel: false, use: { baseURL: `http://127.0.0.1:${downloadsPort}` } },
    { name: "resumenes", testMatch: /resumenes\.spec\.ts/, fullyParallel: false, use: { baseURL: `http://127.0.0.1:${summariesPort}` } },
    { name: "temas", testMatch: /temas\.spec\.ts/, fullyParallel: false, use: { baseURL: `http://127.0.0.1:${topicsPort}` } },
  ],
  webServer: [
    server(port),
    server(organizePort),
    server(livePort, { CLAUDE_CONFIG_DIR: liveClaudeDir }),
    server(downloadsPort, { MNEMO_DOWNLOADS_DIR: downloadsDir }),
    server(summariesPort),
    server(topicsPort),
  ],
});
