// Modo Rua · telas novas (crise/public/rua/telas.js e app.js): cada aba desenhada a partir do estado, so com texto.
import { describe, expect, it } from "vitest";
import { abaDoHash, aplicarTema } from "../../crise/public/rua/app.js";
import { renderAgora, renderAjustes, renderGuias, renderPerto, renderSos, situacao } from "../../crise/public/rua/telas.js";

const AGORA = Date.parse("2026-11-13T19:30:00Z");   // 16:30 em Fortaleza; o sol se poe ~17:26
const CASA = { lat: -3.7171, lon: -38.5359 };
const POS = { lat: -3.75, lon: -38.54 };            // ~3,7 km ao sul da casa
const diag = (extra = {}) => ({ situacao: "normal", frase: "Nenhuma falha regional detectada nas fontes conferidas.", itens: [], guias: [], fontes_fora: [], ...extra });
const PONTOS = [{ tipo: "hospital", lat: -3.751, lon: -38.541, nome: "Hospital <b>Geral</b> de Teste com um nome muito comprido mesmo", h24: true, tel: "+55 85 3101" },
  { tipo: "policia", lat: -3.755, lon: -38.54, nome: "2º DP", h24: false, tel: null },
  { tipo: "farmacia", lat: -3.752, lon: -38.539, nome: "Farmácia X", h24: false, tel: null }];
const estado = (extra = {}) => ({
  r: { lugar: "Fortaleza (CE)", emergencia: [{ nome: "SAMU", numero: "192" }, { nome: "Bombeiros", numero: "193" }, { nome: "Polícia Militar", numero: "190" },
    { nome: "Defesa Civil", numero: "199" }], rua: { casa: CASA, gerado: "2026-11-13T19:20:00Z", diagnostico: diag(), pontos: { lista: PONTOS } } },
  vigia: null, vigiaErro: null, pos: POS, precisao: 30, direcao: null, online: true, agora: AGORA, perto: null, casaPropria: null,
  contatos: [], tema: "auto", filtro: null, aberto: null, guia: null, lembrada: true, ...extra });

describe("Modo Rua · Agora", () => {
  it("anoitecer longe de casa sem crise: Normal, plano que informa e mantém o Ir para casa", () => {
    const raiz = document.createElement("div");
    renderAgora(estado(), raiz);
    expect(raiz.querySelector(".faixa").className).toContain("n0");          // escuro sozinho: toda noite fora de casa
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("NORMAL");
    expect(raiz.querySelector(".faixa-frase").textContent).toMatch(/^Você está a 3,7 km de casa \(1 h 0\d a pé\) e o dia está acabando\.$/);
    expect(raiz.querySelector(".plano-frase").textContent).toMatch(
      /^Escurece em 5\d min: volte por ruas iluminadas e movimentadas; a pé passa de 30 min: prefira transporte ou carona\. Casa a 3,7 km \(1 h 0\d a pé\)\.$/);
    expect(raiz.querySelector('[data-acao="ir-plano"]').textContent).toBe("Ir para casa");
    expect(raiz.querySelector(".plano-frase").textContent).not.toContain("Espere em");
  });

  it("anoitecer longe de casa com crise: faixa, plano com destino 24 h, cartões das condições", () => {
    const raiz = document.createElement("div");
    const crise = diag({ situacao: "desordem", frase: "Desordem na cidade confirmada por 3 veículos.", condicoes: [{ tipo: "desordem", nivel: 1 }] });
    const e = estado();
    e.r.rua.diagnostico = crise;
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa").className).toContain("n1");
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("ATENÇÃO");
    // plano: casa a 1 h a pé e escurece em ~56 min -> esperar no hospital 24 h a 157 m (nome longo encurtado)
    const frase = raiz.querySelector(".plano-frase").textContent;
    expect(frase).toMatch(/^Vai escurecer antes de chegar: casa a 1 h 0\d a pé\. Espere em Hospital <b>Geral<\/b> de Teste.*… \(24 h, 157 m\) ou peça carona\.$/);
    expect(frase).not.toContain("muito comprido mesmo");                     // nome longo encurtado
    const ir = raiz.querySelector('[data-acao="ir-plano"]');
    expect(ir.textContent).toBe("Ir até Hospital");
    expect(ir.dataset).toMatchObject({ valor: "-3.751,-38.541", tipo: "hospital" });
    // dois cartoes: a crise e o anoitecer (com hora do escuro, tempo ate casa e o guia)
    const cards = [...raiz.querySelectorAll(".cond")];
    expect(cards.map((c) => c.querySelector(".cond-tit").textContent)).toEqual(["Desordem na cidade", "Anoitecer longe de casa"]);
    expect([...cards[1].querySelectorAll(".cond-det li")].map((l) => l.textContent)).toEqual([
      expect.stringMatching(/^Escurece em 5\d min, às \d\d:\d\d$/), expect.stringMatching(/^Casa: 1 h 0\d a pé$/)]);
    expect(cards[1].querySelector('[data-acao="abrir-guia"]').dataset.valor).toBe("anoitecer");
    // blocos: casa e escurece; sem "mais perto" (o plano ja escolheu) e sem internet (dados em dia)
    expect([...raiz.querySelectorAll(".tile .tile-rot")].map((t) => t.textContent)).toEqual(["Casa", "Escurece em"]);
    expect(raiz.querySelector(".tile .tile-sub").textContent).toMatch(/a pé · N$/);
    expect(raiz.querySelector(".porque").open).toBe(false);
    expect(raiz.querySelector("b")).toBeNull();                               // nome perigoso vira texto
  });

  it("dia tranquilo perto do meio-dia: plano normal, apoio mais perto e internet", () => {
    const raiz = document.createElement("div");
    renderAgora(estado({ agora: Date.parse("2026-11-13T15:00:00Z") }), raiz);
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("NORMAL");
    expect(raiz.querySelector(".plano-frase").textContent).toMatch(/^Nada fora do normal\. Casa a 3,7 km \(1 h 0\d a pé\)\.$/);
    expect(raiz.querySelector('[data-acao="ir-plano"]').textContent).toBe("Ir para casa");
    expect(raiz.querySelectorAll(".cond")).toHaveLength(0);
    expect([...raiz.querySelectorAll(".tile .tile-rot")].map((t) => t.textContent)).toEqual(["Casa", "Hospital", "Internet"]);
    expect(raiz.querySelector('.tile[data-acao="ir-perto"]')).toBeTruthy();
  });

  it("apagão + anoitecer + aparelho sem rede (pacote antigo): perigo, dois cartões e nota", () => {
    const d = diag({ situacao: "apagao_regional", frase: "Provável apagão regional.", guias: ["apagao"],
      itens: [{ tipo: "energia", nivel: 3, texto: "Queda de energia", fonte: "ONS" }] });
    const e = estado({ online: false });
    e.r.rua.diagnostico = d;
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa").className).toContain("n3");
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("PERIGO");
    expect(raiz.querySelector(".faixa-frase").textContent).toBe("Provável apagão regional.");
    expect(raiz.querySelector(".porque li").textContent).toBe("Queda de energia · ONS");
    expect([...raiz.querySelectorAll(".cond-tit")].map((t) => t.textContent)).toEqual(["Apagão regional", "Anoitecer longe de casa"]);
    expect(raiz.querySelector(".cond.n3 .cond-det li").textContent).toMatch(/^Costuma ter gerador: Hospital <b>Geral<\/b>.*… \(Hospital, 24 h\) a 157 m$/);
    expect(raiz.querySelector(".cond-notas").textContent).toContain("Aparelho sem internet");
    const net = [...raiz.querySelectorAll(".tile")].at(-1);
    expect(net.querySelector(".tile-rot").textContent).toBe("Sem internet");
    expect(net.className).toContain("n1");
  });

  it("calor (condição que a `situacao` do backend não cobre): frase do item, cartão e plano para casa com luz", () => {
    const e = estado({ agora: Date.parse("2026-11-13T15:00:00Z") });
    e.r.rua.diagnostico = diag({ condicoes: [{ tipo: "calor", nivel: 1, t: "2026-11-13T16:00:00Z" }],
      itens: [{ tipo: "calor", nivel: 1, texto: "Calor extremo: sensação de 43 °C", fonte: "Open-Meteo", t: "2026-11-13T16:00:00Z" }] });
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa-frase").textContent).toBe("Calor extremo: sensação de 43 °C.");
    expect(raiz.querySelector(".plano-frase").textContent).toMatch(/^Vá para casa agora: 1 h 0\d a pé; escurece em/);
    const det = [...raiz.querySelectorAll(".cond-det li")].map((l) => l.textContent);
    expect(det[0]).toBe("Calor extremo: sensação de 43 °C por volta de 13:00");
    expect(det[1]).toMatch(/^Para se refrescar ou pedir ajuda: Hospital .* \(Hospital, 24 h\) a 157 m$/);   // mais perto que a farmácia
  });

  it("tempestade no pacote: faixa de Alerta, cartão com chegada, lado e idade do dado", () => {
    const e = estado();
    const km = 30 / (111.32 * Math.cos((POS.lat * Math.PI) / 180));
    e.r.rua.tempestade = { observado: new Date(AGORA - 5 * 60000).toISOString(), fonte: "GOES-19 GLM (NOAA)",
      celulas: [{ lat: POS.lat, lon: POS.lon + km, raio_km: 6, vel_kmh: 30, rumo: 270, intensidade: "moderada", salto: false }] };
    expect(situacao(e).cen.principal.tipo).toBe("tempestade");
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa").className).toContain("n2");
    expect(raiz.querySelector(".faixa-frase").textContent).toMatch(/^Tempestade moderada com raios chega em ~3\d min, vindo de L\.$/);
    const det = [...raiz.querySelectorAll(".cond-det li")].map((l) => l.textContent);
    expect(det.some((l) => /^Chega em ~3\d min \(\d\d:\d\d\), vindo de L a 30 km\/h$/.test(l))).toBe(true);
    expect(det).toContain("Tempestade moderada, observada há 5 min (raios do satélite GOES-19)");
  });

  it("sem posição e com vigia mais novo que a casa", () => {
    const e = estado({ pos: null, vigia: { gerado: "2026-11-13T19:25:00Z", diagnostico: diag({ frase: "Do vigia." }) } });
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa-frase").textContent).toBe("Do vigia.");
    expect(raiz.textContent).toContain("esperando localização");
    expect(raiz.textContent).toContain("· vigia");
    expect(situacao(e).origem).toBe("vigia");
  });

  it("a travessia saiu (fase 3): estado antigo de ponto seguro não desenha nada", () => {
    const raiz = document.createElement("div");
    renderAgora(estado({ seguro: { tipo: "hospital", lat: -3.751, lon: -38.541, nome: "Hospital Geral" } }), raiz);
    expect(raiz.querySelector(".travessia")).toBeNull();
    expect(raiz.querySelector('[data-acao="conferir-travessia"]')).toBeNull();
  });
});

describe("Modo Rua · incêndio e rural (fase 5)", () => {
  const MEIO_DIA = Date.parse("2026-11-13T15:00:00Z");
  const comFogo = () => {
    const e = estado({ agora: MEIO_DIA });
    e.r.rua.diagnostico = diag({ situacao: "incendio", frase: "Incêndio a 9 km (12 foco(s), 24 h): há fogo perto da casa.",
      condicoes: [{ tipo: "incendio", nivel: 1, km: 9.2, lat: -3.64, lon: -38.5359 }],
      itens: [{ tipo: "incendio", nivel: 1, texto: "Incêndio a 9 km (12 foco(s), 24 h)", fonte: "SIPAM (BDQueimadas)" }] });
    return e;
  };

  it("cartão do incêndio com distância, direção a partir da casa e fonte; guia e filtro da crise", () => {
    const raiz = document.createElement("div");
    renderAgora(comFogo(), raiz);
    expect(raiz.querySelector(".faixa-frase").textContent).toBe("Incêndio a 9 km (12 foco(s), 24 h): há fogo perto da casa.");
    const card = raiz.querySelector(".cond");
    expect(card.querySelector(".cond-tit").textContent).toBe("Incêndio perto");
    expect([...card.querySelectorAll(".cond-det li")].map((l) => l.textContent))
      .toEqual(["Incêndio a 9 km (12 foco(s), 24 h) · a 9,2 km, N da casa", "Fonte: SIPAM (BDQueimadas)"]);
    expect(card.querySelector('[data-acao="abrir-guia"]').dataset.valor).toBe("incendio");
    renderPerto(comFogo(), raiz);
    expect(raiz.querySelector(".chip.ativo").textContent).toBe("Para o incêndio");
    expect(raiz.querySelector(".crise-nota").textContent).toBe("Incêndio perto: hospital e clínica/upa.");
  });

  it("SOS no rural: acesso pavimentado com seta e no SMS de ajuda; na cidade não aparece", () => {
    const acesso = { nome: "CE-060", via: "primary", lat: -3.76, lon: -38.52, km: 2, em: MEIO_DIA - 600000 };
    const raiz = document.createElement("div");
    renderSos(estado({ ctx: "rural", acesso, agora: MEIO_DIA }), raiz);
    expect(raiz.querySelector(".acesso-val").textContent).toMatch(/^CE-060 a 2,\d km · (SE|S|L)$/);
    const ajuda = [...raiz.querySelectorAll("a")].find((a) => a.textContent === "Preciso de ajuda");
    expect(decodeURIComponent(ajuda.getAttribute("href"))).toMatch(/ Acesso pela CE-060 a ~2 km daqui\.$/);
    renderSos(estado({ ctx: "urbano", acesso, agora: MEIO_DIA }), raiz);
    expect(raiz.querySelector(".acesso")).toBeNull();
    renderSos(estado({ ctx: "rural", acesso: { nenhum: true, raioKm: 10, em: MEIO_DIA }, agora: MEIO_DIA }), raiz);
    expect(raiz.textContent).toContain("Nenhuma estrada pavimentada mapeada a até 10 km.");
  });
});

describe("Modo Rua · desordem e protesto (notícias confirmadas)", () => {
  const MEIO_DIA = Date.parse("2026-11-13T15:00:00Z");
  it("desordem: cartão com aviso de que é notícia da cidade, manchetes, lugar movimentado; plano de ir para casa", () => {
    const e = estado({ agora: MEIO_DIA });
    e.r.rua.diagnostico = diag({ situacao: "desordem", frase: "Notícias de ataques e desordem na sua cidade em vários veículos: transporte e comércio podem parar.",
      condicoes: [{ tipo: "desordem", nivel: 1, veiculos: 3, ruas: [] }],
      itens: [{ tipo: "desordem", nivel: 1, texto: "Notícias de ataques ou desordem na sua cidade (3 veículo(s) em 6 h)", fonte: "imprensa",
        manchetes: ["Ônibus incendiados em Fortaleza", "Comércio fechado após ordem de facção"] }] });
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("ATENÇÃO");
    expect(raiz.querySelector(".cond-tit").textContent).toBe("Desordem na cidade");
    const det = [...raiz.querySelectorAll(".cond-det li")].map((l) => l.textContent);
    expect(det[0]).toBe("Notícias da cidade, sem localização exata · 3 veículos em 6 h");
    expect(det[1]).toBe("“Ônibus incendiados em Fortaleza”");
    expect(det.at(-1)).toMatch(/^Lugar movimentado mais perto: Hospital .* \(Hospital, 24 h\) a 157 m$/);
    expect(raiz.querySelector(".plano-frase").textContent).toMatch(/^Vá para casa agora/);
    expect(raiz.querySelector('.cond [data-acao="abrir-guia"]').dataset.valor).toBe("desordem");
  });

  it("protesto: ruas fechadas perto da casa (TomTom) no cartão; filtro da aba Perto", () => {
    const e = estado({ agora: MEIO_DIA });
    e.r.rua.diagnostico = diag({ situacao: "protesto", condicoes: [{ tipo: "protesto", nivel: 1, veiculos: 4, ruas: ["Av. Duque de Caxias → Rua Senador Pompeu"] }],
      itens: [{ tipo: "protesto", nivel: 1, texto: "Notícias de protesto com violência na sua cidade (4 veículo(s) em 6 h)", fonte: "imprensa", manchetes: ["Quebra-quebra no Centro"] }] });
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    const det = [...raiz.querySelectorAll(".cond-det li")].map((l) => l.textContent);
    expect(det).toContain("Ruas fechadas agora perto da casa (TomTom): Av. Duque de Caxias → Rua Senador Pompeu");
    renderPerto(e, raiz);
    expect(raiz.querySelector(".chip.ativo").textContent).toBe("Para o protesto");
  });
});

describe("Modo Rua · Perto", () => {
  it("abre navegação visual para o objetivo selecionado", () => {
    const raiz = document.createElement("div");
    renderPerto(estado({ navegacao: PONTOS[0], direcao: 90 }), raiz);
    expect(raiz.querySelector(".navegacao-titulo").textContent).toBe("Hospital");
    expect(raiz.querySelector(".navegacao-nome").textContent).toContain("Hospital <b>Geral</b>");
    expect(raiz.querySelector(".navegacao-distancia").textContent).toMatch(/^\d+ m$/);
    expect(raiz.querySelector(".navegacao-instrucao").textContent).toContain("seta");
    expect(raiz.querySelector('[data-acao="navegacao-voltar"]')).toBeTruthy();
  });

  it("oferece navegação externa confiável antes de desenhar uma rota local", () => {
    const raiz = document.createElement("div");
    renderPerto(estado({ navegacao: { destino: PONTOS[0], modo: null } }), raiz);
    const link = raiz.querySelector('a[href*="google.com/maps/dir"]');
    expect(link).toBeTruthy();
    expect(link.textContent).toContain("Google Maps");
    expect(link.target).toBe("_blank");
    expect(raiz.querySelector(".navegacao-mapa")).toBeNull();
    expect(raiz.querySelector(".navegacao-painel .navegacao-seta")).toBeTruthy();   // a bussola vem junto, sempre
    expect(raiz.querySelector('.navegacao-painel [data-acao="bussola"]').textContent).toBe("Ligar bússola");
  });

  it("interferência de GPS na região: o quadro de GPS avisa mesmo com boa precisão", () => {
    const raiz = document.createElement("div");
    const d = diag({ situacao: "gps", condicoes: [{ tipo: "gps", nivel: 1, t: null }] });
    const e = estado({ navegacao: PONTOS[0] });
    e.r.rua.diagnostico = d;
    renderPerto(e, raiz);
    expect(raiz.querySelector(".navegacao-info").textContent).toContain("interferência de GPS na região: confira por placas e ruas");
    const normal = document.createElement("div");
    renderPerto(estado({ navegacao: PONTOS[0] }), normal);
    expect(normal.querySelector(".navegacao-info").textContent).toContain("precisão da posição agora");
  });

  it("sem internet: bússola e distância, sem botão do Google Maps, com aviso", () => {
    const raiz = document.createElement("div");
    renderPerto(estado({ navegacao: { destino: PONTOS[0], modo: null }, online: false, direcao: 200, bussolaFonte: "iPhone", declinacao: -20.2 }), raiz);
    expect(raiz.querySelector('a[href*="google.com/maps"]')).toBeNull();
    expect(raiz.querySelector(".navegacao-seta").style.transform).toMatch(/^rotate\(-?\d+deg\)$/);
    expect(raiz.querySelector(".navegacao-distancia").textContent).toMatch(/^\d+ m$/);
    expect(raiz.querySelector(".aviso-txt").textContent).toMatch(/^Sem internet: siga a seta da bússola/);
    expect(raiz.textContent).toContain("declinação magnética de -20° corrigida");
    expect(raiz.querySelector('a[href^="tel:"]').getAttribute("href")).toBe("tel:+55853101");   // ligar nao precisa de internet
  });

  it("perto do ponto diz que chegou", () => {
    const raiz = document.createElement("div");
    renderPerto(estado({ navegacao: { destino: PONTOS[0], modo: null }, pos: { lat: -3.7511, lon: -38.5411 } }), raiz);
    expect(raiz.querySelector(".navegacao-distancia").textContent).toBe("Você chegou");
  });

  it("caminho pelas ruas: calculando, erro com a bússola de reserva e escolha de modo", () => {
    const raiz = document.createElement("div");
    renderPerto(estado({ navegacao: { destino: PONTOS[0], planejando: true, aviso: "Tempo na hora em que você passa em cada trecho…" } }), raiz);
    expect(raiz.querySelector(".planejando").textContent).toBe("Tempo na hora em que você passa em cada trecho…");
    expect(raiz.querySelector('[data-acao="modo-navegacao"]')).toBeNull();          // nao oferece outro calculo no meio
    expect(raiz.querySelector(".navegacao-seta")).toBeTruthy();                     // a bussola ja esta valendo
    renderPerto(estado({ navegacao: { destino: PONTOS[0], erro: "Não foi possível calcular o caminho pelas ruas agora: siga a seta da bússola." } }), raiz);
    expect([...raiz.querySelectorAll(".alerta")].at(-1).textContent).toMatch(/siga a seta da bússola/);
    expect([...raiz.querySelectorAll('[data-acao="modo-navegacao"]')].map((b) => [b.textContent, b.dataset.valor]))
      .toEqual([["Caminho a pé", "a_pe"], ["Caminho de carro", "veiculo"]]);
    expect(raiz.querySelector(".navegacao-mapa")).toBeNull();                       // o mapa de rota agora e o da aba Viagem
    renderPerto(estado({ navegacao: { destino: PONTOS[0] }, online: false }), raiz);
    expect(raiz.querySelector('[data-acao="modo-navegacao"]')).toBeNull();          // sem internet: so a bussola
  });

  it("destino casa (botão Ir do plano): título e ícone de casa", () => {
    const raiz = document.createElement("div");
    renderPerto(estado({ navegacao: { destino: { tipo: "casa", nome: "Casa", lat: -3.7171, lon: -38.5359 } } }), raiz);
    expect(raiz.querySelector(".navegacao-titulo").textContent).toBe("Casa");
  });

  it("crise: primeiro filtro 'Para o apagão' já escolhido, abertos 24 h primeiro e a nota da escolha", () => {
    const pts = [...PONTOS, { tipo: "posto", lat: -3.7525, lon: -38.54, nome: "Posto 24", h24: true, tel: null },
      { tipo: "posto", lat: -3.7505, lon: -38.54, nome: "Posto dia", h24: false, tel: null }];
    const e = estado({ agora: Date.parse("2026-11-13T15:00:00Z") });
    e.r.rua.pontos.lista = pts;
    e.r.rua.diagnostico = diag({ situacao: "apagao_regional", condicoes: [{ tipo: "apagao_regional", nivel: 3 }] });
    const raiz = document.createElement("div");
    renderPerto(e, raiz);
    const chips = [...raiz.querySelectorAll(".chip")];
    expect(chips[0].textContent).toBe("Para o apagão");
    expect(chips[0].className).toContain("ativo");
    expect(raiz.querySelector(".crise-nota").textContent).toBe("Apagão regional: lugares que costumam ter gerador: hospital, posto e bombeiros (abertos 24 h primeiro).");
    // hospital (24 h) e posto 24 h antes do posto que fecha, mesmo ele estando mais perto; farmácia e polícia ficam fora
    expect([...raiz.querySelectorAll(".linha-nome")].map((n) => n.textContent)).toEqual([
      expect.stringMatching(/^Hospital/), "Posto 24", "Posto dia"]);
    // a pessoa escolhe "Todos": volta à lista de sempre
    renderPerto({ ...e, filtro: "todos" }, raiz);
    expect(raiz.querySelector(".chip.ativo").textContent).toBe("Todos");
    expect(raiz.querySelector(".crise-nota")).toBeNull();
    expect(raiz.querySelectorAll(".linha")).toHaveLength(5);
  });

  it("chuva: filtro da crise com qualquer tipo, pela distância; sem crise, igual a antes", () => {
    const e = estado({ agora: Date.parse("2026-11-13T15:00:00Z") });
    e.r.rua.diagnostico = diag({ situacao: "chuva", condicoes: [{ tipo: "chuva", nivel: 1 }] });
    const raiz = document.createElement("div");
    renderPerto(e, raiz);
    expect(raiz.querySelector(".chip.ativo").textContent).toBe("Para a chuva");
    expect(raiz.querySelector(".crise-nota").textContent).toBe("Chuva forte: o lugar firme mais perto, de qualquer tipo.");
    expect(raiz.querySelectorAll(".linha")).toHaveLength(3);
    renderPerto(estado({ agora: Date.parse("2026-11-13T15:00:00Z") }), raiz);   // dia tranquilo
    expect(raiz.querySelector(".chip-crise")).toBeNull();
    expect(raiz.querySelector(".chip.ativo").textContent).toBe("Todos");
    renderPerto({ ...estado({ agora: Date.parse("2026-11-13T15:00:00Z") }), filtro: "crise" }, raiz);   // crise acabou com o filtro marcado
    expect(raiz.querySelector(".chip.ativo").textContent).toBe("Todos");
  });

  it("contexto rural: selo, raio ampliado e tempo de carro no bloco Casa", () => {
    const raizP = document.createElement("div");
    renderPerto(estado({ ctx: "rural" }), raizP);
    expect(raizP.querySelector(".ctx-selo").textContent).toMatch(/Área rural · apoios a até 25 km/);
    const raizA = document.createElement("div");
    renderAgora(estado({ ctx: "rural", pos: { lat: -3.9, lon: -38.54 } }), raizA);   // ~20 km da casa
    const casa = [...raizA.querySelectorAll(".tile")].find((t) => t.textContent.startsWith("Casa"));
    expect(casa.textContent).toMatch(/de carro/);
    expect(casa.textContent).not.toMatch(/a pé/);
  });

  it("contexto urbano (ou nulo): sem selo e bloco Casa a pe", () => {
    const raizP = document.createElement("div");
    renderPerto(estado({ ctx: "urbano" }), raizP);
    expect(raizP.querySelector(".ctx-selo")).toBeNull();
    const raizA = document.createElement("div");
    renderAgora(estado({ ctx: null }), raizA);
    expect([...raizA.querySelectorAll(".tile")].find((t) => t.textContent.startsWith("Casa")).textContent).toMatch(/a pé/);
  });

  it("filtros, uma linha por ponto e detalhe com Google Maps e telefone", () => {
    const raiz = document.createElement("div");
    const id = "hospital:-3.7510,-38.5410";
    renderPerto(estado({ aberto: id, agora: Date.parse("2026-11-13T15:00:00Z") }), raiz);   // meio-dia: sem crise
    expect([...raiz.querySelectorAll(".chip")].map((c) => c.textContent)).toEqual(["Todos", "Saúde", "Polícia", "Farmácia", "Posto", "Transporte", "Bombeiros"]);
    const linhas = [...raiz.querySelectorAll(".linha")];
    expect(linhas).toHaveLength(3);
    expect(linhas[0].querySelector(".linha-nome").textContent).toBe("Hospital <b>Geral</b> de Teste co…");   // corta nomes longos
    expect(linhas[0].querySelector(".linha-sub").textContent).toBe("Hospital · 24 h");
    expect(raiz.querySelector(".linha-det a").getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=-3.751,-38.541&travelmode=walking");
    expect([...raiz.querySelectorAll(".linha-det a")][1].getAttribute("href")).toBe("tel:+55853101");
    expect(raiz.querySelector('[data-acao="seguro"]')).toBeNull();                       // ponto seguro saiu com a travessia
    expect(raiz.querySelector("b")).toBeNull();
    renderPerto(estado({ filtro: "policia" }), raiz);
    expect([...raiz.querySelectorAll(".linha-nome")].map((x) => x.textContent)).toEqual(["2º DP"]);
    expect(raiz.querySelector('.chip[aria-pressed="true"]').textContent).toBe("Polícia");
    renderPerto(estado({ filtro: "posto" }), raiz);
    expect(raiz.querySelector(".vazio").textContent).toBe("Nenhum ponto deste tipo guardado para esta área.");
    renderPerto(estado({ pos: null }), raiz);
    expect(raiz.querySelector(".vazio").textContent).toMatch(/^Esperando a localização/);
  });
});

describe("Modo Rua · SOS", () => {
  it("190/192/193 grandes, demais em 'mais', SMS e coordenada para ditar", () => {
    const raiz = document.createElement("div");
    renderSos(estado({ contatos: ["85999990000"] }), raiz);
    expect([...raiz.querySelectorAll(".ligar-bt")].map((a) => a.getAttribute("href"))).toEqual(["tel:192", "tel:193", "tel:190"]);
    expect(raiz.querySelector(".mais-lista a").textContent).toBe("Defesa Civil · 199");
    const sms = [...raiz.querySelectorAll(".acoes a")];
    expect(sms[0].getAttribute("href")).toMatch(/^sms:85999990000\?&body=Estou%20bem/);
    expect(sms[1].className).toContain("perigo");
    expect(raiz.querySelector(".coord-num").textContent).toBe("-3.75000, -38.54000");
    expect(raiz.textContent).toContain("precisão de ±30 m");
    renderSos(estado({ pos: null, r: { rua: {} } }), raiz);
    expect(raiz.querySelector(".ligar-bt").getAttribute("href")).toBe("tel:112");   // sem lista: 112
    expect(raiz.textContent).toContain("Sem contatos salvos");
  });

  it("fora do país da casa: os números de onde a pessoa está, com aviso; país sem tabela: 112", () => {
    const raiz = document.createElement("div");
    const paises = { BR: [{ nome: "SAMU", numero: "192" }], US: [{ nome: "Emergency", numero: "911" }] };
    const miami = { lat: 25.76, lon: -80.19 };
    const e = estado({ pos: miami, paisAqui: { codigo: "US", nome: "Estados Unidos", lat: 25.76, lon: -80.19 } });
    Object.assign(e.r, { pais: "BR", emergencia_paises: paises });
    renderSos(e, raiz);
    expect([...raiz.querySelectorAll(".ligar-bt")].map((a) => a.getAttribute("href"))).toEqual(["tel:911"]);
    expect(raiz.textContent).toContain("Você está em Estados Unidos: estes são os números daqui, não os do país da casa.");
    // os 3 primeiros da tabela sao os grandes, mesmo fora de 190/192/193/112/911 (policia da Africa do Sul: 10111)
    const za = estado({ pos: { lat: -33.92, lon: 18.42 }, paisAqui: { codigo: "ZA", nome: "África do Sul", lat: -33.92, lon: 18.42 } });
    Object.assign(za.r, { pais: "BR", emergencia_paises: { ZA: [{ nome: "Polícia (SAPS)", numero: "10111" },
      { nome: "Ambulância", numero: "10177" }, { nome: "Emergência (celular)", numero: "112" }] } });
    renderSos(za, raiz);
    expect([...raiz.querySelectorAll(".ligar-bt")].map((a) => a.getAttribute("href"))).toEqual(["tel:10111", "tel:10177", "tel:112"]);
    // pais sem tabela: 112 com a explicacao
    const ar = estado({ pos: { lat: -34.6, lon: -58.38 }, paisAqui: { codigo: "AR", nome: "Argentina", lat: -34.6, lon: -58.38 } });
    Object.assign(ar.r, { pais: "BR", emergencia_paises: paises });
    renderSos(ar, raiz);
    expect(raiz.querySelector(".ligar-bt").getAttribute("href")).toBe("tel:112");
    expect(raiz.textContent).toContain("112 é o número de emergência dos celulares");
    // pais consultado longe de onde a pessoa esta agora (sem rede para consultar de novo): volta aos da casa
    const velho = estado({ paisAqui: { codigo: "US", nome: "Estados Unidos", lat: 25.76, lon: -80.19 } });
    Object.assign(velho.r, { pais: "BR", emergencia_paises: paises });
    renderSos(velho, raiz);
    expect(raiz.querySelector(".ligar-bt").getAttribute("href")).toBe("tel:192");
    expect(raiz.textContent).not.toContain("Você está em");
  });
});

describe("Modo Rua · Guias e Ajustes", () => {
  it("guias com destaque da situação e passo a passo", () => {
    const e = estado();
    e.r.rua.diagnostico = diag({ situacao: "apagao_regional", guias: ["apagao"], condicoes: [{ tipo: "apagao_regional", nivel: 3 }] });
    const raiz = document.createElement("div");
    renderGuias(e, raiz);
    const bts = [...raiz.querySelectorAll(".guia-bt")];
    expect(bts[0].textContent).toBe("Apagãoagora");
    expect(bts[1].textContent).toBe("Anoitecer longe de casaagora");               // escurece em menos de 1 h
    expect(bts).toHaveLength(11);
    expect(bts.at(-1).textContent).toBe("Longe da cidade");                        // na cidade, por último
    expect(raiz.querySelector(".ctx-selo")).toBeNull();
    renderGuias({ ...e, guia: "chuva" }, raiz);
    expect(raiz.querySelector(".titulo").textContent).toBe("Chuva forte e alagamento");
    expect(raiz.querySelectorAll(".passos li").length).toBeGreaterThan(3);
    expect(raiz.querySelector(".voltar").dataset.acao).toBe("guia-voltar");
    renderGuias({ ...e, guia: "anoitecer" }, raiz);
    expect(raiz.querySelector(".passos li").textContent).toMatch(/tempo a pé/);
  });

  it("guias: destaque pelo cenário (calor, que o diagnóstico antigo não destacava)", () => {
    const e = estado({ agora: Date.parse("2026-11-13T15:00:00Z") });
    e.r.rua.diagnostico = diag({ condicoes: [{ tipo: "calor", nivel: 1 }] });
    const raiz = document.createElement("div");
    renderGuias(e, raiz);
    expect(raiz.querySelector(".guia-bt").textContent).toBe("Caloragora");
    expect(raiz.querySelectorAll(".guia-bt.destaque")).toHaveLength(1);
  });

  it("guias no rural: 'Longe da cidade' primeiro e passos adaptados", () => {
    const e = estado({ ctx: "rural" });
    const raiz = document.createElement("div");
    renderGuias(e, raiz);
    expect(raiz.querySelector(".ctx-selo").textContent).toBe("Área rural · passos adaptados");
    const nomes = [...raiz.querySelectorAll(".guia-bt")].map((b) => b.textContent);
    // de carro, 3,7 km sao ~5 min: chega antes de escurecer, entao o anoitecer nao e condicao; o rural e
    expect(nomes[0]).toBe("Longe da cidadeagora");
    expect(nomes[1]).toBe("Apagão");                                              // sem destaque: a ordem de sempre
    expect(raiz.querySelectorAll(".guia-bt.destaque")).toHaveLength(1);
    expect(nomes).toHaveLength(11);
    renderGuias({ ...e, guia: "anoitecer" }, raiz);
    expect(raiz.querySelector(".ctx-selo")).toBeTruthy();
    expect(raiz.querySelector(".passos li").textContent).toMatch(/tempo de carro/);
    renderGuias({ ...e, guia: "chuva" }, raiz);                                    // sem variante rural: sem selo
    expect(raiz.querySelector(".ctx-selo")).toBeNull();
  });

  it("ajustes: casa, contatos, bússola, tema e senha fora da tela de crise", () => {
    const raiz = document.createElement("div");
    renderAjustes(estado({ casaPropria: { lat: 1, lon: 2 }, contatos: ["85 9999"], tema: "escuro" }), raiz);
    expect([...raiz.querySelectorAll(".grupo .sub")].map((h) => h.textContent)).toEqual(["Residência", "Contatos da família (SMS)", "Bússola", "Mapa offline", "Tema", "Senha", "Mais"]);
    expect(raiz.querySelector('[data-acao="casa-padrao"]')).toBeTruthy();
    expect(raiz.querySelector(".form-contatos input").value).toBe("85 9999");
    expect(raiz.querySelector('.chip[aria-pressed="true"]').textContent).toBe("Escuro");
    expect(raiz.querySelector('[data-acao="esquecer"]')).toBeTruthy();
    expect(raiz.querySelector('a[data-acao="voltar"]').textContent).toBe("Voltar ao painel");
  });
});

describe("Modo Rua · navegação e tema", () => {
  it("aba pelo endereço e tema no <html>", () => {
    expect(abaDoHash("#perto")).toBe("perto");
    expect(abaDoHash("#xyz")).toBe("agora");
    expect(abaDoHash("")).toBe("agora");
    aplicarTema("escuro");
    expect(document.documentElement.dataset.tema).toBe("escuro");
    aplicarTema("auto");
    expect(document.documentElement.dataset.tema).toBeUndefined();
  });
});

describe("Modo Rua · voltar e histórico", () => {
  it("‹ Painel no servidor de casa, ‹ Retrato no Firebase", async () => {
    const { destinoVoltar } = await import("../../crise/public/rua/app.js");
    expect(destinoVoltar("/crise/rua/")).toEqual({ href: "/", texto: "‹ Painel" });
    expect(destinoVoltar("/rua/")).toEqual({ href: "../index.html", texto: "‹ Retrato" });
    expect(destinoVoltar("")).toEqual({ href: "../index.html", texto: "‹ Retrato" });
  });

  it("trocar de aba substitui o endereço em vez de empilhar", async () => {
    const { trocarAba } = await import("../../crise/public/rua/app.js");
    const chamadas = [];
    const hist = { state: null, replaceState: (...a) => chamadas.push(["replace", ...a]), pushState: (...a) => chamadas.push(["push", ...a]) };
    const loc = { pathname: "/crise/rua/", search: "" };
    expect(trocarAba("perto", hist, loc)).toBe("perto");
    expect(trocarAba("xyz", hist, loc)).toBe("agora");
    expect(chamadas).toEqual([["replace", null, "", "/crise/rua/#perto"], ["replace", null, "", "/crise/rua/#agora"]]);
  });
});
