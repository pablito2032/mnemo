import type { Segment } from "../highlight.ts";
import { MARK_CLASS } from "../markdown.ts";

/** Pinta los tramos, con las coincidencias en <mark>. `data-match` sirve para recorrerlas. */
export function Highlight({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.match ? (
          <mark key={i} data-match="" className={MARK_CLASS}>
            {s.text}
          </mark>
        ) : (
          s.text
        ),
      )}
    </>
  );
}
