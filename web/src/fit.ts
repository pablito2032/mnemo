// Sugerencias para que el paquete entre en el contexto (decisión 0051): qué
// chats pasar a "Resumen" o "Solo lo útil" (con o sin el chat entero a mano,
// decisión 0054), pasar a "Diálogo" o sacar chats.
// Cuenta con lo que ocuparía cada chat de otra forma (PackItem.fit), que
// calcula el servidor; acá solo se combinan.

import { usableTokens, type FitPlan, type PackDetail, type PackItem, type SummaryMode } from "../../src/core/api.ts";

export type FitAction =
  | { kind: "dialog"; saves: number }
  | { kind: "summarize"; id: number; title: string | null; mode: SummaryMode; onDemand: boolean; from: number; to: number; estimated: boolean; saves: number }
  | { kind: "remove"; id: number; title: string | null; saves: number };

export interface FitAdvice {
  usable: number;
  /** Lo que ocuparía el paquete cuando estén los resúmenes que faltan. */
  projected: number;
  /** Tokens que sobran con los resúmenes que faltan; 0 o menos si entra. */
  excess: number;
  /** Cambios sueltos, el que más ahorra primero. Sacar chats aparece solo si resumiendo todo no alcanza. */
  actions: FitAction[];
  /** La combinación más corta para que entre, eligiendo en cada paso lo que más ahorra. */
  plan: FitAction[];
}

/** Por debajo de esto no vale la pena sugerir resumir un chat. */
export const MIN_SAVING = 500;

/** Un resumen o "solo lo útil" que falta: va completo hasta que exista. */
const missingSummary = (item: PackItem) => (item.mode === "summary" || item.mode === "useful") && item.summary?.state === "missing";

/** Lo que va a ocupar un chat cuando estén los resúmenes que faltan. */
function projectedTokens(item: PackItem): number {
  if (missingSummary(item) && item.fit && (item.mode === "summary" || item.mode === "useful")) {
    return item.fit[item.mode].tokens + (item.onDemand ? item.fit.reference : 0);
  }
  return item.tokens;
}

const countedItems = (items: readonly PackItem[]) => items.filter((i) => i.includedInId === null && i.fit);

/** Lo que va a ocupar el paquete cuando estén los resúmenes que faltan (con los que faltan estimados). */
export const projectedTotal = (detail: PackDetail) =>
  detail.total.tokens - countedItems(detail.items).reduce((sum, i) => sum + i.tokens - projectedTokens(i), 0);

/**
 * `mode` es con qué se resume cada chat sugerido, y `onDemand` si además va
 * como híbrido, con la referencia al chat entero (decisión 0054).
 */
export function adviseFit(detail: PackDetail, mode: SummaryMode, onDemand = false): FitAdvice {
  const { pack, items } = detail;
  const usable = usableTokens(pack.contextLimit, pack.margin);
  const counted = countedItems(items);
  const projected = projectedTotal(detail);
  const excess = projected - usable;
  if (excess <= 0) return { usable, projected, excess, actions: [], plan: [] };

  // Los que van completos son los únicos que se pueden achicar.
  const whole = counted.filter((i) => i.mode === "full");
  const canDialog = pack.content !== "dialog" && whole.some((i) => i.fit!.dialog !== null);

  // Estado de una combinación: si pasó a "Diálogo", cuáles se resumen y cuáles salen.
  interface State {
    dialog: boolean;
    summarized: Set<number>;
    removed: Set<number>;
  }
  const cost = (item: PackItem, s: State): number => {
    if (s.removed.has(item.conversation.id)) return 0;
    if (item.mode !== "full") return projectedTokens(item);
    if (s.summarized.has(item.conversation.id)) return summarizedTokens(item);
    return s.dialog ? (item.fit!.dialog ?? item.tokens) : item.tokens;
  };
  const summarizedTokens = (item: PackItem) => item.fit![mode].tokens + (onDemand ? item.fit!.reference : 0);
  const sizeOf = (s: State) => projected - counted.reduce((sum, i) => sum + projectedTokens(i) - cost(i, s), 0);

  const summarizeAction = (item: PackItem, s: State): FitAction => {
    const from = cost(item, s);
    const to = summarizedTokens(item);
    return { kind: "summarize", id: item.conversation.id, title: item.conversation.title, mode, onDemand, from, to, estimated: item.fit![mode].estimated, saves: from - to };
  };
  const dialogAction = (s: State): FitAction => ({ kind: "dialog", saves: sizeOf(s) - sizeOf({ ...s, dialog: true }) });
  const removeAction = (item: PackItem, s: State): FitAction => ({ kind: "remove", id: item.conversation.id, title: item.conversation.title, saves: cost(item, s) });

  /** Lo que se puede hacer desde un estado, sin sacar chats, el que más ahorra primero. */
  const options = (s: State): FitAction[] => {
    const list: FitAction[] = [];
    if (canDialog && !s.dialog) list.push(dialogAction(s));
    for (const item of whole) {
      if (!s.summarized.has(item.conversation.id) && !s.removed.has(item.conversation.id)) list.push(summarizeAction(item, s));
    }
    return list.filter((a) => a.saves >= MIN_SAVING).sort((a, b) => b.saves - a.saves);
  };
  const apply = (s: State, a: FitAction): State => {
    if (a.kind === "dialog") return { ...s, dialog: true };
    if (a.kind === "summarize") return { ...s, summarized: new Set([...s.summarized, a.id]) };
    return { ...s, removed: new Set([...s.removed, a.id]) };
  };

  const start: State = { dialog: false, summarized: new Set(), removed: new Set() };
  const actions = options(start);

  // El plan: lo que más ahorra en cada paso, hasta que entre.
  const plan: FitAction[] = [];
  let state = start;
  while (sizeOf(state) > usable) {
    const next = options(state)[0];
    if (!next) break;
    plan.push(next);
    state = apply(state, next);
  }
  // Si con todo eso no alcanza, salen chats: los que más ocupan primero.
  if (sizeOf(state) > usable) {
    const byCost = counted.filter((i) => !state.removed.has(i.conversation.id)).sort((a, b) => cost(b, state) - cost(a, state));
    for (const item of byCost) {
      if (sizeOf(state) <= usable) break;
      const removal = removeAction(item, state);
      // Si el plan lo resumía, ya no hace falta: solo sale, y ahorra las dos cosas juntas.
      const summarized = plan.findIndex((a) => a.kind === "summarize" && a.id === item.conversation.id);
      if (summarized >= 0) removal.saves += plan.splice(summarized, 1)[0]!.saves;
      plan.push(removal);
      state = apply(state, removal);
    }
    // Y se ofrecen sueltos, con lo que ocupan hoy.
    actions.push(...counted.map((i) => removeAction(i, start)).sort((a, b) => b.saves - a.saves));
  }
  return { usable, projected, excess, actions, plan };
}

/** Los cambios de una o varias sugerencias, para mandarlos de una vez al servidor. */
export function toPlan(actions: readonly FitAction[]): FitPlan {
  const plan: Required<FitPlan> = { content: "dialog", modes: [], remove: [] };
  let dialog = false;
  for (const a of actions) {
    if (a.kind === "dialog") dialog = true;
    else if (a.kind === "summarize") plan.modes.push({ conversationId: a.id, mode: a.mode, onDemand: a.onDemand });
    else plan.remove.push(a.id);
  }
  return { ...(dialog ? { content: plan.content } : {}), modes: plan.modes, remove: plan.remove };
}

/** Cuánto ahorra una lista de sugerencias aplicadas juntas, en el orden del plan. */
export const planSaves = (advice: FitAdvice) => advice.plan.reduce((sum, a) => sum + a.saves, 0);
