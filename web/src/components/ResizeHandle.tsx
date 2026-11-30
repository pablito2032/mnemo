// Ancho de los paneles laterales, ajustable arrastrando su borde. Se recuerda
// en este navegador (localStorage): es una comodidad de quien mira, no un
// dato de la base. Doble clic en el borde vuelve al ancho original; con el
// teclado, las flechas lo cambian de a poco.

import { useCallback, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface PanelWidth {
  width: number;
  set: (width: number) => void;
  reset: () => void;
  min: number;
  max: number;
}

export function usePanelWidth(key: string, initial: number, min = 280, max = 720): PanelWidth {
  const storageKey = `mnemo.ancho.${key}`;
  // Además del tope fijo, ningún panel pasa del 45 % de la ventana: el chat siempre tiene lugar.
  const clamp = useCallback((w: number) => Math.round(Math.max(min, Math.min(max, window.innerWidth * 0.45, w))), [min, max]);
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      return saved ? clamp(saved) : initial;
    } catch {
      return initial;
    }
  });

  const save = useCallback(
    (w: number | null) => {
      const next = w === null ? initial : clamp(w);
      setWidth(next);
      try {
        if (w === null) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, String(next));
      } catch {
        // Sin almacenamiento (ventana privada): el ancho dura hasta recargar.
      }
    },
    [clamp, initial, storageKey],
  );

  return { width, set: save, reset: () => save(null), min, max };
}

/**
 * El borde que se arrastra. `edge` es de qué lado del panel está: el panel
 * de la izquierda se ensancha hacia la derecha y el de la derecha al revés.
 */
export function ResizeHandle({ panel, edge, label }: { panel: PanelWidth; edge: "left" | "right"; label: string }) {
  const sign = edge === "right" ? 1 : -1;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = panel.width;
    document.body.classList.add("select-none", "cursor-col-resize");
    const move = (ev: globalThis.PointerEvent) => panel.set(startWidth + sign * (ev.clientX - startX));
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      document.body.classList.remove("select-none", "cursor-col-resize");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 64 : 16;
    if (e.key === "ArrowRight") panel.set(panel.width + sign * step);
    else if (e.key === "ArrowLeft") panel.set(panel.width - sign * step);
    else if (e.key === "Home") panel.reset();
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={panel.width}
      aria-valuemin={panel.min}
      aria-valuemax={panel.max}
      tabIndex={0}
      title="Arrastrá para cambiar el ancho; doble clic vuelve al original"
      onPointerDown={onPointerDown}
      onDoubleClick={panel.reset}
      onKeyDown={onKeyDown}
      className={`group absolute inset-y-0 z-10 w-2 cursor-col-resize outline-none ${edge === "right" ? "-right-1" : "-left-1"}`}
    >
      <span
        aria-hidden
        className="mx-auto block h-full w-0.5 bg-transparent transition-colors group-hover:bg-indigo-400 group-focus-visible:bg-indigo-500 group-active:bg-indigo-500"
      />
    </div>
  );
}
