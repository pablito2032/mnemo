// Capturas del README: arranca el servidor de las pruebas con la base de
// demostración grande (chats inventados, nunca los de verdad), agrupa los
// temas con el Ollama falso, arma un paquete y saca cuatro capturas con Edge.
//
// Uso: npm run build && npm run capturas
// Las capturas quedan en docs/capturas/.

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "docs", "capturas");
const port = 4195;
const base = `http://127.0.0.1:${port}`;

const server = spawn(process.execPath, [join(root, "e2e", "server.ts")], {
  cwd: root,
  env: { ...process.env, MNEMO_PORT: String(port), MNEMO_DEMO: "capturas" },
  stdio: "inherit",
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? null : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/** Espera a que el servidor responda. */
async function ready() {
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(base + "/api/stats");
      return;
    } catch {
      await wait(250);
    }
  }
  throw new Error("El servidor no arrancó");
}

/** Espera a que termine la tanda de temas (agrupar o nombrar). */
async function topicsIdle() {
  for (let i = 0; i < 120; i++) {
    const view = await api("/api/topics");
    if (!view.job || view.job.state !== "running") return view;
    await wait(500);
  }
  throw new Error("La tanda de temas no terminó");
}

// Nombres de los temas según de qué hablan sus chats (el Ollama falso pone "Tema <título>").
const NAMES: [RegExp, string][] = [
  [/sqlite|base de datos|visor|tabla|etiquetas|migraci|respaldo/i, "Base de datos y visor"],
  [/jugador|física|colisi|plataforma|cámara|enemigos|juego/i, "Física del juego"],
  [/viaje|itinerario|mendoza|patagonia|montaña|córdoba/i, "Viajes"],
  [/gastos|planilla|suma|presupuesto|banco/i, "Gastos y planillas"],
  [/huerta|pan\b|habas|riego|pizza|siembra/i, "Huerta y cocina"],
];

try {
  await ready();

  // Temas: cinco, con nombres claros.
  await api("/api/topics/jobs", "POST", { kind: "group" });
  await topicsIdle();
  await api("/api/topics/count", "PUT", { count: 5 });
  let view = await topicsIdle();
  for (const s of view.suggestions) {
    // El nombre que coincide con más títulos del tema.
    const titles: string[] = s.members.map((m: { title: string }) => m.title);
    const scored = NAMES.map(([re, name]) => ({ name, hits: titles.filter((t) => re.test(t)).length })).sort((a, b) => b.hits - a.hits);
    if (scored[0]!.hits) view = await api(`/api/topics/suggestions/${s.key}`, "PATCH", { name: scored[0]!.name });
  }
  // El grafo con más conexiones: los vectores falsos son muy parecidos dentro de cada tema.
  await api("/api/topics/graph/settings", "PUT", { neighbors: 5, threshold: 0.5 });

  // Un paquete con los chats del juego, uno de ellos resumido.
  const list = await api("/api/conversations?limit=200");
  const byTitle = (t: string) => list.items.find((c: { title: string }) => c.title === t)!.id as number;
  const game = ["Salto del jugador con física", "Colisiones con las paredes", "Cámara que sigue al jugador", "Plataformas móviles"].map(byTitle);
  const { pack } = await api("/api/packs", "POST", { name: "Juego de plataformas", conversationIds: game });
  await api(`/api/conversations/${game[1]}/summaries/summary`, "PUT", {
    text: "## Objetivo\n\nQue el jugador no se trabe en las esquinas.\n\n## Decisiones\n\n- Colisionador con bordes redondeados.\n- Colisiones revisadas en el paso fijo de física.",
  });
  await api(`/api/packs/${pack.id}/items/${game[1]}/mode`, "PUT", { mode: "summary" });

  mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "light", deviceScaleFactor: 1 });
  const shot = async (name: string) => {
    await wait(600);
    await page.screenshot({ path: join(outDir, name) });
    console.log(`  ${name}`);
  };

  console.log("Capturas en docs/capturas/:");
  await page.goto(base + "/#/");
  await page.getByText("Paquetes recientes").first().waitFor();
  await shot("inicio.png");

  // El chat del salto con el panel del paquete abierto.
  await page.evaluate((id) => {
    localStorage.setItem("mnemo.paquete", String(id));
    localStorage.setItem("mnemo.paquete.abierto", "1");
  }, pack.id);
  await page.goto(base + `/#/chat/${game[0]}`);
  await page.reload();
  await page.getByRole("heading", { name: "Salto del jugador con física" }).first().waitFor();
  await shot("chat-y-paquete.png");

  // Temas, en lista y en grafo, sin el panel del paquete.
  await page.evaluate(() => localStorage.setItem("mnemo.paquete.abierto", "0"));
  await page.goto(base + "/#/temas");
  await page.reload();
  await page.getByText("Física del juego").first().waitFor();
  // Sin el aviso de "Listo: … temas nombrados".
  const notice = page.getByText(/^Listo:/).locator("..").getByRole("button");
  if (await notice.count()) await notice.first().click();
  await shot("temas.png");
  await page.getByRole("tab", { name: "Grafo", exact: true }).click();
  await wait(5000); // que la física del grafo se acomode
  await shot("grafo.png");

  await browser.close();
} finally {
  server.kill();
}
