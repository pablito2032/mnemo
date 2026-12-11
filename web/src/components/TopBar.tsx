// Barra de arriba (decisión 0066), a todo el ancho: el logo y el nombre
// (llevan al inicio), las pantallas (Inicio y Temas), el paquete y, a la
// derecha, el estado de lo que corre solo (lectura en vivo, Descargas y
// conector). Antes iba en la cabecera de la lista, en dos renglones.

import { ConnectorButton } from "./ConnectorButton.tsx";
import { ExportWatchButton } from "./ExportWatchButton.tsx";
import { LiveToggle } from "./LiveToggle.tsx";
import { Logo } from "./Logo.tsx";
import { OpencodeLiveToggle } from "./OpencodeLiveToggle.tsx";
import { PackPanelToggle } from "./PackButtons.tsx";
import { SummaryJobButton } from "./SummaryJobButton.tsx";
import { TopicsButton } from "./TopicsButton.tsx";
import { barButton } from "./barStyles.ts";

interface Props {
  /** Qué pantalla se ve en el área grande: el inicio, Temas o un chat. */
  screen: "home" | "topics" | "chat";
  onHome: () => void;
  onToggleTopics: () => void;
  onOpenChat: (id: number) => void;
}

export function TopBar({ screen, onHome, onToggleTopics, onOpenChat }: Props) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-stone-200 bg-white px-3 dark:border-stone-800 dark:bg-stone-900">
      <button onClick={onHome} title="Ir al inicio" className="mr-3 flex items-center gap-2 rounded-md px-1 py-1 hover:bg-stone-100 dark:hover:bg-stone-800">
        <Logo size={24} />
        <h1 className="text-[15px] font-semibold tracking-tight">Mnemo</h1>
      </button>
      <nav aria-label="Pantallas" className="flex items-center gap-1">
        <button onClick={onHome} aria-pressed={screen === "home"} title="Resumen de tus chats, paquetes e importación" className={barButton(screen === "home")}>
          Inicio
        </button>
        <TopicsButton active={screen === "topics"} onClick={onToggleTopics} />
        <PackPanelToggle />
        <SummaryJobButton onOpenChat={onOpenChat} />
      </nav>
      <div role="group" aria-label="Estado" className="ml-auto flex items-center gap-1">
        <LiveToggle />
        <OpencodeLiveToggle />
        <ExportWatchButton />
        <ConnectorButton />
      </div>
    </header>
  );
}
