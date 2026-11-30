/**
 * Caracteres por token, medido con /context en Claude Code: un paquete en
 * español de 42.865 caracteres ocupó unos 19.700 tokens (decisión 0043).
 * La regla de 4 del inglés se quedaba corta casi a la mitad.
 */
export const DEFAULT_CHARS_PER_TOKEN = 2.3;

/** Valores aceptados para el ajuste: fuera de esto es un error de tipeo. */
export const MIN_CHARS_PER_TOKEN = 1;
export const MAX_CHARS_PER_TOKEN = 8;

/** Estimación rápida de tokens: los caracteres divididos por el ajuste. */
export function estimateTokens(text: string, charsPerToken: number): number {
  return Math.ceil(text.length / charsPerToken);
}
