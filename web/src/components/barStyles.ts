// Estilos de la barra de arriba (decisión 0066): los botones y los menús que
// se abren desde ella, iguales en todos los componentes que van ahí.

/** Botón de la barra; `active` lo marca como abierto o elegido. */
export const barButton = (active = false) =>
  `flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] whitespace-nowrap transition-colors disabled:opacity-60 ${
    active
      ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
      : "text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100"
  }`;

/** Menú que se abre debajo de un botón de la barra; `align` elige de qué lado se alinea. */
export const barPopover = (align: "left" | "right", width = "w-80") =>
  `absolute top-full z-30 mt-1.5 ${align === "right" ? "right-0" : "left-0"} ${width} max-w-[calc(100vw-2rem)] space-y-3 rounded-lg border border-stone-200 bg-white p-3 text-xs shadow-lg dark:border-stone-700 dark:bg-stone-900`;

/** El punto de estado: verde, ámbar, azul o hueco (apagado). */
export type DotState = "on" | "warn" | "busy" | "off" | "loading";
export const dotClass = (state: DotState) =>
  `size-2 shrink-0 rounded-full ${
    state === "on"
      ? "bg-emerald-500"
      : state === "warn"
        ? "bg-amber-500"
        : state === "busy"
          ? "bg-sky-500"
          : state === "loading"
            ? "bg-stone-300 dark:bg-stone-600"
            : "border border-stone-400 dark:border-stone-500"
  }`;

/** Botón de la barra del chat abierto (Resúmenes ▾, + Paquete, ⋯), con borde para que se lea como botón. */
export const chatButton = (active = false) =>
  `flex h-7 shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs whitespace-nowrap transition-colors disabled:opacity-50 ${
    active
      ? "border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
      : "border-stone-300 text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
  }`;
