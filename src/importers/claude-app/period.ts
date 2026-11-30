import type { RawConversation } from "./parse.ts";

/*
 * Período de una exportación (decisión 0060). Claude deja exportar "todo", los
 * últimos 30 o 90 días o un rango, y filtra por la fecha de creación del chat;
 * el manifest no lo dice. Un chat creado antes del período no podía venir, así
 * que no se marca como faltante.
 */

/** "auto" lo deduce del chat más viejo que trae, "all" la toma como completa, o la fecha de inicio (AAAA-MM-DD). */
export type ExportPeriod = "auto" | "all" | { since: string };

export interface ResolvedPeriod {
  /** Desde cuándo trae los chats; null si se toma como completa. */
  start: string | null;
  /** Lo indicó la persona (no se dedujo). */
  manual: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Convierte un pedido del CLI o la API ("auto", "all" o AAAA-MM-DD) en un período. Tira error si no es válido. */
export function parsePeriod(value: string): ExportPeriod {
  if (value === "auto" || value === "all") return value;
  if (DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00`))) return { since: value };
  throw new Error(`Período inválido: "${value}". Usá auto, all o una fecha AAAA-MM-DD.`);
}

export function resolvePeriod(
  requested: ExportPeriod | undefined,
  stored: ResolvedPeriod | null,
  conversations: RawConversation[],
  exportedAt: string,
): ResolvedPeriod {
  // Sin pedido, se respeta lo que la persona indicó la vez anterior.
  if (requested === undefined && stored?.manual) return stored;
  if (requested === "all") return { start: null, manual: true };
  if (typeof requested === "object") {
    const parsed = parsePeriod(requested.since);
    if (typeof parsed !== "object") throw new Error(`Período inválido: "${requested.since}"`);
    // Desde el comienzo de ese día, en la hora de la PC.
    return { start: new Date(`${parsed.since}T00:00:00`).toISOString(), manual: true };
  }
  return { start: oldestCreation(conversations) ?? exportedAt, manual: false };
}

/** La fecha de creación más vieja entre los chats, o null si no trae ninguno con fecha. */
function oldestCreation(conversations: RawConversation[]): string | null {
  let oldest = Infinity;
  for (const c of conversations) {
    const ms = Date.parse(c.created_at ?? "");
    if (ms < oldest) oldest = ms;
  }
  return Number.isFinite(oldest) ? new Date(oldest).toISOString() : null;
}
