// Botón que abre un menú chico, usado en la pantalla Temas y en el encabezado del chat.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export const menuItemClass =
  "block w-full px-3 py-1.5 text-left text-sm whitespace-nowrap hover:bg-stone-100 disabled:opacity-50 dark:hover:bg-stone-800";

export interface MenuProps {
  label: ReactNode;
  ariaLabel: string;
  buttonClass: string;
  align?: "left" | "right";
  onClose?: () => void;
  children: (close: () => void) => ReactNode;
}

/** Un botón que abre un menú; se cierra al hacer clic afuera o con Esc. */
export function Menu({ label, ariaLabel, buttonClass: className, align = "right", onClose, children }: MenuProps) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    onClose?.();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={typeof label === "string" ? ariaLabel : undefined}
        title={ariaLabel}
        className={className}
      >
        {label}
      </button>
      {open && (
        <div
          role="menu"
          aria-label={ariaLabel}
          className={`absolute top-full z-30 mt-1 min-w-44 overflow-hidden rounded-lg border border-stone-200 bg-white py-1 shadow-lg dark:border-stone-700 dark:bg-stone-900 ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
