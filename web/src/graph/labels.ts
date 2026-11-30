// Nombres del grafo sin que se pisen (decisión 0063): se ubican en orden de
// prioridad y se saltea el que taparía a uno ya ubicado.

/** Un rectángulo en pantalla, en píxeles: x e y son la esquina de arriba a la izquierda. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Lado de cada celda de la grilla que acelera la búsqueda de choques. */
const CELL = 64;

/**
 * Recibe los rectángulos en orden de prioridad (el primero es el más
 * importante) y devuelve cuáles se dibujan. `forced` marca los que van
 * siempre (el chat señalado, los temas): se ubican igual y los demás los
 * esquivan. `gap` es el aire mínimo entre dos nombres.
 */
export function placeLabels(boxes: readonly LabelBox[], forced: readonly boolean[] = [], gap = 2): boolean[] {
  const grid = new Map<string, number[]>();
  const placed: LabelBox[] = [];
  const out = boxes.map(() => false);
  const cells = (b: LabelBox, visit: (key: string) => boolean | void): boolean => {
    const x0 = Math.floor((b.x - gap) / CELL),
      x1 = Math.floor((b.x + b.w + gap) / CELL);
    const y0 = Math.floor((b.y - gap) / CELL),
      y1 = Math.floor((b.y + b.h + gap) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) if (visit(`${cx},${cy}`) === true) return true;
    return false;
  };
  const hits = (a: LabelBox, b: LabelBox) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
  boxes.forEach((b, i) => {
    const clash = !forced[i] && cells(b, (key) => grid.get(key)?.some((j) => hits(b, placed[j]!)) ?? false);
    if (clash) return;
    out[i] = true;
    const at = placed.push(b) - 1;
    cells(b, (key) => {
      const list = grid.get(key);
      if (list) list.push(at);
      else grid.set(key, [at]);
    });
  });
  return out;
}
