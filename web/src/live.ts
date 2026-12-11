// Lectura en vivo de Claude Code (decisión 0044) y vigilancia de Descargas
// (0045), y las tandas de resúmenes (0047) y de temas (0058): escucha los avisos del servidor por /api/events. La lista, la búsqueda y el chat abierto se
// vuelven a pedir cuando llegan chats importados.

import { useEffect, useState } from "react";
import type { ExportWatchStatus, LiveOpencodeStatus, LiveStatus, SummaryJob, SyncEvent, TopicJob } from "../../src/core/api.ts";
import * as api from "./api.ts";

export interface LiveState {
  /** null mientras no llegó, o si el servidor no tiene lectura en vivo. */
  status: LiveStatus | null;
  /** Lectura en vivo de OpenCode (decisión 0070); null mientras no llegó o si el servidor no la tiene. */
  opencode: LiveOpencodeStatus | null;
  /** Vigilancia de Descargas (decisión 0045); null mientras no llegó o si el servidor no la tiene. */
  exports: ExportWatchStatus | null;
  /** La tanda de resúmenes en curso o la última (decisión 0047); null si no hubo. */
  summaries: SummaryJob | null;
  /** La tanda de temas en curso o la última (decisión 0058); null si no hubo. */
  topics: TopicJob | null;
  /** Hay conexión con el servidor para recibir avisos. */
  connected: boolean;
  /** Sube con cada aviso de chats importados: la lista y la búsqueda se refrescan. */
  version: number;
  /** Cuántas veces se importó cada chat desde que se abrió el visor. */
  revisions: Record<number, number>;
  /** Los chats del último aviso. */
  lastChanged: number[];
  busy: boolean;
  error: string | null;
}

let state: LiveState = { status: null, opencode: null, exports: null, summaries: null, topics: null, connected: false, version: 0, revisions: {}, lastChanged: [], busy: false, error: null };
let started = false;
const listeners = new Set<(s: LiveState) => void>();

function set(changes: Partial<LiveState>) {
  state = { ...state, ...changes };
  for (const listener of listeners) listener(state);
}

function connect() {
  if (started || typeof EventSource === "undefined") return;
  started = true;
  const source = new EventSource("/api/events");
  source.onopen = () => set({ connected: true });
  // EventSource se reconecta solo; mientras tanto se muestra como desconectado.
  source.onerror = () => set({ connected: false });
  source.addEventListener("status", (e) => set({ status: JSON.parse(e.data) as LiveStatus | null }));
  source.addEventListener("opencode", (e) => set({ opencode: JSON.parse(e.data) as LiveOpencodeStatus | null }));
  source.addEventListener("exports", (e) => set({ exports: JSON.parse(e.data) as ExportWatchStatus | null }));
  source.addEventListener("summaries", (e) => set({ summaries: JSON.parse(e.data) as SummaryJob | null }));
  source.addEventListener("topics", (e) => set({ topics: JSON.parse(e.data) as TopicJob | null }));
  source.addEventListener("sync", (e) => {
    const { changed } = JSON.parse(e.data) as SyncEvent;
    const revisions = { ...state.revisions };
    for (const id of changed) revisions[id] = (revisions[id] ?? 0) + 1;
    set({ version: state.version + 1, revisions, lastChanged: changed });
  });
}

export function useLive(): LiveState {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    connect();
    return () => void listeners.delete(setS);
  }, []);
  return s;
}

/** Prende o apaga la lectura en vivo; el estado nuevo llega por el aviso "status". */
export async function setLiveEnabled(on: boolean) {
  set({ busy: true, error: null });
  try {
    await api.saveLiveClaudeCode(on);
  } catch (err) {
    set({ error: err instanceof Error ? err.message : String(err) });
  } finally {
    set({ busy: false });
  }
}

/** Prende o apaga la lectura en vivo de OpenCode; el aviso "opencode" trae el estado nuevo. */
export async function setOpencodeLiveEnabled(on: boolean) {
  set({ busy: true, error: null });
  try {
    await api.saveLiveOpencode(on);
  } catch (err) {
    set({ error: err instanceof Error ? err.message : String(err) });
  } finally {
    set({ busy: false });
  }
}
