// Modo Rua (crise/public/rua/): contas no aparelho e tela montada so com texto.
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { GUIAS, ORDEM, ordemPara, passosDe } from "../../crise/public/rua/guias.js";
import { FONTE_GPS, GPS_RUMO_VALIDO_MS, LEITURA, aceitarLeitura, apoiosCobrem, direcaoPeloGps, numerosEmergencia, paisValido, precisaConsultarPais, velocidadeDerivada } from "../../crise/public/rua/logica.js";
import { mesmosBytes } from "../../crise/public/rua/app.js";
import { chegada, contexto, ajustesContexto, direcaoDoQuaternion, direcaoDoSensor, distanciaKm, escolherDiagnostico, guiasPara, linkSms, luz, mediaCircular, minutosAPe, minutosVeiculo, pontoCardeal, pontosEssenciais, rumo, textoSms } from "../../crise/public/rua/logica.js";
import { abrir, acessoMaisPerto, buscarAcesso, buscarPais, buscarPerto, caixaDe, derivar, entrarConta, falhaPacote, juntarPontos, lerOverpass, modoRuaDaConta } from "../../crise/public/rua/rua.js";

const FORTALEZA = { lat: -3.72, lon: -38.54 };
const min = (ms) => Math.round(ms / 60000);

describe("Modo Rua: contas no aparelho", () => {
  it("calibra a direção pelos sensores e pela rotação da tela", () => {
    expect(direcaoDoSensor({ webkitCompassHeading: 42 })).toBe(42);
    expect(direcaoDoSensor({ webkitCompassHeading: 42 }, 90)).toBe(132);          // iPhone deitado com a pagina em paisagem
    expect(direcaoDoSensor({ webkitCompassHeading: 300 }, -90)).toBe(210);
    expect(direcaoDoSensor({ alpha: 30 }, 90)).toBe(60);
    expect(direcaoDoSensor({ alpha: 359 }, 0)).toBeCloseTo(1, 5);
    expect(direcaoDoSensor({ beta: 10 })).toBeNull();
    expect(mediaCircular([359, 1])).toBeCloseTo(0, 5);
    expect(direcaoDoQuaternion([0, 0, 0, 1])).toBeCloseTo(0, 5);
    expect(direcaoDoQuaternion([0, 0, Math.SQRT1_2, Math.SQRT1_2])).toBeCloseTo(270, 5);
  });

  it("distância, rumo e ponto cardeal", () => {
    expect(distanciaKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111.19, 1);
    expect(rumo({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(0, 5);
    expect(rumo({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(90, 5);
    expect(rumo({ lat: 0, lon: 0 }, { lat: -1, lon: -1 })).toBeCloseTo(225, 0);
    expect([0, 44, 46, 90, 180, 270, 359].map(pontoCardeal)).toEqual(["N", "NE", "NE", "L", "S", "O", "N"]);
  });

  it("pôr do sol calculado sem internet bate com o Open-Meteo (±3 min)", () => {
    // referencias do Open-Meteo para 12/11/2026, em UTC
    const casos = [[FORTALEZA, "2026-11-12T08:09Z", "2026-11-12T20:26Z"], [{ lat: 38.72, lon: -9.14 }, "2026-11-12T07:15Z", "2026-11-12T17:25Z"],
      [{ lat: -23.55, lon: -46.63 }, "2026-11-12T08:14Z", "2026-11-12T21:26Z"]];
    for (const [p, nascer, por] of casos) {
      const tarde = luz(p.lat, p.lon, Date.parse(nascer) + 3 * 3600_000);   // de dia: proximo por do sol
      expect(tarde.dia).toBe(true);
      expect(Math.abs(min(tarde.porMs - Date.parse(por)))).toBeLessThanOrEqual(3);
      const noite = luz(p.lat, p.lon, Date.parse(por) + 3600_000);           // 1 h depois: escuro desde o por do sol
      expect(noite.dia).toBe(false);
      expect(Math.abs(min(noite.porMs - Date.parse(por)))).toBeLessThanOrEqual(3);
    }
    expect(luz(89, 0, Date.parse("2026-12-21T12:00Z"))).toBeNull();          // noite polar
  });

  it("tempo a pé comparado com o pôr do sol", () => {
    expect(minutosAPe(4.5)).toBe(78);                                         // ruas nao sao retas: x 1,3
    const agora = Date.parse("2026-11-12T19:00Z");
    expect(chegada(3, { dia: true, porMs: agora + 90 * 60000 }, agora)).toBe("a pé: cerca de 52 min, chega 38 min antes de escurecer");
    expect(chegada(6, { dia: true, porMs: agora + 60 * 60000 }, agora)).toBe("a pé: cerca de 1 h 44, chega 44 min depois de escurecer");
    expect(chegada(1, { dia: false, porMs: agora - 60000 }, agora)).toBe("a pé: cerca de 17 min, já está escuro");
  });

  it("pontos: um de cada tipo primeiro, por distância", () => {
    const pts = [{ tipo: "farmacia", lat: -3.721, lon: -38.54 }, { tipo: "farmacia", lat: -3.722, lon: -38.54 },
      { tipo: "farmacia", lat: -3.723, lon: -38.54 }, { tipo: "policia", lat: -3.75, lon: -38.54 }];
    const r = pontosEssenciais(pts, FORTALEZA, 3);
    expect(r.map((p) => p.tipo)).toEqual(["farmacia", "farmacia", "policia"]);
    expect(r[2].km).toBeCloseTo(3.3, 1);
    expect(Math.round(r[2].graus)).toBe(180);
    // tipo raro a 15 km nao entra so por ser de outro tipo: a vaga fica com o mais perto
    const dup = pontosEssenciais([{ tipo: "hospital", nome: "H", lat: -3.73, lon: -38.54 }, { tipo: "hospital", nome: "H", lat: -3.7305, lon: -38.5405 }], FORTALEZA);
    expect(dup).toHaveLength(1);
    const longe = [...pts, { tipo: "terminal", lat: -3.86, lon: -38.54 }];
    expect(pontosEssenciais(longe, FORTALEZA, 4).map((p) => p.tipo)).toEqual(["farmacia", "farmacia", "farmacia", "policia"]);
  });

  it("guias pelo diagnóstico, anoitecer e falta de rede", () => {
    const agora = Date.parse("2026-11-12T19:00Z");
    expect(guiasPara({ guias: ["apagao"] }, { dia: true, porMs: agora + 30 * 60000 }, agora, true)).toEqual(["apagao", "anoitecer", "sem_sinal"]);
    expect(guiasPara(null, { dia: true, porMs: agora + 3 * 3600_000 }, agora)).toEqual([]);
    expect(ORDEM.every((k) => GUIAS[k].passos.length >= 3)).toBe(true);
  });

  it("guias por contexto urbano/rural", () => {
    for (const rural of [false, true]) {
      const ordem = ordemPara(rural);
      expect(ordem).toHaveLength(ORDEM.length + 1);
      expect(ordem.every((k) => passosDe(k, rural).length >= 3)).toBe(true);
    }
    expect(ordemPara(true)[0]).toBe("acesso_rural");
    expect(ordemPara(false).at(-1)).toBe("acesso_rural");
    expect(passosDe("anoitecer", true)).toBe(GUIAS.anoitecer.rural);
    expect(passosDe("anoitecer", false)).toBe(GUIAS.anoitecer.passos);
    expect(passosDe("chuva", true)).toBe(GUIAS.chuva.passos);          // sem variante: volta aos passos comuns
    expect(passosDe("nao_existe", true)).toEqual([]);
    expect(GUIAS.anoitecer.rural[0]).toMatch(/de carro/);
    expect(GUIAS.sem_sinal.rural.length).toBeGreaterThanOrEqual(3);
  });

  it("SMS com posição de 4 casas e vários números", () => {
    const agora = Date.parse("2026-11-12T21:40Z");
    const t = textoSms("ajuda", { lat: -3.731234, lon: -38.526789 }, agora);
    expect(t).toBe("PRECISO DE AJUDA. Minha posição às 18:40: -3.7312,-38.5268 https://maps.google.com/?q=-3.7312,-38.5268");
    expect(textoSms("bem", null, agora)).toBe("Estou bem. (18:40, sem localização no momento)");
    expect(linkSms(["(85) 99999-0000", "+55 85 98888-1111"], "oi")).toBe("sms:85999990000,+5585988881111?&body=oi");
  });

  it("SMS diz a hora da leitura do GPS, não a de agora; leitura de mais de 5 min avisa a idade", () => {
    const agora = Date.parse("2026-11-12T21:40Z"), pos = { lat: -3.731234, lon: -38.526789 };
    expect(textoSms("ajuda", pos, agora, null, agora - 3 * 60000)).toBe(
      "PRECISO DE AJUDA. Minha posição às 18:37: -3.7312,-38.5268 https://maps.google.com/?q=-3.7312,-38.5268");
    expect(textoSms("ajuda", pos, agora, "x", agora - 40 * 60000)).toBe(
      "PRECISO DE AJUDA. Minha posição às 18:00 (há 40 min): -3.7312,-38.5268 https://maps.google.com/?q=-3.7312,-38.5268 x");
    expect(textoSms("bem", pos, agora, null, agora + 5000)).toContain("às 18:40:");   // relogio do GPS adiantado: nunca no futuro
  });

  it("dois vigias do GPS: só a leitura mais nova, e a muito pior recusada perto de uma boa recente", () => {
    const boa = { lat: -3.75, lon: -38.54, t: 100_000, precisao: 10 };
    expect(aceitarLeitura(null, boa)).toBe(true);
    expect(aceitarLeitura(boa, { ...boa, t: 60_000 })).toBe(false);                       // leitura guardada de 1 min atras
    expect(aceitarLeitura(boa, { ...boa, t: 100_000 })).toBe(false);                      // a mesma, pelo outro vigia
    expect(aceitarLeitura(boa, { ...boa, t: 105_000, precisao: 40 })).toBe(true);         // um pouco pior: vale
    expect(aceitarLeitura(boa, { ...boa, t: 105_000, precisao: 600 })).toBe(false);       // Wi-Fi a 600 m logo apos o GPS
    expect(aceitarLeitura(boa, { ...boa, t: 100_000 + LEITURA.recenteMs + 1, precisao: 600 })).toBe(true);   // GPS sumiu: aceita
    // velocidade so entre leituras precisas: salto de rede nao vira 'dirigindo'
    const andou = { lat: -3.75 + 0.0001, lon: -38.54, t: 110_000, precisao: 8 };          // ~11 m em 10 s
    expect(velocidadeDerivada(boa, andou)).toBeCloseTo(4, 0);
    expect(velocidadeDerivada(boa, { ...andou, precisao: 300 })).toBeNull();
    expect(velocidadeDerivada(boa, { ...andou, t: 100_500 })).toBeNull();
    expect(velocidadeDerivada(null, andou)).toBeNull();
  });

  it("país onde a pessoa está: consulta ao andar > 20 km, vale até 50 km; Nominatim com 2 casas", async () => {
    const aqui = { codigo: "BR", nome: "Brasil", lat: -3.75, lon: -38.54 };
    expect(precisaConsultarPais(null, { lat: -3.75, lon: -38.54 })).toBe(true);
    expect(precisaConsultarPais(aqui, { lat: -3.8, lon: -38.54 })).toBe(false);           // ~6 km
    expect(precisaConsultarPais(aqui, { lat: -4.0, lon: -38.54 })).toBe(true);            // ~28 km
    expect(precisaConsultarPais(aqui, null)).toBe(false);
    expect(paisValido(aqui, { lat: -4.0, lon: -38.54 })).toBe(aqui);
    expect(paisValido(aqui, { lat: -5.0, lon: -38.54 })).toBeNull();                      // ~140 km: nao se sabe
    const r = { pais: "BR", emergencia: [{ nome: "SAMU", numero: "192" }], emergencia_paises: { US: [{ nome: "Emergency", numero: "911" }] } };
    expect(numerosEmergencia(r, aqui)).toMatchObject({ fora: false, gsm: false });
    expect(numerosEmergencia(r, { codigo: "US", nome: "Estados Unidos" })).toEqual({ lista: [{ nome: "Emergency", numero: "911" }], fora: true, pais: "Estados Unidos", gsm: false });
    expect(numerosEmergencia(r, { codigo: "AR" }).lista).toEqual([{ nome: "Emergência", numero: "112" }]);
    expect(numerosEmergencia({ emergencia: [{ nome: "SAMU", numero: "192" }] }, { codigo: "US" }).fora).toBe(false);   // pacote antigo
    let url = null;
    const resp = (corpo) => async (u) => { url = u; return { ok: true, json: async () => corpo }; };
    const p = await buscarPais({ lat: 25.761681, lon: -80.191788 }, resp({ address: { country: "Estados Unidos", country_code: "us" } }), 1000);
    expect(p).toEqual({ codigo: "US", nome: "Estados Unidos", lat: 25.76, lon: -80.19, em: 1000 });
    expect(url).toContain("lat=25.76&lon=-80.19");                                       // so a area (~1 km)
    expect(url).toContain("zoom=3");
    expect(await buscarPais({ lat: 0, lon: -30 }, resp({ error: "Unable to geocode" }))).toBeNull();   // mar
  });

  it("contexto sem dados de apoios para o lugar não vira rural", () => {
    const pos = { lat: -3.75, lon: -38.54 }, casa = { lat: -3.72, lon: -38.54 };
    expect(contexto(pos, [], null, false)).toEqual({ ctx: "urbano", serv1: 0, serv3: 0, semDados: true });
    expect(contexto(pos, [], "rural", false).ctx).toBe("rural");                           // mantem o anterior
    expect(contexto(pos, [], null, true).ctx).toBe("rural");                               // busca vazia de verdade: rural
    const longe = { lat: -5.2, lon: -39.3 };
    expect(apoiosCobrem(pos, { casa, pacoteTemPontos: true })).toBe(true);                // perto da casa, pacote com pontos
    expect(apoiosCobrem(pos, { casa, pacoteTemPontos: false })).toBe(false);
    expect(apoiosCobrem(longe, { casa, pacoteTemPontos: true })).toBe(false);             // longe e sem busca
    expect(apoiosCobrem(longe, { casa, pacoteTemPontos: true, pertoEm: { lat: -5.2, lon: -39.3, km: 10 } })).toBe(true);
    expect(apoiosCobrem(longe, { pertoEm: { lat: -3.75, lon: -38.54, km: 3 } })).toBe(false);   // busca de outro lugar
    expect(apoiosCobrem(null, { casa, pacoteTemPontos: true })).toBe(false);
  });

  it("pacote recarregado com o app aberto só redesenha quando os bytes mudam", () => {
    const buf = (...b) => new Uint8Array(b).buffer;
    expect(mesmosBytes(buf(1, 2, 3), buf(1, 2, 3))).toBe(true);
    expect(mesmosBytes(buf(1, 2, 3), buf(1, 2, 4))).toBe(false);
    expect(mesmosBytes(buf(1, 2), buf(1, 2, 3))).toBe(false);
    expect(mesmosBytes(null, null)).toBe(true);
    expect(mesmosBytes(null, buf(1))).toBe(false);                                    // pontos.bin apareceu
    expect(mesmosBytes({ v: 1, a: [1] }, { v: 1, a: [1] })).toBe(true);              // retrato v1 (JSON)
    expect(mesmosBytes({ v: 1 }, { v: 2 })).toBe(false);
  });

  it("rumo pelo GPS: segue cada leitura em movimento, expira parado, nunca passa por cima da bússola", () => {
    const vazio = { direcao: null, fonte: null, t: null };
    const a = direcaoPeloGps(vazio, { heading: 90, speed: 1.4 }, 1000);
    expect(a).toEqual({ direcao: 90, fonte: FONTE_GPS, t: 1000 });
    const b = direcaoPeloGps(a, { heading: 180, speed: 1.4 }, 5000);                 // virou: antes ficava preso em 90
    expect(b.direcao).toBe(180);
    expect(direcaoPeloGps(b, { heading: null, speed: 0 }, 10000)).toBe(b);            // parou ha pouco: mantem
    expect(direcaoPeloGps(b, null, 5000 + GPS_RUMO_VALIDO_MS + 1)).toEqual(vazio);    // parado ha mais de 20 s: sem rumo
    expect(direcaoPeloGps(b, { heading: 270, speed: 0.2 }, 6000)).toBe(b);            // parado: heading do GPS nao vale
    expect(direcaoPeloGps(b, { heading: NaN, speed: null }, 6000)).toBe(b);
    const bussola = { direcao: 10, fonte: "iPhone", t: null };
    expect(direcaoPeloGps(bussola, { heading: 200, speed: 3 }, 1000)).toBe(bussola);
    expect(direcaoPeloGps(bussola, null, 1e9)).toBe(bussola);
  });

  it("contexto urbano/rural pela densidade de apoios, com histerese na transicao", () => {
    const pos = { lat: -3.72, lon: -38.54 };
    const anel = (n, raioKm) => Array.from({ length: n }, (_, i) => {   // n pontos a ~raioKm ao redor
      const a = (i / n) * Math.PI * 2;
      return { lat: pos.lat + (raioKm / 111) * Math.sin(a), lon: pos.lon + (raioKm / (111 * 0.9)) * Math.cos(a) };
    });
    expect(contexto(pos, anel(8, 0.6)).ctx).toBe("urbano");            // 8 a <1 km
    expect(contexto(pos, anel(1, 2)).ctx).toBe("rural");               // 1 a 2 km (s3=1 <=2)
    const meio = anel(4, 2);                                            // s1=0, s3=4 -> faixa intermediaria
    expect(contexto(pos, meio, "rural").ctx).toBe("rural");            // mantem rural
    expect(contexto(pos, meio, "urbano").ctx).toBe("urbano");          // mantem urbano
    expect(contexto(pos, meio, null).ctx).toBe("urbano");              // sem historico: cai no urbano (comportamento atual)
    expect(contexto(pos, [...anel(6, 0.5), ...anel(2, 2.5)], "rural").ctx).toBe("urbano");  // cruzou o limiar: sai do rural
    const c = contexto(pos, anel(3, 0.8));
    expect(c.serv1).toBe(3) && expect(c.serv3).toBe(3);
  });

  it("ajustes por contexto e tempo de carro", () => {
    expect(ajustesContexto("urbano")).toMatchObject({ rural: false, raioTipoKm: 5, caixaKm: 3, modo: "a_pe", guiasExtra: [] });
    expect(ajustesContexto("rural")).toMatchObject({ rural: true, raioTipoKm: 25, caixaKm: 10, cacheMin: 60, modo: "carro", guiasExtra: ["acesso_rural"] });
    expect(minutosVeiculo(50)).toBe(72);                               // 50 km x 1,2 / 50 km/h
    expect(minutosAPe(4)).toBeGreaterThan(minutosVeiculo(4));         // a pe e sempre mais lento que de carro
  });
});

describe("Modo Rua: dados", () => {
  const pacote = JSON.parse(readFileSync(`${process.cwd()}/src/teste/retrato-cifrado.json`, "utf-8"));

  it("abre o retrato com a chave derivada (a mesma de crise.js)", async () => {
    const chave = await derivar("senha-forte-123", pacote, webcrypto);
    expect((await abrir(pacote, chave, webcrypto)).lugar).toBe("Fortaleza (CE)");
    await expect(abrir({ v: 9 }, chave, webcrypto)).rejects.toThrow("formato desconhecido");
  });

  describe("Modo Rua: login da conta", () => {
    it("entra no backend e obtém o pacote da própria conta", async () => {
      const fetch_ = vi.fn(async (url, options) => {
        if (url === "/api/conta/entrar") return new Response(JSON.stringify({ id: 1 }), { status: 200 });
        return new Response(JSON.stringify({ id_publico: "abcDEF123456" }), { status: 200 });
      });
      await expect(entrarConta("maria", "senha da conta", fetch_)).resolves.toEqual({ id: 1 });
      await expect(modoRuaDaConta(fetch_)).resolves.toEqual({ id_publico: "abcDEF123456" });
      expect(fetch_.mock.calls[0][1].body).toContain('"senha":"senha da conta"');
    });

    it("classifica a falha do pacote: sessão expirada pede login, não confundida com senha errada", () => {
      expect(falhaPacote({ status: 401 }, "abc123")).toEqual({ login: true, msg: expect.stringContaining("sessão") });
      expect(falhaPacote(null, null).msg).toMatch(/\?u=/);                       // aparelho sem pacote pessoal: guia para o link
      expect(falhaPacote({ status: 404 }, "abc123").msg).toMatch(/não está publicado/);
      expect(falhaPacote({}, "abc123", false).msg).toMatch(/Sem internet/);
      expect(falhaPacote({}, "abc123", true).msg).toMatch(/servidor/);
    });
  });

  it("vigia na nuvem: usa o diagnóstico mais novo", () => {
    const casa = { gerado: "2026-11-13T09:00:00Z", diagnostico: { situacao: "normal", frase: "Nada.", itens: [], guias: [] } };
    const vigia = { gerado: "2026-11-13T11:37:00Z", diagnostico: { situacao: "apagao_regional", frase: "Provável apagão regional.", itens: [], guias: ["apagao"] } };
    expect(escolherDiagnostico(casa, vigia).origem).toBe("vigia");
    expect(escolherDiagnostico({ ...casa, gerado: "2026-11-13T12:00:00Z" }, vigia).origem).toBe("casa");
    expect(escolherDiagnostico(casa, null).origem).toBe("casa");
    expect(escolherDiagnostico({}, null)).toEqual({ d: null, gerado: null, origem: null });
  });

  it("lê pontos do Overpass (busca perto de você longe de casa)", () => {
    const l = lerOverpass({ elements: [{ lat: 1, lon: 2, tags: { amenity: "fuel", name: "Posto", opening_hours: "24/7" } },
      { center: { lat: 1, lon: 2 }, tags: { public_transport: "station" } }, { lat: 1, lon: 2, tags: { amenity: "bench" } }] });
    expect(l).toEqual([{ tipo: "posto", lat: 1, lon: 2, nome: "Posto", h24: true, tel: null },
      { tipo: "estacao", lat: 1, lon: 2, nome: null, h24: false, tel: null }]);
  });
});

describe("atualização do app no aparelho", async () => {
  const { precisaRecarregar } = await import("../../crise/public/atualizar.js");
  it("recarrega só se os arquivos mudaram depois que a página abriu", () => {
    expect(precisaRecarregar({ baixados: 3, mudouEm: 2000 }, 1000)).toBe(true);
    expect(precisaRecarregar({ baixados: 0, mudouEm: 2000 }, 1000)).toBe(true);   // baixado por outra conferencia, depois de abrir
    expect(precisaRecarregar({ baixados: 0, mudouEm: 500 }, 1000)).toBe(false);   // a pagina ja abriu com a versao nova
    expect(precisaRecarregar({ baixados: 0, mudouEm: 0 }, 1000)).toBe(false);
    expect(precisaRecarregar(null, 1000)).toBe(false);                            // service worker antigo nao responde
  });
});

describe("Modo Rua · rural: busca maior e acesso pavimentado (fase 5)", () => {
  const RESP = JSON.parse(readFileSync(`${process.cwd()}/src/teste/rua/acesso-quixeramobim.json`, "utf-8"));   // Overpass real, 11/2026
  const SITIO = { lat: -5.2401, lon: -39.3402 };                       // ponto rural escolhido para o teste

  it("caixa em volta da área arredondada: 3 km na cidade, 10 km no rural", () => {
    const [s3, o3, n3, l3] = caixaDe(SITIO, 3).split(",").map(Number);
    expect((n3 - s3) / 2 * 111).toBeCloseTo(3, 1);
    expect((s3 + n3) / 2).toBeCloseTo(-5.24, 3);                       // centro = area arredondada, nao o ponto exato
    const [s10, , n10] = caixaDe(SITIO, 10).split(",").map(Number);
    expect((n10 - s10) / 2 * 111).toBeCloseTo(10, 1);
    expect(l3 - o3).toBeCloseTo(n3 - s3, 2);                             // perto do equador, quase iguais
    const [sN, oN, nN, lN] = caixaDe({ lat: 60.1, lon: 10 }, 3).split(",").map(Number);   // a 60° a correcao aparece: ~2x
    expect((lN - oN) / (nN - sN)).toBeCloseTo(2, 1);
  });

  it("acesso mais perto na resposta real: sigla da via e distância ao ponto mais próximo dela", () => {
    const a = acessoMaisPerto(RESP, SITIO);
    expect(["CE-060", "CE-166", "Rodovia do Algodão"]).toContain(a.nome);
    expect(["primary", "secondary"]).toContain(a.via);
    expect(a.km).toBeLessThan(10);
    // nenhum vertice de nenhuma via esta mais perto que o escolhido
    const todos = RESP.elements.flatMap((w) => w.geometry).map((g) => distanciaKm(SITIO, g));
    expect(Math.min(...todos)).toBeCloseTo(a.km, 1);
    expect(acessoMaisPerto({ elements: [] }, SITIO)).toBeNull();
  });

  it("buscarAcesso e buscarPerto mandam só a área arredondada; sem via devolve 'nenhum'", async () => {
    const urls = [];
    const f = async (url) => { urls.push(decodeURIComponent(url)); return { ok: true, json: async () => ({ elements: [] }) }; };
    expect(await buscarAcesso(SITIO, f, 10, 123)).toEqual({ nenhum: true, raioKm: 10, em: 123 });
    await buscarPerto(SITIO, f, 10);
    expect(urls[0]).toContain(`[bbox:${caixaDe(SITIO, 10)}]`);
    expect(urls[0]).toContain('way["highway"~"^(motorway|trunk|primary|secondary)$"]');
    expect(urls[1]).toContain(`[bbox:${caixaDe(SITIO, 10)}]`);
    expect(urls.join(" ")).not.toContain("5.2401");                    // posicao exata nao sai do aparelho
  });

  it("juntar pontos do pacote com os buscados, sem repetir", () => {
    const a = [{ tipo: "posto", lat: -5.1, lon: -39.1 }], b = [{ tipo: "posto", lat: -5.10001, lon: -39.10001 }, { tipo: "hospital", lat: -5.2, lon: -39.2 }];
    expect(juntarPontos(a, b).map((p) => p.tipo)).toEqual(["posto", "hospital"]);
    expect(juntarPontos(null, b)).toHaveLength(2);
  });

  it("SMS de ajuda com o acesso pavimentado no fim", () => {
    const t = textoSms("ajuda", { lat: -5.2401, lon: -39.3402 }, Date.parse("2026-11-12T21:40Z"), "Acesso pela CE-060 a ~2 km daqui.");
    expect(t).toMatch(/^PRECISO DE AJUDA\. Minha posição às 18:40: -5\.2401,-39\.3402 https:\/\/maps\.google\.com\/\?q=-5\.2401,-39\.3402 Acesso pela CE-060 a ~2 km daqui\.$/);
    expect(textoSms("bem", null, Date.parse("2026-11-12T21:40Z"), "x")).toBe("Estou bem. (18:40, sem localização no momento) x");
  });
});
