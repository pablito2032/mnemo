// Medidor de contexto (decisión 0040): cuánto del modelo ocupa el paquete,
// descontando el margen para las respuestas y lo que sume Claude.

import { LINK_MAX_CHARS, usableTokens } from "../../src/core/api.ts";

export type MeterLevel = "ok" | "tight" | "over";

export interface Meter {
  /** Tokens disponibles: el límite menos el margen. */
  usable: number;
  /** Parte de lo disponible que ocupa el paquete (puede pasar de 1). */
  share: number;
  level: MeterLevel;
}

/** Desde qué parte de lo disponible el medidor se pone amarillo. */
export const TIGHT_SHARE = 0.75;

export function measure(tokens: number, contextLimit: number, margin: number): Meter {
  const usable = usableTokens(contextLimit, margin);
  const share = tokens / usable;
  return { usable, share, level: share > 1 ? "over" : share >= TIGHT_SHARE ? "tight" : "ok" };
}

/** Si el paquete entra entero en el link de Claude Desktop. */
export const fitsLink = (chars: number) => chars <= LINK_MAX_CHARS;
