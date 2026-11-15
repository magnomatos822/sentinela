// Modo Rua · Viagem de carro (crise/public/rua/viagem.js e viagem-ui.js), com respostas reais salvas de
// OSRM, Valhalla e INMET (Fortaleza -> Juazeiro do Norte, 13/11/2026).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alertas, amostrar, avisosNaRota, decodificar, dentroAnel, escuroNaRota, horaInmet, lerRota, maiorTrechoSem, naoConferido, passoPara,
  progresso, projetar, proximoAFrente, rotaNoBrasil, tempoNaRota, textoSmsViagem } from "../../crise/public/rua/viagem.js";
import { montarConsultaPontos, renderPlano } from "../../crise/public/rua/viagem-ui.js";

const fixture = (n) => JSON.parse(readFileSync(`${process.cwd()}/src/teste/viagem/${n}.json`, "utf-8"));
const SAIDA = Date.parse("2026-11-13T12:00:00Z");   // 09:00 em Fortaleza

describe("viagem: rota", () => {
  it("lê OSRM e Valhalla para o mesmo formato", () => {
    const o = lerRota(fixture("osrm")), v = lerRota(fixture("valhalla"));
    expect(o.fonte).toBe("OSRM");
    expect(Math.round(o.km)).toBe(490);
    expect(Math.round(o.segundos / 60)).toBe(455);
    expect(v.fonte).toBe("Valhalla");
    expect(Math.round(v.km)).toBe(533);
    for (const r of [o, v]) {                                                  // comeca em Fortaleza e termina em Juazeiro
      expect(r.coords[0][1]).toBeCloseTo(-3.72, 1);
      expect(r.coords.at(-1)[1]).toBeCloseTo(-7.21, 1);
    }
    expect(() => lerRota({ code: "NoRoute" })).toThrow("rota fora do formato");
  });

  it("decodifica polyline de precisão 5 e 6", () => {
    expect(decodificar("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
    expect(decodificar("_izlhA~rlgdF", 6)).toEqual([[-120.2, 38.5]]);
  });

  it("amostra pontos com km e hora de passagem", () => {
    const r = lerRota(fixture("osrm"));
    const a = amostrar(r, SAIDA, 30);
    expect(a[0]).toMatchObject({ km: 0, t: SAIDA });
    expect(a.at(-1).t).toBeCloseTo(SAIDA + r.segundos * 1000, -3);
    expect(a.at(-1).km).toBeCloseTo(r.km, 0);                                   // km normalizado pela distancia da rota
    expect(a.length).toBeGreaterThan(15);
    expect(passoPara(1200)).toBe(30);
    expect(passoPara(3000)).toBe(75);                                           // no maximo 40 pontos numa chamada
  });
});

describe("viagem: o que tem no caminho", () => {
  const rota = lerRota(fixture("osrm"));
  const linha = amostrar(rota, SAIDA, 1);
  const noKm = (k) => linha.find((p) => p.km >= k);

  it("monta consultas Overpass leves e válidas ao longo da rota", () => {
    const q = montarConsultaPontos([{ lat: -3.72, lon: -38.53 }, { lat: -3.74, lon: -38.55 }]);
    expect(q).toContain("nwr[\"amenity\"~\"^(fuel|hospital|police)$\"](");
    expect(q).toContain("around:3500,-3.7200,-38.5300");
    expect(q).toContain("around:3500,-3.7400,-38.5500");
    expect(q).not.toContain("(-3.767");
    expect(q).toContain("out center tags");
  });

  it("avisos do INMET: só o polígono que a rota cruza enquanto vale", () => {
    expect(horaInmet("2026-11-13 09:08")).toBe(Date.parse("2026-11-13T12:08:00Z"));
    expect(dentroAnel(0.5, 0.5, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]])).toBe(true);
    expect(dentroAnel(1.5, 0.5, [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]])).toBe(false);
    const caixa = { type: "Polygon", coordinates: [[[-40, -6.5], [-38, -6.5], [-38, -5.5], [-40, -5.5], [-40, -6.5]]] };
    const inmet = fixture("inmet");                                             // aviso real: Goias/MG, fora da rota
    inmet.hoje.push({ descricao: "Acumulado de Chuva", severidade: "Perigo", aviso_cor: "#FFA500", inicio: "2026-11-13 08:00",
      fim: "2026-11-14 08:00", poligono: JSON.stringify(caixa) });
    inmet.futuro = [{ descricao: "Vendaval", severidade: "Perigo", inicio: "2026-11-15 08:00", fim: "2026-11-15 20:00", poligono: caixa }];
    const av = avisosNaRota(inmet, linha);
    expect(av).toHaveLength(1);                                                 // o vendaval de sabado nao vale na passagem
    expect(av[0].evento).toBe("Acumulado de Chuva");
    expect(av[0].kmIni).toBeGreaterThan(150);
    expect(av[0].kmFim).toBeLessThan(400);
    expect(av[0].kmFim).toBeGreaterThan(av[0].kmIni);
    expect(rotaNoBrasil(linha)).toBe(true);
    expect(rotaNoBrasil([{ lat: 38.7, lon: -9.1 }])).toBe(false);
  });

  it("tempo na hora de passagem vira trechos com o pior valor", () => {
    const am = amostrar(rota, SAIDA, passoPara(rota.km));
    const hora = (p) => Math.floor(p.t / 3600000) * 3600;
    const resp = am.map((p, i) => ({ hourly: { time: [hora(p)], precipitation: [i >= 3 && i <= 5 ? [12, 25, 11][i - 3] : 0],
      wind_gusts_10m: [i === 8 ? 72 : 20], visibility: [i === 0 ? 400 : 20000], weather_code: [i === 4 ? 95 : 3] } }));
    resp[10] = {};                                                              // ponto sem previsao
    const t = tempoNaRota(resp, am);
    expect(t.semDados).toBe(1);
    expect(t.trechos.map((x) => x.tipo)).toEqual(["neblina", "chuva", "trovoada", "rajada"]);
    const chuva = t.trechos.find((x) => x.tipo === "chuva");
    expect(chuva.texto).toBe("chuva forte (25 mm/h)");
    expect([chuva.kmIni < chuva.kmFim, chuva.tIni]).toEqual([true, am[3].t]);
  });

  it("escuro na estrada e quanto antes sair", () => {
    const tarde = amostrar(rota, Date.parse("2026-11-13T17:00:00Z"), 1);       // sai 14:00, chega ~21:35
    const e = escuroNaRota(tarde);
    expect(e.saidaNoEscuro).toBe(false);
    expect(e.km).toBeGreaterThan(150);
    expect(e.anteciparMin).toBeGreaterThan(60);
    expect(escuroNaRota(linha)).toBeNull();                                    // sai 09:00, chega ~16:35 com luz
    expect(escuroNaRota(amostrar(rota, Date.parse("2026-11-13T06:00:00Z"), 1)).saidaNoEscuro).toBe(true);   // 03:00
  });

  it("postos e hospitais projetados na rota, maior trecho sem posto e progresso no GPS", () => {
    const naRota = (km) => ({ lat: noKm(km).lat + 0.005, lon: noKm(km).lon });
    const pontos = [{ tipo: "posto", nome: "A", ...naRota(10) }, { tipo: "posto", nome: "A", ...naRota(10) },
      { tipo: "posto", nome: "B", ...naRota(150) }, { tipo: "hospital", nome: "H", ...naRota(120) },
      { tipo: "posto", nome: "Longe", lat: noKm(50).lat + 0.2, lon: noKm(50).lon }];
    const p = projetar(pontos, linha);
    expect(p.map((x) => [x.tipo, x.nome])).toEqual([["posto", "A"], ["hospital", "H"], ["posto", "B"]]);
    expect(p.map((x) => x.km).every((k, i) => Math.abs(k - [10, 120, 150][i]) <= 4)).toBe(true);
    expect(p[0].desvioKm).toBeGreaterThan(0.3);
    expect(p[0].desvioKm).toBeLessThan(0.7);
    const g0 = maiorTrechoSem(p, "posto", 490);
    expect([g0.kmFim, g0.km]).toEqual([490, 490 - g0.kmIni]);
    expect(Math.abs(g0.kmIni - 150)).toBeLessThanOrEqual(4);              // de B ate o destino
    // consulta que falhou entre o km 300 e o 450: "sem posto" so onde se olhou
    const falhas = [{ kmIni: 300, kmFim: 450 }];
    const parcial = maiorTrechoSem(p, "posto", 490, falhas);
    expect(parcial).toEqual({ kmIni: p[0].km, kmFim: p[2].km, km: p[2].km - p[0].km });   // o vao 150-490 encosta na falha: fora
    expect(maiorTrechoSem([], "posto", 490, [{ kmIni: 0, kmFim: 490 }])).toBeNull();          // nada conferido
    expect(naoConferido(falhas, 320)).toEqual(falhas[0]);
    expect(naoConferido(falhas, 100)).toBeNull();
    const g = progresso({ lat: noKm(100).lat, lon: noKm(100).lon + 0.001 }, linha);
    expect([Math.abs(g.km - 100) <= 2, g.fora]).toEqual([true, false]);
    expect(progresso({ lat: noKm(100).lat + 0.1, lon: noKm(100).lon }, linha).fora).toBe(true);
    expect(proximoAFrente(p, "posto", 100).nome).toBe("B");
    expect(proximoAFrente(p, "hospital", 200)).toBeNull();
  });
});

describe("viagem: tela", () => {
  const rota = lerRota(fixture("osrm"));
  const linha = amostrar(rota, SAIDA, 1);
  const noKm = (k) => linha.find((p) => p.km >= k);
  const plano = {
    modo: "veiculo",
    destino: { nome: "Juazeiro do Norte, Ceará, Região Nordeste, Brasil", lat: -7.2153, lon: -39.3153 },
    saida: SAIDA, rota: { km: rota.km, segundos: rota.segundos, fonte: "OSRM" }, linha, amostras: [], fora: [], criado: SAIDA,
    avisosCobertos: true, escuro: null,
    tempo: { trechos: [{ tipo: "chuva", texto: "chuva forte (25 mm/h)", kmIni: 180, kmFim: 240, tIni: SAIDA + 3 * 3600_000 }], semDados: 0 },
    avisos: [{ evento: "Acumulado de Chuva", severidade: "Perigo", kmIni: 200, kmFim: 260, tIni: SAIDA, inicio: SAIDA, fim: Date.parse("2026-11-14T11:00:00Z") }],
    pontos: [{ tipo: "posto", nome: "Posto <b>X</b>", km: 120, desvioKm: 0.2, h24: true }, { tipo: "hospital", nome: "H", km: 300, desvioKm: 1.4 }],
  };
  plano.semPosto = maiorTrechoSem(plano.pontos, "posto", rota.km);

  it("alertas em ordem de km com fonte", () => {
    const a = alertas(plano);
    expect(a.map((x) => x.fonte)).toEqual(["OpenStreetMap", "Open-Meteo", "INMET"]);   // o trecho sem posto comeca no km 120
    expect(a[0].texto).toBe("370 km sem posto entre o km 120 e o 490: abasteça antes");
    expect(a[0].nivel).toBe(2);
    expect(a[1].texto).toBe("km 180–240: chuva forte (25 mm/h) por volta das 12:00");
    expect(a[2].texto).toBe("km 200–260: aviso de acumulado de chuva (Perigo) até 08:00");
  });

  it("trecho não conferido vira alerta, nunca 'sem posto'", () => {
    const a = alertas({ ...plano, semPosto: null, falhasPontos: [{ kmIni: 300, kmFim: 450 }] });
    expect(a.map((x) => x.texto)).toContain("km 300–450: postos e hospitais não conferidos (serviço fora); abasteça antes por precaução");
    expect(a.some((x) => x.texto.includes("km sem posto"))).toBe(false);
  });

  it("plano e progresso na estrada, só com texto", () => {
    const raiz = document.createElement("div");
    renderPlano(plano, raiz, { lat: noKm(100).lat, lon: noKm(100).lon }, SAIDA + 90 * 60000);
    expect(raiz.querySelector("h2").textContent).toBe("Viagem de veículo");
    expect([...raiz.querySelectorAll(".detalhes-viagem > summary")].map((s) => s.textContent)).toEqual([
      "Ver riscos e condições no caminho", "Ver posição e apoio na estrada", "Ver avisos e contatos"]);
    expect(raiz.querySelector(".frase").textContent).toBe("Juazeiro do Norte, Ceará");
    expect(raiz.textContent).toContain("490 km · 7 h 35");
    expect(raiz.textContent).toContain("Cinto afivelado");
    expect(raiz.textContent).toContain("Entre em um local movimentado");
    expect(raiz.textContent).toContain("chegada prevista 16:35");
    expect(raiz.textContent).toContain("Chega com luz");
    expect(raiz.textContent).toMatch(/km 10[01] de 490 km/);
    expect(raiz.textContent).toMatch(/Posto em (19|20) km · Posto <b>X<\/b> · 24 h/);
    expect(raiz.querySelector("b")).toBeNull();                                  // nome perigoso vira texto
    expect(raiz.textContent).toMatch(/Hospital em (199|200) km · H \(1.4 km da estrada\)/);
    expect(raiz.querySelector("ul.tel a").getAttribute("href")).toBe("tel:191");
    expect(raiz.querySelector("a.botao").getAttribute("href")).toMatch(/^sms:\?&body=Sa%C3%AD%20%C3%A0s/);
  });

  it("adapta o resumo e os pontos úteis para caminhada", () => {
    const raiz = document.createElement("div");
    renderPlano({ ...plano, modo: "a_pe", pontos: [{ tipo: "hospital", nome: "H", km: 120, desvioKm: 0.4 }], semPosto: null },
      raiz, { lat: noKm(100).lat, lon: noKm(100).lon }, SAIDA);
    expect(raiz.querySelector("h2").textContent).toBe("Caminhada");
    expect([...raiz.querySelectorAll(".detalhes-viagem > summary")].map((s) => s.textContent)).toEqual([
      "Ver riscos e condições no caminho", "Ver posição e apoio no trajeto", "Ver avisos e contatos"]);
    expect(raiz.querySelector("[data-modo='a-pe']")).toBeTruthy();
    expect(raiz.textContent).toContain("Rota para pedestres");
    expect(raiz.textContent).toContain("não atravesse água");
    expect(raiz.textContent).toContain("Hospital em");
    expect(raiz.textContent).not.toContain("Posto em");
  });

  it("SMS de saída", () => {
    expect(textoSmsViagem(plano, SAIDA)).toBe("Saí às 09:00 para Juazeiro do Norte, Ceará, Região Nordeste, Brasil: 490 km, chegada prevista 16:35. "
      + "Destino: https://maps.google.com/?q=-7.2153,-39.3153");
  });
});
