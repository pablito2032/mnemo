// Árbol de ramas de un chat de la app (decisión 0037). Solo funciones puras,
// sin dependencias de Node: las usan el servidor y el visor.

import type { Role } from "./types.ts";

/** Un mensaje de la app (con todos sus bloques) como nodo del árbol. */
export interface ThreadNode {
  /** uuid del mensaje en la exportación. */
  id: string;
  /** null en la raíz. */
  parent: string | null;
  role: Role;
  /** Posiciones de su primer y último bloque guardado. */
  firstSeq: number;
  lastSeq: number;
  createdAt: string | null;
  inMainThread: boolean;
}

/** Hijos de cada nodo (la clave null junta las raíces), en el orden en que se escribieron. */
export function childrenOf(nodes: readonly ThreadNode[]): Map<string | null, ThreadNode[]> {
  const children = new Map<string | null, ThreadNode[]>();
  for (const node of [...nodes].sort((a, b) => a.firstSeq - b.firstSeq)) {
    const list = children.get(node.parent);
    if (list) list.push(node);
    else children.set(node.parent, [node]);
  }
  return children;
}

/** true si en algún punto el chat se abre en dos o más versiones. */
export function hasForks(nodes: readonly ThreadNode[]): boolean {
  return [...childrenOf(nodes).values()].some((list) => list.length > 1);
}

/** Nodos sin hijos: cada uno es el final de una rama. */
export function leavesOf(nodes: readonly ThreadNode[]): ThreadNode[] {
  const children = childrenOf(nodes);
  return nodes.filter((n) => !children.has(n.id));
}

/** El más nuevo por fecha; a igual fecha, el que va después. */
const newer = (a: ThreadNode, b: ThreadNode) =>
  (a.createdAt ?? "") > (b.createdAt ?? "") || ((a.createdAt ?? "") === (b.createdAt ?? "") && a.firstSeq > b.firstSeq);

/**
 * El final más reciente de las ramas que salen de `fromId` (o el mismo nodo,
 * si no tiene hijos). Es adonde lleva elegir una versión en una bifurcación,
 * como en la app de Claude. null si el nodo no existe.
 */
export function newestLeaf(nodes: readonly ThreadNode[], fromId: string): string | null {
  const children = childrenOf(nodes);
  const start = nodes.find((n) => n.id === fromId);
  if (!start) return null;
  let best = start;
  const stack = [start];
  while (stack.length) {
    const node = stack.pop() as ThreadNode;
    const kids = children.get(node.id);
    if (kids) stack.push(...kids);
    else if (best === start || newer(node, best)) best = node;
  }
  return best.id;
}

/**
 * Rama automática (decisión 0022): la del mensaje más reciente. Coincide con
 * lo que calcula el importador.
 */
export function defaultLeaf(nodes: readonly ThreadNode[]): string | null {
  let best: ThreadNode | null = null;
  for (const node of nodes) if (!best || newer(node, best)) best = node;
  return best?.id ?? null;
}

/** Final de la rama marcada como principal en la base. */
export function mainLeaf(nodes: readonly ThreadNode[]): string | null {
  let last: ThreadNode | null = null;
  for (const node of nodes) if (node.inMainThread && (!last || node.firstSeq > last.firstSeq)) last = node;
  return last?.id ?? null;
}

/** Ids desde la raíz hasta `leafId`, en orden. Vacío si el nodo no existe. */
export function pathTo(nodes: readonly ThreadNode[], leafId: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const path: string[] = [];
  const seen = new Set<string>();
  let current = byId.get(leafId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.push(current.id);
    current = current.parent === null ? undefined : byId.get(current.parent);
  }
  return path.reverse();
}

/** Bifurcación sobre la rama que se ve: el nodo elegido y sus versiones hermanas. */
export interface Fork {
  node: ThreadNode;
  /** Las versiones, en el orden en que se escribieron; `node` es una de ellas. */
  siblings: ThreadNode[];
  index: number;
}

/** Las bifurcaciones por las que pasa la rama de `leafId`, desde la raíz. */
export function forksOnPath(nodes: readonly ThreadNode[], leafId: string): Fork[] {
  const children = childrenOf(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const forks: Fork[] = [];
  for (const id of pathTo(nodes, leafId)) {
    const node = byId.get(id) as ThreadNode;
    const siblings = children.get(node.parent) ?? [node];
    if (siblings.length > 1) forks.push({ node, siblings, index: siblings.indexOf(node) });
  }
  return forks;
}
