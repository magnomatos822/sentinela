// Modo Rua · Viagem de carro (crise/public/rua/viagem.js e viagem-ui.js), com respostas reais salvas de
// OSRM, Valhalla e INMET (Fortaleza -> Juazeiro do Norte, 13/11/2026).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alertas, amostrar, avisosNaRota, decodificar, dentroAnel, escuroNaRota, horaInmet, lerRota, maiorTrechoSem, naoConferido, passoPara,
  progresso, projetar, proximoAFrente, riscoPorKm, rotaNoBrasil, tempoNaRota, textoSmsViagem, kmAcumulado, grausManobra, PERTO_A_PE_KM,
  FORA_A_PE_KM, alcanceDirigindo, manobraAFrente, modoDirigindo, formaManobra, reancorar, FORA_CARRO_KM, linhaDaRota, linhaGrossa, pontoNaLinha,
  anuncioVoz, semVia, pedagiosNaRota, checkin, CHECKIN, marcarPartida, marcarPrivado, destinoParaServico } from "../../crise/public/rua/viagem.js";
import { apoiosAPe, montarConsultaPontos, ordemApoios, perfilViagem, renderPlano } from "../../crise/public/rua/viagem-ui.js";
import { textoManobra } from "../../crise/public/rua/viagem.js";
import { coresNoite, zoomPara } from "../../crise/public/rua/mapa-vivo.js";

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
    expect(t.serie[4]).toEqual({ km: am[4].km, t: am[4].t, chuva: 25, rajada: 20, sensacao: null, uv: null });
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
      "Ver riscos e condições no caminho", "Ver posição e apoio na estrada", "Ver telefones de emergência"]);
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
    expect(raiz.querySelector(".checkin a").getAttribute("href")).toMatch(/^sms:\?&body=Sa%C3%AD%20%C3%A0s/);   // check-in a vista
  });

  it("fora da rota com interferência de GPS: avisa que a posição pode estar errada", () => {
    const raiz = document.createElement("div");
    const longe = { lat: noKm(100).lat + 0.1, lon: noKm(100).lon };
    renderPlano(plano, raiz, longe, SAIDA + 90 * 60000, { gps: true });
    expect(raiz.querySelector(".estrada-fora").textContent).toContain("Há interferência de GPS na região: a posição pode estar errada");
    const sem = document.createElement("div");
    renderPlano(plano, sem, longe, SAIDA + 90 * 60000);
    expect(sem.querySelector(".estrada-fora").textContent).not.toContain("interferência");
  });

  it("chuva forte: o plano diz se desviou dos pontos que já alagaram", () => {
    const raiz = document.createElement("div");
    renderPlano({ ...plano, desvio: { pontos: 3, ok: true } }, raiz, null, SAIDA);
    expect(raiz.textContent).toContain("Chuva forte: rota desviando de 3 ponto(s) que já alagaram.");
    const falhou = document.createElement("div");
    renderPlano({ ...plano, desvio: { pontos: 3, ok: false } }, falhou, null, SAIDA);
    expect(falhou.textContent).toContain("não deu para desviar dos 3 ponto(s) que já alagaram");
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
      "Ver riscos e condições no caminho", "Ver posição e apoio no trajeto", "Ver telefones de emergência"]);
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

describe("viagem a pé", () => {
  // caminhada de 1,6 km em Fortaleza: 400 m para o sul, 600 m para o leste, 600 m para o sul (linha a cada 50 m)
  const SEG = 22 * 60;
  const linha = [];
  {
    let lat = -3.75, lon = -38.54;
    const kx = 111.32 * Math.cos(lat * Math.PI / 180);
    for (let i = 0; i <= 32; i++) {
      const k = Math.round(i * 5) / 100;
      linha.push({ lat, lon, km: k, t: SAIDA + (k / 1.6) * SEG * 1000 });
      if (k < 0.4) lat -= 0.05 / 110.57; else if (k < 1.0) lon += 0.05 / kx; else lat -= 0.05 / 110.57;
    }
  }
  const PASSOS = [{ km: 0, tipo: 1, texto: "Siga para o sul na Rua A.", rua: "Rua A" }, { km: 0.4, tipo: 15, texto: "Vire à esquerda na Avenida B.", rua: "Avenida B" },
    { km: 1.0, tipo: 10, texto: "Vire à direita na Rua C.", rua: "Rua C" }, { km: 1.6, tipo: 4, texto: "Você chegou ao destino.", rua: null }];
  const plano = { modo: "a_pe", destino: { nome: "Terminal do Siqueira, Fortaleza", lat: linha[32].lat, lon: linha[32].lon }, saida: SAIDA,
    rota: { km: 1.6, segundos: SEG, fonte: "Valhalla" }, linha, amostras: [], fora: [], criado: SAIDA, avisosCobertos: true, passos: PASSOS,
    tempo: { trechos: [{ tipo: "calor", texto: "calor extremo (sensação de 42 °C)", kmIni: 0.8, kmFim: 1.2, tIni: SAIDA + 11 * 60000, nivel: 1 }],
      serie: [0, 0.4, 0.8, 1.2, 1.6].map((k, i) => ({ km: k, t: SAIDA, chuva: 0, rajada: 20, sensacao: [33, 36, 42, 42, 38][i], uv: [6, 7, 9, 9, 9][i] })) },
    pontos: [{ tipo: "hospital", nome: "H", km: 1.3, desvioKm: 0.6, lat: -3.759, lon: -38.533 }], falhasPontos: [], semPosto: null };
  const LOCAIS = [{ tipo: "farmacia", nome: "Farmácia <i>Y</i>", lat: linha[14].lat + 0.0008, lon: linha[14].lon },
    { tipo: "policia", nome: "Base", lat: linha[22].lat - 0.001, lon: linha[22].lon },
    { tipo: "farmacia", nome: "Longe", lat: linha[14].lat + 0.01, lon: linha[14].lon },        // ~1 km: fora dos 300 m
    { tipo: "posto", nome: "Posto", lat: linha[10].lat, lon: linha[10].lon }];                 // posto nao e apoio de pedestre

  it("Valhalla: manobras com o km onde acontecem e a direção da seta", () => {
    const shape = "_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI";                                      // 3 vertices
    const r = lerRota({ trip: { units: "kilometers", summary: { length: 3, time: 900 }, legs: [{ shape,
      maneuvers: [{ type: 1, instruction: "Siga para o norte na Rua A.", street_names: ["Rua A"], begin_shape_index: 0 },
        { type: 15, instruction: "Vire à esquerda na Rua B.", street_names: ["Rua B"], begin_shape_index: 1 },
        { type: 4, instruction: "Você chegou.", begin_shape_index: 2 }] }] } });
    expect(r.passos.map((m) => [m.tipo, m.rua, m.texto])).toEqual([[1, "Rua A", "Siga para o norte na Rua A."], [15, "Rua B", "Vire à esquerda na Rua B."], [4, null, "Você chegou."]]);
    expect(r.passos[0].km).toBe(0);
    expect(r.passos[2].km).toBeCloseTo(3, 3);                                               // km normalizado pela distancia do servico
    expect(r.passos[1].km).toBeGreaterThan(0);
    expect(kmAcumulado([[0, 0], [0, 1]], 50)).toEqual([0, 50]);
    expect([grausManobra(10), grausManobra(15), grausManobra(16), grausManobra(14), grausManobra(8)]).toEqual([90, -90, -45, -135, 0]);
  });

  it("escala de metros: projeção fina, progresso com desvio de 150 m e textos sem 'km'", () => {
    const pts = projetar(LOCAIS, linha, PERTO_A_PE_KM);
    expect(pts.map((p) => p.nome)).toEqual(["Posto", "Farmácia <i>Y</i>", "Base"]);
    expect(pts[1].km).toBe(0.7);
    expect(pts[1].desvioKm).toBeGreaterThan(0.08);
    const perto = progresso({ lat: linha[7].lat - 0.0005, lon: linha[7].lon }, linha, FORA_A_PE_KM);
    expect(perto.fora).toBe(false);
    expect(progresso({ lat: linha[7].lat, lon: linha[7].lon - 0.002 }, linha, FORA_A_PE_KM).fora).toBe(true);   // ~220 m a oeste
    const a = alertas(plano);
    expect(a[0].texto).toBe("a 800 m do início: calor extremo (sensação de 42 °C) por volta das 09:11");
    expect(a[0].desc).toBe("calor extremo (sensação de 42 °C) por volta das 09:11");
    expect(a[0].nivel).toBe(1);
  });

  it("calor na previsão do caminho: limites do card Tempo (41/46 °C)", () => {
    const am = [{ km: 0, t: SAIDA }, { km: 0.8, t: SAIDA + 600000 }, { km: 1.6, t: SAIDA + 1200000 }];
    const h = Math.floor(SAIDA / 3600000) * 3600;
    const resp = [33, 43, 47].map((s) => ({ hourly: { time: [h], precipitation: [0], wind_gusts_10m: [10], visibility: [20000], weather_code: [1], apparent_temperature: [s], uv_index: [9] } }));
    const t = tempoNaRota(resp, am);
    expect(t.trechos).toHaveLength(1);
    expect(t.trechos[0]).toMatchObject({ tipo: "calor", texto: "calor extremo (sensação de 47 °C)", nivel: 2, kmIni: 0.8, kmFim: 1.6 });
    expect(t.serie.map((s) => s.sensacao)).toEqual([33, 43, 47]);
  });

  it("apoios de pedestre: pacote a até 300 m + plano, sem posto", () => {
    const ap = apoiosAPe(plano, LOCAIS);
    expect(ap.map((p) => [p.tipo, p.nome])).toEqual([["farmacia", "Farmácia <i>Y</i>"], ["policia", "Base"], ["hospital", "H"]]);
  });

  it("check-in: a caminho, chegou (≤ 50 m) e atrasado (prevista + max(10 min, 30 %))", () => {
    const meio = { lat: linha[7].lat, lon: linha[7].lon };
    const saiu = { ...plano, partiu: SAIDA };
    const prevista = SAIDA + SEG * 1000;
    const margem = Math.max(CHECKIN.margem_min * 60000, SEG * 1000 * CHECKIN.margem_frac);
    expect(checkin(saiu, meio, SAIDA + 5 * 60000)).toEqual({ estado: "a_caminho", prevista });
    expect(checkin(saiu, meio, prevista + margem - 1000).estado).toBe("a_caminho");
    expect(checkin(saiu, meio, prevista + margem + 1000).estado).toBe("atrasado");
    expect(checkin(saiu, null, prevista + margem + 1000).estado).toBe("atrasado");        // sem posicao: so o relogio
    expect(checkin(saiu, { lat: plano.destino.lat + 0.0003, lon: plano.destino.lon }, prevista + margem + 1000).estado).toBe("chegou");
    expect(checkin(null, meio)).toBeNull();
  });

  it("casa não vai exata ao serviço de rotas: tipo casa ou a até 200 m dela vai com 3 casas; lugar público, exato", () => {
    const casa = { lat: -3.717123, lon: -38.535987 };
    const paraCasa = marcarPrivado({ tipo: "casa", nome: "Casa", lat: casa.lat, lon: casa.lon });
    expect(paraCasa.privado).toBe(true);
    expect(destinoParaServico(paraCasa)).toMatchObject({ lat: -3.717, lon: -38.536 });
    expect(paraCasa.lat).toBe(casa.lat);                                                   // o plano guarda o exato (chegada)
    const vizinho = marcarPrivado({ nome: "Rua X, 10", lat: casa.lat + 0.001, lon: casa.lon }, casa);   // ~110 m: digitou a casa
    expect(vizinho.privado).toBe(true);
    const terminal = { nome: "Terminal", lat: -3.79, lon: -38.59 };
    expect(marcarPrivado(terminal, casa)).toBe(terminal);
    expect(destinoParaServico(terminal)).toBe(terminal);
    expect(marcarPrivado(null)).toBeNull();
  });

  it("check-in conta de quando saiu de fato: plano sem partida nunca atrasa; partida tardia empurra a chegada", () => {
    const margem = Math.max(CHECKIN.margem_min * 60000, SEG * 1000 * CHECKIN.margem_frac);
    const muitoDepois = SAIDA + SEG * 1000 + margem + 3_600_000;
    expect(checkin(plano, null, muitoDepois).estado).toBe("a_caminho");                  // planejou e nao saiu: "Avisar que saí"
    const tarde = { ...plano, partiu: SAIDA + 3_600_000 };                               // saiu 1 h depois do planejado
    expect(checkin(tarde, null, SAIDA + SEG * 1000 + margem + 1000).estado).toBe("a_caminho");
    expect(checkin(tarde, null, SAIDA + 3_600_000 + SEG * 1000 + margem + 1000).estado).toBe("atrasado");
    // plano de ontem esquecido no aparelho: nada
    expect(checkin({ ...plano, partiu: SAIDA }, null, SAIDA + SEG * 1000 + 13 * 3_600_000)).toBeNull();
    // partida: a >= 100 m do inicio, sobre a rota; antes disso (ou fora dela) nao marca
    expect(marcarPartida(plano, { lat: linha[0].lat, lon: linha[0].lon }, SAIDA)).toBe(plano);
    const marcado = marcarPartida(plano, { lat: linha[7].lat, lon: linha[7].lon }, SAIDA + 120000);
    expect(marcado.partiu).toBe(SAIDA + 120000);
    expect(marcarPartida(marcado, { lat: linha[9].lat, lon: linha[9].lon }, SAIDA + 999999)).toBe(marcado);   // so a primeira vez
    expect(marcarPartida(plano, { lat: linha[7].lat + 0.05, lon: linha[7].lon }, SAIDA)).toBe(plano);          // longe da rota
  });

  it("crise no caminho: faixa, apoios da crise primeiro e check-in com SMS", () => {
    expect(ordemApoios(null).map(([, n]) => n)).toEqual(["Farmácia", "Polícia", "Saúde", "Transporte"]);
    expect(ordemApoios(["hospital", "posto", "bombeiros"]).map(([, n]) => n)).toEqual(["Saúde", "Farmácia", "Polícia", "Transporte"]);
    const crise = { tipo: "apagao_regional", nivel: 2, titulo: "Apagão regional", acao: "Economize bateria.", preferidos: ["hospital", "posto", "bombeiros"] };
    const pl = { ...plano, crise };
    const raiz = document.createElement("div");
    const meio = { lat: linha[7].lat, lon: linha[7].lon };
    renderPlano(pl, raiz, meio, SAIDA + 5 * 60000, { pontos: LOCAIS });
    expect(raiz.querySelector(".faixa-crise").textContent).toBe("Indo para Terminal do Siqueira · Apagão regionalEconomize bateria.");
    expect(raiz.querySelector(".faixa-crise").className).toContain("n2");
    const saiu = raiz.querySelector(".checkin a");
    expect(saiu.textContent).toBe("Avisar que saí");
    expect(decodeURIComponent(saiu.getAttribute("href"))).toMatch(/^sms:\?&body=Saí às \d\d:\d\d para Terminal do Siqueira, Fortaleza/);
    expect(raiz.querySelector(".estrada-frente .linha-sub").textContent).toMatch(/^Saúde · /);   // apagão: saúde antes da farmácia
    // atrasado: pergunta se esta tudo bem, com "estou bem" e "preciso de ajuda" (posicao no SMS)
    renderPlano({ ...pl, partiu: SAIDA }, raiz, meio, SAIDA + SEG * 1000 + 30 * 60000, { pontos: LOCAIS });   // saiu na hora
    expect(raiz.querySelector(".checkin strong").textContent).toMatch(/^Está tudo bem\? A chegada prevista era \d\d:\d\d\.$/);
    expect([...raiz.querySelectorAll(".checkin a")].map((a) => a.textContent)).toEqual(["Estou bem", "Preciso de ajuda"]);
    expect(decodeURIComponent(raiz.querySelectorAll(".checkin a")[1].getAttribute("href"))).toContain("PRECISO DE AJUDA.");
    // chegou
    renderPlano(pl, raiz, { lat: plano.destino.lat, lon: plano.destino.lon }, SAIDA + SEG * 1000, { pontos: LOCAIS });
    expect(raiz.querySelector(".checkin strong").textContent).toBe("Você chegou.");
    expect(decodeURIComponent(raiz.querySelector(".checkin a").getAttribute("href"))).toMatch(/body=Cheguei bem em Terminal do Siqueira às \d\d:\d\d\.$/);
    // sem crise: sem faixa, check-in continua
    renderPlano(plano, raiz, meio, SAIDA + 5 * 60000, { pontos: LOCAIS });
    expect(raiz.querySelector(".faixa-crise")).toBeNull();
    expect(raiz.querySelector(".checkin")).toBeTruthy();
  });

  it("painel 'a caminho': minutos, próxima manobra, mapa de quarteirão, apoios e conselho de calor", () => {
    const raiz = document.createElement("div");
    const pos = { lat: linha[7].lat, lon: linha[7].lon };                                  // 350 m andados
    renderPlano(plano, raiz, pos, SAIDA + 5 * 60000, { direcao: null, pontos: LOCAIS });
    const painel = raiz.firstElementChild;
    expect(painel.className).toBe("estrada caminhada");
    expect(painel.querySelector(".estrada-rot").textContent).toBe("A caminho");
    expect(painel.querySelector(".estrada-resta").textContent).toBe("17 min");
    expect(painel.querySelector(".estrada-resta-rot").textContent).toBe("1,3 km até Terminal do Siqueira");
    expect(painel.querySelector(".manobra-dist").textContent).toBe("Em 50 m");
    expect(painel.querySelector(".manobra-instrucao").textContent).toBe("Vire à esquerda na Avenida B.");
    expect(painel.querySelector(".manobra-seta").style.transform).toBe("rotate(-90deg)");
    expect([...painel.querySelectorAll(".estrada-marco")].map((t) => t.textContent)).toEqual(expect.arrayContaining(["Avenida B", "100 m"]));
    expect(painel.querySelector('[data-acao="bussola"]').textContent).toBe("Girar o mapa com a bússola");
    const linhas = [...painel.querySelectorAll(".estrada-frente li")];
    expect(linhas.map((li) => li.querySelector(".linha-nome").textContent)).toEqual(["Farmácia <i>Y</i>", "Base", "H"]);
    expect(linhas[0].querySelector(".estrada-dist").textContent).toBe("350 m");
    expect(painel.querySelector(".estrada-proximo").textContent).toBe("Em 450 m: calor extremo (sensação de 42 °C) por volta das 09:11");
    expect(raiz.querySelector(".linha-nome i")).toBeNull();                                // nome perigoso vira texto
    expect(raiz.textContent).toContain("Sensação de até 42 °C e UV 9: leve água, use o lado da sombra, boné e protetor.");
    expect(raiz.textContent).toContain("1,6 km · 22 min");
    // passo a passo pelas ruas e perfil da caminhada
    expect([...raiz.querySelectorAll(".detalhes-viagem > summary")].map((s) => s.textContent)[0]).toBe("Passo a passo pelas ruas");
    expect([...raiz.querySelectorAll(".passos-rua li")].map((li) => li.className)).toEqual(["atual", "", "", ""]);
    expect(raiz.querySelector(".perfil h2").textContent).toBe("Perfil da caminhada");
    expect(raiz.querySelectorAll(".perfil-sensacao.forte")).toHaveLength(2);
    expect(raiz.querySelectorAll(".perfil-sensacao.morno")).toHaveLength(3);
    expect([...raiz.querySelectorAll(".perfil-svg text")].slice(0, 2).map((t) => t.textContent)).toEqual(["início", "09:00"]);
  });

  it("com bússola o mapa gira para onde o celular aponta; fora do trajeto avisa e esconde a manobra", () => {
    const raiz = document.createElement("div");
    renderPlano(plano, raiz, { lat: linha[7].lat, lon: linha[7].lon }, SAIDA, { direcao: 120, pontos: [] });
    expect(raiz.querySelector(".estrada-mapa g").getAttribute("transform")).toMatch(/rotate\(-120\)$/);
    expect(raiz.querySelector('[data-acao="bussola"]')).toBeNull();
    const fora = document.createElement("div");
    renderPlano(plano, fora, { lat: linha[7].lat, lon: linha[7].lon - 0.003 }, SAIDA, {});
    expect(fora.querySelector(".estrada-fora").textContent).toMatch(/^Você saiu do trajeto \(\d+ m da rota\)/);
    expect(fora.querySelector(".manobra")).toBeNull();
  });
});

describe("modo dirigindo", () => {
  const rota = lerRota(fixture("osrm"));
  const linha = amostrar(rota, SAIDA, 1);
  const noKm = (k) => linha.find((p) => p.km >= k);
  // etapas do OSRM (steps=true): distancias em metros, tipo e modificador em ingles
  const resp = { code: "Ok", routes: [{ distance: 490000, duration: 27300, geometry: { coordinates: rota.coords }, legs: [{ steps: [
    { distance: 1200, name: "Avenida Aguanambi", maneuver: { type: "depart", modifier: "right" } },
    { distance: 98800, name: "", ref: "BR-116", maneuver: { type: "turn", modifier: "slight right" } },
    { distance: 200, name: "", ref: "BR-116", maneuver: { type: "new name", modifier: "straight" } },
    { distance: 300, name: "Rua do Posto", maneuver: { type: "turn", modifier: "left" } },
    { distance: 389500, name: "", ref: "CE-060", maneuver: { type: "roundabout", modifier: "right", exit: 2 } },
    { distance: 0, name: "", maneuver: { type: "arrive", modifier: "left" } }] }] }] };

  it("etapas do OSRM viram passos com km, via em placa, seta e 'leve'", () => {
    const r = lerRota(resp);
    expect(r.passos.map((m) => [m.km, m.texto, m.via, m.graus, m.leve])).toEqual([
      [0, "Saia à direita na Avenida Aguanambi", "Avenida Aguanambi", 0, false],
      [1.2, "Vire levemente à direita na BR-116", "BR-116", 45, false],
      [100, "Siga em frente na BR-116", "BR-116", 0, true],
      [100.2, "Vire à esquerda na Rua do Posto", "Rua do Posto", -90, false],
      [100.5, "Na rotatória, pegue a 2ª saída na CE-060", "CE-060", 0, false],
      [490, "Chegada ao destino, à esquerda", null, 0, false]]);
  });

  it("entra acima de 15 km/h e só sai depois de 20 s parado", () => {
    let e = modoDirigindo(null, 10, 0);
    expect(e.ativo).toBe(false);
    e = modoDirigindo(e, 40, 1000);
    expect(e.ativo).toBe(true);
    e = modoDirigindo(e, 2, 2000);                                               // semaforo
    expect(e).toEqual({ ativo: true, paradoDesde: 2000 });
    e = modoDirigindo(e, 3, 15000);
    expect(e.ativo).toBe(true);
    e = modoDirigindo(e, 8, 16000);                                              // andou devagar: zera a contagem
    expect(e.paradoDesde).toBeNull();
    e = modoDirigindo(modoDirigindo(e, 0, 20000), 0, 40001);
    expect(e.ativo).toBe(false);
    expect(modoDirigindo(e, null, 50000)).toBe(e);                               // sem leitura: mantem
  });

  it("zoom pela velocidade e mais perto da manobra; manobra a frente ignora as leves", () => {
    expect(alcanceDirigindo(30, null, 100)).toBe(1.5);
    expect(alcanceDirigindo(100, null, 100)).toBe(5);
    expect(alcanceDirigindo(160, null, 100)).toBe(8);
    expect(alcanceDirigindo(10, null, 100)).toBe(0.8);
    expect(alcanceDirigindo(100, 0.5, 100)).toBe(0.9);                          // perto da manobra aproxima
    expect(alcanceDirigindo(100, null, 1)).toBe(1.2);                           // perto do destino
    const r = lerRota(resp);
    const m = manobraAFrente(r.passos, 99.5);
    expect(m.proxima.texto).toBe("Vire à esquerda na Rua do Posto");             // pula o "siga em frente" do km 100
    expect(m.depois.texto).toBe("Na rotatória, pegue a 2ª saída na CE-060");     // 300 m depois
    expect(m.via).toBe("BR-116");
    expect(manobraAFrente(r.passos, 200).depois).toBeNull();
    expect(manobraAFrente([], 5)).toEqual({ proxima: null, depois: null, via: null });
  });

  it("tela do modo dirigindo: manobra, placa, mapa com zoom, faixa, um alerta e SOS — e nada do plano", () => {
    const plano = { modo: "veiculo", destino: { nome: "Juazeiro do Norte, Ceará", lat: -7.2, lon: -39.3 }, saida: SAIDA,
      rota: { km: rota.km, segundos: rota.segundos, fonte: "OSRM" }, linha, amostras: [], fora: [], criado: SAIDA, avisosCobertos: true,
      passos: lerRota(resp).passos, pontos: [],
      tempo: { trechos: [{ tipo: "chuva", texto: "chuva forte (25 mm/h)", kmIni: 120, kmFim: 140, tIni: SAIDA + 3600_000, nivel: 2 }] } };
    const raiz = document.createElement("div");
    renderPlano(plano, raiz, { lat: noKm(99).lat, lon: noKm(99).lon }, SAIDA + 90 * 60000, { dirigindo: true, velocidade: 90 });
    const s = raiz.querySelector(".dirigindo");
    expect(raiz.children).toHaveLength(1);                                       // so a tela de dirigir
    expect(s.querySelector(".dir-dist").textContent).toMatch(/^(\d+ m|\d,\d km)$/);
    expect(s.querySelector(".dir-texto").textContent).toBe("Vire à esquerda");
    expect(s.querySelector(".dir-via").textContent).toBe("Rua do Posto");
    expect(s.querySelector(".dir-seta path").getAttribute("d")).toBe("M17 21v-8a4 4 0 0 0-4-4H4M9 4L4 9l5 5");   // curva a esquerda
    expect(s.querySelector(".dir-depois").textContent).toBe("DepoisNa rotatória, pegue a 2ª saída");
    expect(s.querySelector(".dir-depois path").getAttribute("d")).toMatch(/^M12 22v-5.5/);                       // rotatoria
    expect(s.querySelector(".dir-mapa svg").getAttribute("viewBox")).toBe("0 0 360 400");
    expect([...s.querySelectorAll(".dir-dado span")].map((x) => x.textContent)).toEqual(["chegada", "faltam", "tempo"]);
    expect(s.querySelector(".dir-alerta.n2").textContent).toMatch(/^Em 2\d km: chuva forte \(25 mm\/h\)$/);
    expect(s.querySelector('.dir-sos').getAttribute("href")).toBe("#sos");
    expect(s.querySelector('[data-acao="sair-dirigindo"]').getAttribute("aria-label")).toBe("Ver plano");
    // parado (sem o modo): o plano completo volta, com o botao para entrar
    const parado = document.createElement("div");
    renderPlano(plano, parado, { lat: noKm(99).lat, lon: noKm(99).lon }, SAIDA, {});
    expect(parado.querySelector(".dirigindo")).toBeNull();
    expect(parado.querySelector('[data-acao="entrar-dirigindo"]')).toBeTruthy();
    // a pe nunca entra no modo dirigindo
    const pe = document.createElement("div");
    renderPlano({ ...plano, modo: "a_pe" }, pe, { lat: noKm(99).lat, lon: noKm(99).lon }, SAIDA, { dirigindo: true });
    expect(pe.querySelector(".dirigindo")).toBeNull();
  });
});

describe("modo dirigindo: precisão, recálculo e mapa", () => {
  const rota = lerRota(fixture("osrm"));
  const fina = amostrar(rota, SAIDA, 0.1);

  it("progresso contínuo: projeta sobre o segmento, sem saltar de ponto em ponto", () => {
    const grossa = amostrar(rota, SAIDA, 1);
    const a = grossa.find((q) => q.km >= 100), b = grossa[grossa.indexOf(a) + 1];
    const meio = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
    const p = progresso(meio, grossa, FORA_CARRO_KM);
    expect(p.km).toBeGreaterThan(a.km + 0.3);                                    // antes: pulava para um dos pontos
    expect(p.km).toBeLessThan(b.km - 0.3);
    expect(p.desvioKm).toBeLessThan(0.05);
    const vl = b.lat - a.lat, vo = b.lon - a.lon, n = Math.hypot(vl, vo);                                    // ~440 m perpendicular a via
    expect(progresso({ lat: meio.lat - (vo / n) * 0.004, lon: meio.lon + (vl / n) * 0.004 }, grossa, FORA_CARRO_KM).fora).toBe(true);
  });

  it("forma da manobra para o ícone", () => {
    expect([{ tipo: "turn", graus: 90 }, { tipo: "turn", graus: -45 }, { tipo: "turn", graus: 135 }, { tipo: "continue", graus: 180 },
      { tipo: "roundabout", graus: 0 }, { tipo: "arrive", graus: 0 }, { tipo: 15 }, { tipo: 26 }, { tipo: 4 }, null].map(formaManobra))
      .toEqual(["direita", "leve-esquerda", "fechada-direita", "retorno", "rotatoria", "chegada", "esquerda", "rotatoria", "chegada", "reto"]);
  });

  it("recálculo: rota nova a partir de onde está; tempo, avisos, escuro e postos vão para o km novo", () => {
    const plano = { modo: "veiculo", destino: { nome: "J", lat: -7.2, lon: -39.3 }, saida: SAIDA, criado: SAIDA,
      rota: { km: rota.km, segundos: rota.segundos, fonte: "OSRM" }, linha: fina,
      tempo: { trechos: [{ tipo: "chuva", texto: "chuva", kmIni: 200, kmFim: 240, tIni: SAIDA, nivel: 2 }, { tipo: "chuva", texto: "x", kmIni: 5, kmFim: 6, tIni: SAIDA, nivel: 2 }],
        serie: [{ km: 0, chuva: 0 }, { km: 220, chuva: 20 }] },
      avisos: [{ evento: "Chuva", severidade: "Perigo", kmIni: 300, kmFim: 320, fim: SAIDA }], escuro: { km: 400, t: SAIDA },
      pontos: [{ tipo: "posto", nome: "P", lat: fina.find((q) => q.km >= 250).lat, lon: fina.find((q) => q.km >= 250).lon, km: 250, desvioKm: 0 }],
      falhasPontos: [] };
    // "rota nova": a mesma estrada a partir do km 100 (como quem saiu e voltou um pouco a frente)
    const corte = fina.find((q) => q.km >= 100);
    const i0 = rota.coords.findIndex((c) => Math.abs(c[1] - corte.lat) < 0.01 && Math.abs(c[0] - corte.lon) < 0.01);
    const nova = { coords: rota.coords.slice(i0), km: rota.km - 100, segundos: rota.segundos * 0.8, fonte: "OSRM", passos: [{ km: 0, texto: "Siga", graus: 0 }] };
    expect(i0).toBeGreaterThan(0);
    const linhaNova = amostrar(nova, SAIDA + 3600_000, 0.1);
    const r = reancorar(plano, { rota: nova, linha: linhaNova, grossa: amostrar(nova, SAIDA + 3600_000, 1) }, SAIDA + 3600_000);
    expect(r.rota.km).toBeCloseTo(390, 0);
    expect(r.saida).toBe(SAIDA + 3600_000);
    expect(r.recalculado).toBe(SAIDA + 3600_000);
    expect(r.passos).toEqual([{ km: 0, texto: "Siga", graus: 0 }]);
    expect(r.tempo.trechos).toHaveLength(1);                                       // a chuva do km 5 ficou para tras (longe da rota nova)
    expect(r.tempo.trechos[0].kmIni).toBeGreaterThan(95);
    expect(r.tempo.trechos[0].kmIni).toBeLessThan(105);                            // 200 -> ~100
    expect(r.avisos[0].kmIni).toBeGreaterThan(195);
    expect(r.escuro.km).toBeGreaterThan(295);
    expect(r.pontos[0].km).toBeGreaterThan(145);
    expect(r.pontos[0].km).toBeLessThan(155);
    expect(r.tempo.serie.map((x) => x.chuva)).toEqual([20]);
  });

  it("zoom do mapa: mais longe com mais alcance, nunca fora de 3–18", () => {
    const z1 = zoomPara(1.5, -3.7, 600), z5 = zoomPara(5, -3.7, 600);
    expect(z1).toBeGreaterThan(z5);
    expect(z1 - z5).toBeCloseTo(Math.log2(5 / 1.5), 5);
    expect(zoomPara(0.001, 0, 600)).toBe(18);
    expect(zoomPara(50000, 0, 600)).toBe(3);
  });
});

describe("linha da rota segue as ruas", () => {
  it("guarda as esquinas (antes a reamostragem a cada 100 m cortava a curva na diagonal)", () => {
    // 80 m para o norte, vira 90 graus, 80 m para o leste: a esquina fica a 80 m do inicio
    const lat0 = -3.75, lon0 = -38.54, kx = 111.32 * Math.cos(lat0 * Math.PI / 180);
    const coords = [[lon0, lat0], [lon0, lat0 + 0.04 / 110.57], [lon0, lat0 + 0.08 / 110.57], [lon0 + 0.04 / kx, lat0 + 0.08 / 110.57], [lon0 + 0.08 / kx, lat0 + 0.08 / 110.57]];
    const rota = { coords, km: 0.16, segundos: 120 };
    const linha = linhaDaRota(rota, SAIDA, { maxPassoKm: 0.05 });
    const esquina = linha.find((q) => Math.abs(q.km - 0.08) < 0.002);
    expect(esquina).toBeTruthy();
    expect(esquina.lat).toBeCloseTo(coords[2][1], 5);
    expect(esquina.lon).toBeCloseTo(coords[2][0], 5);
    expect(linha.find((q) => Math.abs(q.km - 0.04) < 0.002 && q.lon === lon0)).toBeTruthy();   // reta de 80 m ganha um ponto no meio (no maximo 50 m entre pontos)
    expect(amostrar(rota, SAIDA, 0.1).some((q) => Math.abs(q.lat - coords[2][1]) < 1e-7 && Math.abs(q.lon - coords[2][0]) < 1e-7)).toBe(false);   // o defeito antigo
    expect(linha.at(-1).t).toBeCloseTo(SAIDA + 120_000, -2);
  });

  it("simplifica pontos colineares, densifica retas longas e respeita o limite de pontos", () => {
    const rota = lerRota(fixture("osrm"));
    const linha = linhaDaRota(rota, SAIDA);
    expect(linha.length).toBeLessThanOrEqual(8000);
    expect(linha[0].km).toBe(0);
    expect(linha.at(-1).km).toBeCloseTo(rota.km, 1);
    for (let i = 1; i < linha.length; i++) expect(linha[i].km - linha[i - 1].km).toBeLessThanOrEqual(0.5 + 1e-6);
    const grossa = linhaGrossa(linha);
    expect(grossa.length).toBeGreaterThan(400);
    expect(grossa.length).toBeLessThan(560);
    const meio = pontoNaLinha(linha, 100.25);
    expect(meio.km).toBe(100.25);
    expect(progresso(meio, linha, FORA_CARRO_KM).km).toBeCloseTo(100.25, 1);
  });
});

describe("mapa à noite", () => {
  it("paleta da noite: água azul, rodovia âmbar, ruas visíveis, nomes claros com contorno", () => {
    const c = (id, type, fonte, layout) => coresNoite({ id, type, "source-layer": fonte, layout });
    expect(c("background", "background")).toEqual({ "background-color": "#1e232a" });
    expect(c("water", "fill", "water")["fill-color"]).toBe("#1f4a73");
    expect(c("waterway_river", "line", "waterway")["line-color"]).toBe("#3a7cb8");
    expect(c("road_motorway", "line", "transportation")["line-color"]).toBe("#e2a54b");
    expect(c("bridge_trunk_primary", "line", "transportation")["line-color"]).toBe("#d9dde3");
    expect(c("road_minor", "line", "transportation")["line-color"]).toBe("#7f8792");
    expect(c("road_minor_casing", "line", "transportation")["line-color"]).toBe("#0d1014");
    expect(c("highway-name-major", "symbol", "transportation_name", { "text-field": "{name}" })).toEqual({ "text-color": "#eef0f3", "text-halo-color": "#14181d", "text-halo-width": 1.6 });
    expect(c("water_name_line_label", "symbol", "water_name", { "text-field": "{name}" })["text-color"]).toBe("#9cc8f2");
    expect(c("road_one_way_arrow", "symbol", "transportation", { "icon-image": "x" })).toEqual({});   // so icone: fica
    expect(c("park", "fill", "park")["fill-color"]).toBe("#24352b");
    expect(coresNoite({ id: "landcover_wetland", type: "fill", "source-layer": "landcover", paint: { "fill-pattern": "wetland_bg" } })).toEqual({ "fill-opacity": 0.12 });
    // contraste das ruas contra o fundo (antes, no estilo dark, ~1,1:1)
    const lum = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const contraste = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    expect(contraste("#7f8792", "#1e232a")).toBeGreaterThan(3.5);                // rua comum
    expect(contraste("#d9dde3", "#1e232a")).toBeGreaterThan(9);                  // avenida
    expect(contraste("#eef0f3", "#14181d")).toBeGreaterThan(12);                 // nomes
  });
});

describe("modo dirigindo: voz (etapa 3)", () => {
  const passos = [
    { km: 0, texto: "Saia", tipo: "depart", leve: false },
    { km: 0.4, texto: "Siga em frente na Rua A", tipo: "new name", leve: true },
    { km: 1, texto: "Vire à direita na Rua B", tipo: "turn", leve: false },
    { km: 2, texto: "Chegada ao destino", tipo: "arrive", leve: false },
  ];
  const roda = (seq, vel = 50, passos_ = passos) => {   // km em ordem; devolve as falas na sequencia
    let st = null;
    const falas = [];
    for (const km of seq) {
      const r = anuncioVoz(passos_, km, vel, st);
      st = r.estado;
      if (r.fala) falas.push(r.fala);
    }
    return falas;
  };

  it("anuncia ~25 s antes (pela velocidade) e repete ~6 s antes; uma vez cada", () => {
    // 50 km/h: janela longe = 347 m, perto = 83 m
    expect(roda([0.5, 0.6, 0.64, 0.66, 0.9, 0.93, 1.2])).toEqual(["Em 340 m, vire à direita na Rua B", "Vire à direita"]);
    expect(roda([0.66, 0.66, 0.67])).toEqual(["Em 340 m, vire à direita na Rua B"]);   // nao repete a 1a etapa
  });

  it("janela acompanha a velocidade (mais rapido fala mais cedo)", () => {
    // 100 km/h: 25 s = 694 m, teto 500 m; 60 km/h: 417 m
    expect(roda([0.55], 100)).toEqual(["Em 450 m, vire à direita na Rua B"]);
    expect(roda([0.55], 60)).toEqual([]);
    expect(roda([0.60], 60)).toEqual(["Em 400 m, vire à direita na Rua B"]);
  });

  it("sem leitura de velocidade assume 50 km/h", () => {
    expect(roda([0.66], null)).toEqual(["Em 340 m, vire à direita na Rua B"]);
  });

  it("manobras leves e a saida nao sao faladas", () => {
    expect(roda([0.3, 0.34, 0.36])).toEqual([]);          // perto da leve (0.4): silencio
    expect(roda([-0.01, 0.01])).toEqual([]);              // depart nunca vira fala
  });

  it("chegada e anunciada duas vezes; depois do destino, silencio", () => {
    expect(roda([1.7, 1.95, 2.05])).toEqual(["Em 300 m, chegada ao destino", "Chegada ao destino"]);
  });

  it("recalculo (km da manobra muda) recomeca o anuncio", () => {
    const { estado } = anuncioVoz(passos, 0.66, 50, null);
    expect(estado).toEqual({ alvo: 1, etapa: 1 });
    const novos = [{ km: 0.7, texto: "Vire à esquerda na Rua C", tipo: "turn", leve: false }];
    const r = anuncioVoz(novos, 0.66, 50, estado);       // 40 m: ja na janela curta da manobra nova
    expect(r.fala).toBe("Vire à esquerda");
    expect(r.estado).toEqual({ alvo: 0.7, etapa: 2 });
  });

  it("semVia tira so o nome da via", () => {
    expect(semVia("Vire à direita na Rua B")).toBe("Vire à direita");
    expect(semVia("Vire à direita no Acesso Norte")).toBe("Vire à direita");
    expect(semVia("Siga em frente")).toBe("Siga em frente");
  });
});

describe("pedágios na rota (ANTT via ONTL)", () => {
  const grossa = Array.from({ length: 11 }, (_, i) => ({ km: i * 10, lat: -23.0, lon: -46.0 - i * 0.1 }));  // ~10 km por passo
  const PED = [
    { n: "Praça A", r: "BR-101", uf: "SP", s: "Crescente", c: "CONC A", la: -23.0, lo: -46.5 },    // km ~50
    { n: "Praça B", r: "BR-101", uf: "SP", s: "Decrescente", c: "CONC A", la: -23.01, lo: -46.81 }, // ~1,1 km da linha: entra
    { n: "Longe", r: "BR-101", uf: "SP", s: "Crescente", c: "CONC B", la: -23.5, lo: -46.5 },       // 55 km fora
  ];
  it("acha as praças perto da linha, em ordem de km", () => {
    const r = pedagiosNaRota(grossa, PED);
    expect(r.map((x) => x.nome)).toEqual(["Praça A", "Praça B"]);
    expect(r[0].km).toBe(50);
    expect(r[0].rodovia).toBe("BR-101");
  });
  it("raio menor exclui; sem linha ou sem base devolve vazio", () => {
    expect(pedagiosNaRota(grossa, PED, 0.5).map((x) => x.nome)).toEqual(["Praça A"]);
    expect(pedagiosNaRota([], PED)).toEqual([]);
    expect(pedagiosNaRota(grossa, [])).toEqual([]);
  });
});
