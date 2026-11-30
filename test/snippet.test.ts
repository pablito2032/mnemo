import { describe, expect, it } from "vitest";
import { MATCH_END, MATCH_START } from "../src/core/api.ts";
import { PASTE_END, PASTE_START } from "../src/core/pasted.ts";
import { cleanSnippet } from "../src/core/snippet.ts";

/** Escribe las marcas como [[ ]] para que los casos se lean. */
const mark = (s: string) => s.replaceAll("[[", MATCH_START).replaceAll("]]", MATCH_END);
const unmark = (s: string) => s.replaceAll(MATCH_START, "[[").replaceAll(MATCH_END, "]]");
const clean = (snippet: string, kind: Parameters<typeof cleanSnippet>[1] = "text") =>
  unmark(cleanSnippet(mark(snippet), kind));

describe("fragmentos de la búsqueda: Markdown", () => {
  it("saca negritas, cursivas, código y tachado", () => {
    expect(clean("Usá **[[npm]] run** y `npm test`, *siempre* ~~nunca~~")).toBe("Usá [[npm]] run y npm test, siempre nunca");
  });

  it("no toca asteriscos que no son formato ni guiones bajos", () => {
    expect(clean("2 * 3 da 6 y glob src/*.ts en my_var")).toBe("2 * 3 da 6 y glob src/*.ts en my_var");
  });

  it("saca encabezados, listas, citas y casillas", () => {
    expect(clean("## Plan\n- uno\n* dos\n> cita\n- [x] hecho\n1. tres")).toBe("Plan uno dos cita hecho 1. tres");
  });

  it("saca los bloques de código y deja su contenido", () => {
    expect(clean("Corré:\n```bash\n[[npm]] start\n```\nlisto")).toBe("Corré: [[npm]] start listo");
    expect(clean("…```ts const a = 1")).toBe("… const a = 1");
  });

  it("deja el texto de los enlaces, aunque estén cortados", () => {
    expect(clean("ver [la [[guía]]](https://x.com/a) y ![logo](a.png)")).toBe("ver la [[guía]] y logo");
    expect(clean("ver [la guía](https://x.com/a…")).toBe("ver la guía…");
  });

  it("convierte las tablas en campos separados", () => {
    expect(clean("| Nombre | Edad |\n|---|:---:|\n| [[Ana]] | 3 |")).toBe("Nombre · Edad [[Ana]] · 3");
  });

  it("saca las marcas del texto pegado", () => {
    expect(clean(`Mirá:${PASTE_START}\n[[hola]]${PASTE_END}fin`)).toBe("Mirá: [[hola]] fin");
  });

  it("saca las líneas horizontales y los prefijos aunque el fragmento arranque cortado", () => {
    expect(clean("…fin\n---\n### [[Etapa]] 2")).toBe("…fin [[Etapa]] 2");
  });
});

describe("fragmentos de la búsqueda: herramientas", () => {
  it("convierte un objeto en campos y omite los vacíos", () => {
    expect(clean('{"[[returncode]]":0,"stdout":"","stderr":""}', "tool_result")).toBe("[[returncode]]: 0");
  });

  it("desescapa los textos", () => {
    expect(clean('{"command":"grep \\"[[useRepo]]\\" src\\nls","timeout":null}', "tool_use")).toBe(
      'command: grep "[[useRepo]]" src ls',
    );
  });

  it("entiende un fragmento cortado que arranca adentro de un texto", () => {
    expect(clean('…db:check 2>&1 | tail -1 && [[npm]] run typecheck","description":"Chequeo"}', "tool_use")).toBe(
      "…db:check 2>&1 | tail -1 && [[npm]] run typecheck · description: Chequeo",
    );
  });

  it("respeta una marca entre la barra y la letra", () => {
    expect(clean('{"out":"ok\\[[nnpm]] fin"}', "tool_result")).toBe("out: ok [[npm]] fin");
  });

  it("convierte los \\u", () => {
    expect(clean('{"t":"Canci\\u00f3n"}', "tool_use")).toBe("t: Canción");
  });

  it("deja tal cual la salida que no es JSON", () => {
    expect(clean("[[npm]] error code ERESOLVE\nnpm error **x**", "tool_result")).toBe("[[npm]] error code ERESOLVE npm error **x**");
  });
});
