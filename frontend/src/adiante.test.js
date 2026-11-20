// Modo Rua · adiante (crise/public/rua/adiante.js) e a aba Agora montada pelo momento (telas.js: montarAgora).
import { describe, expect, it } from "vitest";
import { JANELA_PREPARO_H, aSeguir, adiante, limparFeito, riscosDoDia, rotuloDia } from "../../crise/public/rua/adiante.js";
import { cenario } from "../../crise/public/rua/cenarios.js";
import { luz, minutosAPe, distanciaKm } from "../../crise/public/rua/logica.js";
import { montarAgora, renderAgora, situacao } from "../../crise/public/rua/telas.js";

const H = 3_600_000;
const AGORA = Date.parse("2026-11-13T19:30:00Z");   // 16:30 em Fortaleza (fuso dos testes: America/Sao_Paulo, UTC-3)
const CASA = { lat: -3.7171, lon: -38.5359 };
const POS = { lat: -3.75, lon: -38.54 };            // ~3,7 km ao sul da casa
const PERTO = { lat: -3.7243, lon: -38.5359 };      // ~800 m da casa: chega com luz (sem anoitecer)
const iso = (ms) => new Date(ms).toISOString();
/** Previsao horaria de 12 h a partir das 16:00 locais; `mudar(i)` altera a hora i (0 = 16:00). */
const previsao = (mudar = () => ({})) => Array.from({ length: 13 }, (_, i) => ({
  t: iso(Date.parse("2026-11-13T19:00:00Z") + i * H), chuva: 0, chuva_prob: 10, rajada: 20, codigo: 2, temp: 29, sensacao: 31, ...mudar(i) }));
const dia = (d, extra = {}) => ({ dia: d, condicao: "Parcialmente nublado", codigo: 2, min: 24, max: 31, sensacao_max: 34, chuva: 0, chuva_prob: 10, rajada: 30, uv_max: 11, ...extra });
const DIAS = ["2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"];
const pacote = (extra = {}) => ({
  lugar: "Fortaleza (CE)", emergencia: [{ nome: "SAMU", numero: "192" }],
  rua: { casa: CASA, gerado: "2026-11-13T19:20:00Z", previsao: previsao(), pontos: { lista: [] },
    diagnostico: { situacao: "normal", frase: "Nenhuma falha regional detectada nas fontes conferidas.", itens: [], guias: [], fontes_fora: [], condicoes: [] } },
  tempo: { dias: DIAS.map((d) => dia(d)) }, avisos: { fonte: "INMET", ativos: [], proximos: [] }, mar: null,
  infraestrutura: {}, saude: {}, ...extra });
const comPrevisao = (mudar, extra = {}) => { const r = pacote(extra); r.rua.previsao = previsao(mudar); return r; };
const L = luz(POS.lat, POS.lon, AGORA);              // dia; o sol se poe ~17:26
const rodar = (r, extra = {}) => {
  const cen = extra.cen || cenario({ diag: r.rua.diagnostico, luz: extra.luz ?? null, agora: AGORA, pos: extra.pos ?? POS, casa: CASA });
  return adiante({ r, agora: AGORA, luz: extra.luz ?? L, pos: extra.pos === undefined ? POS : extra.pos, casa: CASA, cen });
};

describe("adiante · próximas horas com fontes cruzadas", () => {
  it("chuva forte às 18:00 + preamar na mesma janela + escuro + dengue: prepare-se com prazo para sair e tarefas", () => {
    const r = comPrevisao((i) => (i === 2 || i === 3 ? { chuva: i === 2 ? 14 : 22, chuva_prob: 90 } : {}), {
      mar: { nivel: 0, motivos: [], mares: [{ t: "2026-11-13T22:10:00Z", tipo: "alta", altura: 2.9 }, { t: "2026-11-14T04:20:00Z", tipo: "baixa", altura: 0.3 }] },
      saude: { dengue: { nivel: "transmissão sustentada", nivel_n: 3, casos_est: 420, semana: "45/2026" } } });
    const ad = rodar(r);
    expect(ad.modo).toBe("preparar");
    const c = ad.sinais.find((s) => s.id === "chuva");
    expect(c.titulo).toBe("Chuva forte às 18:00");
    // casa a ~1 h a pé + 15 min de folga -> sair ate ~16:4x, ainda no futuro
    const min = minutosAPe(distanciaKm(POS, CASA));
    expect(c.prazo).toBe(Date.parse("2026-11-13T21:00:00Z") - (min + 15) * 60000);
    expect(c.acao).toMatch(/^Para chegar em casa antes da chuva \(1 h 0\d a pé\), saia até 16:\d\d\.$/);
    expect(c.destinoCasa).toBe(true);
    expect(c.porque[0]).toBe("Previsão: até 22 mm/h a partir das 18:00 (Open-Meteo, ponto da casa).");
    expect(c.porque).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Preamar às 19:10 \(2,9 m\) na mesma janela/),
      "Vai chover no escuro: buracos e ruas alagadas ficam difíceis de ver.",
      expect.stringMatching(/^Dengue em transmissão sustentada no município/)]));
    expect(c.correlacoes).toBe(3);
    expect(ad.janela.id).toBe("chuva");
    expect(ad.tarefas.map((t) => t.id)).toContain("agua-parada-2026-11-13");
    // linha do tempo: chuva, por do sol e preamar, em ordem
    expect(ad.linha.map((x) => x.texto)).toEqual(["Pôr do sol", "Chuva forte às 18:00", "Preamar 2,9 m", "Nascer do sol"]);
  });

  it("chuva já em cima e casa longe: não dá para chegar antes, abrigue-se", () => {
    const r = comPrevisao((i) => (i === 1 ? { chuva: 12 } : {}));    // 17:00, daqui a 30 min
    const c = rodar(r).sinais.find((s) => s.id === "chuva");
    expect(c.acao).toBe("Não dá para chegar em casa antes: quando começar, abrigue-se num prédio firme e espere passar.");
    expect(c.destinoCasa).toBe(false);
  });

  it("em casa: recolher o que está fora, sem prazo de saída", () => {
    const r = comPrevisao((i) => (i === 3 ? { chuva: 15 } : {}));
    const c = rodar(r, { pos: CASA }).sinais.find((s) => s.id === "chuva");
    expect(c.acao).toBe("Você está em casa: recolha o que está do lado de fora e evite sair a partir das 19:00.");
    expect(c.tarefas[0].id).toBe("recolher-2026-11-13");
  });

  it("calor durante apagão ativo vira correlação; vento junto com chuva também", () => {
    const r = comPrevisao((i) => (i === 0 ? { sensacao: 43 } : i === 2 ? { chuva: 12, rajada: 70 } : {}));
    r.rua.diagnostico.condicoes = [{ tipo: "apagao_regional", nivel: 3 }];
    const cen = cenario({ diag: r.rua.diagnostico, agora: AGORA, pos: POS, casa: CASA });
    const ad = rodar(r, { cen });
    expect(ad.modo).toBe("crise");
    const calor = ad.sinais.find((s) => s.id === "calor");
    expect(calor.porque.some((t) => t.startsWith("Sem energia: sem ventilador"))).toBe(true);
    expect(calor.porque.some((t) => t.startsWith("Volta a pé de 1 h"))).toBe(true);
    const vento = ad.sinais.find((s) => s.id === "vento");
    expect(vento.nivel).toBe(1);
    expect(vento.porque[1]).toMatch(/^Junto com chuva forte/);
    // "a seguir" numa crise mostra o que nao repete os cartoes
    expect(aSeguir(ad, cen, AGORA).map((s) => s.id)).toEqual(expect.arrayContaining(["chuva", "vento", "calor"]));
  });

  it("crise de chuva já na tela: o sinal de chuva só volta em 'a seguir' se trouxer correlação", () => {
    const r = comPrevisao((i) => (i === 1 ? { chuva: 12 } : {}));
    r.rua.diagnostico.condicoes = [{ tipo: "chuva", nivel: 1 }];
    const cen = cenario({ diag: r.rua.diagnostico, agora: AGORA, pos: POS, casa: CASA });
    const semEscuro = { dia: true, porMs: AGORA + 10 * H, nascerMs: AGORA - 10 * H };
    expect(aSeguir(rodar(r, { cen, luz: semEscuro }), cen, AGORA).map((s) => s.id)).not.toContain("chuva");
    expect(aSeguir(rodar(r, { cen, luz: L }), cen, AGORA).map((s) => s.id)).toContain("chuva");   // vai escurecer: correlação
  });

  it("aviso oficial que começa depois: contagem e preparo; mar agitado entra como sinal", () => {
    const r = pacote({ avisos: { fonte: "INMET", ativos: [], proximos: [{ evento: "Chuvas Intensas", severidade: "Perigo", grau: 2,
      inicio: "2026-11-14T12:00:00Z", fim: "2026-11-15T12:00:00Z", riscos: ["Alagamentos."], instrucoes: ["Evite enfrentar o mau tempo."] }] },
      mar: { nivel: 1, motivos: ["ondas de até 2.8 m nas próximas 24 h"], mares: [] } });
    const ad = rodar(r);
    const a = ad.sinais.find((s) => s.tipo === "aviso");
    expect(a).toMatchObject({ nivel: 2, horizonte: "dias", acao: "Evite enfrentar o mau tempo.", oficial: true });
    expect(a.titulo).toBe("Aviso de chuvas intensas começa amanhã às 09:00");
    expect(a.porque).toEqual(["INMET: Perigo para a sua casa, amanhã às 09:00 até dom 15 às 09:00.", "Alagamentos."]);
    expect(ad.sinais.find((s) => s.id === "mar").porque).toEqual(["Ondas de até 2.8 m nas próximas 24 h."]);
    expect(ad.modo).toBe("preparar");
  });
});

describe("adiante · próximos dias e tendências", () => {
  it("riscos de um dia pelos limiares do card Tempo", () => {
    expect(riscosDoDia(dia("x", { chuva: 120, sensacao_max: 42, rajada: 95, codigo: 99 })).map((i) => [i.tipo, i.nivel])).toEqual(
      [["chuva", 2], ["calor", 1], ["vento", 2], ["granizo", 1]]);
    expect(riscosDoDia(dia("x"))).toEqual([]);
  });

  it("calor amanhã com energia armazenada baixa, e chuva de vários dias seguidos", () => {
    const r = pacote({ infraestrutura: { energia: { armazenada_pct: 21, queda: false } } });
    r.tempo.dias[1] = dia(DIAS[1], { sensacao_max: 43 });
    r.tempo.dias[3] = dia(DIAS[3], { chuva: 60 });
    r.tempo.dias[4] = dia(DIAS[4], { chuva: 55 });
    const ad = rodar(r);
    const amanha = ad.sinais.find((s) => s.id === "dia-2026-11-14");
    expect(amanha.titulo).toBe("Amanhã: sensação de 43 °C");
    expect(amanha.porque[1]).toMatch(/^Energia armazenada do subsistema em 21% \(abaixo de 25%\)/);
    expect(ad.sinais.find((s) => s.id === "chuva-seguida").titulo).toBe("115 mm em 2 dias seguidos (seg 16 a ter 17)");
    expect(ad.tarefas.map((t) => t.id)).toEqual(expect.arrayContaining(["chuva-dia-2026-11-16", "calhas-2026-11-16", "lanterna"]));
    // amanha (calor) cai nas 48 h: prepare-se; a chuva de segunda fica fora da janela
    expect(ad.modo).toBe("preparar");
    expect(ad.janela.id).toBe("dia-2026-11-14");
    expect(ad.semana.map((d) => [d.rotulo, d.nivel])).toEqual([["hoje", 0], ["amanhã", 1], ["dom 15", 0], ["seg 16", 1], ["ter 17", 1], ["qua 18", 0], ["qui 19", 0]]);
  });

  it("só tendências: dia normal com vantagem (combustível, água, farmácia, dengue)", () => {
    const r = pacote({
      infraestrutura: { combustivel: { lugar: "Fortaleza", semana: "02/11 a 08/11", produtos: [{ nome: "Gasolina", preco: 6.9, variacao_pct: 12.4 }, { nome: "GLP", preco: 120, variacao_pct: 3 }] },
        agua: { agregado_pct: 18, reservatorios: [] } },
      saude: { dengue: { nivel: "epidemia", nivel_n: 4, casos_est: 900, semana: "45/2026" }, farmacia: { produtos: 80, variacao_pct: -25 } } });
    const ad = rodar(r);
    expect(ad.modo).toBe("normal");
    expect(ad.sinais.map((s) => s.id)).toEqual(["combustivel", "agua", "dengue", "farmacia"]);
    expect(ad.sinais[0].titulo).toBe("Gasolina subiu até 12,4% em 4 semanas");
    expect(ad.tarefas.map((t) => t.texto)).toEqual([
      "Abasteça quando passar por um posto e mantenha pelo menos meio tanque",
      "Guarde água potável para 3 dias (cerca de 4 L por pessoa por dia)",
      "Use repelente e elimine água parada em casa",
      "Garanta 30 dias dos remédios de uso contínuo da casa"]);
    expect(ad.tarefas.every((t) => t.ate === null)).toBe(true);
  });

  it("nada no pacote: normal e sem sinais", () => {
    const ad = adiante({ r: null, agora: AGORA });
    expect(ad).toMatchObject({ modo: "normal", sinais: [], tarefas: [], linha: [], semana: [], janela: null });
  });

  it("feito guarda 7 dias", () => {
    expect(limparFeito({ a: AGORA - 2 * H, b: AGORA - 8 * 24 * H, c: "x" }, AGORA)).toEqual({ a: AGORA - 2 * H });
    expect(rotuloDia("2026-11-13", AGORA)).toBe("hoje");
    expect(JANELA_PREPARO_H).toBe(48);
  });
});

const estado = (r, extra = {}) => ({ r, vigia: null, vigiaErro: null, pos: POS, precisao: 30, direcao: null, online: true, agora: AGORA,
  perto: null, casaPropria: null, contatos: [], tema: "auto", filtro: null, aberto: null, guia: null, lembrada: true, feito: {}, ...extra });
const agoraLonge = Date.parse("2026-11-13T15:00:00Z");   // 12:00: longe do escuro, para o anoitecer nao entrar

describe("Modo Rua · Agora montada pelo momento", () => {
  it("prepare-se: faixa própria, prazo, ir para casa, lista de preparo, 48 h e 7 dias", () => {
    const r = comPrevisao((i) => (i === 2 ? { chuva: 18 } : {}), { saude: { dengue: { nivel: "transmissão sustentada", nivel_n: 3, semana: "45/2026" } } });
    r.rua.previsao = previsao((i) => (i === 2 ? { chuva: 18 } : {}));
    const e = estado(r, { pos: PERTO });
    expect(montarAgora(situacao(e))).toEqual(["faixa", "plano", "preparo", "linha", "notas", "tiles", "semana"]);
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.dataset.modo).toBe("preparar");
    expect(raiz.querySelector(".faixa").className).toBe("faixa prep");
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("PREPARE-SE");
    expect(raiz.querySelector(".faixa-frase").textContent).toBe("Chuva forte às 18:00.");
    expect(raiz.querySelector(".plano .sub").textContent).toBe("Antes que aconteça");
    expect(raiz.querySelector(".plano-frase").textContent).toMatch(/^Para chegar em casa antes da chuva \(\d+ min a pé\), saia até 17:\d\d\.$/);
    expect(raiz.querySelector(".plano-prazo").textContent).toMatch(/^Você tem .+, até 17:\d\d\.$/);
    expect(raiz.querySelector('[data-acao="ir-plano"]').textContent).toBe("Ir para casa");
    expect(raiz.querySelector('.plano [data-acao="abrir-guia"]').dataset.valor).toBe("chuva");
    expect([...raiz.querySelectorAll(".preparo .tarefa-o-que")].map((x) => x.textContent)).toEqual([
      "Depois da chuva, esvazie vasos, pneus e baldes com água parada", "Use repelente e elimine água parada em casa"]);   // curto prazo antes da tendência
    expect(raiz.querySelector(".tarefa-bt").getAttribute("aria-pressed")).toBe("false");
    expect(raiz.querySelectorAll(".l48 li").length).toBeGreaterThanOrEqual(2);
    expect(raiz.querySelectorAll(".semana .sem-dia")).toHaveLength(7);
    expect(raiz.querySelector(".porque li").textContent).toMatch(/^Previsão: até 18 mm\/h/);
  });

  it("dia normal com tendências: plano normal e 'Vantagem de hoje' com no máximo 3 tarefas, feitas por último", () => {
    const r = pacote({ infraestrutura: { agua: { agregado_pct: 15 }, energia: { armazenada_pct: 20 },
      combustivel: { semana: "s", produtos: [{ nome: "Diesel S10", variacao_pct: 11 }] } },
      saude: { farmacia: { variacao_pct: -30 } } });
    const e = estado(r, { agora: agoraLonge, feito: { "agua-reserva": agoraLonge - H } });
    const s = situacao(e);
    expect(s.ad.modo).toBe("normal");
    expect(montarAgora(s)).toEqual(["faixa", "plano", "notas", "tiles", "vantagem", "semana"]);
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("NORMAL");
    expect(raiz.querySelector(".vantagem > .sub").textContent).toBe("Vantagem de hoje");
    const itens = [...raiz.querySelectorAll(".vantagem .tarefa")];
    expect(itens).toHaveLength(3);
    expect(itens[2].className).toBe("tarefa feita");                       // agua marcada vai para o fim
    expect(itens[2].querySelector(".tarefa-caixa").textContent).toBe("✓");
    expect(raiz.querySelector(".vantagem .sinal-porque summary").textContent).toBe("O que está mudando devagar (4)");
  });

  it("crise real: faixa de atenção, condições e 'O que vem a seguir' com o selo de fontes cruzadas", () => {
    const r = comPrevisao((i) => (i === 3 ? { chuva: 25, rajada: 75 } : {}), {
      mar: { nivel: 0, motivos: [], mares: [{ t: "2026-11-13T22:30:00Z", tipo: "alta", altura: 2.7 }] } });
    r.rua.diagnostico = { situacao: "apagao_regional", frase: "Provável apagão regional.", guias: ["apagao"], fontes_fora: [],
      itens: [{ tipo: "energia", nivel: 3, texto: "Queda de energia", fonte: "ONS" }], condicoes: [{ tipo: "apagao_regional", nivel: 3 }] };
    const e = estado(r);
    const s = situacao(e);
    expect(montarAgora(s)).toEqual(["faixa", "plano", "condicoes", "notas", "aSeguir", "tiles"]);
    const raiz = document.createElement("div");
    renderAgora(e, raiz);
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("PERIGO");
    const titulos = [...raiz.querySelectorAll(".a-seguir .sinal-tit")].map((x) => x.textContent);
    expect(titulos).toEqual(["Chuva forte às 19:00", "Rajadas de até 75 km/h às 19:00"]);
    expect(raiz.querySelector(".a-seguir .selo-cruzado").textContent).toBe("cruzado");
    expect(raiz.querySelector(".a-seguir .sinal-porque summary").textContent).toBe("Por quê? 3 fontes cruzadas");
  });
});
