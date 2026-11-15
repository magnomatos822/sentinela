// Modo Rua · Viagem de carro (crise/public/rua/viagem.js e viagem-ui.js), com respostas reais salvas de
// OSRM, Valhalla e INMET (Fortaleza -> Juazeiro do Norte, 13/11/2026).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alertas, amostrar, avisosNaRota, decodificar, dentroAnel, escuroNaRota, horaInmet, lerRota, maiorTrechoSem, naoConferido, passoPara,
  progresso, projetar, proximoAFrente, riscoPorKm, rotaNoBrasil, tempoNaRota, textoSmsViagem } from "../../crise/public/rua/viagem.js";
import { montarConsultaPontos, perfilViagem, renderPlano } from "../../crise/public/rua/viagem-ui.js";
import { textoManobra } from "../../crise/public/rua/navegacao.js";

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
    // serie completa para o perfil: valor na hora de passagem de cada amostra, null sem previsao
    expect(t.serie).toHaveLength(am.length);
    expect(t.serie[4]).toEqual({ km: am[4].km, t: am[4].t, chuva: 25, rajada: 20 });
    expect(t.serie[10]).toMatchObject({ chuva: null, rajada: null });
  });

  it("risco por km: trechos de tempo e avisos, e noite pela hora de passagem", () => {
    const tarde = amostrar(rota, Date.parse("2026-11-13T17:00:00Z"), 1);       // sai 14:00, escurece no caminho
    const r = riscoPorKm({ linha: tarde, tempo: { trechos: [{ tipo: "chuva", kmIni: 100, kmFim: 130 }, { tipo: "neblina", kmIni: 300, kmFim: 300 }] },
      avisos: [{ kmIni: 120, kmFim: 200, severidade: "Perigo Potencial" }] });
    expect(r(50)).toEqual({ nivel: 0, escuro: false });
    expect(r(110).nivel).toBe(2);
    expect(r(180).nivel).toBe(1);                                               // "Perigo Potencial" = amarelo
    expect(r(300).nivel).toBe(1);                                               // neblina num ponto so
    expect(r(480).escuro).toBe(true);
    expect(riscoPorKm({ escuro: { km: 200 } })(250).escuro).toBe(true);        // plano sem hora na linha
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

  it("painel 'na estrada' no topo: quanto falta, mapa girado no sentido da viagem e próximos apoios", () => {
    const raiz = document.createElement("div");
    const pos = { lat: noKm(100).lat, lon: noKm(100).lon };
    renderPlano(plano, raiz, pos, SAIDA + 90 * 60000);
    const painel = raiz.firstElementChild;
    expect(painel.className).toBe("estrada");
    expect(painel.querySelector(".estrada-resta").textContent).toMatch(/^(389|390) km$/);
    expect(painel.querySelector(".estrada-resta-rot").textContent).toBe("até Juazeiro do Norte");
    expect(painel.querySelector("svg.estrada-mapa g").getAttribute("transform")).toMatch(/^translate\(180 177\.6\) rotate\(-?\d+\)$/);
    expect(painel.querySelector(".estrada-falta")).toBeTruthy();
    const frente = [...painel.querySelectorAll(".estrada-frente li")];
    expect(frente.map((li) => li.querySelector(".linha-nome").textContent)).toEqual(["Posto <b>X</b>", "H", "Polícia"]);
    expect(frente[0].querySelector(".estrada-dist").textContent).toMatch(/^(19|20) km$/);
    expect(frente[2].querySelector(".estrada-dist").textContent).toBe("—");
    expect(painel.querySelector(".estrada-proximo").textContent).toMatch(/^Em (19|20) km: 370 km sem posto entre o km 120 e o 490/);
    expect(painel.querySelector(".estrada-fora")).toBeNull();
    expect(raiz.querySelector("b")).toBeNull();
    // fora da rota: aviso grande e a linha nao parte de voce
    const longe = document.createElement("div");
    renderPlano(plano, longe, { lat: pos.lat + 0.1, lon: pos.lon }, SAIDA + 90 * 60000);
    expect(longe.querySelector(".estrada.fora .estrada-fora").textContent).toMatch(/^Fora da rota planejada \(\d+,?\d* km\)/);
    expect(longe.querySelector(".estrada-falta").getAttribute("points").startsWith("0,0 ")).toBe(false);
  });

  it("mapa da estrada pinta a rota pelo risco (vermelho na chuva do km 180)", () => {
    const raiz = document.createElement("div");
    renderPlano(plano, raiz, { lat: noKm(175).lat, lon: noKm(175).lon }, SAIDA + 3 * 3600_000);
    const classes = [...raiz.querySelectorAll(".estrada-falta")].map((l) => l.getAttribute("class"));
    expect(classes[0]).toBe("estrada-falta n0");
    expect(classes).toContain("estrada-falta n2");
  });

  it("perfil da viagem: eixo com km e hora, barras na hora de passagem, sem posto e você", () => {
    const serie = [0, 100, 200, 300, 400, 490].map((k, i) => ({ km: k, t: SAIDA, chuva: [0, 2, 25, 0, null, 0][i], rajada: [10, 20, 30, 70, null, 15][i] }));
    const svg = perfilViagem({ ...plano, tempo: { ...plano.tempo, serie } }, { lat: noKm(100).lat, lon: noKm(100).lon });
    const textos = [...svg.querySelectorAll("text")].map((t) => t.textContent);
    expect(textos.slice(0, 4)).toEqual(["km 0", "09:00", "km 123", "10:54"]);
    expect(textos).toEqual(expect.arrayContaining(["Chuva", "Rajada", "Luz", "Alertas", "Apoio", "km 490", "16:35"]));
    expect(svg.querySelectorAll(".perfil-chuva")).toHaveLength(5);              // a amostra sem previsao vira traco
    expect(svg.querySelectorAll(".perfil-chuva.forte")).toHaveLength(1);
    expect(svg.querySelectorAll(".perfil-rajada.forte")).toHaveLength(1);
    expect(svg.querySelectorAll(".perfil-semdado")).toHaveLength(2);
    expect(svg.querySelector(".perfil-sem.n2")).toBeTruthy();                   // 370 km sem posto
    expect(svg.querySelectorAll(".perfil-alerta").length).toBeGreaterThan(0);
    expect(svg.querySelector(".perfil-voce")).toBeTruthy();
    // plano antigo, sem serie: so os trechos acima do limite
    const antigo = perfilViagem(plano);
    expect(antigo.querySelectorAll(".perfil-chuva.forte")).toHaveLength(1);
    expect(antigo.querySelector(".perfil-voce")).toBeNull();
  });

  it("instruções do OSRM em português", () => {
    const passo = (type, modifier, extra = {}) => textoManobra({ maneuver: { type, modifier, ...extra.m }, name: extra.name || "", ref: extra.ref, distance: extra.d || 0 });
    expect(passo("depart", "right", { name: "Av. Bezerra de Menezes", d: 850 })).toBe("Saia à direita na Av. Bezerra de Menezes e continue por 850 m");
    expect(passo("turn", "slight left", { name: "", ref: "BR-116", d: 12400 })).toBe("Vire levemente à esquerda na BR-116 e continue por 12 km");
    expect(passo("roundabout", "right", { m: { exit: 2 }, d: 300 })).toBe("Na rotatória, pegue a 2ª saída e continue por 300 m");
    expect(passo("fork", "left")).toBe("Na bifurcação, mantenha-se à esquerda");
    expect(passo("continue", "uturn")).toBe("Faça o retorno");
    expect(passo("arrive", "left", { d: 0 })).toBe("Chegada ao destino, à esquerda");
    expect(textoManobra({ maneuver: { type: "turn", modifier: "left" }, name: "Rua A", distance: 1500 })).toBe("Vire à esquerda na Rua A e continue por 1,5 km");
  });

  it("sem posição não há painel; detalhes abertos continuam abertos quando o GPS redesenha", () => {
    const raiz = document.createElement("div");
    renderPlano(plano, raiz, null, SAIDA);
    expect(raiz.querySelector(".estrada")).toBeNull();
    raiz.querySelectorAll(".detalhes-viagem")[1].open = true;
    renderPlano(plano, raiz, { lat: noKm(100).lat, lon: noKm(100).lon }, SAIDA);
    expect([...raiz.querySelectorAll(".detalhes-viagem")].map((d) => d.open)).toEqual([false, true, false]);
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
