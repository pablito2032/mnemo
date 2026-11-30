import { describe, expect, it } from "vitest";
import { fitsLink, measure } from "../web/src/meter.ts";

describe("medidor de contexto", () => {
  it("descuenta el margen y pasa de verde a amarillo y a rojo", () => {
    expect(measure(100_000, 200_000, 20)).toEqual({ usable: 160_000, share: 0.625, level: "ok" });
    expect(measure(120_000, 200_000, 20).level).toBe("tight");
    expect(measure(160_000, 200_000, 20).level).toBe("tight");
    expect(measure(160_001, 200_000, 20).level).toBe("over");
  });

  it("sin margen usa el límite entero", () => {
    expect(measure(0, 1_000_000, 0)).toMatchObject({ usable: 1_000_000, level: "ok" });
  });

  it("sabe si entra en el link", () => {
    expect(fitsLink(14_000)).toBe(true);
    expect(fitsLink(14_001)).toBe(false);
  });
});
