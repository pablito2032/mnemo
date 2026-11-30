// Colores por tema en el grafo (decisión 0063): hasta 8 a la vez. Se
// guardan por la firma del tema, así sobreviven al deslizador de cantidad.

import { GRAPH_COLOR_SLOTS, type GraphSettings, type TopicGraphTopic } from "../../../src/core/api.ts";

type ColorSettings = Pick<GraphSettings, "colored" | "uncolored">;

/**
 * Lugar de color (0 a 7) de cada tema, por su índice. Primero van los que
 * la persona eligió; los lugares libres se dan a los temas más grandes que
 * no tienen una elección guardada (ni con color ni sin color).
 */
export function assignSlots(topics: readonly TopicGraphTopic[], settings: ColorSettings): Map<number, number> {
  const slots = new Map<number, number>();
  const used = new Set<number>();
  topics.forEach((t, i) => {
    const slot = settings.colored[t.key];
    if (slot !== undefined && !used.has(slot) && t.count > 0) {
      slots.set(i, slot);
      used.add(slot);
    }
  });
  const skip = new Set(settings.uncolored);
  const bySize = topics
    .map((t, i) => ({ t, i }))
    .filter(({ t, i }) => t.count > 0 && !slots.has(i) && !skip.has(t.key) && settings.colored[t.key] === undefined);
  bySize.sort((a, b) => b.t.count - a.t.count || a.i - b.i);
  let free = 0;
  for (const { i } of bySize) {
    while (free < GRAPH_COLOR_SLOTS && used.has(free)) free++;
    if (free >= GRAPH_COLOR_SLOTS) break;
    slots.set(i, free);
    used.add(free);
  }
  return slots;
}

/**
 * Le da o le saca el color a un tema. Guarda la foto completa de lo que se
 * ve (quién tiene color y quién no), para que al sacarle el color a uno no
 * pase ese lugar a otro tema por su cuenta. Devuelve null si no hay lugar.
 */
export function toggleColor(topics: readonly TopicGraphTopic[], settings: ColorSettings, index: number): ColorSettings | null {
  const slots = assignSlots(topics, settings);
  const target = topics[index];
  if (!target) return null;
  if (slots.has(index)) slots.delete(index);
  else {
    const used = new Set(slots.values());
    const free = [...Array(GRAPH_COLOR_SLOTS).keys()].find((s) => !used.has(s));
    if (free === undefined) return null;
    slots.set(index, free);
  }
  const colored: Record<string, number> = {};
  // Las elecciones de temas que hoy no están (otro corte) se conservan si no chocan.
  const shown = new Set(topics.map((t) => t.key));
  const usedSlots = new Set(slots.values());
  for (const [key, slot] of Object.entries(settings.colored)) if (!shown.has(key) && !usedSlots.has(slot)) colored[key] = slot;
  for (const [i, slot] of slots) colored[topics[i]!.key] = slot;
  const uncolored = settings.uncolored.filter((k) => !shown.has(k));
  topics.forEach((t, i) => {
    if (!slots.has(i) && t.count > 0) uncolored.push(t.key);
  });
  return { colored, uncolored: uncolored.slice(-200) };
}
