// Servidor para las pruebas de la interfaz: arma la base de demostración en
// una carpeta temporal y arranca el servidor de siempre en el puerto 4180.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/db/connection.ts";
import { seedDemo } from "./seed.ts";

const dataDir = mkdtempSync(join(tmpdir(), "mnemo-e2e-"));
process.env["MNEMO_DATA_DIR"] = dataDir;
process.env["MNEMO_PORT"] ??= "4180";
// Los paquetes se guardan en la carpeta temporal y no se abre el Explorador.
process.env["MNEMO_NO_REVEAL"] = "1";
// La lectura en vivo mira una carpeta de Claude Code vacía, no la de esta PC:
// una temporal, o la que elige playwright.config.ts para probarla.
process.env["CLAUDE_CONFIG_DIR"] ??= join(dataDir, "claude");
const projectsDir = join(process.env["CLAUDE_CONFIG_DIR"], "projects");
rmSync(projectsDir, { recursive: true, force: true });
mkdirSync(projectsDir, { recursive: true });

// La vigilancia de Descargas mira una carpeta vacía, no la de esta PC: una
// temporal, o la que elige playwright.config.ts para probarla.
process.env["MNEMO_DOWNLOADS_DIR"] ??= join(dataDir, "descargas");
rmSync(process.env["MNEMO_DOWNLOADS_DIR"], { recursive: true, force: true });
mkdirSync(process.env["MNEMO_DOWNLOADS_DIR"], { recursive: true });

// Los resúmenes (decisión 0047) van a un Ollama falso, no al de esta PC:
// responde rápido y siempre igual, con el título del chat que le llega.
const fakeOllama = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk: Buffer) => (body += chunk.toString()));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/tags") {
      res.end(
        JSON.stringify({
          models: [{ name: "gemma4:12b" }, { name: "falso:1b" }, { name: "qwen3-embedding:4b", size: 2_500_000_000 }, { name: "nomic-embed-text:latest", size: 274_000_000 }],
        }),
      );
      return;
    }
    // Modelos de embeddings (decisión 0061): se reconocen por la capacidad.
    if (req.url === "/api/show") {
      const { model } = JSON.parse(body) as { model: string };
      res.end(JSON.stringify({ capabilities: /embed/.test(model) ? ["embedding"] : ["completion"] }));
      return;
    }
    // Temas (decisión 0058): un vector por las palabras de cada tema de la demo,
    // siempre el mismo para el mismo texto.
    if (req.url === "/api/embed") {
      const { input } = JSON.parse(body) as { input: string[] };
      // Con demora, para que la prueba alcance a cancelar la tanda.
      setTimeout(() => res.end(JSON.stringify({ embeddings: input.map(fakeVector) })), 700);
      return;
    }
    if (req.url === "/api/chat") {
      const prompt = (JSON.parse(body) as { messages: { content: string }[] }).messages.at(-1)?.content ?? "";
      // El nombre de un tema: "Tema" y el título del chat más típico.
      if (prompt.startsWith("Palabras clave:")) {
        const first = /^- (.+)$/m.exec(prompt)?.[1] ?? "sin título";
        setTimeout(() => res.end(JSON.stringify({ message: { content: `Tema ${first}` }, prompt_eval_count: 10, eval_count: 5 })), 100);
        return;
      }
      // Traducir un resumen (decisión 0069).
      if (prompt.startsWith("Traducí este resumen")) {
        const content = "**Resumen de la conversación**\n\nTraducción falsa.";
        setTimeout(() => res.end(JSON.stringify({ message: { content }, prompt_eval_count: 10, eval_count: 5 })), 400);
        return;
      }
      const title = /^# (.+)$/m.exec(prompt)?.[1] ?? "sin título";
      const useful = prompt.includes("## Decisiones");
      // Un poco de demora, para que la interfaz alcance a mostrar que está resumiendo.
      setTimeout(() => {
        res.end(
          JSON.stringify({
            message: { content: useful ? `## Decisiones\n\n- Lo útil de ${title}` : `## Objetivo\n\nResumen falso de ${title}.` },
            prompt_eval_count: 10,
            eval_count: 5,
          }),
        );
      }, 400);
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "no existe" }));
  });
});
/** Una dimensión por tema de la demo, más un poco de ruido fijo para que no haya dos vectores iguales. */
const FAKE_TOPICS = [/sqlite|postgres|base de datos|tabla|visor/i, /jugador|física|colisiones|pared/i, /viaje|mendoza|itinerario|bodegas/i, /planilla|gastos|suma/i, /pan\b|harina|huerta|habas|riego|planto/i];

function fakeVector(text: string): number[] {
  const vector: number[] = FAKE_TOPICS.map((re) => (re.test(text) ? 1 : 0));
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  for (let i = 0; i < 4; i++) vector.push(((hash >>> (i * 8)) & 0xff) / 255 / 20);
  return vector;
}

await new Promise<void>((resolve) => fakeOllama.listen(0, "127.0.0.1", resolve));
process.env["OLLAMA_HOST"] = `http://127.0.0.1:${(fakeOllama.address() as AddressInfo).port}`;

// Y Claude Code no se busca en esta PC: aparece como no instalado, para que
// ninguna prueba gaste el cupo del plan.
process.env["MNEMO_CLAUDE_BIN"] = join(dataDir, "sin-claude.exe");

// El conector (decisión 0055) se registra en un Claude Desktop falso, en la
// carpeta temporal: nunca en el de esta PC. Claude Code ya queda en la
// carpeta temporal por CLAUDE_CONFIG_DIR.
process.env["MNEMO_CLAUDE_DESKTOP_DIR"] = join(dataDir, "claude-desktop");
mkdirSync(process.env["MNEMO_CLAUDE_DESKTOP_DIR"], { recursive: true });
process.env["MNEMO_NO_DESKTOP_CHECK"] = "1";

const db = openDb(join(dataDir, "mnemo.db"));
seedDemo(db);
// Para las capturas del README (e2e/capturas.ts), la base grande.
if (process.env["MNEMO_DEMO"] === "capturas") (await import("./showcase.ts")).seedShowcase(db);
db.close();

await import("../src/server/index.ts");
