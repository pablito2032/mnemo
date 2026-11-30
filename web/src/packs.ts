// Paquete que se está armando (decisión 0040), compartido por el panel, el
// chat abierto y las filas de la lista. El paquete elegido y si el panel está
// abierto se recuerdan en este navegador.

import { useEffect, useState } from "react";
import type { FitPlan, PackDetail, PackMode, PackSummary } from "../../src/core/api.ts";
import * as api from "./api.ts";

export interface PackState {
  open: boolean;
  activeId: number | null;
  /** El paquete elegido, armado; null mientras llega o si no hay. */
  detail: PackDetail | null;
  /** Todos los paquetes; null mientras llegan. */
  list: PackSummary[] | null;
  busy: boolean;
  error: string | null;
  /** Sube cada vez que cambian los caracteres por token: la lista y la búsqueda se vuelven a pedir. */
  tokensVersion: number;
}

const ACTIVE_KEY = "mnemo.paquete";
const OPEN_KEY = "mnemo.paquete.abierto";

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento, el panel arranca cerrado la próxima vez.
  }
}

const savedId = Number(remembered(ACTIVE_KEY));
let state: PackState = {
  open: remembered(OPEN_KEY) === "1",
  activeId: Number.isInteger(savedId) && savedId > 0 ? savedId : null,
  detail: null,
  list: null,
  busy: false,
  error: null,
  tokensVersion: 0,
};
let started = false;
const listeners = new Set<(s: PackState) => void>();

function set(changes: Partial<PackState>) {
  state = { ...state, ...changes };
  if ("activeId" in changes) remember(ACTIVE_KEY, state.activeId === null ? null : String(state.activeId));
  if ("open" in changes) remember(OPEN_KEY, state.open ? "1" : null);
  for (const listener of listeners) listener(state);
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Corre un cambio con el panel ocupado; el error queda en el estado. */
async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
  set({ busy: true, error: null });
  try {
    return await task();
  } catch (err) {
    set({ error: errorMessage(err) });
    return undefined;
  } finally {
    set({ busy: false });
  }
}

async function refreshList() {
  try {
    set({ list: await api.fetchPacks(null) });
  } catch (err) {
    set({ list: state.list ?? [], error: errorMessage(err) });
  }
}

/** Muestra un paquete armado y actualiza la lista (cambian la cantidad y el orden). */
function show(detail: PackDetail) {
  set({ detail, activeId: detail.pack.id });
  void refreshList();
}

async function load(id: number | null) {
  if (id === null) {
    set({ detail: null, activeId: null });
    return;
  }
  try {
    show(await api.fetchPack(id, null));
  } catch {
    // Lo borraron o ya no existe: queda sin elegir.
    set({ detail: null, activeId: null });
  }
}

function start() {
  if (started) return;
  started = true;
  void refreshList();
  void load(state.activeId);
}

export function usePacks(): PackState {
  const [local, setLocal] = useState(state);
  useEffect(() => {
    listeners.add(setLocal);
    setLocal(state);
    start();
    return () => {
      listeners.delete(setLocal);
    };
  }, []);
  return local;
}

export const openPanel = () => set({ open: true });
export const closePanel = () => set({ open: false });
export const togglePanel = () => set({ open: !state.open });

export const selectPack = (id: number | null) => run(() => load(id));

export const newPack = (name: string, conversationIds: number[] = []) =>
  run(async () => {
    show(await api.createPack(name, conversationIds));
    set({ open: true });
  });

/**
 * Suma un chat al paquete elegido. Si no hay ninguno, crea uno con el título
 * del chat como nombre, que después se puede cambiar.
 */
export const addChat = (id: number, title: string | null) =>
  state.activeId === null ? newPack(title?.trim().slice(0, 80) || "Paquete nuevo", [id]) : addChats([id]);

export const addChats = (conversationIds: number[]) =>
  run(async () => {
    if (state.activeId !== null) show(await api.addToPack(state.activeId, { conversationIds }));
  });

export const addTag = (tagId: number) =>
  run(async () => {
    if (state.activeId !== null) show(await api.addToPack(state.activeId, { tagId }));
  });

export const removeChat = (conversationId: number) =>
  run(async () => {
    if (state.activeId !== null) show(await api.removeFromPack(state.activeId, conversationId));
  });

export const reorder = (conversationIds: number[]) =>
  run(async () => {
    if (state.activeId !== null) show(await api.reorderPack(state.activeId, conversationIds));
  });

export const changePack = (changes: api.PackChanges) =>
  run(async () => {
    if (state.activeId !== null) show(await api.updatePack(state.activeId, changes));
  });

/**
 * Borra paquetes y, con `deleteFiles`, sus .md (decisión 0056). Si entre ellos
 * está el elegido, pasa al primero que queda. Devuelve lo que pasó, o
 * undefined si falló (el error queda en el estado).
 */
export const removePacks = (ids: number[], deleteFiles: boolean) =>
  run(async () => {
    const result = await api.deletePacks(ids, deleteFiles);
    set({ list: result.items });
    if (state.activeId !== null && ids.includes(state.activeId)) {
      set({ detail: null, activeId: null });
      if (result.items[0]) await load(result.items[0].id);
    }
    return result;
  });

/** Cambia los caracteres por token de toda la base (decisión 0043) y vuelve a pedir lo que muestra tokens. */
export const changeCharsPerToken = (value: number) =>
  run(async () => {
    await api.saveCharsPerToken(value);
    set({ tokensVersion: state.tokensVersion + 1 });
    await load(state.activeId);
  });

/** Cambia cómo hereda un chat: completo, resumen o útil (decisión 0047), y si es híbrido (0054). */
export const setItemMode = (conversationId: number, mode: PackMode, onDemand?: boolean) =>
  run(async () => {
    if (state.activeId !== null) show(await api.setPackItemMode(state.activeId, conversationId, mode, onDemand));
  });

/** Aplica sugerencias para que el paquete entre, todas en un solo pedido (decisión 0051). */
export const applyFit = (plan: FitPlan) =>
  run(async () => {
    if (state.activeId !== null) show(await api.applyFitPlan(state.activeId, plan));
  });

/** Vuelve a pedir el paquete elegido sin marcarlo ocupado (cuando termina un resumen, por ejemplo). */
export const refreshPack = () => load(state.activeId);

/** Vuelve a pedir el paquete elegido (después de abrir un chat nuevo, por ejemplo). */
export const reloadPack = () => run(() => load(state.activeId));

/** Si un chat está en el paquete elegido. */
export const inActivePack = (s: PackState, conversationId: number) =>
  !!s.detail?.items.some((i) => i.conversation.id === conversationId);
