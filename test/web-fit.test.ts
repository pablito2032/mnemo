import { describe, expect, it } from "vitest";
import type { PackDetail, PackItem, PackMode } from "../src/core/api.ts";
import { adviseFit, projectedTotal, toPlan } from "../web/src/fit.ts";

interface ItemSpec {
  id: number;
  tokens: number;
  mode?: PackMode;
  summary?: number;
  useful?: number;
  dialog?: number | null;
  missing?: boolean;
  estimated?: boolean;
  onDemand?: boolean;
}

const item = (s: ItemSpec): PackItem => ({
  conversation: { id: s.id, title: `Chat ${s.id}` } as PackItem["conversation"],
  mode: s.mode ?? "full",
  onDemand: s.onDemand ?? false,
  onDemandTokens: null,
  includedInId: null,
  chars: s.tokens * 2,
  tokens: s.tokens,
  summary: s.mode && s.mode !== "full" ? { state: s.missing ? "missing" : "ready", edited: false } : null,
  fit: {
    summary: { tokens: s.summary ?? 1_000, estimated: s.estimated ?? true },
    useful: { tokens: s.useful ?? 1_500, estimated: s.estimated ?? true },
    reference: 40,
    dialog: s.dialog === undefined ? null : s.dialog,
  },
});

/** Paquete con el límite en `usable` (sin margen) y un total de la suma de los chats más 100 de introducción. */
const pack = (usable: number, items: PackItem[], content: "dialog" | "tools" | "all" = "dialog"): PackDetail =>
  ({
    pack: { contextLimit: usable, margin: 0, content },
    items,
    total: { chars: 0, tokens: 100 + items.reduce((s, i) => s + i.tokens, 0) },
  }) as unknown as PackDetail;

describe("sugerencias para que el paquete entre", () => {
  it("si entra no sugiere nada", () => {
    const advice = adviseFit(pack(10_000, [item({ id: 1, tokens: 5_000 })]), "summary");
    expect(advice.excess).toBeLessThan(0);
    expect(advice.actions).toEqual([]);
    expect(advice.plan).toEqual([]);
  });

  it("resume primero los más largos y el plan para cuando entra", () => {
    const detail = pack(30_000, [item({ id: 1, tokens: 8_000 }), item({ id: 2, tokens: 20_000 }), item({ id: 3, tokens: 12_000 })]);
    const advice = adviseFit(detail, "summary");
    expect(advice.excess).toBe(10_100);
    expect(advice.actions.map((a) => (a.kind === "summarize" ? a.id : a.kind))).toEqual([2, 3, 1]);
    expect(advice.actions[0]).toMatchObject({ from: 20_000, to: 1_000, saves: 19_000, estimated: true });
    // Con el más largo alcanza.
    expect(advice.plan).toHaveLength(1);
    expect(toPlan(advice.plan)).toEqual({ modes: [{ conversationId: 2, mode: "summary", onDemand: false }], remove: [] });
  });

  it("con “Solo lo útil” usa su tamaño", () => {
    const advice = adviseFit(pack(10_000, [item({ id: 1, tokens: 20_000, useful: 3_000 })]), "useful");
    expect(advice.actions[0]).toMatchObject({ kind: "summarize", mode: "useful", to: 3_000, saves: 17_000 });
  });

  it("sugiere pasar a “Diálogo” con lo que ahorra entre todos los completos", () => {
    const detail = pack(25_000, [item({ id: 1, tokens: 20_000, dialog: 6_000 }), item({ id: 2, tokens: 15_000, dialog: 5_000 })], "all");
    const advice = adviseFit(detail, "summary");
    expect(advice.actions[0]).toEqual({ kind: "dialog", saves: 24_000 });
    expect(advice.plan).toEqual([{ kind: "dialog", saves: 24_000 }]);
    expect(toPlan(advice.plan)).toEqual({ content: "dialog", modes: [], remove: [] });
  });

  it("después de pasar a “Diálogo”, lo que ahorra resumir se cuenta sobre el diálogo", () => {
    const detail = pack(10_000, [item({ id: 1, tokens: 20_000, dialog: 6_000 }), item({ id: 2, tokens: 15_000, dialog: 5_000 })], "all");
    const { plan } = adviseFit(detail, "summary");
    expect(plan[0]).toMatchObject({ kind: "dialog" });
    expect(plan[1]).toMatchObject({ kind: "summarize", id: 1, from: 6_000, saves: 5_000 });
  });

  it("cuenta los resúmenes que faltan como si estuvieran", () => {
    const missing = item({ id: 1, tokens: 20_000, mode: "summary", missing: true, summary: 1_000 });
    const detail = pack(5_000, [missing, item({ id: 2, tokens: 3_000 })]);
    expect(projectedTotal(detail)).toBe(4_100);
    expect(adviseFit(detail, "summary").excess).toBeLessThan(0);
  });

  it("si resumiendo todo no alcanza, saca los que más ocupan", () => {
    const detail = pack(2_500, [item({ id: 1, tokens: 20_000 }), item({ id: 2, tokens: 15_000 }), item({ id: 3, tokens: 900 })]);
    const advice = adviseFit(detail, "summary");
    // Resume los dos largos y, como no alcanza, saca uno: ese ya no se resume.
    expect(advice.plan).toEqual([
      expect.objectContaining({ kind: "summarize", id: 2 }),
      expect.objectContaining({ kind: "remove", id: 1, saves: 20_000 }),
    ]);
    expect(advice.projected - advice.plan.reduce((s, a) => s + a.saves, 0)).toBeLessThanOrEqual(advice.usable);
    expect(advice.actions.some((a) => a.kind === "remove")).toBe(true);
    // El chat chico no se sugiere resumir: ahorraría menos de 500.
    expect(advice.actions.some((a) => a.kind === "summarize" && a.id === 3)).toBe(false);
  });

  it("con el chat entero a mano suma la referencia y la manda en el plan", () => {
    const detail = pack(10_000, [item({ id: 1, tokens: 20_000 })]);
    const advice = adviseFit(detail, "summary", true);
    expect(advice.actions[0]).toMatchObject({ kind: "summarize", onDemand: true, to: 1_040, saves: 18_960 });
    expect(toPlan(advice.plan)).toEqual({ modes: [{ conversationId: 1, mode: "summary", onDemand: true }], remove: [] });
  });

  it("un híbrido sin resumen se cuenta con el resumen estimado y la referencia", () => {
    const missing = item({ id: 1, tokens: 20_000, mode: "useful", missing: true, useful: 2_000, onDemand: true });
    expect(projectedTotal(pack(50_000, [missing]))).toBe(2_140);
  });

  it("no toca los chats que ya van resumidos", () => {
    const detail = pack(1_000, [item({ id: 1, tokens: 2_000, mode: "summary", estimated: false })]);
    const advice = adviseFit(detail, "summary");
    expect(advice.actions.every((a) => a.kind === "remove")).toBe(true);
  });
});
