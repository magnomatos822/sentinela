// Modo Rua · cenario e plano (crise/public/rua/cenarios.js): condicoes combinadas e UMA decisao para ficar seguro.
import { describe, expect, it } from "vitest";
import { FICHAS, INCENDIO_CASA_KM, cenario, condicoesDoDiagnostico, plano, pontoPreferido } from "../../crise/public/rua/cenarios.js";
import { distanciaKm, minutosAPe, minutosVeiculo } from "../../crise/public/rua/logica.js";

const AGORA = Date.parse("2026-11-13T19:30:00Z");
const CASA = { lat: -3.7171, lon: -38.5359 };
const POS = { lat: -3.75, lon: -38.54 };                  // ~3,7 km ao sul da casa
const dia = (min) => ({ dia: true, porMs: AGORA + min * 60000, nascerMs: AGORA - 10 * 3600_000 });
const NOITE = { dia: false, porMs: AGORA - 3600_000, nascerMs: AGORA + 9 * 3600_000 };
const ponto = (tipo, dlat, extra = {}) => ({ tipo, lat: POS.lat + dlat, lon: POS.lon, nome: `${tipo} teste`, h24: false, ...extra });
const tipos = (c) => c.condicoes.map((x) => x.tipo);

const leste = (km) => POS.lon + km / (111.32 * Math.cos((POS.lat * Math.PI) / 180));
const tempestade = (km, extra = {}, idadeMin = 0) => ({ observado: AGORA - idadeMin * 60000, fonte: "GOES-19 GLM (NOAA)",
  celulas: [{ lat: POS.lat, lon: leste(km), raio_km: 6, vel_kmh: 30, rumo: 270, intensidade: "moderada", salto: false, ...extra }] });

describe("tempestade com raios (recalculada no aparelho)", () => {
  it("chega em ≤ 60 min: Alerta e decide o plano (abrigo); forte com salto em ≤ 30 min: Perigo; longe ou indo embora: nada", () => {
    const c = cenario({ agora: AGORA, pos: POS, casa: CASA, tempestade: tempestade(30) });
    const t = c.condicoes.find((x) => x.tipo === "tempestade");
    expect(t).toMatchObject({ nivel: 2, de: "L" });
    expect(Math.abs(t.eta - 38)).toBeLessThanOrEqual(1);
    expect(c.principal.tipo).toBe("tempestade");
    expect(FICHAS.tempestade.destino).toBe("abrigo");
    expect(cenario({ agora: AGORA, pos: POS, tempestade: tempestade(20, { intensidade: "forte", salto: true }) }).condicoes
      .find((x) => x.tipo === "tempestade").nivel).toBe(3);
    expect(tipos(cenario({ agora: AGORA, pos: POS, tempestade: tempestade(80) }))).not.toContain("tempestade");          // > 60 min
    expect(tipos(cenario({ agora: AGORA, pos: POS, tempestade: tempestade(30, { rumo: 90 }) }))).not.toContain("tempestade");  // indo embora
  });
  it("dado velho: a chegada anda com o relógio (20 min depois, 20 min mais perto)", () => {
    const t = cenario({ agora: AGORA, pos: POS, tempestade: tempestade(30, {}, 20) }).condicoes.find((x) => x.tipo === "tempestade");
    expect(Math.abs(t.eta - 18)).toBeLessThanOrEqual(1);
  });
});

describe("condições", () => {
  it("pacote antigo sem `condicoes`: deriva da situação e dos itens", () => {
    const d = { situacao: "apagao_regional", itens: [{ tipo: "energia", nivel: 2 }, { tipo: "internet", nivel: 1 }] };
    expect(condicoesDoDiagnostico(d)).toEqual([{ tipo: "apagao_regional", nivel: 2 }]);
    const s = { situacao: "chuva", itens: [{ tipo: "chuva", nivel: 1 }, { tipo: "trafego", nivel: 1 }] };
    expect(condicoesDoDiagnostico(s)).toEqual([{ tipo: "chuva", nivel: 1 }, { tipo: "sem_internet", nivel: 1 }]);
    expect(condicoesDoDiagnostico({ situacao: "normal", itens: [] })).toEqual([]);
    expect(condicoesDoDiagnostico({ condicoes: [{ tipo: "chuva", nivel: 1 }, { tipo: "desconhecida", nivel: 2 }] })).toEqual([{ tipo: "chuva", nivel: 1 }]);
  });

  it("combina diagnóstico e aparelho, ordena pela ficha; modificadores não decidem o plano", () => {
    const diag = { condicoes: [{ tipo: "transporte", nivel: 0 }, { tipo: "chuva", nivel: 1 }, { tipo: "sem_internet", nivel: 1 }] };
    const c = cenario({ diag, luz: NOITE, agora: AGORA, pos: POS, casa: CASA, ctx: "rural", online: false });
    expect(tipos(c)).toEqual(["chuva", "transporte", "anoitecer", "sem_internet", "sem_rede", "rural"]);
    expect(c.principal.tipo).toBe("chuva");
    expect(c.nivel).toBe(1);
    expect(c.guias).toEqual(["chuva", "transporte", "anoitecer", "sem_sinal", "acesso_rural"]);
    // so modificadores: sem principal
    expect(cenario({ online: false }).principal).toBeNull();
  });

  it("anoitecer: escuro, ou escurece antes de chegar + 30 min; perto de casa (≤ 1 km) não conta", () => {
    const min = minutosAPe(distanciaKm(POS, CASA));
    expect(tipos(cenario({ luz: dia(min + 10), agora: AGORA, pos: POS, casa: CASA }))).toEqual(["anoitecer"]);
    expect(tipos(cenario({ luz: dia(min + 60), agora: AGORA, pos: POS, casa: CASA }))).toEqual([]);
    expect(tipos(cenario({ luz: NOITE, agora: AGORA, pos: { lat: CASA.lat - 0.005, lon: CASA.lon }, casa: CASA }))).toEqual([]);
    // rural conta de carro: 3,7 km de carro (~5 min) com 60 min de luz chega com folga; a pé nao chegaria
    expect(tipos(cenario({ luz: dia(60), agora: AGORA, pos: POS, casa: CASA, ctx: "rural" }))).toEqual(["rural"]);
    expect(tipos(cenario({ luz: dia(60), agora: AGORA, pos: POS, casa: CASA }))).toEqual(["anoitecer"]);
  });
});

describe("plano", () => {
  const cen = (condicoes, extra = {}) => cenario({ diag: { condicoes }, agora: AGORA, pos: POS, casa: CASA, ...extra });

  it("chuva forte: abriga no lugar mais perto de qualquer tipo; casa a até 500 m e mais perto ganha", () => {
    const pontos = [ponto("farmacia", 0.002), ponto("hospital", 0.01)];
    const pl = plano({ cen: cen([{ tipo: "chuva", nivel: 1 }]), pos: POS, casa: CASA, pontos, agora: AGORA });
    expect(pl.tipo).toBe("abrigo");
    expect(pl.destino.tipo).toBe("farmacia");
    expect(pl.texto).toBe("Abrigue-se: farmacia teste a 222 m.");
    const perto = { lat: POS.lat + 0.001, lon: POS.lon };
    const c2 = cenario({ diag: { condicoes: [{ tipo: "chuva", nivel: 1 }] }, pos: POS, casa: perto, agora: AGORA });
    expect(plano({ cen: c2, pos: POS, casa: perto, pontos, agora: AGORA }).tipo).toBe("casa");
    expect(plano({ cen: cen([{ tipo: "chuva", nivel: 1 }]), pos: POS, casa: CASA, pontos: [], agora: AGORA }).tipo).toBe("abrigo_sem_ponto");
  });

  it("aviso: prefere hospital/bombeiros/polícia; sem eles, o lugar mais perto", () => {
    const pontos = [ponto("farmacia", 0.001), ponto("bombeiros", 0.006)];
    expect(plano({ cen: cen([{ tipo: "aviso", nivel: 2 }]), pos: POS, casa: CASA, pontos, agora: AGORA }).destino.tipo).toBe("bombeiros");
    expect(plano({ cen: cen([{ tipo: "aviso", nivel: 2 }]), pos: POS, casa: CASA, pontos: [pontos[0]], agora: AGORA }).destino.tipo).toBe("farmacia");
  });

  it("apagão: aberto 24 h ganha se estiver a até 1,5× do mais perto", () => {
    const f = FICHAS.apagao_regional;
    const hosp = ponto("hospital", 0.009), posto24 = ponto("posto", 0.012, { h24: true }), longe24 = ponto("posto", 0.03, { h24: true });
    expect(pontoPreferido(f, [hosp, posto24], POS, 5).tipo).toBe("posto");
    expect(pontoPreferido(f, [hosp, longe24], POS, 5).tipo).toBe("hospital");
    expect(pontoPreferido(f, [ponto("farmacia", 0.001)], POS, 5)).toBeNull();          // farmacia nao e da ficha
  });

  it("casa com luz; longe e escurecendo: lugar 24 h ou carona; perto no escuro: vai assim mesmo", () => {
    const min = minutosAPe(distanciaKm(POS, CASA));
    const transporte = [{ tipo: "transporte", nivel: 0 }];
    const pl = plano({ cen: cen(transporte), pos: POS, casa: CASA, pontos: [], luz: dia(min + 90), agora: AGORA });
    expect(pl).toMatchObject({ tipo: "casa", minutos: min, modo: "a pé" });
    expect(pl.texto).toMatch(/^Vá para casa agora: 1 h 0\d a pé; escurece em 2 h 3\d\.$/);
    const pontos = [ponto("posto", 0.004, { h24: true, nome: "Posto 24" }), ponto("hospital", 0.002)];
    const escuro = plano({ cen: cen(transporte), pos: POS, casa: CASA, pontos, luz: NOITE, agora: AGORA });
    expect(escuro.tipo).toBe("ponto_24h");
    expect(escuro.destino.nome).toBe("Posto 24");
    expect(escuro.texto).toMatch(/^Já escureceu e a casa fica a 1 h 0\d a pé\. Espere em Posto 24 \(24 h, 44\d m\) ou peça carona\.$/);
    const sem24 = plano({ cen: cen(transporte), pos: POS, casa: CASA, pontos: [pontos[1]], luz: NOITE, agora: AGORA });
    expect(sem24.tipo).toBe("casa");
    expect(sem24.texto).toMatch(/ruas iluminadas e movimentadas: .*; se puder, peça carona\.$/);
  });

  it("rural conta de carro; em casa fica; sem posição pede localização; normal mostra a casa", () => {
    const rural = cenario({ diag: { condicoes: [{ tipo: "calor", nivel: 1 }] }, pos: POS, casa: CASA, ctx: "rural", luz: dia(300), agora: AGORA });
    expect(plano({ cen: rural, pos: POS, casa: CASA, luz: dia(300), agora: AGORA, ctx: "rural" }))
      .toMatchObject({ tipo: "casa", modo: "de carro", minutos: minutosVeiculo(distanciaKm(POS, CASA)) });
    const emCasa = plano({ cen: cen([{ tipo: "chuva", nivel: 1 }]), pos: CASA, casa: CASA, agora: AGORA });
    expect(emCasa.tipo).toBe("em_casa");
    expect(emCasa.texto).toMatch(/^Você está em casa: fique e acompanhe\. Abrigue-se/);
    expect(plano({ cen: cen([]), pos: null, casa: CASA }).tipo).toBe("sem_posicao");
    expect(plano({ cen: cen([]), pos: POS, casa: CASA, agora: AGORA }).texto).toMatch(/^Nada fora do normal\. Casa a 3,7 km/);
    expect(plano({ cen: cen([]), pos: POS, casa: null, agora: AGORA }).texto).toBe("Nada fora do normal agora.");
  });
});

describe("incêndio (fase 5)", () => {
  const cenFogo = (fogo) => cenario({ diag: { condicoes: [{ tipo: "incendio", nivel: 1, km: 2, ...fogo }] }, agora: AGORA, pos: POS, casa: CASA, luz: dia(300) });

  it("prioridade junto da chuva; pacote antigo com situação 'incendio' deriva a condição", () => {
    expect(FICHAS.incendio.prioridade).toBe(FICHAS.chuva.prioridade);
    expect(condicoesDoDiagnostico({ situacao: "incendio", itens: [{ tipo: "incendio", nivel: 1 }] })).toEqual([{ tipo: "incendio", nivel: 1 }]);
  });

  it("fogo perto da casa (≤ 3 km): não manda para casa; lugar preferido a 5 km ou mais do fogo", () => {
    const fogo = { lat: CASA.lat + 0.01, lon: CASA.lon };                                   // ~1,1 km da casa
    expect(distanciaKm(CASA, fogo)).toBeLessThan(INCENDIO_CASA_KM);
    const pertoDoFogo = { tipo: "hospital", lat: CASA.lat + 0.005, lon: CASA.lon, nome: "Hospital do centro", h24: false };
    const longeDoFogo = { tipo: "upa", lat: POS.lat - 0.03, lon: POS.lon, nome: "UPA Sul", h24: false };
    const pl = plano({ cen: cenFogo(fogo), pos: POS, casa: CASA, pontos: [pertoDoFogo, longeDoFogo], luz: dia(300), agora: AGORA });
    expect(pl.tipo).toBe("abrigo");
    expect(pl.destino.nome).toBe("UPA Sul");
    expect(pl.texto).toMatch(/^O fogo está perto da casa: não vá para lá agora\. Vá para UPA Sul, a 3,\d km\.$/);
    expect(plano({ cen: cenFogo(fogo), pos: POS, casa: CASA, pontos: [pertoDoFogo], luz: dia(300), agora: AGORA }).tipo).toBe("abrigo_sem_ponto");
  });

  it("fogo longe da casa: plano normal de ir para casa com luz", () => {
    const fogo = { lat: CASA.lat + 0.08, lon: CASA.lon };                                   // ~9 km ao norte
    expect(plano({ cen: cenFogo(fogo), pos: POS, casa: CASA, pontos: [], luz: dia(300), agora: AGORA }).tipo).toBe("casa");
  });
});
