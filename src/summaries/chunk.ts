// Corte de un chat largo en tramos que entran en el modelo (decisión 0047).

const SEPARATOR = "\n\n";

/**
 * Agrupa las partes en orden en tramos de hasta maxChars, sin partir ninguna
 * parte que entre entera. Una parte más larga que maxChars se corta en
 * renglones, y un renglón más largo, en pedazos fijos.
 */
export function chunkParts(parts: readonly string[], maxChars: number): string[] {
  if (maxChars < 1) throw new Error("maxChars tiene que ser positivo");
  const chunks: string[] = [];
  let current = "";
  const push = (piece: string) => {
    if (!current) current = piece;
    else if (current.length + SEPARATOR.length + piece.length <= maxChars) current += SEPARATOR + piece;
    else {
      chunks.push(current);
      current = piece;
    }
  };
  for (const part of parts) {
    if (part.length <= maxChars) push(part);
    else for (const piece of splitLong(part, maxChars)) push(piece);
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Agrupa textos seguidos en grupos que suman hasta maxChars (contando un
 * separador entre cada uno). Un texto más largo que maxChars queda solo en
 * su grupo: no se corta.
 */
export function groupByLength(items: readonly string[], maxChars: number): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let length = 0;
  for (const item of items) {
    const added = current.length ? SEPARATOR.length + item.length : item.length;
    if (current.length && length + added > maxChars) {
      groups.push(current);
      current = [];
      length = 0;
    }
    length += current.length ? SEPARATOR.length + item.length : item.length;
    current.push(item);
  }
  if (current.length) groups.push(current);
  return groups;
}

/** Corta un texto largo en pedazos de hasta maxChars, por renglones si se puede. */
function splitLong(text: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    const lines = line.length <= maxChars ? [line] : slices(line, maxChars);
    for (const l of lines) {
      if (!current) current = l;
      else if (current.length + 1 + l.length <= maxChars) current += "\n" + l;
      else {
        pieces.push(current);
        current = l;
      }
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function slices(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}
