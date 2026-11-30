// Vecinos para el grafo de temas (decisión 0063): de cada chat, sus chats
// más parecidos por el coseno entre los vectores guardados.

/** Un vecino: [índice del otro chat, coseno]. */
export type Neighbor = [number, number];

/** Producto punto: con vectores normalizados (como los guarda `embed.ts`) es el coseno. */
function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) sum += a[i]! * b[i]!;
  return sum;
}

/** Mete [j, s] en `list` (ordenada de mayor a menor) si entra entre los `k` primeros. */
function insert(list: Neighbor[], j: number, s: number, k: number): void {
  if (list.length === k && s <= list[k - 1]![1]) return;
  let at = list.length;
  while (at > 0 && list[at - 1]![1] < s) at--;
  list.splice(at, 0, [j, s]);
  if (list.length > k) list.pop();
}

/**
 * Los `k` vecinos más parecidos de cada vector, del más parecido al menos.
 * Cada par se calcula una sola vez y se anota en los dos chats: con 600
 * chats y vectores de 2.560 números tarda medio segundo.
 */
export function nearestNeighbors(vectors: readonly Float32Array[], k: number): Neighbor[][] {
  const out: Neighbor[][] = vectors.map(() => []);
  if (k <= 0) return out;
  for (let i = 0; i < vectors.length; i++) {
    const a = vectors[i]!;
    for (let j = i + 1; j < vectors.length; j++) {
      const s = dot(a, vectors[j]!);
      insert(out[i]!, j, s, k);
      insert(out[j]!, i, s, k);
    }
  }
  return out;
}

/**
 * Parecido mínimo de arranque: el percentil 15 del parecido del tercer
 * vecino, redondeado a dos decimales. Con él, casi todos los chats tienen al
 * menos una conexión (con la base real dio 0,81). Sin datos, 0,8.
 */
export function startThreshold(neighbors: readonly Neighbor[][]): number {
  const third = neighbors.map((list) => list[Math.min(2, list.length - 1)]?.[1]).filter((s): s is number => s !== undefined);
  if (third.length === 0) return 0.8;
  third.sort((a, b) => a - b);
  return Math.round(third[Math.floor(third.length * 0.15)]! * 100) / 100;
}
