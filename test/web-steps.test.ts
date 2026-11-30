import { describe, expect, it } from "vitest";
import type { StepRun } from "../src/core/api.ts";
import { clipPoint, runLabel, runLabelParts } from "../web/src/steps.ts";

const run = (fields: Partial<StepRun>): StepRun => ({
  firstSeq: 1,
  lastSeq: 1,
  count: 1,
  tools: [],
  kinds: {},
  tokenEstimate: 0,
  ...fields,
});

describe("resumen de un tramo plegado", () => {
  it("nombra razonamientos, herramientas y el resto de los tipos", () => {
    expect(runLabel(run({ kinds: { thinking: 1 }, tools: [{ name: "Bash", count: 3 }, { name: "Read", count: 2 }] }))).toBe(
      "Razonamiento · 5 herramientas (Bash ×3, Read ×2)",
    );
    expect(runLabel(run({ kinds: { command: 2, system: 1 } }))).toBe("2 comandos · aviso");
  });

  it("corta la lista de herramientas a las tres más usadas", () => {
    const tools = ["A", "B", "C", "D"].map((name) => ({ name, count: 1 }));
    expect(runLabel(run({ tools }))).toBe("4 herramientas (A, B, C, …)");
  });

  it("dice qué es un tramo con solo resultados", () => {
    expect(runLabel(run({ count: 2 }))).toBe("2 resultados de herramientas");
  });
});

describe("recorte de textos largos", () => {
  it("corta en la línea 20 o a los 3000 caracteres, lo que llegue primero", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `línea ${i}`).join("\n");
    expect(lines.slice(0, clipPoint(lines) ?? undefined).split("\n")).toHaveLength(20);
    expect(clipPoint("x".repeat(5000))).toBe(3000);
  });

  it("no corta lo que entra entero", () => {
    expect(clipPoint("corto\ntexto")).toBeNull();
    expect(clipPoint(Array.from({ length: 20 }, () => "a").join("\n"))).toBeNull();
  });
});

describe("partes del resumen", () => {
  it("devuelve cada parte entera, con la primera en mayúscula", () => {
    expect(runLabelParts(run({ kinds: { thinking: 1, meta: 2 }, tools: [{ name: "Bash", count: 4 }] }))).toEqual([
      "Razonamiento",
      "4 herramientas (Bash ×4)",
      "2 textos agregados",
    ]);
  });
});
