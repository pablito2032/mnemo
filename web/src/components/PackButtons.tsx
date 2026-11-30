// Botones del paquete fuera del panel (decisión 0040): abrir el panel, sumar
// el chat abierto y sumar desde cada fila de la lista.

import { addChat, inActivePack, openPanel, removeChat, togglePanel, usePacks } from "../packs.ts";
import { barButton, chatButton } from "./barStyles.ts";

/** En la cabecera de la lista: abre o cierra el panel, con cuántos chats tiene el paquete. */
export function PackPanelToggle() {
  const packs = usePacks();
  const count = packs.detail?.items.length ?? 0;
  return (
    <button onClick={togglePanel} aria-expanded={packs.open} title="Armar un paquete de memoria para un chat nuevo" className={barButton(packs.open)}>
      Paquete
      {count > 0 && <span className="rounded-full bg-indigo-600 px-1.5 text-xs leading-4 font-medium text-white tabular-nums dark:bg-indigo-500">{count}</span>}
    </button>
  );
}


/** En el encabezado del chat abierto. */
export function ChatPackButton({ id, title }: { id: number; title: string | null }) {
  const packs = usePacks();
  const inside = inActivePack(packs, id);
  const name = packs.detail?.pack.name;
  if (inside) {
    return (
      <button
        className={chatButton(true)}
        disabled={packs.busy}
        onClick={() => void removeChat(id)}
        title={`Sacarlo del paquete “${name}”`}
      >
        ✓ En el paquete
      </button>
    );
  }
  return (
    <button
      className={chatButton()}
      disabled={packs.busy}
      onClick={() => {
        openPanel();
        void addChat(id, title);
      }}
      title={name ? `Sumarlo al paquete “${name}”` : "Armar un paquete nuevo con este chat"}
    >
      + Paquete
    </button>
  );
}

/** En cada fila de la lista y de la búsqueda, con el panel abierto. */
export function RowPackButton({ id, title }: { id: number; title: string | null }) {
  const packs = usePacks();
  if (!packs.open) return null;
  const inside = inActivePack(packs, id);
  const label = title ?? "Sin título";
  return (
    <button
      disabled={packs.busy}
      onClick={() => void (inside ? removeChat(id) : addChat(id, title))}
      aria-label={inside ? `Sacar “${label}” del paquete` : `Sumar “${label}” al paquete`}
      title={inside ? "Está en el paquete: tocá para sacarlo" : "Sumar al paquete"}
      className={`absolute top-2 right-2 flex size-6 items-center justify-center rounded-full border text-sm shadow-sm transition-opacity ${
        inside
          ? "border-indigo-300 bg-indigo-600 text-white dark:border-indigo-700"
          : "border-stone-300 bg-white text-stone-600 opacity-0 group-hover:opacity-100 focus:opacity-100 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300"
      }`}
    >
      {inside ? "✓" : "+"}
    </button>
  );
}
