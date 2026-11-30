import type { ElementContent } from "hast";
import { toJsxRuntime, type Components } from "hast-util-to-jsx-runtime";
import { memo, useState } from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { codeLanguage, nodeText, parseMarkdown, withMarks } from "../markdown.ts";

/**
 * Un mensaje en Markdown (con tablas y listas de tareas), código coloreado y lo
 * buscado resaltado. El HTML que venga en el texto se muestra como texto.
 */
export const MessageMarkdown = memo(function MessageMarkdown({ text, matcher }: { text: string; matcher: RegExp | null }) {
  const tree = withMarks(parseMarkdown(text), matcher);
  return (
    <div className="md">
      {toJsxRuntime(tree, { Fragment, jsx, jsxs, components: COMPONENTS, ignoreInvalidStyle: true, passKeys: true, passNode: true })}
    </div>
  );
});

const COMPONENTS: Partial<Components> = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" />,
  // Las imágenes van como enlace: mostrarlas haría que el visor pida cosas a internet por su cuenta.
  img: ({ src, alt }) =>
    typeof src === "string" && src ? (
      <a href={src} target="_blank" rel="noreferrer noopener" title={src}>
        [imagen{alt ? `: ${alt}` : ""}]
      </a>
    ) : (
      <span>[imagen{alt ? `: ${alt}` : ""}]</span>
    ),
  table: ({ node: _node, ...props }) => (
    <div className="md-table">
      <table {...props} />
    </div>
  ),
  pre: ({ node, children }) => {
    const code = node?.children.find((c: ElementContent) => c.type === "element" && c.tagName === "code");
    const element = code?.type === "element" ? code : undefined;
    return (
      <div className="md-code">
        <div className="md-code-bar">
          <span>{codeLanguage(element) ?? "código"}</span>
          <CopyButton text={element ? nodeText(element) : ""} />
        </div>
        <pre>{children}</pre>
      </div>
    );
  },
};

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text.replace(/\n$/, "")).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => setCopied(false),
    );
  };
  return (
    <button onClick={copy} className="rounded px-1.5 hover:bg-stone-200 dark:hover:bg-stone-700" aria-label="Copiar el código">
      {copied ? "Copiado" : "Copiar"}
    </button>
  );
}
