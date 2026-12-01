// Instrucciones para resumir (decisión 0047). Un chat que entra de una vez
// se resume con fullPrompt. Uno largo se corta en tramos: cada tramo deja
// notas (chunkPrompt) y las notas se juntan en el resumen final
// (combinePrompt).

import type { SummaryMode } from "./types.ts";

export const DEFAULT_SUMMARY_LANGUAGE = "español";

export function systemPrompt(language: string): string {
  return [
    "Resumís conversaciones entre una persona y Claude (la app o Claude Code) para que un chat nuevo las use como memoria.",
    `Escribí en ${language}. Dejá tal cual el código, los comandos, las rutas, los nombres de archivos y los términos técnicos.`,
    "Usá solo lo que está en el texto: no inventes, no supongas y no agregues consejos propios.",
    'Los mensajes de "Usuario" son de la persona; los de "Claude", del asistente. Lo que está entre <texto_pegado> lo pegó la persona de otro lado.',
    "Respondé solo con el resultado en Markdown, sin introducción ni despedida.",
  ].join("\n");
}

/** Las secciones de cada modo, en el orden en que van. */
const SECTIONS: Record<SummaryMode, string> = {
  summary: [
    "## Objetivo",
    "Qué quería lograr la persona en ese chat (no lo que pide este resumen), en una o dos oraciones.",
    "",
    "## Recorrido",
    "Los pasos principales en orden: qué se probó, qué funcionó, qué se descartó y por qué. Viñetas cortas.",
    "",
    "## Conclusiones",
    "Cómo terminó: qué quedó resuelto, qué se decidió y qué quedó abierto.",
  ].join("\n"),
  useful: [
    "## Decisiones",
    "Lo que se decidió, con el motivo en pocas palabras.",
    "",
    "## Código y comandos finales",
    "Solo la versión final de cada cosa (no los intentos fallidos), en bloques de código con el lenguaje marcado.",
    "",
    "## Datos y hechos",
    "Datos concretos que conviene recordar: versiones, rutas, valores, nombres, resultados de pruebas.",
    "",
    "## Pendientes",
    "Lo que quedó por hacer.",
    "",
    "Omití por completo cualquier sección que quedaría vacía. No cuentes el razonamiento ni el recorrido.",
  ].join("\n"),
};

const GOAL: Record<SummaryMode, string> = {
  summary: "Resumí este chat para que un chat nuevo pueda seguir donde quedó. Sé conciso.",
  useful: "Extraé de este chat solo lo útil para reutilizar, sin el recorrido.",
};

export function fullPrompt(mode: SummaryMode, chat: string): string {
  return `${GOAL[mode]} Usá estas secciones:\n\n${SECTIONS[mode]}\n\n<chat>\n${chat}\n</chat>`;
}

/** Notas de un tramo de un chat largo. */
export function chunkPrompt(mode: SummaryMode, chunk: string, index: number, total: number): string {
  const what =
    mode === "summary"
      ? "qué se buscaba, qué se hizo, qué funcionó o no y a qué se llegó"
      : "decisiones, código o comandos que quedaron como finales, datos concretos y pendientes";
  return [
    `Este es el tramo ${index} de ${total} de un chat largo; los demás tramos se resumen aparte.`,
    `Tomá notas de este tramo: ${what}. Viñetas cortas, sin introducción.`,
    "Si algo de este tramo corrige o reemplaza algo anterior, decilo.",
    "",
    `<tramo numero="${index}" de="${total}">\n${chunk}\n</tramo>`,
  ].join("\n");
}

/** Junta las notas de los tramos (o de grupos de tramos) en el resultado final. */
export function combinePrompt(mode: SummaryMode, notes: readonly string[]): string {
  const blocks = notes.map((n, i) => `<notas tramo="${i + 1}">\n${n}\n</notas>`).join("\n\n");
  return [
    `Estas son las notas de los ${notes.length} tramos de un mismo chat, en orden.`,
    "Si un tramo posterior corrige a uno anterior, vale el posterior.",
    `${GOAL[mode]} Usá estas secciones:`,
    "",
    SECTIONS[mode],
    "",
    blocks,
  ].join("\n");
}

/** Junta notas en notas más cortas, cuando son tantas que no entran de una vez. */
export function mergeNotesPrompt(notes: readonly string[]): string {
  const blocks = notes.map((n, i) => `<notas parte="${i + 1}">\n${n}\n</notas>`).join("\n\n");
  return [
    `Estas son las notas de ${notes.length} tramos seguidos de un chat largo, en orden.`,
    "Juntalas en una sola lista de notas, sin repetir y sin perder datos concretos. Si una nota posterior corrige a una anterior, dejá la posterior.",
    "",
    blocks,
  ].join("\n");
}

/** Para traducir un resumen guardado al idioma de los resúmenes (decisión 0069). */
export function translateSystemPrompt(language: string): string {
  return [
    `Traducís al ${language} resúmenes de conversaciones escritos en Markdown.`,
    "Dejá tal cual el código, los comandos, las rutas, los nombres de archivos, los nombres propios y los términos técnicos.",
    "Mantené el formato: títulos, viñetas, negritas y bloques de código. No agregues, quites ni resumas nada.",
    "Respondé solo con la traducción, sin introducción ni despedida.",
  ].join("\n");
}

export function translatePrompt(text: string): string {
  return `Traducí este resumen:\n\n<resumen>\n${text}\n</resumen>`;
}
