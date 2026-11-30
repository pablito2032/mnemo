// Texto pegado en Claude Code. Llega envuelto en `<pasted_content id="…">` y
// `</pasted_content id="…">`. Al importar, las etiquetas se cambian por dos
// caracteres de control: el buscador los toma como separadores (no indexa
// "pasted", "content" ni el id) y el visor sabe dónde va el recuadro.

/** Empieza un texto pegado (SO, "shift out"). */
export const PASTE_START = "\u000e";
/** Termina un texto pegado (SI, "shift in"). */
export const PASTE_END = "\u000f";

const PASTE_TAG = /<(\/?)pasted_content(?:\s[^>]*)?>/g;

/** Cambia las etiquetas de Claude Code por las marcas. */
export function markPasted(text: string): string {
  return text.replace(PASTE_TAG, (_tag, close: string) => (close ? PASTE_END : PASTE_START));
}

/** Saca las marcas y deja el texto corrido, para títulos y fragmentos. */
export function unmarkPasted(text: string): string {
  return text.replaceAll(PASTE_START, " ").replaceAll(PASTE_END, " ");
}

export interface TextPart {
  text: string;
  pasted: boolean;
}

/**
 * Parte el texto en lo escrito y lo pegado, sin los tramos vacíos. Una marca
 * sin pareja (no debería pasar) deja pegado lo que sigue hasta el final.
 */
export function splitPasted(text: string): TextPart[] {
  if (!text.includes(PASTE_START) && !text.includes(PASTE_END)) return [{ text, pasted: false }];
  const parts: TextPart[] = [];
  const push = (t: string, pasted: boolean) => {
    const clean = t.replaceAll(PASTE_END, "");
    if (clean.trim()) parts.push({ text: pasted ? trimBlankLines(clean) : clean, pasted });
  };
  let rest = text;
  for (let start = rest.indexOf(PASTE_START); start !== -1; start = rest.indexOf(PASTE_START)) {
    push(rest.slice(0, start), false);
    const end = rest.indexOf(PASTE_END, start + 1);
    push(rest.slice(start + 1, end === -1 ? undefined : end), true);
    rest = end === -1 ? "" : rest.slice(end + 1);
  }
  push(rest, false);
  return parts;
}

/** Saca las líneas en blanco de los bordes sin tocar la sangría de la primera línea con texto. */
const trimBlankLines = (t: string) => t.replace(/^\s*\n/, "").replace(/\n\s*$/, "");
