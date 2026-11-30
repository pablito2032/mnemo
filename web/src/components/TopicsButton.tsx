// Botón "Temas" de la cabecera (decisión 0058): abre la pantalla Temas en el
// área del chat, o la cierra. Mientras corre una tanda de temas lo muestra.

import { useLive } from "../live.ts";
import { barButton } from "./barStyles.ts";

export function TopicsButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  const job = useLive().topics;
  const running = job?.state === "running";
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      title="Temas: los chats agrupados por tema, para revisarlos y aceptarlos como etiqueta"
      className={barButton(active)}
    >
      {running && <span aria-hidden className="size-2 animate-pulse rounded-full bg-sky-500" />}
      Temas
    </button>
  );
}
