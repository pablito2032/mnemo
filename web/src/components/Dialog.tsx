// Marco común de los diálogos (decisión 0066): el mismo fondo, el título y los
// botones fijos, y el medio con scroll cuando no entra en la pantalla.

import { useEffect, type ReactNode } from "react";

interface Props {
  /** Nombre accesible del diálogo; las pruebas lo buscan por este nombre. */
  label: string;
  /** Lo que se ve en el título; si falta, `label`. */
  title?: ReactNode;
  /** Ancho máximo, como clase de Tailwind. */
  width?: string;
  onClose: () => void;
  /** Botones del pie, alineados a la derecha. */
  footer?: ReactNode;
  /** Sin relleno en el medio: para los que arman sus propias franjas (lista de paquetes, texto). */
  bare?: boolean;
  children: ReactNode;
}

export const dialogButton =
  "rounded-md border border-stone-300 px-3 py-1.5 text-stone-700 transition-colors hover:bg-stone-100 disabled:opacity-40 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800";
export const dialogPrimary =
  "rounded-md bg-indigo-600 px-3 py-1.5 font-medium text-white transition-colors hover:bg-indigo-700 disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400";

export function Dialog({ label, title, width = "max-w-lg", onClose, footer, bare = false, children }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-[2px] sm:p-6 dark:bg-black/65" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`flex max-h-full w-full ${width} flex-col overflow-hidden rounded-xl border border-stone-200 bg-white text-sm shadow-2xl dark:border-stone-700 dark:bg-stone-900`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-200 px-5 py-3 dark:border-stone-800">
          <h2 className="text-base font-semibold">{title ?? label}</h2>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-md px-2 py-0.5 text-lg leading-none text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-800 dark:hover:bg-stone-800 dark:hover:text-stone-100"
          >
            ×
          </button>
        </header>
        <div className={`min-h-0 flex-1 overflow-y-auto ${bare ? "flex flex-col" : "space-y-4 px-5 py-4"}`}>{children}</div>
        {footer && <footer className="flex shrink-0 justify-end gap-2 border-t border-stone-200 px-5 py-3 dark:border-stone-800">{footer}</footer>}
      </div>
    </div>
  );
}
