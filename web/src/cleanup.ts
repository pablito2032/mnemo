// Textos y criterios de la limpieza de paquetes y del avance en el panel
// (decisión 0056), aparte de los componentes para probarlos solos.

import type { PackDeleteResult, PackSummary, SummaryJob } from "../../src/core/api.ts";

/** Días sin usar a partir de los cuales el atajo marca un paquete. */
export const STALE_DAYS = 30;

/** Vacío, o sin usar (ni cambiar, si nunca se usó) hace más de `STALE_DAYS` días. */
export function isStale(pack: PackSummary, now = new Date()): boolean {
  if (pack.items === 0) return true;
  const last = new Date(pack.lastUsedAt ?? pack.updatedAt).getTime();
  return now.getTime() - last > STALE_DAYS * 86_400_000;
}

/** "Se borraron 3 paquetes y 5 archivos .md." */
export function resultMessage(result: PackDeleteResult): string {
  const packs = result.deleted === 1 ? "un paquete" : `${result.deleted} paquetes`;
  const files = result.deletedFiles === 0 ? "" : result.deletedFiles === 1 ? " y un archivo .md" : ` y ${result.deletedFiles} archivos .md`;
  return `Se ${result.deleted === 1 && !result.deletedFiles ? "borró" : "borraron"} ${packs}${files}.`;
}

/** La pregunta antes de cancelar la tanda desde el panel: si tiene chats de afuera del paquete, lo dice. */
export function cancelQuestion(job: SummaryJob, packIds: readonly number[]): string {
  const outside = job.conversationIds.filter((id) => !packIds.includes(id)).length;
  const left = job.total - job.done;
  const base = `¿Cancelar la tanda? Faltan ${left} de ${job.total} ${job.total === 1 ? "chat" : "chats"}; lo ya resumido queda guardado.`;
  if (!outside) return base;
  return `${base}\n\nLa tanda también resume ${outside === 1 ? "un chat que no está" : `${outside} chats que no están`} en este paquete: se cancela entera.`;
}
