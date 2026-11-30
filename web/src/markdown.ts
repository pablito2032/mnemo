// Markdown de los mensajes: de texto a árbol HTML (hast) con unified, remark
// y rehype, las mismas piezas que usa react-markdown por dentro. Se usan sueltas
// para guardar el árbol de cada mensaje: así, cambiar lo buscado solo vuelve a
// poner las marcas, sin interpretar de nuevo el Markdown de todo el chat.

import type { Element, Root, RootContent } from "hast";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { splitMatches } from "./highlight.ts";

/** Clases de las coincidencias, compartidas con <Highlight>. */
export const MARK_CLASS = "rounded-sm bg-amber-200 px-px text-inherit dark:bg-amber-500/40";

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm) // tablas, listas de tareas, tachado y enlaces sueltos
  // El HTML del texto llega como nodos "raw" y se pasa a texto en sanitize: se ve, no se interpreta.
  .use(remarkRehype, { allowDangerousHtml: true })
  // Sin lenguaje declarado se adivina entre los ~35 comunes; "text" y parecidos quedan sin color.
  .use(rehypeHighlight, { detect: true, plainText: ["text", "txt", "plaintext", "plain", "output"] });

const cache = new Map<string, Root>();
const CACHE_LIMIT = 5000;

/** El árbol de un texto en Markdown, ya coloreado y saneado. Se guarda: no hay que modificarlo. */
export function parseMarkdown(text: string): Root {
  let tree = cache.get(text);
  if (!tree) {
    tree = processor.runSync(processor.parse(text));
    sanitize(tree);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(text, tree);
  }
  return tree;
}

/** Pasa el HTML crudo a texto y anula los enlaces peligrosos (javascript:, data:, etc.). */
function sanitize(parent: Root | Element): void {
  parent.children = parent.children.map((child) => {
    if (child.type === "raw") return { type: "text", value: child.value };
    if (child.type === "element") {
      for (const key of ["href", "src"]) {
        const value = child.properties[key];
        if (value !== undefined) child.properties[key] = safeUrl(String(value ?? ""));
      }
      sanitize(child);
    }
    return child;
  }) as typeof parent.children;
}

const SAFE_PROTOCOL = /^(https?|mailto)$/i;

/** Igual que defaultUrlTransform de react-markdown: deja las direcciones relativas y las de protocolos seguros. */
export function safeUrl(url: string): string {
  const colon = url.indexOf(":");
  if (colon === -1) return url;
  const before = (ch: string) => {
    const i = url.indexOf(ch);
    return i !== -1 && i < colon;
  };
  if (before("/") || before("?") || before("#") || SAFE_PROTOCOL.test(url.slice(0, colon))) return url;
  return "";
}

/**
 * Devuelve el árbol con lo buscado envuelto en <mark data-match>, sin tocar el
 * original (que está en el caché). Va sobre el código ya coloreado, así también
 * marca adentro de los bloques. Una frase partida entre dos nodos (una palabra
 * en negrita y otra no, o dos piezas de código de distinto color) no se marca.
 */
export function withMarks<T extends Root | Element>(node: T, matcher: RegExp | null): T {
  if (!matcher) return node;
  let changed = false;
  const children: RootContent[] = [];
  for (const child of node.children as RootContent[]) {
    if (child.type === "element") {
      const marked = withMarks(child, matcher);
      changed ||= marked !== child;
      children.push(marked);
    } else if (child.type === "text") {
      const segments = splitMatches(child.value, matcher);
      if (!segments.some((s) => s.match)) {
        children.push(child);
        continue;
      }
      changed = true;
      for (const s of segments) children.push(s.match ? markElement(s.text) : { type: "text", value: s.text });
    } else {
      children.push(child);
    }
  }
  return changed ? { ...node, children } : node;
}

function markElement(text: string): Element {
  return {
    type: "element",
    tagName: "mark",
    properties: { dataMatch: "", className: MARK_CLASS.split(" ") },
    children: [{ type: "text", value: text }],
  };
}

/** El texto de un nodo, sin las etiquetas del coloreado ni de las marcas. */
export function nodeText(node: Root | RootContent): string {
  if (node.type === "text") return node.value;
  if (node.type === "element" || node.type === "root") return node.children.map(nodeText).join("");
  return "";
}

/** El lenguaje de un bloque de código según la clase "language-xxx" que pone el Markdown. */
export function codeLanguage(code: Element | undefined): string | null {
  const classes = code?.properties["className"];
  if (!Array.isArray(classes)) return null;
  for (const c of classes) {
    if (typeof c === "string" && c.startsWith("language-")) return c.slice("language-".length);
  }
  return null;
}
