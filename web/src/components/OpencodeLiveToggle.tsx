// Interruptor de la lectura en vivo de OpenCode (decisión 0070), aparte del de
// Claude Code. El punto dice cómo está: verde mirando, ámbar con un problema,
// hueco apagada.

import { setOpencodeLiveEnabled, useLive } from "../live.ts";
import { barButton, dotClass } from "./barStyles.ts";

const time = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });

export function OpencodeLiveToggle() {
  const live = useLive();
  const status = live.opencode;
  if (!status) {
    return (
      <button disabled aria-busy title="Lectura en vivo de OpenCode" className={barButton()}>
        <span aria-hidden className={dotClass("loading")} />
        OpenCode
      </button>
    );
  }

  const problem = !live.connected ? "Sin conexión con el servidor de Mnemo" : (live.error ?? status.error);
  const on = status.enabled;
  const title = [
    on ? "Lectura en vivo de OpenCode: prendida." : "Lectura en vivo de OpenCode: apagada.",
    problem,
    on && status.watching ? `Mirando ${status.dbPath}.` : null,
    status.lastSyncAt ? `Última importación: ${time(status.lastSyncAt)}.` : null,
    on ? "Clic para apagarla." : "Clic para prenderla.",
  ]
    .filter(Boolean)
    .join("\n");

  const dot = dotClass(!on ? "off" : problem || !status.watching ? "warn" : "on");

  return (
    <button onClick={() => void setOpencodeLiveEnabled(!on)} disabled={live.busy || !live.connected} aria-pressed={on} title={title} className={barButton()}>
      <span aria-hidden className={dot} />
      OpenCode
    </button>
  );
}
