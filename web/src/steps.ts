// Cálculos de los pasos del visor, sin React, para probarlos aparte (decisión 0031).

import type { StepRun } from "../../src/core/api.ts";
import type { MessageKind } from "../../src/core/types.ts";
import { formatNumber } from "./format.ts";

/** Singular y plural de cada tipo, para el resumen del tramo plegado. */
const KIND_NAMES: Partial<Record<MessageKind, [string, string]>> = {
  thinking: ["razonamiento", "razonamientos"],
  meta: ["texto agregado", "textos agregados"],
  compact_summary: ["resumen de compactación", "resúmenes de compactación"],
  command: ["comando", "comandos"],
  system: ["aviso", "avisos"],
  image: ["imagen", "imágenes"],
  other: ["bloque desconocido", "bloques desconocidos"],
};

/** Cuántas herramientas se nombran en el resumen antes de cortar con "…". */
const TOOLS_IN_LABEL = 3;

/** "Razonamiento · 5 herramientas (Bash ×3, Read ×2)". */
export function runLabel(run: StepRun): string {
  return runLabelParts(run).join(" · ");
}

/**
 * Las partes del resumen por separado, con la primera en mayúscula: la
 * interfaz muestra cada una entera, así la línea solo se parte entre partes.
 */
export function runLabelParts(run: StepRun): string[] {
  const parts: string[] = [];
  const thinking = run.kinds.thinking ?? 0;
  if (thinking) parts.push(thinking === 1 ? "razonamiento" : `${formatNumber(thinking)} razonamientos`);

  const calls = run.tools.reduce((sum, t) => sum + t.count, 0);
  if (calls) {
    const names = run.tools
      .slice(0, TOOLS_IN_LABEL)
      .map((t) => (t.count > 1 ? `${t.name} ×${formatNumber(t.count)}` : t.name))
      .join(", ");
    const more = run.tools.length > TOOLS_IN_LABEL ? ", …" : "";
    parts.push(`${calls === 1 ? "1 herramienta" : `${formatNumber(calls)} herramientas`} (${names}${more})`);
  }

  for (const [kind, n] of Object.entries(run.kinds) as [MessageKind, number][]) {
    const names = KIND_NAMES[kind];
    if (kind === "thinking" || !names) continue;
    parts.push(n === 1 ? names[0] : `${formatNumber(n)} ${names[1]}`);
  }
  // Un tramo con solo resultados (la llamada quedó en otro tramo).
  if (!parts.length) parts.push(run.count === 1 ? "resultado de herramienta" : `${formatNumber(run.count)} resultados de herramientas`);

  parts[0] = parts[0]!.charAt(0).toUpperCase() + parts[0]!.slice(1);
  return parts;
}

/** Hasta dónde se muestra un texto largo antes de "Ver todo". */
const CLIP_LINES = 20;
const CLIP_CHARS = 3000;

/** Posición donde cortar, o null si el texto entra entero. */
export function clipPoint(text: string): number | null {
  let cut = Math.min(text.length, CLIP_CHARS);
  let lines = 0;
  for (let i = text.indexOf("\n"); i !== -1 && i < cut; i = text.indexOf("\n", i + 1)) {
    if (++lines === CLIP_LINES) {
      cut = i;
      break;
    }
  }
  return cut < text.length ? cut : null;
}
