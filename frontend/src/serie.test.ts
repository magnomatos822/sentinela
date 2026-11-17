import { describe, expect, it } from "vitest";
import { agregar, caminho, tetoRedondo } from "./serie";

const t = (min: number) => new Date(Date.UTC(2026, 10, 10, 12, min)).toISOString();

describe("agregar", () => {
  it("mediana entre destinos por bloco, falhas listadas, DNS fora", () => {
    const s = agregar({
      A: [{ t: t(0), ms: 10, perda: 0 }, { t: t(5), ms: null, perda: 100 }],
      B: [{ t: t(0), ms: 30, perda: 33 }, { t: t(5), ms: 50, perda: 0 }],
      C: [{ t: t(0), ms: 20, perda: 0 }],
      DNS: [{ t: t(0), ms: 999, perda: 100 }],
    });
    expect(s).toEqual([
      { t: Date.parse(t(0)), ms: 20, falhas: ["B"] },
      { t: Date.parse(t(5)), ms: 50, falhas: ["A"] },
    ]);
  });
  it("exclui os nomes pedidos (servidores da ETICE)", () => {
    const s = agregar({ A: [{ t: t(0), ms: 10, perda: 0 }], E: [{ t: t(0), ms: 900, perda: 100 }] }, ["DNS", "E"]);
    expect(s).toEqual([{ t: Date.parse(t(0)), ms: 10, falhas: [] }]);
  });
  it("bloco em que ninguem respondeu tem ms null", () => {
    expect(agregar({ A: [{ t: t(0), ms: null, perda: 100 }] })[0].ms).toBeNull();
  });
});

describe("tetoRedondo", () => {
  it("1, 2 ou 5 x 10^n com folga de 10%", () => {
    expect(tetoRedondo(76)).toBe(100);
    expect(tetoRedondo(95)).toBe(200);   // 95 * 1.1 = 104.5
    expect(tetoRedondo(160)).toBe(200);
    expect(tetoRedondo(300)).toBe(500);
    expect(tetoRedondo(0)).toBe(10);
  });
});

describe("caminho", () => {
  const x = (v: number) => v / 60_000;
  const y = (v: number) => v;
  it("liga blocos seguidos e quebra em null ou bloco faltando", () => {
    const pts = [{ t: 0, v: 1 }, { t: 300_000, v: 2 }, { t: 600_000, v: null }, { t: 900_000, v: 3 },
      { t: 1_200_000, v: 4 }, { t: 2_400_000, v: 5 }];
    expect(caminho(pts, x, y, 300_000)).toBe("M0.0 1.0L5.0 2.0M15.0 3.0L20.0 4.0M40.0 5.0");
  });
});

describe("rotuloEixo (SerieTempo)", () => {
  it("casas decimais pelo passo entre marcas, vírgula decimal, sem rótulos repetidos com chuva fraca", async () => {
    const { rotuloEixo } = await import("./componentes/SerieTempo");
    expect([0, 0.05, 0.1, 0.15].map((v) => rotuloEixo(v, 0.05))).toEqual(["0,00", "0,05", "0,10", "0,15"]);
    expect([0, 0.25, 0.5].map((v) => rotuloEixo(v, 0.25))).toEqual(["0,00", "0,25", "0,50"]);
    expect([0, 0.2, 0.4].map((v) => rotuloEixo(v, 0.2))).toEqual(["0,0", "0,2", "0,4"]);
    expect([0, 10, 20, 1000].map((v) => rotuloEixo(v, 10))).toEqual(["0", "10", "20", "1000"]);
    const r = [0.02, 0.04, 0.06, 0.08, 0.1].map((v) => rotuloEixo(v, 0.02));
    expect(new Set(r).size).toBe(r.length);
  });
});
