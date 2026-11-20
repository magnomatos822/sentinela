// Modo Rua · viagem com chuva forte: desvio dos pontos que ja alagaram (Valhalla exclude_polygons) e alerta de trecho
// que ja alagou no plano (crise/public/rua/viagem.js e viagem-ui.js).
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planejar } from "../../crise/public/rua/viagem-ui.js";
import { ALAGOU, alagouNaRota, alertas, areasEvitar, chuvaForte, lerRota, linhaDaRota, reancorar } from "../../crise/public/rua/viagem.js";

const fixture = (n) => JSON.parse(readFileSync(`${process.cwd()}/src/teste/viagem/${n}.json`, "utf-8"));
const SAIDA = Date.parse("2026-11-13T12:00:00Z");
const O = { lat: -3.7171, lon: -38.5359 }, D = { lat: -3.75, lon: -38.54 };
const iso = (ms) => new Date(ms).toISOString();
const pacote = (rua = {}) => ({ rua: { diagnostico: { situacao: "normal", condicoes: [] }, previsao: [], ...rua } });

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe("chuva forte e pontos que já alagaram", () => {
  it("chuva forte: diagnóstico, tempestade no pacote ou previsão ≥ 10 mm/h nas próximas 3 h", () => {
    expect(chuvaForte(pacote(), SAIDA)).toBe(false);
    expect(chuvaForte(null, SAIDA)).toBe(false);
    expect(chuvaForte(pacote({ diagnostico: { situacao: "chuva" } }), SAIDA)).toBe(true);
    expect(chuvaForte(pacote({ diagnostico: { situacao: "normal", condicoes: [{ tipo: "tempestade", nivel: 2 }] } }), SAIDA)).toBe(true);
    expect(chuvaForte(pacote({ tempestade: { observado: iso(SAIDA), celulas: [{ lat: 0, lon: 0 }] } }), SAIDA)).toBe(true);
    expect(chuvaForte(pacote({ previsao: [{ t: iso(SAIDA + 2 * 3600_000), chuva: 12 }] }), SAIDA)).toBe(true);
    expect(chuvaForte(pacote({ previsao: [{ t: iso(SAIDA + 5 * 3600_000), chuva: 30 }] }), SAIDA)).toBe(false);   // longe demais
  });

  it("áreas a evitar: quadrados de ~60 m no corredor, mais frequentes primeiro, sem bloquear saída e chegada", () => {
    const meio = { lat: -3.733, lon: -38.538, vezes: 1 }, frequente = { lat: -3.74, lon: -38.539, vezes: 5 };
    const fora = { lat: -3.70, lon: -38.45, vezes: 9 }, naPorta = { lat: O.lat, lon: O.lon, vezes: 9 };
    const a = areasEvitar([meio, frequente, fora, naPorta], O, D);
    expect(a).toHaveLength(2);
    const [q] = a;   // o mais frequente vem primeiro; anel fechado de [lon, lat]
    expect(q).toHaveLength(5);
    expect(q[0]).toEqual(q[4]);
    expect((q[0][0] + q[2][0]) / 2).toBeCloseTo(frequente.lon, 4);
    expect(Math.round((q[2][1] - q[0][1]) * 110570)).toBeGreaterThanOrEqual(59);
    expect(areasEvitar(Array.from({ length: 80 }, () => meio), O, D)).toHaveLength(ALAGOU.max);
  });

  it("trecho que já alagou a até 50 m da rota vira alerta (Alerta com chuva forte, senão Atenção)", () => {
    const rota = lerRota(fixture("valhalla"));
    const linha = linhaDaRota(rota, SAIDA);
    const sobre = linha[Math.floor(linha.length / 2)];
    const na = alagouNaRota([{ lat: sobre.lat, lon: sobre.lon, rua: "Rua Baixa", vezes: 3 }, { lat: sobre.lat + 0.05, lon: sobre.lon, rua: "Longe" }], linha);
    expect(na.map((p) => p.rua)).toEqual(["Rua Baixa"]);
    const plano = { modo: "veiculo", rota: { km: rota.km }, alagou: na, chuva: true };
    const al = alertas(plano).find((x) => x.fonte === "histórico de alagamentos");
    expect(al).toMatchObject({ nivel: 2 });
    expect(al.desc).toBe("trecho que já alagou (Rua Baixa, alagou em 3 dias)");
    expect(alertas({ ...plano, chuva: false }).find((x) => x.fonte === "histórico de alagamentos").nivel).toBe(1);
  });
});

describe("planejar com chuva forte", () => {
  const rede = ({ falharDesvio = false } = {}) => {
    const urls = [];
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      urls.push(url);
      const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
      if (url.includes("valhalla")) {
        const q = JSON.parse(decodeURIComponent(url.split("json=")[1]));
        if (q.exclude_polygons && falharDesvio) return new Response("{}", { status: 400 });
        return ok(fixture("valhalla"));
      }
      if (url.includes("project-osrm")) return ok(fixture("osrm"));
      if (url.includes("interpreter")) return ok({ elements: [] });
      return new Response("", { status: 503 });
    }));
    return urls;
  };
  const r = (alagou) => pacote({ diagnostico: { situacao: "chuva" }, pontos: { lista: [], alagou: { pontos: alagou } } });
  const ALAGOU_PERTO = [{ lat: -3.733, lon: -38.538, rua: "Rua Baixa", vezes: 2 }];

  it("vai ao Valhalla com exclude_polygons e o plano diz que desviou", async () => {
    const urls = rede();
    const pl = await planejar(O, D, SAIDA, () => {}, "veiculo", r(ALAGOU_PERTO));
    const q = JSON.parse(decodeURIComponent(urls[0].split("json=")[1]));
    expect(q.exclude_polygons).toHaveLength(1);
    expect(q.costing).toBe("auto");
    expect(pl).toMatchObject({ chuva: true, desvio: { pontos: 1, ok: true }, rota: { fonte: "Valhalla" } });
    const novo = reancorar(pl, { rota: lerRota(fixture("valhalla")), linha: pl.linha, grossa: pl.linha }, SAIDA + 60_000);
    expect(novo.desvio).toEqual({ pontos: 1, ok: true });
  });

  it("sem rota desviando cai na normal (OSRM) e avisa; sem chuva nem pede desvio", async () => {
    rede({ falharDesvio: true });
    const pl = await planejar(O, D, SAIDA, () => {}, "veiculo", r(ALAGOU_PERTO));
    expect(pl.desvio).toEqual({ pontos: 1, ok: false });
    expect(pl.rota.fonte).toBe("OSRM");
    const urls = rede();
    const seco = await planejar(O, D, SAIDA, () => {}, "veiculo", pacote({ pontos: { lista: [], alagou: { pontos: ALAGOU_PERTO } } }));
    expect(seco.desvio).toBeUndefined();
    expect(seco.chuva).toBe(false);
    expect(urls[0]).toContain("project-osrm");
  });
});
