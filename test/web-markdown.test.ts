import type { Element, Root, RootContent } from "hast";
import { describe, expect, it } from "vitest";
import { buildMatcher } from "../web/src/highlight.ts";
import { codeLanguage, nodeText, parseMarkdown, safeUrl, withMarks } from "../web/src/markdown.ts";

/** Todos los elementos de un árbol con esa etiqueta, en orden. */
function find(node: Root | RootContent, tagName: string): Element[] {
  if (node.type !== "root" && node.type !== "element") return [];
  const own = node.type === "element" && node.tagName === tagName ? [node] : [];
  return [...own, ...node.children.flatMap((c) => find(c, tagName))];
}

const marks = (text: string, query: string) => find(withMarks(parseMarkdown(text), buildMatcher(query)), "mark").map(nodeText);

describe("Markdown de los mensajes", () => {
  it("arma títulos, listas, tablas y listas de tareas", () => {
    const tree = parseMarkdown("# Plan\n\n- uno\n- [x] hecho\n\n| a | b |\n| - | - |\n| 1 | 2 |");
    expect(find(tree, "h1").map(nodeText)).toEqual(["Plan"]);
    expect(find(tree, "li")).toHaveLength(2);
    expect(find(tree, "input")).toHaveLength(1);
    expect(find(tree, "td").map(nodeText)).toEqual(["1", "2"]);
  });

  it("colorea el código y guarda el lenguaje", () => {
    const tree = parseMarkdown("```ts\nconst x = 1;\n```");
    const code = find(tree, "code")[0];
    expect(codeLanguage(code)).toBe("ts");
    expect(find(tree, "span").length).toBeGreaterThan(0);
    expect(nodeText(code!)).toBe("const x = 1;\n");
  });

  it("muestra el HTML del texto como texto, sin interpretarlo", () => {
    const tree = parseMarkdown('Hola <script>alert(1)</script> y <b onclick="x()">negrita</b>');
    expect(find(tree, "script")).toEqual([]);
    expect(find(tree, "b")).toEqual([]);
    expect(nodeText(tree)).toContain("<script>alert(1)</script>");
  });

  it("anula los enlaces con protocolos peligrosos", () => {
    expect(safeUrl("https://claude.ai")).toBe("https://claude.ai");
    expect(safeUrl("mailto:yo@ejemplo.com")).toBe("mailto:yo@ejemplo.com");
    expect(safeUrl("docs/a.md")).toBe("docs/a.md");
    expect(safeUrl("#titulo")).toBe("#titulo");
    expect(safeUrl("javascript:alert(1)")).toBe("");
    expect(safeUrl("data:text/html,hola")).toBe("");
    const link = find(parseMarkdown("[x](javascript:alert(1))"), "a")[0];
    expect(link?.properties["href"]).toBe("");
  });

  it("guarda el árbol de cada texto y no lo modifica al marcar", () => {
    const text = "La **base** es SQLite y la base anda.";
    const tree = parseMarkdown(text);
    expect(parseMarkdown(text)).toBe(tree);
    const marked = withMarks(tree, buildMatcher("base"));
    expect(marked).not.toBe(tree);
    expect(find(tree, "mark")).toEqual([]);
    expect(withMarks(tree, null)).toBe(tree);
    expect(withMarks(tree, buildMatcher("inexistente"))).toBe(tree);
  });

  it("marca lo buscado en texto, negritas, enlaces y código, sin tocar el formato", () => {
    expect(marks("La **base** y [la base](https://x.com) y `base`", "base")).toEqual(["base", "base", "base"]);
    expect(marks("```js\nconst base = cargar(base);\n```", "base")).toEqual(["base", "base"]);
    expect(marks("Canción con acento", "cancion")).toEqual(["Canción"]);
    const tree = withMarks(parseMarkdown("Una **base** firme"), buildMatcher("base"));
    expect(find(find(tree, "strong")[0]!, "mark").map(nodeText)).toEqual(["base"]);
  });

  it("no marca una frase partida entre negrita y texto común", () => {
    expect(marks('Una **base de** datos', '"base de datos"')).toEqual([]);
    expect(marks("Una base de datos", '"base de datos"')).toEqual(["base de datos"]);
  });

  it("no marca lo que solo está en la dirección de un enlace", () => {
    expect(marks("[documentación](https://ejemplo.com/sqlite)", "sqlite")).toEqual([]);
  });
});
