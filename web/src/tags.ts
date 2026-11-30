// Etiquetas compartidas por el filtro y el chat abierto (decisión 0039): se
// piden una vez y, cada vez que algo las cambia, se vuelven a pedir y se
// avisa a todos los que las muestran.

import { useEffect, useMemo, useState } from "react";
import type { ConversationTag, Tag, TagRef } from "../../src/core/api.ts";
import { fetchTags } from "./api.ts";

let current: Tag[] | null = null;
/** Cuenta los pedidos: si se cruzan, vale el último. */
let version = 0;
const listeners = new Set<(tags: Tag[]) => void>();

function publish(tags: Tag[]) {
  current = tags;
  for (const listener of listeners) listener(tags);
}

/** Vuelve a pedir las etiquetas (después de cambiar las de un chat, por ejemplo). */
export async function refreshTags(): Promise<void> {
  const mine = ++version;
  try {
    const tags = await fetchTags(null);
    if (mine === version) publish(tags);
  } catch {
    // Sin etiquetas el filtro queda vacío; se reintenta en el próximo cambio.
    if (current === null) publish([]);
  }
}

/** Reemplaza la lista con la que devolvió el servidor al renombrar o borrar. */
export function setTags(tags: Tag[]) {
  version++;
  publish(tags);
}

/**
 * Etiquetas de un chat con los nombres de ahora: si se renombró o borró una
 * después de traer el chat, se ve el cambio sin volver a pedirlo.
 */
export function useLiveTags<T extends TagRef>(tags: T[]): T[] {
  const all = useTags();
  return useMemo(() => {
    if (!all) return tags;
    const byId = new Map(all.map((t) => [t.id, t.name]));
    return tags.flatMap((t) => {
      const name = byId.get(t.id);
      return name === undefined ? [] : [{ ...t, name }];
    });
  }, [all, tags]);
}

/** Etiquetas con cuántos chats tiene cada una; null mientras llegan. */
export function useTags(): Tag[] | null {
  const [tags, setLocal] = useState(current);
  useEffect(() => {
    listeners.add(setLocal);
    if (current === null) void refreshTags();
    else setLocal(current);
    return () => {
      listeners.delete(setLocal);
    };
  }, []);
  return tags;
}

/** Borde punteado: la etiqueta la puso Mnemo con un tema automático y todavía no se confirmó. */
export const tagBorder = (t: ConversationTag) =>
  t.origin === "suggested" ? "border-dashed border-stone-400 dark:border-stone-500" : "border-transparent";

export const SUGGESTED_HINT = "La puso Mnemo al aceptar un tema automático";
