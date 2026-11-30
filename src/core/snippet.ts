// Limpieza de los fragmentos de la búsqueda. FTS5 recorta el texto guardado
// tal cual: el diálogo trae los símbolos de Markdown y las herramientas, el
// JSON escapado. Acá se pasan a texto legible sin tocar las marcas
// MATCH_START/MATCH_END, que siempre rodean palabras y nunca símbolos.

import { MATCH_END, MATCH_START } from "./api.ts";
import { unmarkPasted } from "./pasted.ts";
import type { MessageKind } from "./types.ts";

const ELLIPSIS = "…";
const FIELD_SEP = " · ";
const MARKS = `${MATCH_START}${MATCH_END}`;

/** Fragmento listo para mostrar en una sola línea, con las marcas intactas. */
export function cleanSnippet(snippet: string, kind: MessageKind): string {
  let text = unmarkPasted(snippet);
  if (kind === "tool_use" || kind === "tool_result" || kind === "other") {
    if (looksLikeJson(snippet)) text = jsonToText(snippet);
  } else if (kind !== "command" && kind !== "system") {
    text = stripMarkdown(text);
  }
  return text.replace(/\s+/g, " ").trim();
}

/** El fragmento sin las marcas del principio. */
const withoutLeadingMarks = (s: string) => s.replace(new RegExp(`^[${MARKS}]+`), "");

/**
 * Si el fragmento es el principio del texto, es JSON cuando arranca como tal.
 * Si está cortado ("…" adelante), se busca algo que solo aparece en JSON.
 */
function looksLikeJson(snippet: string): boolean {
  const head = withoutLeadingMarks(snippet);
  if (!head.startsWith(ELLIPSIS)) return /^[{["]/.test(head);
  return /":|","|\\["\\nt]/.test(head);
}

const ESCAPES: Record<string, string> = { n: "\n", t: " ", r: "", b: "", f: "", '"': '"', "\\": "\\", "/": "/" };

/**
 * JSON, quizás cortado en cualquier punto, a "campo: valor · campo: valor".
 * Se recorre carácter por carácter porque el recorte impide usar JSON.parse.
 * Si el fragmento arranca cortado, lo más probable es que arranque adentro de
 * un texto (los valores son lo largo del JSON).
 */
export function jsonToText(snippet: string): string {
  const head = withoutLeadingMarks(snippet);
  let inString = head.startsWith(ELLIPSIS) && !/^[{["]/.test(withoutLeadingMarks(head.slice(1)));
  let out = "";
  for (let i = 0; i < snippet.length; i++) {
    const ch = snippet[i] as string;
    if (ch === MATCH_START || ch === MATCH_END || ch === ELLIPSIS) {
      out += ch;
    } else if (inString) {
      if (ch === '"') inString = false;
      else if (ch !== "\\") out += ch;
      else {
        // Una marca puede quedar entre la barra y la letra (\n + "npm" es la palabra "nnpm"): la marca va después, para no resaltar el espacio.
        let j = i + 1;
        let carried = "";
        while (snippet[j] === MATCH_START || snippet[j] === MATCH_END) carried += snippet[j++];
        const esc = snippet[j];
        if (esc === undefined) break;
        const hex = snippet.slice(j + 1, j + 5);
        if (esc === "u" && /^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16)) + carried;
          i = j + 4;
        } else {
          out += (ESCAPES[esc] ?? esc) + carried;
          i = j;
        }
      }
    } else if (ch === '"') inString = true;
    else if (ch === ",") out += FIELD_SEP;
    else if (ch === ":") out += ": ";
    else if ("{}[]".includes(ch)) out += " ";
    else out += ch;
  }
  // Los campos vacíos ("stdout": "") no dicen nada.
  return out
    .split(FIELD_SEP)
    .filter((part) => !/^[^:]*:\s*(null)?\s*$/.test(part) && part.trim())
    .join(FIELD_SEP);
}

const LINE_PREFIX = new RegExp(`^([\\s${MARKS}${ELLIPSIS}]*)(?:#{1,6}\\s+|>\\s?|[-*+]\\s+(?:\\[[ xX]\\]\\s+)?)+`);

/** Saca los símbolos de Markdown: encabezados, listas, citas, tablas, código, negritas y enlaces. */
export function stripMarkdown(snippet: string): string {
  return snippet
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)[\w+#.-]*\s*$/.test(line)) return ""; // apertura o cierre de bloque de código
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return ""; // línea horizontal
      if (/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*(:?-{3,}:?)?\s*$/.test(line)) return ""; // separador de tabla
      line = line.replace(LINE_PREFIX, "$1");
      if (/^\s*\|/.test(line)) {
        line = line
          .replace(/^\s*\|/, "")
          .replace(/\|\s*$/, "")
          .replace(/\s*\|\s*/g, FIELD_SEP);
      }
      return line;
    })
    .join("\n")
    .replace(/```[\w+#.-]*/g, " ")
    .replace(/!?\[([^\]\n]*)\]\([^)\s…]*\)?/g, "$1")
    .replace(/\*\*|~~|`/g, "")
    // Cursiva solo con los dos asteriscos en la misma línea, para no tocar "src/*.ts" ni "2 * 3".
    .replace(/(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])/g, "$1");
}
