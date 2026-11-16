// Declinacao magnetica (crise/public/rua/wmm.js, WMM2025) contra a biblioteca de referencia pygeomag 1.1.0.
import { describe, expect, it } from "vitest";
import { anoDecimal, declinacao } from "../../crise/public/rua/wmm.js";

describe("WMM2025: declinação magnética", () => {
  it("bate com a referência (pygeomag) em vários pontos do mundo", () => {
    for (const [lat, lon, ano, ref] of [[-3.73, -38.53, 2026.87, -20.2203], [-23.55, -46.63, 2026.87, -21.9021], [40.71, -74.0, 2027.5, -12.437],
      [51.5, -0.13, 2025.0, 0.9059], [-33.87, 151.2, 2029.9, 12.8911], [64.15, -21.94, 2026.0, -11.2837], [0, 0, 2025.5, -3.9546]]) {
      expect(declinacao(lat, lon, ano)).toBeCloseTo(ref, 3);
    }
  });

  it("ano decimal", () => {
    expect(anoDecimal(Date.UTC(2026, 0, 1))).toBe(2026);
    expect(anoDecimal(Date.UTC(2026, 6, 2, 12))).toBeCloseTo(2026.5, 2);
  });
});
