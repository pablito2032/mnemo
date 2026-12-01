// Base de demostración para las pruebas de la interfaz: chats inventados,
// nunca los de verdad. La usan e2e/server.ts y los tests de e2e/.

import { markPasted } from "../src/core/pasted.ts";
import type { Conversation, Message } from "../src/core/types.ts";
import type { Db } from "../src/db/connection.ts";
import { markMissingConversations, setHidden, upsertConversation } from "../src/db/repository.ts";
import { adoptClaudeSummaries } from "../src/db/summaries.ts";

const DAY = 86_400_000;

const dialog = (...texts: string[]): Message[] =>
  texts.map((text, i) => ({
    externalId: `m${i}`,
    role: i % 2 ? "assistant" : "user",
    kind: "text",
    text,
    toolName: null,
    createdAt: null,
    inMainThread: true,
    isSidechain: false,
  }));

const chat = (
  source: Conversation["source"],
  externalId: string,
  title: string,
  updatedAt: string,
  messages: Message[],
  projectPath: string | null = null,
): Conversation => ({ source, externalId, title, projectPath, createdAt: updatedAt, updatedAt, messages, metadata: {} });

const step = (n: number, role: Message["role"], kind: Message["kind"], text: string, toolName: string | null = null): Message => ({
  externalId: `s${n}`,
  role,
  kind,
  text,
  toolName,
  createdAt: null,
  inMainThread: true,
  isSidechain: false,
});

/** Diálogo con un tramo de pasos en el medio; la salida larga esconde "vitest" pasada la línea 20. */
const testOutput = Array.from({ length: 30 }, (_, i) =>
  i === 25 ? "resumen: vitest terminó sin errores" : `prueba ${i + 1} ok`,
).join("\n");
const withSteps: Message[] = [
  step(0, "user", "text", "Armemos la lista de chats a la izquierda."),
  step(1, "assistant", "thinking", "Conviene una lista paginada con el título y la fecha."),
  step(2, "assistant", "tool_use", JSON.stringify({ command: "npm test", description: "Correr las pruebas" }), "Bash"),
  step(3, "user", "tool_result", testOutput, "Bash"),
  step(4, "assistant", "tool_use", JSON.stringify({ file_path: "web/src/App.tsx" }), "Read"),
  step(5, "user", "tool_result", "export function App() {}", "Read"),
  step(6, "assistant", "text", "Listo. La búsqueda usa el índice FTS5 de SQLite con resaltado."),
];

export const DEMO_PROJECTS = { mnemo: "C:\\demo\\mnemo", juego: "C:\\demo\\juego", huerta: "C:\\demo\\huerta" };

/** La sesión continuada copia entera a la anterior (mismos ids de mensaje) y sigue. */
const huertaStart = ["¿Qué planto en otoño?", "Habas, arvejas y lechuga."];
const huertaOld = chat("claude-code", "cc-huerta-1", "Huerta en el balcón", "2026-06-01T10:00:00.000Z", dialog(...huertaStart), DEMO_PROJECTS.huerta);
const huertaNew = chat("claude-code", "cc-huerta-2", "Huerta en el balcón", "2026-06-02T10:00:00.000Z", dialog(
  ...huertaStart,
  "¿Cada cuánto riego las habas?",
  "Dos veces por semana, sin encharcar.",
), DEMO_PROJECTS.huerta);
huertaOld.metadata = { continuedIn: "cc-huerta-2" };

/**
 * Chat de la app con una respuesta regenerada (decisión 0037): la primera
 * respuesta quedó en otra rama y la principal es la más nueva.
 */
const panNode = (nodeId: string, parentNodeId: string | null, role: Message["role"], text: string, second: number, inMainThread: boolean): Message => ({
  externalId: `${nodeId}:0`,
  role,
  kind: "text",
  text,
  toolName: null,
  createdAt: `2026-10-03T23:${String(second).padStart(2, "0")}:00.000Z`,
  inMainThread,
  isSidechain: false,
  nodeId,
  parentNodeId,
});
const pan = chat("claude-app", "app-pan", "Receta de pan", "2026-10-03T23:30:00.000Z", [
  panNode("p1", null, "user", "¿Cuánta agua lleva un kilo de harina?", 10, true),
  panNode("p2", "p1", "assistant", "Unos 500 ml de agua tibia.", 11, false),
  panNode("p3", "p1", "assistant", "Entre 600 y 700 ml, según la harina.", 12, true),
]);

/**
 * Nueve chats: cinco de Claude Code en tres carpetas (dos son una cadena, y la
 * vieja se oculta de entrada) y cuatro de la app, uno faltante y otro oculto
 * por la persona, que tampoco se ve de entrada. La cadena va
 * primero para que, a igual valor, los demás queden arriba en el orden.
 */
export function seedDemo(db: Db, now = new Date()): void {
  const recent = new Date(now.getTime() - DAY).toISOString();
  const chats = [
    huertaOld,
    huertaNew,
    chat("claude-code", "cc-base", "Base de datos con SQLite", recent, dialog(
      "¿Qué base usamos para guardar los chats?",
      "Propongo SQLite: es un solo archivo y no necesita servidor.",
      "¿Cómo creo la **tabla** de chats?",
      [
        "## Tabla de chats",
        "",
        "Creala con un **identificador** propio:",
        "",
        "```sql",
        "CREATE TABLE chats (id INTEGER PRIMARY KEY, titulo TEXT);",
        "```",
        "",
        "| Campo | Tipo |",
        "| --- | --- |",
        "| id | entero |",
        "",
        "Esto queda como texto: <b>sin formato</b>.",
      ].join("\n"),
    ), DEMO_PROJECTS.mnemo),
    chat("claude-code", "cc-visor", "Diseño del visor", "2026-09-10T15:00:00.000Z", withSteps, DEMO_PROJECTS.mnemo),
    chat("claude-code", "cc-fisica", "Física del jugador", "2026-08-01T12:00:00.000Z", dialog(
      markPasted('El personaje atraviesa las paredes. Te paso el log:\n<pasted_content id="1a2b">\nWARN el jugador cruzó la pared en x=12\n</pasted_content id="1a2b">'),
      "Activá la detección continua de colisiones en el Rigidbody.",
    ), DEMO_PROJECTS.juego),
    pan,
    {
      ...chat("claude-app", "app-motores", "Charla sobre SQLite y Postgres", "2026-09-20T18:00:00.000Z", dialog(
        "¿Cuándo conviene Postgres?",
        "Cuando hay muchos usuarios escribiendo a la vez; para una app local alcanza con SQLite.",
      )),
      // El resumen que hace Claude y trae la exportación (decisión 0069).
      metadata: { claudeSummary: "**Conversation overview**\n\nThe person asked when Postgres is a better fit than SQLite." },
    },
    chat("claude-app", "app-viaje", "Viaje a Mendoza", "2026-07-15T10:00:00.000Z", dialog(
      "Armame un itinerario de tres días.",
      "Día 1: bodegas de Luján de Cuyo.",
    )),
    chat("claude-app", "app-planilla", "Planilla de gastos", "2026-06-01T10:00:00.000Z", dialog(
      "¿Cómo sumo una columna en la planilla?",
      "Con =SUMA(A1:A10).",
    )),
  ];
  for (const c of chats) upsertConversation(db, c, null);
  adoptClaudeSummaries(db);
  markMissingConversations(db, "claude-app", ["app-pan", "app-motores", "app-planilla"]);
  const planilla = db.prepare(`SELECT id FROM conversations WHERE external_id = 'app-planilla'`).get() as { id: number };
  setHidden(db, planilla.id, true);
}
