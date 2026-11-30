// Grafo de temas en el visor (decisión 0063): nombres sin choques y colores por tema.

import { describe, expect, it } from "vitest";
import type { TopicGraphTopic } from "../src/core/api.ts";
import { assignSlots, toggleColor } from "../web/src/graph/colors.ts";
import { placeLabels } from "../web/src/graph/labels.ts";

describe("nombres sin choques", () => {
  it("saltea el que pisaría a uno de más prioridad y deja los que no chocan", () => {
    const shown = placeLabels([
      { x: 0, y: 0, w: 100, h: 14 },
      { x: 50, y: 5, w: 100, h: 14 }, // pisa al primero
      { x: 0, y: 40, w: 100, h: 14 }, // abajo, libre
      { x: 300, y: 0, w: 80, h: 14 }, // al costado, libre
    ]);
    expect(shown).toEqual([true, false, true, true]);
  });

  it("los forzados se ubican igual, y los demás los esquivan", () => {
    const boxes = [
      { x: 0, y: 0, w: 100, h: 14 },
      { x: 10, y: 0, w: 100, h: 14 },
      { x: 20, y: 2, w: 100, h: 14 },
    ];
    expect(placeLabels(boxes, [false, true, false])).toEqual([true, true, false]);
  });

  it("deja aire entre dos nombres y anda con muchos", () => {
    expect(placeLabels([{ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 0, w: 10, h: 10 }], [], 2)).toEqual([true, false]);
    expect(placeLabels([{ x: 0, y: 0, w: 10, h: 10 }, { x: 13, y: 0, w: 10, h: 10 }], [], 2)).toEqual([true, true]);
    // Una grilla de 2.000 nombres separados: entran todos.
    const many = Array.from({ length: 2000 }, (_, i) => ({ x: (i % 50) * 120, y: Math.floor(i / 50) * 20, w: 100, h: 14 }));
    expect(placeLabels(many).every(Boolean)).toBe(true);
  });
});

describe("colores por tema", () => {
  const topic = (key: string, count: number): TopicGraphTopic => ({ key, name: key, accepted: false, keywords: [], count });
  const topics = Array.from({ length: 10 }, (_, i) => topic(`t${i}`, 100 - i));

  it("de entrada pinta los 8 más grandes", () => {
    const slots = assignSlots(topics, { colored: {}, uncolored: [] });
    expect([...slots.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(slots.values()).size).toBe(8);
  });

  it("al sacarle el color a uno, el lugar no pasa solo a otro; se le puede dar a otro a mano", () => {
    const off = toggleColor(topics, { colored: {}, uncolored: [] }, 2)!;
    const slots = assignSlots(topics, off);
    expect(slots.has(2)).toBe(false);
    expect(slots.has(8)).toBe(false);
    expect(slots.size).toBe(7);
    const on = toggleColor(topics, off, 9)!;
    expect(assignSlots(topics, on).get(9)).toBe(assignSlots(topics, { colored: {}, uncolored: [] }).get(2));
    // Con los 8 ocupados no hay lugar.
    expect(toggleColor(topics, on, 8)).toBeNull();
  });

  it("la elección sobrevive a otro corte: los temas nuevos ocupan los lugares libres", () => {
    const off = toggleColor(topics, { colored: {}, uncolored: [] }, 0)!;
    // Otro corte: siguen t1 y t2; aparecen dos temas nuevos, el más grande primero.
    const other = [topic("t1", 50), topic("t2", 40), topic("nuevo-a", 80), topic("nuevo-b", 10), topic("t0", 5)];
    const slots = assignSlots(other, off);
    expect(slots.get(0)).toBe(assignSlots(topics, off).get(1));
    expect(slots.has(4)).toBe(false); // t0 sigue sin color
    expect(slots.has(2)).toBe(true);
    expect(slots.has(3)).toBe(true);
  });
});
