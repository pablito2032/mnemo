// Interruptor de la lectura en vivo de Claude Code (decisión 0044), en la
// cabecera de la lista. El punto dice cómo está: verde mirando, ámbar con un
// problema, hueco apagada.

import { setLiveEnabled, useLive } from "../live.ts";
import { barButton, dotClass } from "./barStyles.ts";

const time = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });

export function LiveToggle() {
  const live = useLive();
  const status = live.status;
  if (!status) {
    return (
      <button disabled aria-busy title="Lectura en vivo de Claude Code" className={barButton()}>
        <span aria-hidden className={dotClass("loading")} />
        En vivo
      </button>
    );
  }

  const problem = !live.connected ? "Sin conexión con el servidor de Mnemo" : (live.error ?? status.error);
  const on = status.enabled;
  const title = [
    on ? "Lectura en vivo de Claude Code: prendida." : "Lectura en vivo de Claude Code: apagada.",
    problem,
    on && status.watching ? `Mirando ${status.projectsDir}.` : null,
    status.lastSyncAt ? `Última importación: ${time(status.lastSyncAt)}.` : null,
    on ? "Clic para apagarla." : "Clic para prenderla.",
  ]
    .filter(Boolean)
    .join("\n");

  const dot = dotClass(!on ? "off" : problem || !status.watching ? "warn" : "on");

  return (
    <button onClick={() => void setLiveEnabled(!on)} disabled={live.busy || !live.connected} aria-pressed={on} title={title} className={barButton()}>
      <span aria-hidden className={dot} />
      En vivo
    </button>
  );
}
