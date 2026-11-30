// Vecinos del grafo de temas (decisión 0063).

import { describe, expect, it } from "vitest";
import { normalize } from "../src/topics/embed.ts";
import { nearestNeighbors, startThreshold } from "../src/topics/graph.ts";

describe("vecinos del grafo", () => {
  const vectors = [normalize([1, 0, 0]), normalize([0.9, 0.1, 0]), normalize([0, 1, 0]), normalize([0, 0.9, 0.2]), normalize([0.5, 0.5, 0])];

  it("da los k más parecidos de cada chat, de mayor a menor y sin él mismo", () => {
    const nb = nearestNeighbors(vectors, 2);
    expect(nb.slice(0, 4).map((list) => list.map(([j]) => j))).toEqual([
      [1, 4],
      [0, 4],
      [3, 4],
      [2, 4],
    ]);
    // El del medio está más cerca de 1; 0 y 2 empatan después.
    expect(nb[4]![0]![0]).toBe(1);
    // El coseno es el mismo en las dos direcciones.
    expect(nb[0]![0]![1]).toBeCloseTo(nb[1]![0]![1]);
    expect(nb[0]![0]![1]).toBeGreaterThan(nb[0]![1]![1]);
  });

  it("con k mayor que los chats, trae todos los demás", () => {
    expect(nearestNeighbors(vectors, 99).every((list) => list.length === 4)).toBe(true);
    expect(nearestNeighbors(vectors, 0).every((list) => list.length === 0)).toBe(true);
    expect(nearestNeighbors([], 3)).toEqual([]);
  });

  it("el parecido mínimo de arranque sale del tercer vecino", () => {
    const nb = nearestNeighbors(vectors, 3);
    const third = nb.map((l) => l[2]![1]).sort((a, b) => a - b);
    expect(startThreshold(nb)).toBe(Math.round(third[0]! * 100) / 100);
    expect(startThreshold([])).toBe(0.8);
    // Con un solo vecino, usa ese.
    expect(startThreshold([[[1, 0.5]], [[0, 0.5]]])).toBe(0.5);
  });
});
