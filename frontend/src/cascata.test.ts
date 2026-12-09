import { describe, expect, it } from "vitest";
import type { Periodico } from "./api";
import { avisosChuva, cadeias, FAIXAS, INMET_CHUVA, inicioQueda, modoVisao, noite, raizes, REGRAS } from "./cascata";
import { aviso, avisos } from "./teste/avisos";
import { infraCard, saudeCard } from "./teste/blocos";
import { estadoTeste } from "./teste/dados";
import { tempoCard } from "./teste/tempo";
import type { Aviso, Conectividade, EconomiaCard, Energia, Estado, InfraCard, Noticia, NoticiasCard } from "./tipos";
import type { Cards } from "./visao";

const H = 3_600_000;
const AGORA = Date.parse("2026-11-10T15:00:00Z"); // 12:00 em Fortaleza; por do sol do teste 17:40 (-03)
const p = <T,>(dados: T | null): Periodico<T> => ({ dados, erro: null, ultimaResposta: null });

/** Serie do ONS a cada 30 min: normal (97%) ate `horasQueda` atras, depois `razao`. */
function energiaEmQueda(horasQueda = 2, razao = 0.6): Energia {
  const e = infraCard().energia!;
  const serie = Array.from({ length: 13 }, (_, i) => {
    const t = AGORA - (12 - i) * 0.5 * H;
    return { t: new Date(t).toISOString(), verificada: t >= AGORA - horasQueda * H ? 3900 * razao : 3800, programada: 3900 };
  });
  return { ...e, queda: 2, razao_pct: Math.round(razao * 100), serie };
}
const infra = (extra: Partial<InfraCard> = {}) => p(infraCard(extra));
const ioda = (estado: "queda" | "normal" = "queda") =>
  p({ regional: [{ nome: "Ceará", estado, erro: null, sinais: [] }], nivel: 1 } as unknown as Conectividade);
const radarQueda = { ativo: true, estado_trafego: { razao: 0.4, horas_abaixo: 3, queda: true, desde: new Date(AGORA - H).toISOString(),
  ultima_hora: new Date(AGORA).toISOString(), pior_7d: 0.4 } };
const noticia = (cat: string, fonte: string, horasAtras = 1): Noticia => ({ titulo: `${cat} ${fonte}`, fonte, fontes: [fonte], link: null,
  data: new Date(AGORA - horasAtras * H).toISOString(), idioma: "pt", categorias: [cat] });
const noticias = (itens: Noticia[]) =>
  p({ cidade: { cobertura: true, lugar: "Cidade", itens }, pais: null, mundo: null, linha: [], por_categoria: {}, erros: {} } as unknown as NoticiasCard);
const ids = (c: Cards) => cadeias(c, AGORA).efeitos.map((e) => e.id);
const efeito = (c: Cards, id: string) => cadeias(c, AGORA).efeitos.find((e) => e.id === id);
const estado = (geral: Estado["geral"]): Estado => ({ ...estadoTeste(), geral });

describe("cascata: raízes", () => {
  it("sem dados ou com tudo normal não inventa raiz", () => {
    expect(raizes({}, AGORA)).toEqual([]);
    expect(raizes({ infra: infra(), tempo: p(tempoCard()), conectividade: ioda("normal"), saude: p(saudeCard()) }, AGORA)).toEqual([]);
    expect(cadeias({}, AGORA)).toEqual({ raizes: [], efeitos: [], correlacoes: [] });
  });

  it("energia: liga com a queda do ONS, diz a área e estima o início pela série", () => {
    const [r] = raizes({ infra: infra({ energia: energiaEmQueda(2) }) }, AGORA);
    expect(r).toMatchObject({ tipo: "energia", fonte: "ONS", card: "conectividade", sinais: 1 });
    expect(r.texto).toBe("Carga de energia em 60% da programada (Ceará)");
    expect(r.inicio).toBe(AGORA - 2 * H);
    expect(raizes({ infra: infra({ energia: { ...energiaEmQueda(), cobertura: false } }) }, AGORA)).toEqual([]);
  });

  it("início da queda: só o trecho final abaixo do limiar; sem série ou recuperada, desconhecido", () => {
    expect(inicioQueda(energiaEmQueda(1))).toBe(AGORA - H);
    expect(inicioQueda(energiaEmQueda(20))).toBe(AGORA - 6 * H);       // limitado a 6 h para trás
    expect(inicioQueda(infraCard().energia)).toBeNull();               // 97%: não está em queda
    expect(inicioQueda({ ...energiaEmQueda(), serie: [] })).toBeNull();
    expect(inicioQueda(null)).toBeNull();
  });

  it("internet: IODA e Cloudflare Radar contam como sinais independentes", () => {
    expect(raizes({ conectividade: ioda() }, AGORA)[0]).toMatchObject({ tipo: "internet", sinais: 1, fonte: "IODA" });
    const ambos = raizes({ conectividade: ioda(), infra: infra({ radar: radarQueda }) }, AGORA).find((r) => r.tipo === "internet")!;
    expect(ambos).toMatchObject({ sinais: 2, fonte: "IODA e Cloudflare Radar", inicio: AGORA - H });
    // nivel do card sem queda regional (ex.: clima espacial) nao e queda de internet
    expect(raizes({ conectividade: ioda("normal") }, AGORA)).toEqual([]);
  });

  it("GPS: interferência em Atenção ou Alerta vira raiz; baixa ou amostra pequena, não", () => {
    const gps = (nivel: 0 | 1 | 2 | null, faixa: "baixa" | "média" | "alta" | null) => infra({ gps: { avioes: 13, bons: 10, ruins: 3, ignorados: 0,
      pct: 15.4, nivel, faixa, raio_km: 100, lista: [], fontes: ["adsb.lol"], falhas: [] } });
    const r = raizes({ infra: gps(2, "alta") }, AGORA).find((x) => x.tipo === "gps")!;
    expect(r.texto).toBe("Interferência de GPS alta: 3 de 13 aviões perto com posição imprecisa");
    expect(efeito({ infra: gps(2, "alta") }, "G1")?.faixa).toBe("mobilidade");
    expect(raizes({ infra: gps(0, "baixa") }, AGORA).some((x) => x.tipo === "gps")).toBe(false);
    expect(raizes({ infra: gps(null, null) }, AGORA).some((x) => x.tipo === "gps")).toBe(false);
  });

  it("chuva: forte nas próximas 6 h e alagamento medido", () => {
    const t = tempoCard();
    t.serie = t.serie.map((h) => (Date.parse(h.t) === AGORA + 2 * H ? { ...h, chuva: 25 } : h));
    expect(raizes({ tempo: p(t) }, AGORA)[0]).toMatchObject({ tipo: "chuva", sinais: 1, inicio: AGORA + 2 * H, fonte: "Open-Meteo" });
    const longe = tempoCard();
    longe.serie = longe.serie.map((h) => (Date.parse(h.t) === AGORA + 10 * H ? { ...h, chuva: 25 } : h));
    expect(raizes({ tempo: p(longe) }, AGORA)).toEqual([]);
    const alag = raizes({ tempo: p(t), infra: infra({ vias: { ativo: true, alagamentos: 2 } }) }, AGORA)[0];
    expect(alag).toMatchObject({ sinais: 2, fonte: "Open-Meteo, TomTom" });
  });

  it("desordem: 3 veículos distintos em 6 h; transporte: qualquer notícia em 12 h", () => {
    const tres = [noticia("desordem", "A"), noticia("protesto_violento", "B"), noticia("desordem", "C")];
    expect(raizes({ noticias: noticias(tres) }, AGORA)[0]).toMatchObject({ tipo: "desordem", sinais: 3 });
    expect(raizes({ noticias: noticias(tres.slice(0, 2)) }, AGORA)).toEqual([]);
    expect(raizes({ noticias: noticias([...tres.slice(0, 2), noticia("desordem", "C", 8)]) }, AGORA)).toEqual([]); // velha
    expect(raizes({ noticias: noticias([noticia("transporte", "A", 10)]) }, AGORA)[0]).toMatchObject({ tipo: "transporte" });
    expect(raizes({ noticias: noticias([noticia("transporte", "A", 13)]) }, AGORA)).toEqual([]);
  });
});

describe("cascata: efeitos", () => {
  const queda = (extra: Cards = {}): Cards => ({ infra: infra({ energia: energiaEmQueda(2) }), tempo: p(tempoCard()), saude: p(saudeCard()), ...extra });

  it("queda de energia: efeitos com base empírica, todos prováveis; regra fraca fica de fora sem confirmação", () => {
    const c = cadeias(queda(), AGORA);
    expect(c.efeitos.map((e) => e.id).sort()).toEqual(["E1", "E10", "E11", "E12", "E2", "E3", "E4", "E6", "E7", "E8", "E9"]);
    expect(c.efeitos.every((e) => e.estado === "provavel" && e.base && e.raiz === "energia")).toBe(true);
    expect(c.correlacoes).toEqual([]);
  });

  it("iluminação: ao anoitecer de dia, agora se já é noite", () => {
    expect(efeito(queda(), "E2")!.horizonte).toEqual({ rotulo: "ao anoitecer", t: Date.parse("2026-11-10T17:40:00-03:00"),
      ordem: Date.parse("2026-11-10T17:40:00-03:00") - AGORA });
    const escuro = tempoCard({ agora: { ...tempoCard().agora, dia: false } });
    expect(efeito(queda({ tempo: p(escuro) }), "E2")!.horizonte.rotulo).toBe("agora");
    expect(efeito(queda({ tempo: undefined }), "E2")!.horizonte).toMatchObject({ rotulo: "à noite", t: null });
  });

  it("geladeira e freezer contam a partir do início estimado da queda", () => {
    expect(efeito(queda(), "E8")!.horizonte).toEqual({ rotulo: "4 h após a queda", t: AGORA + 2 * H, ordem: 2 * H });
    expect(efeito(queda(), "E9")!.horizonte.t).toBe(AGORA + 22 * H);
    const semSerie = { infra: infra({ energia: { ...energiaEmQueda(), serie: [] } }) };
    expect(efeito(semSerie, "E8")!.horizonte).toMatchObject({ t: null, ordem: 4 * H });
  });

  it("calor forte: insolação (K5) na faixa Vida e alimentos estragam mais rápido", () => {
    expect(ids(queda())).not.toContain("K5");
    const s = saudeCard();
    const quente = queda({ saude: p({ ...s, calor: { ...s.calor!, risco: 2 } }) });
    expect(efeito(quente, "K5")).toMatchObject({ faixa: "vida", evidencia: "moderada" });
    expect(efeito(quente, "E8")!.texto).toContain("Com calor forte, os alimentos estragam mais rápido.");
    expect(efeito(queda(), "E8")!.texto).not.toContain("calor");
  });

  it("energia + internet: correlação K1, celular confirmado e Pix/cartão aparece", () => {
    const c = cadeias(queda({ conectividade: ioda() }), AGORA);
    expect(c.correlacoes).toEqual([{ id: "K1", raizes: ["energia", "internet"], texto: "Energia e internet caíram juntas na região: apagão regional provável." }]);
    expect(c.efeitos.find((e) => e.id === "E4")!.estado).toBe("confirmado");
    expect(c.efeitos.find((e) => e.id === "E5")).toMatchObject({ estado: "provavel", raiz: "internet" });
    expect(c.efeitos.filter((e) => e.id === "E5")).toHaveLength(1); // um efeito por regra, mesmo com duas raizes
    expect(c.efeitos.map((e) => e.id)).not.toContain("I2");         // fraca: internet com um sinal so
    expect(ids(queda({ conectividade: ioda(), infra: infra({ energia: energiaEmQueda(2), radar: radarQueda }) }))).toContain("I2");
  });

  it("Pix/cartão: só com internet caída ou maquininhas fora (aí confirmado)", () => {
    const eco = (indicador: string) => p({ pagamentos: { brasil: true, status: [{ nome: "Stone", indicador, descricao: "", conta: true, erro: null }],
      internet: null, energia: "queda", relatos: null } } as unknown as EconomiaCard);
    expect(ids(queda({ economia: eco("none") }))).not.toContain("E5");
    expect(efeito(queda({ economia: eco("major") }), "E5")).toMatchObject({ estado: "confirmado", raiz: "energia" });
  });

  it("chuva: C1 confirmado só com alagamento medido; C2 (fraca) e C3 (leptospirose) só com alagamento", () => {
    const t = tempoCard();
    t.serie = t.serie.map((h) => (Date.parse(h.t) === AGORA + 2 * H ? { ...h, chuva: 25 } : h));
    expect(ids({ tempo: p(t) })).toEqual(["C1"]);
    expect(efeito({ tempo: p(t) }, "C1")).toMatchObject({ estado: "provavel", horizonte: { rotulo: "na hora da chuva", t: AGORA + 2 * H } });
    const alag: Cards = { tempo: p(t), infra: infra({ vias: { ativo: true, alagamentos: 1 } }) };
    expect(ids(alag)).toEqual(["C3", "C2", "C1"]);                    // faixa vida, servicos, mobilidade
    expect(efeito(alag, "C1")!.estado).toBe("confirmado");
    expect(efeito(alag, "C3")!.horizonte.rotulo).toBe("nos próximos 30 dias");
  });

  it("desordem: noite agrava; com energia caída E2 assume o texto e D3 sai; correlação K3", () => {
    const des = noticias([noticia("desordem", "A"), noticia("desordem", "B"), noticia("desordem", "C")]);
    expect(ids({ noticias: des, tempo: p(tempoCard()) })).toEqual(["D3", "D1", "D2"]);
    const junto = cadeias(queda({ noticias: des }), AGORA);
    expect(junto.efeitos.map((e) => e.id)).not.toContain("D3");
    expect(junto.efeitos.find((e) => e.id === "E2")!.texto).toContain("notícias de desordem");
    expect(junto.correlacoes.map((k) => k.id)).toEqual(["K3"]);
  });

  it("transporte: T2 só quando faltam menos de 3 h para o pôr do sol", () => {
    const tr = noticias([noticia("transporte", "A")]);
    expect(ids({ noticias: tr, tempo: p(tempoCard()) })).toEqual(["T1"]);
    const fim = tempoCard({ sol: { nascer: "2026-11-10T05:30:00-03:00", por: new Date(AGORA + 2 * H).toISOString() } });
    expect(ids({ noticias: tr, tempo: p(fim) })).toEqual(["T1", "T2"]);
  });

  it("ordem: faixa, depois confirmado, depois evidência forte, depois horizonte mais próximo", () => {
    const c = cadeias(queda({ conectividade: ioda() }), AGORA);
    const faixas = c.efeitos.map((e) => FAIXAS.findIndex((f) => f.chave === e.faixa));
    expect(faixas).toEqual([...faixas].sort((a, b) => a - b));
    const vida = c.efeitos.filter((e) => e.faixa === "vida").map((e) => e.id);
    expect(vida).toEqual(["E3", "E12", "E2", "E1"]);                   // fortes (agora antes do anoitecer), depois moderada
    const serv = c.efeitos.filter((e) => e.faixa === "servicos").map((e) => e.id);
    expect(serv[0]).toBe("E4");                                        // confirmado primeiro
  });

  it("par sem regra própria vira correlação genérica K4", () => {
    const tr = noticias([noticia("transporte", "A")]);
    const c = cadeias({ noticias: tr, conectividade: ioda() }, AGORA);
    expect(c.correlacoes).toEqual([{ id: "K4", raizes: ["internet", "transporte"], texto: "Queda de internet e greve no transporte ao mesmo tempo." }]);
  });

  it("todas as regras têm base, ação e faixa conhecida; ids únicos", () => {
    expect(new Set(REGRAS.map((g) => g.id)).size).toBe(REGRAS.length);
    for (const g of REGRAS) {
      expect(g.base.length).toBeGreaterThan(0);
      expect(g.acao.length).toBeGreaterThan(0);
      expect(FAIXAS.map((f) => f.chave)).toContain(g.faixa);
    }
  });
});

describe("cascata: avisos de chuva do INMET", () => {
  const av = (evento: string, grau: number, extra: Partial<Aviso> = {}) => aviso({ id: `inmet-${evento.length}${grau}`, evento, grau, ...extra });
  const comAvisos = (...lista: Aviso[]): Cards => ({ avisos: p(avisos({ ativos: lista })) });

  it("vocabulário fechado do INMET: os três eventos de chuva e nada mais", () => {
    expect([...INMET_CHUVA]).toEqual(["Tempestade", "Chuvas Intensas", "Acumulado de Chuva"]);
    for (const e of INMET_CHUVA) expect(avisosChuva(comAvisos(av(e, 1)), AGORA)).toHaveLength(1);
    for (const e of ["Baixa Umidade", "Vendaval", "Ventos Costeiros", "Geada", "tempestade"]) {
      expect(avisosChuva(comAvisos(av(e, 2)), AGORA)).toEqual([]);
    }
  });

  it("só vale se atinge o ponto, se é do INMET e se está vigente ou começa em até 6 h", () => {
    expect(avisosChuva(comAvisos(av("Tempestade", 2, { atinge: false })), AGORA)).toEqual([]);
    expect(avisosChuva(comAvisos(av("Tempestade", 2, { atinge: null })), AGORA)).toEqual([]);
    expect(avisosChuva(comAvisos(av("Tempestade", 2, { fonte: "WMO" })), AGORA)).toEqual([]);
    expect(avisosChuva(comAvisos(av("Tempestade", 2, { fim: new Date(AGORA - H).toISOString() })), AGORA)).toEqual([]);
    expect(avisosChuva(comAvisos(av("Tempestade", 2, { inicio: new Date(AGORA + 8 * H).toISOString() })), AGORA)).toEqual([]);
    const prox = { avisos: p(avisos({ ativos: [], proximos: [av("Tempestade", 1, { inicio: new Date(AGORA + 3 * H).toISOString() })] })) };
    expect(avisosChuva(prox, AGORA)[0]).toMatchObject({ evento: "Tempestade", ini: AGORA + 3 * H });
  });

  it("aviso vira sinal da raiz chuva, com a severidade do INMET no texto", () => {
    const [r] = raizes(comAvisos(av("Tempestade", 2)), AGORA);
    expect(r).toMatchObject({ tipo: "chuva", sinais: 1, fonte: "INMET", card: "avisos", inicio: AGORA });
    expect(r.texto).toBe("Aviso do INMET: Tempestade (Perigo)");
    const t = tempoCard();
    t.serie = t.serie.map((h) => (Date.parse(h.t) === AGORA + 2 * H ? { ...h, chuva: 25 } : h));
    expect(raizes({ ...comAvisos(av("Tempestade", 1)), tempo: p(t) }, AGORA)[0]).toMatchObject({ sinais: 2, fonte: "INMET, Open-Meteo" });
  });

  it("Tempestade: corte de energia (C2) e queda de árvores (C6) com base oficial, graduados pela severidade", () => {
    const leve = cadeias(comAvisos(av("Tempestade", 1)), AGORA);
    expect(leve.efeitos.map((e) => e.id)).toEqual(["C2", "C1", "C6"]);
    expect(leve.efeitos.find((e) => e.id === "C2")).toMatchObject({ evidencia: "forte", base: "INMET (aviso 101)",
      texto: "O INMET prevê baixo risco de corte de energia elétrica durante a chuva." });
    expect(leve.efeitos.find((e) => e.id === "C6")!.texto).toBe("O INMET prevê baixo risco de queda de galhos de árvores.");
    const forte = cadeias(comAvisos(av("Tempestade", 2)), AGORA);
    expect(forte.efeitos.find((e) => e.id === "C2")!.texto).toBe("O INMET prevê risco de corte de energia elétrica durante a chuva.");
    expect(forte.efeitos.find((e) => e.id === "C6")!.texto).toBe("O INMET prevê risco de queda de árvores.");
    expect(forte.efeitos.find((e) => e.id === "C1")!.texto).not.toContain("rodoviário");
    const extremo = cadeias(comAvisos(av("Tempestade", 3)), AGORA);
    expect(extremo.efeitos.find((e) => e.id === "C2")!.texto).toContain("grande risco de corte de energia");
    expect(extremo.efeitos.find((e) => e.id === "C1")!.texto).toContain("O INMET prevê transtornos no transporte rodoviário.");
    expect(extremo.efeitos.find((e) => e.id === "C1")!.base).toBe("CIRA/Colorado State 1996–2023; INMET (aviso 103)");
  });

  it("Chuvas Intensas: raios (C5) na faixa Vida; Acumulado de Chuva: deslizamento (C4) só em Perigo ou acima", () => {
    const ci = cadeias(comAvisos(av("Chuvas Intensas", 1)), AGORA);
    expect(ci.efeitos.find((e) => e.id === "C5")).toMatchObject({ faixa: "vida", texto: "O INMET prevê baixo risco de descargas elétricas (raios)." });
    expect(ci.efeitos.map((e) => e.id)).not.toContain("C4");
    expect(ids(comAvisos(av("Acumulado de Chuva", 1)))).toEqual(["C1"]);  // alagamento so; sem energia, raios ou arvores
    const acum = cadeias(comAvisos(av("Acumulado de Chuva", 2)), AGORA);
    expect(acum.efeitos[0]).toMatchObject({ id: "C4", faixa: "vida", base: "INMET (aviso 182)",
      texto: "O INMET prevê risco de deslizamento de encostas e transbordamento de rios em áreas de risco." });
  });

  it("vários avisos: cada efeito usa o mais grave dos eventos que o preveem", () => {
    const c = cadeias(comAvisos(av("Chuvas Intensas", 1), av("Tempestade", 2)), AGORA);
    expect(c.efeitos.find((e) => e.id === "C2")).toMatchObject({ base: "INMET (aviso 102)", texto: expect.stringContaining("prevê risco de corte") });
    expect(c.efeitos.find((e) => e.id === "C5")!.base).toBe("INMET (aviso 151)");
  });

  it("aviso na hora futura: efeitos marcados para a hora da chuva", () => {
    const fut = { avisos: p(avisos({ ativos: [av("Tempestade", 1, { inicio: new Date(AGORA + 3 * H).toISOString() })] })) };
    expect(efeito(fut, "C2")!.horizonte).toEqual({ rotulo: "na hora da chuva", t: AGORA + 3 * H, ordem: 3 * H });
  });
});

describe("cascata: modo da tela e nível", () => {
  it("normal, atenção e crise", () => {
    const vazia = cadeias({}, AGORA);
    const uma = cadeias({ infra: infra({ energia: energiaEmQueda() }) }, AGORA);
    const duas = cadeias({ infra: infra({ energia: energiaEmQueda() }), conectividade: ioda() }, AGORA);
    expect(modoVisao(estado(0), vazia)).toBe("normal");
    expect(modoVisao(estado(null), vazia)).toBe("normal");
    expect(modoVisao(estado(1), vazia)).toBe("atencao");
    expect(modoVisao(estado(0), uma)).toBe("atencao");
    expect(modoVisao(estado(2), vazia)).toBe("atencao");   // Alerta (previsao) ainda nao e crise
    expect(modoVisao(estado(3), vazia)).toBe("crise");
    expect(modoVisao(estado(0), duas)).toBe("crise");
  });

  it("greve no transporte sozinha não muda o modo; junto com outra falha, conta", () => {
    const tr = noticias([noticia("transporte", "A")]);
    const so = cadeias({ noticias: tr }, AGORA);
    expect(so.raizes.map((r) => r.tipo)).toEqual(["transporte"]);
    expect(modoVisao(estado(0), so)).toBe("normal");
    expect(modoVisao(estado(1), so)).toBe("atencao");                 // o nivel continua mandando
    expect(modoVisao(estado(0), cadeias({ noticias: tr, conectividade: ioda() }, AGORA))).toBe("crise");
  });

  it("a cadeia não muda o nível nem os cards", () => {
    const cards: Cards = { infra: infra({ energia: energiaEmQueda() }), conectividade: ioda(), tempo: p(tempoCard()) };
    const est = estado(0);
    const antes = JSON.stringify({ est, cards });
    const c = cadeias(cards, AGORA);
    modoVisao(est, c);
    expect(JSON.stringify({ est, cards })).toBe(antes);
    expect(est.geral).toBe(0);
  });

  it("noite: próximo pôr do sol vem do dia seguinte quando o de hoje já passou", () => {
    const depois = Date.parse("2026-11-10T21:00:00Z");
    expect(noite(tempoCard(), depois).porDoSol).toBe(Date.parse("2026-11-11T17:40:00-03:00"));
    expect(noite(null, AGORA)).toEqual({ noite: false, porDoSol: null });
  });
});
