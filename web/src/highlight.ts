// Resaltado de coincidencias. Los resultados de la API traen las marcas
// MATCH_START/MATCH_END; en el chat abierto se resalta acá, imitando a FTS5
// (tokenizer unicode61 sin acentos): cada palabra por prefijo y lo que va
// entre comillas como frase exacta, igual que toFtsQuery en src/db/queries.ts.

import { MATCH_END, MATCH_START } from "../../src/core/api.ts";

export interface Segment {
  text: string;
  match: boolean;
}

/** Parte un texto con marcas MATCH_START/MATCH_END en tramos. */
export function splitMarked(marked: string): Segment[] {
  const segments: Segment[] = [];
  for (const [i, part] of marked.split(MATCH_START).entries()) {
    if (i === 0) {
      if (part) segments.push({ text: part, match: false });
      continue;
    }
    const end = part.indexOf(MATCH_END);
    const inside = end === -1 ? part : part.slice(0, end);
    const after = end === -1 ? "" : part.slice(end + MATCH_END.length);
    if (inside) segments.push({ text: inside, match: true });
    if (after) segments.push({ text: after, match: false });
  }
  return segments;
}

/**
 * Minúsculas y sin acentos, carácter por carácter, para que cada posición
 * del texto plegado coincida con la del original.
 */
export function fold(text: string): string {
  // Atajo: en ASCII alcanza con toLowerCase, que no cambia el largo.
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase();
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    let folded = foldCache.get(ch);
    if (folded === undefined) {
      folded = ch.normalize("NFD").charAt(0).toLowerCase().charAt(0);
      foldCache.set(ch, folded);
    }
    out += folded;
  }
  return out;
}

const foldCache = new Map<string, string>();

const WORD = "[\\p{L}\\p{N}]";
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Arma la expresión que encuentra lo buscado en un texto plegado, o null si no hay nada que buscar. */
export function buildMatcher(query: string): RegExp | null {
  const patterns: string[] = [];
  for (const [, phrase, word] of query.matchAll(/"([^"]*)"?|(\S+)/g)) {
    const tokens = fold(phrase ?? word ?? "").match(/[\p{L}\p{N}]+/gu);
    if (!tokens) continue;
    const body = tokens.map(escapeRegExp).join(`(?:(?!${WORD})[\\s\\S])+`);
    // Igual que toFtsQuery: sin comillas, la última palabra va por prefijo.
    const tail = phrase === undefined ? `${WORD}*` : `(?!${WORD})`;
    patterns.push(`(?<!${WORD})${body}${tail}`);
  }
  // Las más largas primero, para que "casamiento" gane sobre "casa".
  patterns.sort((a, b) => b.length - a.length);
  return patterns.length ? new RegExp(patterns.join("|"), "gu") : null;
}

/** Parte un texto en tramos según las coincidencias de la expresión. */
export function splitMatches(text: string, matcher: RegExp | null): Segment[] {
  if (!matcher) return [{ text, match: false }];
  const segments: Segment[] = [];
  let last = 0;
  for (const m of fold(text).matchAll(matcher)) {
    if (m[0].length === 0) continue;
    if (m.index > last) segments.push({ text: text.slice(last, m.index), match: false });
    segments.push({ text: text.slice(m.index, m.index + m[0].length), match: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), match: false });
  return segments;
}
