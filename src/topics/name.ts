// Nombres de los temas (decisión 0057): Gemma lee las palabras clave y
// algunos títulos de cada tema y propone un nombre corto. Si no hay modelo,
// el nombre sale de las palabras clave, y siempre se puede cambiar a mano.

import type { SummaryProvider } from "../summaries/types.ts";

/** Títulos que se le muestran al modelo por tema: los más típicos primero. */
export const TITLES_FOR_NAME = 12;
export const TOPIC_NAME_MAX = 50;

const SYSTEM = `Ponés nombres a grupos de chats. Te paso palabras clave y títulos de los chats de un grupo.
Respondé solo con el nombre del tema que tienen en común: de 1 a 4 palabras, en {language}, sin comillas, sin punto final y sin explicar nada.
Que sea concreto (por ejemplo "Unity y videojuegos", "Finanzas personales", "App de notas"), no genérico como "Programación" si se puede decir algo más preciso.
Si te paso proyectos y casi todos los chats son de uno, empezá con su nombre y después lo que tienen en común, en hasta 6 palabras (por ejemplo "Kiosco: stock y ventas"). No nombres el grupo por la forma de trabajar ("inicio de tarea", "estado del proyecto", "implementación") si se puede decir de qué trata.`;

/** "unity · juego · sprite" → "Unity · juego · sprite": el nombre de respaldo. */
export function fallbackName(keywords: readonly string[]): string {
  const name = keywords.slice(0, 3).join(" · ");
  return name ? name[0]!.toUpperCase() + name.slice(1) : "Sin nombre";
}

/** Limpia la respuesta del modelo: una línea, sin comillas ni punto, con un largo razonable. */
export function cleanName(text: string): string | null {
  const line = text
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  if (!line) return null;
  const name = line
    .replace(/^(nombre|tema)\s*:\s*/i, "")
    .replace(/^["'“”«*]+|["'“”»*.]+$/g, "")
    .trim();
  if (!name || name.length > TOPIC_NAME_MAX) return null;
  return name;
}

export async function nameTopic(
  provider: SummaryProvider,
  topic: { keywords: readonly string[]; titles: readonly string[]; projects?: readonly { name: string; count: number }[] },
  language: string,
  signal?: AbortSignal,
): Promise<string> {
  const titles = topic.titles.filter(Boolean).slice(0, TITLES_FOR_NAME);
  const projects = topic.projects?.length ? [`Proyectos: ${topic.projects.map((p) => `${p.name} (${p.count} chats)`).join(", ")}`] : [];
  const prompt = [`Palabras clave: ${topic.keywords.join(", ") || "(ninguna)"}`, ...projects, "Títulos:", ...titles.map((t) => `- ${t}`)].join("\n");
  const result = await provider.complete({ system: SYSTEM.replace("{language}", language), prompt, maxTokens: 30, ...(signal ? { signal } : {}) });
  return cleanName(result.text) ?? fallbackName(topic.keywords);
}
