import { createHash } from "node:crypto";
import type { Conversation } from "./types.ts";

/**
 * Hash del contenido normalizado de una conversación. Ignora el ruido del
 * archivo de origen, así que solo cambia si cambió lo que importa. Las fechas
 * de la conversación no entran: cambian con cualquier mensaje nuevo, que ya
 * se detecta por su cuenta.
 */
export function hashConversation(conversation: Conversation): string {
  const hash = createHash("sha256");
  // La metadata entra al hash: si solo cambia ella (por ejemplo, aparece el
  // resumen de Claude), igual hay que guardarla.
  hash.update(JSON.stringify([conversation.title, conversation.projectPath, conversation.metadata]));
  for (const m of conversation.messages) {
    const fields: unknown[] = [m.externalId, m.kind, m.inMainThread, m.text];
    // Solo si la fuente arma árbol, para no cambiar el hash de las demás.
    if (m.nodeId !== undefined) fields.push(m.nodeId, m.parentNodeId ?? null);
    hash.update(JSON.stringify(fields));
  }
  return hash.digest("hex");
}
