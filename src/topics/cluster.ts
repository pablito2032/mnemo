// Agrupamiento de los chats por tema (decisión 0057). Es jerárquico
// (Ward): se calcula una vez el árbol de uniones y después se corta en la
// cantidad de temas que se pida, al instante y siempre igual para los mismos
// vectores. Así el control "más generales ↔ más finos" no recalcula nada.

export interface Merge {
  /** Representantes (índices originales) de los dos grupos que se unen. */
  a: number;
  b: number;
  /** Costo de Ward de la unión: cuánto crece la dispersión. */
  height: number;
}

/** Distancia al cuadrado entre dos vectores normalizados: 2 − 2·coseno. */
function squaredDistance(x: Float32Array, y: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < x.length; i++) dot += x[i]! * y[i]!;
  return Math.max(0, 2 - 2 * dot);
}

/**
 * El árbol de Ward por cadena de vecinos más cercanos: O(n²) en tiempo y
 * memoria. Devuelve las n − 1 uniones, de la más barata a la más cara.
 */
export function wardTree(vectors: Float32Array[]): Merge[] {
  const n = vectors.length;
  if (n < 2) return [];
  const d = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const v = squaredDistance(vectors[i]!, vectors[j]!);
      d[i * n + j] = v;
      d[j * n + i] = v;
    }
  }
  const size = new Array<number>(n).fill(1);
  const active = new Array<boolean>(n).fill(true);
  let remaining = n;
  const merges: Merge[] = [];
  const chain: number[] = [];

  while (remaining > 1) {
    if (!chain.length) chain.push(active.indexOf(true));
    const a = chain[chain.length - 1]!;
    const prev = chain.length > 1 ? chain[chain.length - 2]! : -1;
    // El más cercano a `a`; ante un empate gana el anterior de la cadena, para que termine.
    let best = prev;
    let bestDist = prev === -1 ? Infinity : d[a * n + prev]!;
    for (let k = 0; k < n; k++) {
      if (!active[k] || k === a) continue;
      const dist = d[a * n + k]!;
      if (dist < bestDist) {
        best = k;
        bestDist = dist;
      }
    }
    if (best !== prev) {
      chain.push(best);
      continue;
    }
    // `a` y `prev` son vecinos mutuos: se unen en `a`.
    chain.length -= 2;
    const b = prev;
    const sa = size[a]!;
    const sb = size[b]!;
    for (let k = 0; k < n; k++) {
      if (!active[k] || k === a || k === b) continue;
      const sk = size[k]!;
      const v = ((sa + sk) * d[k * n + a]! + (sb + sk) * d[k * n + b]! - sk * bestDist) / (sa + sb + sk);
      d[k * n + a] = v;
      d[a * n + k] = v;
    }
    size[a] = sa + sb;
    active[b] = false;
    remaining--;
    merges.push({ a, b, height: bestDist });
  }
  return merges.sort((x, y) => x.height - y.height);
}

/**
 * Corta el árbol en `k` grupos. Devuelve el grupo de cada vector (0 es el más
 * grande; a igual tamaño, el que tiene el primer vector antes).
 */
export function cutTree(n: number, merges: readonly Merge[], k: number): number[] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const groups = Math.min(Math.max(1, k), n);
  for (const m of merges.slice(0, n - groups)) parent[find(m.b)] = find(m.a);
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    members.set(root, [...(members.get(root) ?? []), i]);
  }
  const ordered = [...members.values()].sort((x, y) => y.length - x.length || x[0]! - y[0]!);
  const labels = new Array<number>(n);
  ordered.forEach((list, label) => list.forEach((i) => (labels[i] = label)));
  return labels;
}

export function centroids(vectors: Float32Array[], labels: readonly number[], k: number): Float32Array[] {
  const dims = vectors[0]?.length ?? 0;
  const sums = Array.from({ length: k }, () => new Float64Array(dims));
  vectors.forEach((v, i) => {
    const s = sums[labels[i]!]!;
    for (let j = 0; j < dims; j++) s[j]! += v[j]!;
  });
  return sums.map((s) => {
    let norm = 0;
    for (const x of s) norm += x * x;
    norm = Math.sqrt(norm) || 1;
    return Float32Array.from(s, (x) => x / norm);
  });
}

export const cosine = (x: Float32Array, y: Float32Array) => {
  let dot = 0;
  for (let i = 0; i < x.length; i++) dot += x[i]! * y[i]!;
  return dot;
};

/** Qué tan cerca tiene que estar otro tema para sugerirlo también: dentro de esta diferencia de coseno. */
export const SECONDARY_MARGIN = 0.02;

export interface Placement {
  topic: number;
  /** Coseno con el centro de su tema: cuanto más alto, más típico del tema. */
  fit: number;
  /** Otro tema casi igual de cerca, si lo hay. */
  secondary: number | null;
}

/** Para cada vector, su tema, qué tan típico es y si otro tema está casi igual de cerca. */
export function placements(vectors: Float32Array[], labels: readonly number[], centers: Float32Array[], margin = SECONDARY_MARGIN): Placement[] {
  return vectors.map((v, i) => {
    const topic = labels[i]!;
    const fit = cosine(v, centers[topic]!);
    let secondary: number | null = null;
    let best = -Infinity;
    centers.forEach((c, t) => {
      if (t === topic) return;
      const sim = cosine(v, c);
      if (sim > best) {
        best = sim;
        secondary = t;
      }
    });
    return { topic, fit, secondary: best >= fit - margin ? secondary : null };
  });
}
