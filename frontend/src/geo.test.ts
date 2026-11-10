import { describe, expect, it } from "vitest";
import { arco, destino, distKm, estiloRota, fmtAlt, fmtRota, pontoAFrente } from "./geo";
import type { AeronaveVivo, Rota } from "./tipos";

const FOR = { iata: "FOR", icao: "SBFZ", cidade: "Fortaleza", lat: -3.776, lon: -38.533 };
const GRU = { iata: "GRU", icao: "SBGR", cidade: "São Paulo", lat: -23.436, lon: -46.473 };

const av = (extra: Partial<AeronaveVivo> = {}): AeronaveVivo => ({
  id: "TAM1", tipo: "A320", lat: -4, lon: -38.5, km: 30, alt: 10000, rumo: 0, gs: 300, emerg: false,
  matricula: "", vs: null, squawk: "", rota: null, ...extra,
});

describe("geometria", () => {
  it("haversine", () => {
    expect(distKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111.19, 1);
  });

  it("destino pelo rumo: 100 km ao norte e a leste", () => {
    const n = destino({ lat: 0, lon: 0 }, 0, 100);
    expect(n.lat).toBeCloseTo(0.8993, 3);
    expect(n.lon).toBeCloseTo(0, 6);
    const l = destino({ lat: 0, lon: 0 }, 90, 100);
    expect(l.lon).toBeCloseTo(0.8993, 3);
    expect(distKm({ lat: -3.7, lon: -38.5 }, destino({ lat: -3.7, lon: -38.5 }, 37, 42))).toBeCloseTo(42, 6);
  });

  it("arco de grande circulo comeca e termina nos pontos e fica na esfera", () => {
    const pts = arco(GRU, FOR, 10);
    expect(pts).toHaveLength(11);
    expect(pts[0].lat).toBeCloseTo(GRU.lat, 6);
    expect(pts[10].lon).toBeCloseTo(FOR.lon, 6);
    const total = pts.slice(1).reduce((s, p, i) => s + distKm(pts[i], p), 0);
    expect(total).toBeCloseTo(distKm(GRU, FOR), 0); // o arco e o caminho mais curto
  });

  it("ponto a frente: 5 min a 300 nos = 46.3 km no rumo; parado ou sem dados nao tem", () => {
    const p = pontoAFrente(av({ rumo: 90, gs: 300 }))!;
    expect(distKm(av(), p)).toBeCloseTo(46.3, 1);
    expect(p.lon).toBeGreaterThan(-38.5);
    expect(pontoAFrente(av({ alt: "ground" }))).toBeNull();
    expect(pontoAFrente(av({ rumo: null }))).toBeNull();
    expect(pontoAFrente(av({ gs: 12 }))).toBeNull();
  });
});

describe("rota e formatos", () => {
  const rota = (plausivel: boolean | null): Rota => ({ origem: GRU, destino: FOR, plausivel });
  it("estilo da rota conforme a plausibilidade", () => {
    expect(estiloRota(rota(true))).toEqual({ classe: "rota", rotulo: "rota programada" });
    expect(estiloRota(rota(false)).classe).toBe("rota incerta");
    expect(estiloRota(rota(null)).rotulo).toBe("rota programada (rumo desconhecido)");
    expect(fmtRota(rota(true))).toBe("GRU → FOR");
  });
  it("altitude", () => {
    expect(fmtAlt("ground")).toBe("SOLO");
    expect(fmtAlt(1875)).toBe("1875 ft");
    expect(fmtAlt(37000)).toBe("FL370");
    expect(fmtAlt(null)).toBe("alt ?");
  });
});
