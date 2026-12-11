// Textos y fechas para mostrar, en español rioplatense.

import type { MessageKind, Source } from "../../src/core/types.ts";

export const SOURCE_LABEL: Record<Source, string> = {
  "claude-code": "Claude Code",
  "claude-app": "App",
  opencode: "OpenCode",
};

const time = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" });
const dayMonthYear = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric" });
const full = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeStyle: "short" });
const number = new Intl.NumberFormat("es-AR");

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Fecha corta para la lista: "14:32", "ayer", "12 oct." o "12 oct. 2025". */
export function shortDate(iso: string | null, now = new Date()): string {
  if (!iso) return "";
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return time.format(date);
  if (days === 1) return "ayer";
  if (date.getFullYear() === now.getFullYear()) return dayMonth.format(date);
  return dayMonthYear.format(date);
}

export function fullDate(iso: string | null): string {
  return iso ? full.format(new Date(iso)) : "sin fecha";
}

/** Día local en AAAA-MM-DD, como lo usan los campos de fecha. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Rango de días AAAA-MM-DD para mostrar: "3 oct. 2026", "Desde 1 oct. 2026", "1 oct. 2026 – 23 oct. 2026". */
export function dateRangeLabel(from: string | null, to: string | null): string {
  const show = (day: string) => {
    const [y, m, d] = day.split("-").map(Number) as [number, number, number];
    return dayMonthYear.format(new Date(y, m - 1, d));
  };
  if (from && to) return from === to ? show(from) : `${show(from)} – ${show(to)}`;
  if (from) return `Desde ${show(from)}`;
  return to ? `Hasta ${show(to)}` : "";
}

export const formatNumber = (n: number) => number.format(n);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Tiempo entre dos fechas, redondeado a la unidad que se lee mejor: "<1 min", "45 min", "3 h", "12 días", "4 meses". */
export function formatDuration(from: string | null, to: string | null): string {
  if (!from || !to) return "";
  const ms = Math.max(0, Date.parse(to) - Date.parse(from));
  if (ms < MINUTE) return "<1 min";
  if (ms < HOUR) return `${Math.round(ms / MINUTE)} min`;
  if (ms < DAY) return `${Math.round(ms / HOUR)} h`;
  const days = Math.round(ms / DAY);
  if (days < 60) return days === 1 ? "1 día" : `${days} días`;
  const months = Math.round(days / 30);
  return months < 24 ? `${months} meses` : `${Math.round(days / 365)} años`;
}

/** Parte de los tokens que es diálogo (0 a 1), o null en un chat sin tokens. */
export function dialogShare(c: { tokenEstimate: number; dialogTokenEstimate: number }): number | null {
  return c.tokenEstimate > 0 ? Math.min(1, c.dialogTokenEstimate / c.tokenEstimate) : null;
}

/** Último tramo de la ruta del proyecto: "C:\Proyectos\mnemo" → "mnemo". */
export function projectName(path: string | null): string | null {
  if (!path) return null;
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

/** Para avisar en qué tipo de mensaje está una coincidencia que no es diálogo. */
export const KIND_LABEL: Record<MessageKind, string> = {
  text: "diálogo",
  thinking: "razonamiento",
  tool_use: "llamada a herramienta",
  tool_result: "resultado de herramienta",
  image: "imagen",
  meta: "contenido adjunto",
  compact_summary: "resumen de compactación",
  command: "comando",
  system: "aviso del sistema",
  other: "bloque sin formato conocido",
};
