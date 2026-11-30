import { describe, expect, it } from "vitest";
import { markPasted, PASTE_END, PASTE_START, splitPasted, unmarkPasted } from "../src/core/pasted.ts";

describe("texto pegado", () => {
  const raw = 'Mirá esto:\n<pasted_content id="854c">\n  sangría\nfin\n</pasted_content id="854c">\n¿Qué te parece?';

  it("cambia las etiquetas por las marcas, con y sin id en el cierre", () => {
    expect(markPasted(raw)).toBe(`Mirá esto:\n${PASTE_START}\n  sangría\nfin\n${PASTE_END}\n¿Qué te parece?`);
    expect(markPasted("<pasted_content>x</pasted_content>")).toBe(`${PASTE_START}x${PASTE_END}`);
    expect(markPasted("sin nada pegado")).toBe("sin nada pegado");
  });

  it("parte lo escrito y lo pegado, sin líneas en blanco en los bordes", () => {
    expect(splitPasted(markPasted(raw))).toEqual([
      { text: "Mirá esto:\n", pasted: false },
      { text: "  sangría\nfin", pasted: true },
      { text: "\n¿Qué te parece?", pasted: false },
    ]);
  });

  it("descarta los tramos vacíos y tolera una marca sin pareja", () => {
    expect(splitPasted(`\n\n${PASTE_START}\nhola\n${PASTE_END}\n`)).toEqual([{ text: "hola", pasted: true }]);
    expect(splitPasted(`antes ${PASTE_START}resto`)).toEqual([
      { text: "antes ", pasted: false },
      { text: "resto", pasted: true },
    ]);
    expect(splitPasted(`suelta${PASTE_END}`)).toEqual([{ text: "suelta", pasted: false }]);
  });

  it("sin marcas, el texto corrido", () => {
    expect(unmarkPasted(`a${PASTE_START}b${PASTE_END}c`)).toBe("a b c");
  });
});
