// Falhas em cadeia: a partir das falhas medidas pelas fontes (raizes), deduz o que elas costumam provocar (efeitos),
// organizado por criticidade (faixas). Puro e sem rede: roda no navegador com os cards ja calculados para a posicao.
// Efeito deduzido NUNCA muda o nivel: aparece como "Provavel", com o gatilho medido, a fonte e a base empirica.
// Referencias completas de cada `base` em docs/cards.md ("Base empirica").
import type { Energia, Estado, Noticia, TempoCard } from "./tipos";
import type { Cards } from "./visao";

const H = 3_600_000;

// espelham backend/app/config.py
const ONS_CARGA_RAZAO_AMARELO = 0.85; // carga verificada/programada no limiar de atencao (ONS_CARGA_RAZAO[0])
const ONS_CARGA_QUEDA_H = 6;          // horas olhadas para tras na serie do ONS
const RUA_DESORDEM_H = 6;             // desordem/protesto violento: noticias das ultimas 6 h...
const RUA_DESORDEM_FONTES = 3;        // ...em pelo menos 3 veiculos distintos
const RUA_NOTICIAS_H = 12;            // noticias de crise da cidade mais novas que isso
const CHUVA_FORTE_MM_H = 10;          // mesmo limiar da linha do tempo de 48 h (visao.ts)
const CHUVA_JANELA_H = 6;             // chuva forte agora ou nas proximas 6 h
const T2_ANTES_DO_POR_H = 3;          // greve: avisa de chegar no escuro se faltam menos de 3 h para o por do sol

// Avisos do INMET que contam como chuva: vocabulario fechado do proprio INMET (campo "evento"; conferido em 30 dias de
// CAP no WIS2, out-nov/2026). Comparacao exata; evento desconhecido e ignorado. A area ja vem decidida por poligono
// (`atinge`, backend/app/avisos.py). Grau INMET: 1 Perigo Potencial, 2 Perigo, 3 Grande Perigo.
export const INMET_CHUVA = ["Tempestade", "Chuvas Intensas", "Acumulado de Chuva"] as const;
export type EventoChuva = typeof INMET_CHUVA[number];
/** Como o INMET gradua o risco nos textos dos avisos (modelo fixo por severidade). */
const GRAU_RISCO: Record<number, string> = { 1: "baixo risco", 2: "risco", 3: "grande risco" };

export type Faixa = "vida" | "servicos" | "mobilidade" | "abastecimento";
export const FAIXAS: { chave: Faixa; titulo: string }[] = [
  { chave: "vida", titulo: "Vida e segurança" },
  { chave: "servicos", titulo: "Comunicação e serviços" },
  { chave: "mobilidade", titulo: "Mobilidade" },
  { chave: "abastecimento", titulo: "Comida e abastecimento" },
];

export type Evidencia = "forte" | "moderada" | "fraca";
export type TipoRaiz = "energia" | "internet" | "chuva" | "desordem" | "transporte" | "gps";

const NOME_RAIZ: Record<TipoRaiz, string> = {
  energia: "queda de energia", internet: "queda de internet", chuva: "chuva forte", desordem: "desordem", transporte: "greve no transporte",
  gps: "interferência de GPS",
};

/** Falha medida por uma fonte existente. `sinais` = quantos sinais independentes a confirmam. */
export interface Raiz {
  tipo: TipoRaiz;
  texto: string;
  fonte: string;
  card: string;
  inicio: number | null; // ms; null = desconhecido
  sinais: number;
}

/** Quando o efeito vale. `t` (ms) da o relogio exato quando conhecido; `ordem` (ms a partir de agora) so ordena. */
export interface Horizonte { rotulo: string; t: number | null; ordem: number }

export interface Efeito {
  id: string;
  raiz: TipoRaiz;
  faixa: Faixa;
  evidencia: Evidencia;
  base: string;
  texto: string;
  acao: string;
  estado: "confirmado" | "provavel";
  horizonte: Horizonte;
  card: string;
}

export interface Correlacao { id: string; raizes: TipoRaiz[]; texto: string }

export interface Cadeia { raizes: Raiz[]; efeitos: Efeito[]; correlacoes: Correlacao[] }

export type Modo = "normal" | "atencao" | "crise";

// --- auxiliares -------------------------------------------------------------------------------

/** Inicio da queda de energia: primeiro ponto do trecho final da serie do ONS (ultimas 6 h) abaixo do limiar. */
export function inicioQueda(e: Energia | null | undefined): number | null {
  const pts = (e?.serie ?? [])
    .filter((p) => p.verificada != null && p.programada)
    .map((p) => ({ t: Date.parse(p.t), r: p.verificada! / p.programada! }))
    .filter((p) => !Number.isNaN(p.t))
    .sort((a, b) => a.t - b.t);
  const ult = pts[pts.length - 1];
  if (!ult || ult.r > ONS_CARGA_RAZAO_AMARELO) return null;
  let ini = ult.t;
  for (let i = pts.length - 1; i >= 0 && pts[i].t >= ult.t - ONS_CARGA_QUEDA_H * H && pts[i].r <= ONS_CARGA_RAZAO_AMARELO; i--) ini = pts[i].t;
  return ini;
}

/** E noite agora? E quando e o proximo por do sol (ms)? Usa o card Tempo (Open-Meteo, fuso do ponto). */
export function noite(tempo: TempoCard | null | undefined, agora: number): { noite: boolean; porDoSol: number | null } {
  if (!tempo) return { noite: false, porDoSol: null };
  const pores = [tempo.sol?.por, ...(tempo.dias ?? []).map((d) => d.por)]
    .filter((x): x is string => !!x).map(Date.parse).filter((t) => !Number.isNaN(t) && t > agora).sort((a, b) => a - b);
  return { noite: tempo.agora?.dia === false, porDoSol: pores[0] ?? null };
}

/** Aviso do INMET de chuva que atinge o ponto, vigente agora ou comecando nas proximas horas. */
export interface AvisoChuva { id: string; evento: EventoChuva; grau: number; ini: number; fim: number | null }

export function avisosChuva(c: Cards, agora: number): AvisoChuva[] {
  const av = c.avisos?.dados;
  const lista = [...(av?.ativos ?? []), ...(av?.proximos ?? [])];
  const vistos = new Set<string>();
  const saida: AvisoChuva[] = [];
  for (const a of lista) {
    if (a?.fonte !== "INMET" || a.atinge !== true || !(INMET_CHUVA as readonly string[]).includes(a.evento) || vistos.has(a.id)) continue;
    const ini = a.inicio ? Date.parse(a.inicio) : agora;
    const fim = a.fim ? Date.parse(a.fim) : null;
    if ((fim != null && fim < agora) || ini > agora + CHUVA_JANELA_H * H) continue;
    vistos.add(a.id);
    saida.push({ id: a.id.replace(/^inmet-/, ""), evento: a.evento as EventoChuva, grau: Math.min(3, Math.max(1, a.grau || 1)), ini, fim });
  }
  return saida.sort((x, y) => y.grau - x.grau || x.ini - y.ini);
}

/** O aviso mais grave entre os eventos pedidos (a lista ja vem do mais grave). */
const pior = (avs: AvisoChuva[], eventos: EventoChuva[]) => avs.find((a) => eventos.includes(a.evento)) ?? null;
const baseInmet = (a: AvisoChuva) => `INMET (aviso ${a.id})`;

const veiculos = (lista: Noticia[]) => new Set(lista.flatMap((n) => (n.fontes?.length ? n.fontes : [n.fonte])).filter(Boolean)).size;

function recentes(itens: Noticia[], cat: string[], horas: number, agora: number) {
  return itens.filter((n) => {
    const t = n.data ? Date.parse(n.data) : NaN;
    return cat.some((c) => n.categorias.includes(c)) && !Number.isNaN(t) && agora - t <= horas * H && t <= agora + H;
  });
}

// --- raizes -----------------------------------------------------------------------------------

export function raizes(c: Cards, agora: number): Raiz[] {
  const lista: Raiz[] = [];
  const infra = c.infra?.dados;

  const e = infra?.energia;
  if (e?.cobertura && (e.queda ?? 0) >= 1) {
    lista.push({ tipo: "energia", texto: `Carga de energia em ${e.razao_pct ?? "?"}% da programada (${e.area_nome ?? e.area ?? "sua região"})`,
      fonte: "ONS", card: "conectividade", inicio: inicioQueda(e), sinais: 1 });
  }

  // internet: IODA regional e Cloudflare Radar (o nivel do card soma clima espacial, que nao e queda de rede)
  const ioda = (c.conectividade?.dados?.regional ?? []).filter((r) => r.estado === "queda");
  const radar = infra?.radar;
  const radarQueda = !!radar?.ativo && (!!radar.estado_trafego?.queda || (radar.operadoras ?? []).some((o) => o.queda));
  if (ioda.length || radarQueda) {
    const desde = radar?.estado_trafego?.queda && radar.estado_trafego.desde ? Date.parse(radar.estado_trafego.desde) : NaN;
    lista.push({ tipo: "internet", texto: ioda.length ? `Queda de internet em ${ioda.map((r) => r.nome).join(", ")}` : "Queda de tráfego de internet na região",
      fonte: [ioda.length ? "IODA" : null, radarQueda ? "Cloudflare Radar" : null].filter(Boolean).join(" e "), card: "conectividade",
      inicio: Number.isNaN(desde) ? null : desde, sinais: (ioda.length ? 1 : 0) + (radarQueda ? 1 : 0) });
  }

  // GPS: avioes com posicao imprecisa perto (ADS-B, regua do GPSJam; o nivel vem do backend)
  const gps = infra?.gps;
  if (gps?.nivel && gps.nivel >= 1) {
    lista.push({ tipo: "gps", texto: `Interferência de GPS ${gps.faixa ?? ""}: ${gps.ruins} de ${gps.avioes} aviões perto com posição imprecisa`,
      fonte: "ADS-B (adsb.lol)", card: "conectividade", inicio: null, sinais: 1 });
  }

  // chuva: aviso do INMET que atinge o ponto, chuva forte agora ou nas proximas horas (Open-Meteo) e alagamento medido (TomTom)
  const avs = avisosChuva(c, agora);
  const aviso = avs[0] ?? null;
  const serie = Array.isArray(c.tempo?.dados?.serie) ? c.tempo!.dados!.serie : [];
  const forte = serie.filter((p) => {
    const t = Date.parse(p.t);
    return (p.chuva ?? 0) >= CHUVA_FORTE_MM_H && t >= agora - H && t <= agora + CHUVA_JANELA_H * H;
  });
  const alag = infra?.vias?.ativo ? infra.vias.alagamentos ?? 0 : 0;
  if (aviso || forte.length || alag > 0) {
    const pico = Math.max(0, ...forte.map((p) => p.chuva ?? 0));
    const inicios = [aviso?.ini, forte.length ? Date.parse(forte[0].t) : undefined].filter((t): t is number => t != null);
    lista.push({ tipo: "chuva",
      texto: [aviso ? `Aviso do INMET: ${aviso.evento} (${({ 1: "Perigo Potencial", 2: "Perigo", 3: "Grande Perigo" } as Record<number, string>)[aviso.grau]})` : null,
        forte.length ? `Chuva forte prevista (até ${pico.toFixed(0)} mm/h)` : null, alag > 0 ? `${alag} alagamento(s) nas vias perto` : null]
        .filter(Boolean).join(" · "),
      fonte: [aviso ? "INMET" : null, forte.length ? "Open-Meteo" : null, alag > 0 ? "TomTom" : null].filter(Boolean).join(", "),
      card: aviso ? "avisos" : forte.length ? "clima" : "conectividade",
      inicio: inicios.length ? Math.max(agora, Math.min(...inicios)) : agora,
      sinais: (aviso ? 1 : 0) + (forte.length ? 1 : 0) + (alag > 0 ? 1 : 0) });
  }

  // noticias da cidade: mesmo criterio do Modo Rua (backend/app/rua.py)
  const itens = c.noticias?.dados?.cidade?.itens ?? [];
  const des = recentes(itens, ["desordem", "protesto_violento"], RUA_DESORDEM_H, agora);
  const nDes = veiculos(des);
  if (nDes >= RUA_DESORDEM_FONTES) {
    lista.push({ tipo: "desordem", texto: `Notícias de ataques, desordem ou protesto violento na sua cidade (${nDes} veículos em ${RUA_DESORDEM_H} h)`,
      fonte: "imprensa", card: "noticias", inicio: null, sinais: nDes });
  }
  const tr = recentes(itens, ["transporte"], RUA_NOTICIAS_H, agora);
  if (tr.length) {
    const n = veiculos(tr);
    lista.push({ tipo: "transporte", texto: `Notícias de greve ou paralisação do transporte na sua cidade (${n} veículo(s) em ${RUA_NOTICIAS_H} h)`,
      fonte: "imprensa", card: "noticias", inicio: null, sinais: n });
  }
  return lista;
}

// --- regras -----------------------------------------------------------------------------------

interface Contexto {
  agora: number;
  raiz: Partial<Record<TipoRaiz, Raiz>>;
  noite: boolean;
  porDoSol: number | null;
  calorForte: boolean;
  maquininhasFora: boolean;
  alagamentoMedido: boolean;
  inmet: AvisoChuva[]; // avisos de chuva do INMET que atingem o ponto, do mais grave
}

export interface Regra {
  id: string;
  raizes: TipoRaiz[];        // dispara com qualquer uma delas ativa (um efeito por regra, atribuido a primeira)
  faixa: Faixa;
  evidencia: Evidencia;
  base: string;
  texto: string | ((c: Contexto) => string);
  acao: string;
  quando: (c: Contexto, r: Raiz) => Horizonte;
  aplica?: (c: Contexto) => boolean;
  confirma?: (c: Contexto) => boolean;
  /** Regra fraca so aparece com a raiz confirmada por 2+ sinais; `exige` substitui essa condicao. */
  exige?: (c: Contexto) => boolean;
  /** Quando um aviso oficial preve este efeito: substitui base e evidencia (e dispensa `exige`). */
  oficial?: (c: Contexto) => { base: string; evidencia: Evidencia } | null;
}

const agoraH = (): Horizonte => ({ rotulo: "agora", t: null, ordem: 0 });
const emHoras = (): Horizonte => ({ rotulo: "em algumas horas", t: null, ordem: 3 * H });
const anoitecer = (c: Contexto): Horizonte =>
  c.noite ? agoraH() : c.porDoSol ? { rotulo: "ao anoitecer", t: c.porDoSol, ordem: c.porDoSol - c.agora } : { rotulo: "à noite", t: null, ordem: 12 * H };
const aposQueda = (horas: number, rotulo: string) => (c: Contexto, r: Raiz): Horizonte => {
  const t = r.inicio != null ? r.inicio + horas * H : null;
  return { rotulo, t, ordem: t != null ? Math.max(0, t - c.agora) : horas * H };
};
const naChuva = (c: Contexto, r: Raiz): Horizonte =>
  (r.inicio && r.inicio > c.agora ? { rotulo: "na hora da chuva", t: r.inicio, ordem: r.inicio - c.agora } : agoraH());
const comCalor = (t: string) => (c: Contexto) => (c.calorForte ? `${t} Com calor forte, os alimentos estragam mais rápido.` : t);

export const REGRAS: Regra[] = [
  // E: queda de energia
  { id: "E1", raizes: ["energia"], faixa: "vida", evidencia: "moderada", base: "apagão BR 2023; CDC (desligamentos na Califórnia)",
    texto: "Semáforos podem estar apagados.", acao: "Trate cada cruzamento sem sinal como PARE e dirija devagar.", quando: agoraH },
  { id: "E2", raizes: ["energia"], faixa: "vida", evidencia: "forte", base: "Chalfin et al. 2022; Doleac e Sanders 2015; Imelda e Guo 2024",
    texto: (c) => (c.raiz.desordem ? "Ruas sem iluminação pública e notícias de desordem: risco maior de assalto e roubo na rua à noite."
      : "Ruas sem iluminação pública: mais risco de assalto e roubo na rua à noite."),
    acao: "Volte antes de escurecer e evite andar a pé à noite.", quando: anoitecer },
  { id: "E3", raizes: ["energia"], faixa: "vida", evidencia: "forte", base: "Casey et al. 2020; Anderson e Bell 2012; FDA",
    texto: "Quem usa oxigênio, CPAP ou outro aparelho elétrico de saúde precisa de plano; remédios que vão na geladeira também.",
    acao: "Confira a bateria do aparelho. Em geral, insulina aguenta até 28 dias fora da geladeira entre 15 e 30 °C; confira a bula.",
    quando: agoraH },
  { id: "E12", raizes: ["energia"], faixa: "vida", evidencia: "forte", base: "NYC 2003; Texas 2021; Casey et al. 2020",
    texto: "Gerador, churrasqueira ou fogareiro em lugar fechado soltam monóxido de carbono, que mata sem cheiro.",
    acao: "Nunca use gerador, churrasqueira ou fogareiro dentro de casa ou na garagem.", quando: agoraH },
  { id: "K5", raizes: ["energia"], faixa: "vida", evidencia: "moderada", base: "Stone et al. 2023",
    texto: "Sem ventilador ou ar-condicionado no calor forte: risco de insolação, principalmente para idosos e crianças.",
    acao: "Procure lugar fresco, beba água e fique de olho em quem mora sozinho.", quando: agoraH, aplica: (c) => c.calorForte },
  { id: "E4", raizes: ["energia"], faixa: "servicos", evidencia: "moderada", base: "FCC DIRS (furacão Milton)",
    texto: "Antenas de celular e provedores ficam na bateria, que dura horas, não dias.",
    acao: "Carregue o celular agora; SMS gasta menos que aplicativo.", quando: emHoras, confirma: (c) => !!c.raiz.internet },
  { id: "E5", raizes: ["internet", "energia"], faixa: "abastecimento", evidencia: "fraca", base: "card Economia (maquininhas)",
    texto: "Pix e cartão podem falhar.", acao: "Tenha algum dinheiro em espécie.", quando: agoraH,
    exige: (c) => !!c.raiz.internet || c.maquininhasFora, confirma: (c) => c.maquininhasFora },
  { id: "E6", raizes: ["energia"], faixa: "mobilidade", evidencia: "forte", base: "NYC 2003; apagão BR 2023",
    texto: "Metrô, trens elétricos (onde houver) e elevadores podem parar.", acao: "Evite elevador e avise quem está em trânsito.", quando: agoraH },
  { id: "E7", raizes: ["energia"], faixa: "mobilidade", evidencia: "moderada", base: "EIA e AAA (furacão Sandy)",
    texto: "Bombas de combustível são elétricas: postos sem gerador param.", acao: "Não conte com abastecer na região afetada.", quando: agoraH },
  { id: "E8", raizes: ["energia"], faixa: "abastecimento", evidencia: "forte", base: "CDC/USDA; Marx et al. 2006",
    texto: comCalor("Geladeira fechada mantém os alimentos seguros por cerca de 4 h, em geral."),
    acao: "Não abra a geladeira. Descarte o que ficou acima de 4 °C por mais de 2 h.", quando: aposQueda(4, "4 h após a queda") },
  { id: "E9", raizes: ["energia"], faixa: "abastecimento", evidencia: "forte", base: "CDC/USDA",
    texto: comCalor("Freezer fechado aguenta cerca de 48 h cheio e 24 h pela metade, em geral."),
    acao: "Mantenha o freezer fechado e junte os itens.", quando: aposQueda(24, "24 a 48 h após a queda") },
  { id: "E10", raizes: ["energia"], faixa: "abastecimento", evidencia: "moderada", base: "Marx et al. 2006",
    texto: comCalor("Mercados e padarias sem gerador perdem perecíveis se a queda passar de 4 h."),
    acao: "Nos dias seguintes, desconfie de carne, peixe e laticínios.", quando: aposQueda(4, "se passar de 4 h") },
  { id: "E11", raizes: ["energia"], faixa: "abastecimento", evidencia: "forte", base: "Embasa e Compesa 2023; Cleveland e Detroit 2003",
    texto: "O abastecimento de água da cidade pode parar, não só a bomba do prédio.",
    acao: "Encha garrafas agora; quando a água voltar, siga avisos de ferver a água.", quando: emHoras },

  // I: internet
  { id: "I2", raizes: ["internet"], faixa: "servicos", evidencia: "fraca", base: "dedução (sem estudo específico)",
    texto: "Alertas e avisos que chegam pela internet podem não chegar.", acao: "Ligue um rádio AM/FM; SMS continua funcionando.", quando: agoraH },

  // G: interferencia de GPS
  { id: "G1", raizes: ["gps"], faixa: "mobilidade", evidencia: "moderada", base: "EASA SIB 2022-02; Israel 10/2023 (bloqueio anunciado pelo exército)",
    texto: "O GPS do celular e do carro pode mostrar a posição errada ou pular de lugar.",
    acao: "Confira a rota pelas placas e ruas; tenha o caminho anotado ou um mapa salvo.", quando: agoraH },

  // C: chuva forte / alagamento. Os riscos que o INMET publica (modelo fixo por evento e severidade) dao base oficial.
  { id: "C1", raizes: ["chuva"], faixa: "mobilidade", evidencia: "forte", base: "CIRA/Colorado State 1996–2023; Han e Sharif 2021",
    texto: (c) => {
      const t = "Vias podem alagar. A maioria das mortes em enchente acontece dentro de carros.";
      const tp = pior(c.inmet, ["Tempestade"]);
      return tp && tp.grau >= 3 ? `${t} O INMET prevê transtornos no transporte rodoviário.` : t;
    },
    acao: "Não atravesse água na pista, nem a pé nem de carro.", quando: naChuva, confirma: (c) => c.alagamentoMedido,
    oficial: (c) => (c.inmet[0] ? { base: `CIRA/Colorado State 1996–2023; ${baseInmet(c.inmet[0])}`, evidencia: "forte" } : null) },
  { id: "C2", raizes: ["chuva"], faixa: "servicos", evidencia: "fraca", base: "dedução (sem estudo específico)",
    texto: (c) => {
      const a = pior(c.inmet, ["Tempestade", "Chuvas Intensas"]);
      return a ? `O INMET prevê ${GRAU_RISCO[a.grau]} de corte de energia elétrica durante a chuva.`
        : "Queda de energia local é provável durante a chuva (o ONS não vê queda de bairro).";
    },
    acao: "Carregue o celular e a lanterna antes da chuva.", quando: naChuva,
    oficial: (c) => {
      const a = pior(c.inmet, ["Tempestade", "Chuvas Intensas"]);
      return a ? { base: baseInmet(a), evidencia: "forte" } : null;
    } },
  { id: "C4", raizes: ["chuva"], faixa: "vida", evidencia: "forte", base: "INMET",
    texto: (c) => `O INMET prevê ${GRAU_RISCO[pior(c.inmet, ["Acumulado de Chuva"])!.grau]} de deslizamento de encostas e transbordamento de rios em áreas de risco.`,
    acao: "Se mora em encosta ou perto de rio, saiba para onde ir e siga a Defesa Civil.", quando: naChuva,
    aplica: (c) => (pior(c.inmet, ["Acumulado de Chuva"])?.grau ?? 0) >= 2,
    oficial: (c) => ({ base: baseInmet(pior(c.inmet, ["Acumulado de Chuva"])!), evidencia: "forte" }) },
  { id: "C5", raizes: ["chuva"], faixa: "vida", evidencia: "forte", base: "INMET",
    texto: (c) => `O INMET prevê ${GRAU_RISCO[pior(c.inmet, ["Chuvas Intensas"])!.grau]} de descargas elétricas (raios).`,
    acao: "Não se abrigue sob árvores e evite aparelhos ligados na tomada.", quando: naChuva,
    aplica: (c) => !!pior(c.inmet, ["Chuvas Intensas"]),
    oficial: (c) => ({ base: baseInmet(pior(c.inmet, ["Chuvas Intensas"])!), evidencia: "forte" }) },
  { id: "C6", raizes: ["chuva"], faixa: "mobilidade", evidencia: "forte", base: "INMET",
    texto: (c) => (pior(c.inmet, ["Tempestade", "Chuvas Intensas"])!.grau >= 2
      ? "O INMET prevê risco de queda de árvores." : "O INMET prevê baixo risco de queda de galhos de árvores."),
    acao: "Não estacione nem se abrigue sob árvores.", quando: naChuva,
    aplica: (c) => !!pior(c.inmet, ["Tempestade", "Chuvas Intensas"]),
    oficial: (c) => ({ base: baseInmet(pior(c.inmet, ["Tempestade", "Chuvas Intensas"])!), evidencia: "forte" }) },
  { id: "C3", raizes: ["chuva"], faixa: "vida", evidencia: "forte", base: "Ministério da Saúde, NT 138/2022",
    texto: "Contato com água de enchente traz risco de leptospirose, que aparece de 1 a 30 dias depois (em geral 5 a 14).",
    acao: "Evite a água e a lama; com febre nos dias seguintes, procure atendimento e conte do contato.",
    quando: () => ({ rotulo: "nos próximos 30 dias", t: null, ordem: 30 * 24 * H }), aplica: (c) => c.alagamentoMedido },

  // D: desordem
  { id: "D1", raizes: ["desordem"], faixa: "mobilidade", evidencia: "moderada", base: "relatos: Natal 2023, Fortaleza 2018, Porto Velho 2025",
    texto: "Ônibus costumam ser recolhidos durante ataques ou desordem.", acao: "Planeje agora como voltar para casa.", quando: agoraH },
  { id: "D2", raizes: ["desordem"], faixa: "abastecimento", evidencia: "fraca", base: "relatos (Manaus)",
    texto: "Escolas e serviços podem fechar.", acao: "Confirme antes de sair e resolva o essencial cedo.", quando: agoraH },
  { id: "D3", raizes: ["desordem"], faixa: "vida", evidencia: "moderada", base: "Doleac e Sanders 2015",
    texto: "À noite, o risco na rua aumenta.", acao: "Evite sair à noite enquanto isso durar.", quando: anoitecer,
    aplica: (c) => !c.raiz.energia }, // com energia caida, E2 ja diz isso (texto agravado)

  // T: transporte
  { id: "T1", raizes: ["transporte"], faixa: "mobilidade", evidencia: "forte", base: "Anderson 2014 (AER)",
    texto: "Vias mais cheias e menos ônibus.", acao: "Saia mais cedo.", quando: agoraH },
  { id: "T2", raizes: ["transporte"], faixa: "mobilidade", evidencia: "moderada", base: "dedução (T1 + pôr do sol)",
    texto: "Com o trânsito lento, você pode chegar em casa já de noite.", acao: "Saia com folga para chegar com luz.", quando: anoitecer,
    aplica: (c) => !c.noite && c.porDoSol != null && c.porDoSol - c.agora < T2_ANTES_DO_POR_H * H },
];

const PESO_EVID: Record<Evidencia, number> = { forte: 0, moderada: 1, fraca: 2 };
const PESO_FAIXA: Record<Faixa, number> = { vida: 0, servicos: 1, mobilidade: 2, abastecimento: 3 };

// --- correlacoes ------------------------------------------------------------------------------

const CORRELACOES: { id: string; raizes: [TipoRaiz, TipoRaiz]; texto: string }[] = [
  { id: "K1", raizes: ["energia", "internet"], texto: "Energia e internet caíram juntas na região: apagão regional provável." },
  { id: "K2", raizes: ["chuva", "energia"], texto: "Chuva forte e queda de energia ao mesmo tempo: ruas alagadas e semáforos apagados." },
  { id: "K3", raizes: ["desordem", "energia"], texto: "Desordem com ruas sem iluminação: evite sair à noite." },
];

function correlacoes(tipos: TipoRaiz[]): Correlacao[] {
  const tem = new Set(tipos);
  const saida: Correlacao[] = [];
  const cobertos = new Set<string>();
  for (const k of CORRELACOES) {
    if (k.raizes.every((t) => tem.has(t))) { saida.push({ id: k.id, raizes: [...k.raizes], texto: k.texto }); cobertos.add([...k.raizes].sort().join("+")); }
  }
  for (let i = 0; i < tipos.length; i++) {
    for (let j = i + 1; j < tipos.length; j++) {
      const par = [tipos[i], tipos[j]].sort().join("+");
      if (cobertos.has(par)) continue;
      const txt = `${NOME_RAIZ[tipos[i]]} e ${NOME_RAIZ[tipos[j]]} ao mesmo tempo.`;
      saida.push({ id: "K4", raizes: [tipos[i], tipos[j]], texto: txt.charAt(0).toUpperCase() + txt.slice(1) });
    }
  }
  return saida;
}

// --- montagem ---------------------------------------------------------------------------------

export function cadeias(c: Cards, agora: number): Cadeia {
  const rs = raizes(c, agora);
  const raiz: Contexto["raiz"] = {};
  for (const r of rs) raiz[r.tipo] = r;
  const sol = noite(c.tempo?.dados, agora);
  const maquininhas = (c.economia?.dados?.pagamentos?.status ?? []).filter((s) => s.conta && (s.indicador === "major" || s.indicador === "critical"));
  const ctx: Contexto = {
    agora, raiz, noite: sol.noite, porDoSol: sol.porDoSol,
    calorForte: (c.saude?.dados?.calor?.risco ?? 0) >= 2,
    maquininhasFora: maquininhas.length > 0,
    alagamentoMedido: !!c.infra?.dados?.vias?.ativo && (c.infra.dados.vias.alagamentos ?? 0) > 0,
    inmet: avisosChuva(c, agora),
  };
  const efeitos: Efeito[] = [];
  for (const g of REGRAS) {
    const r = g.raizes.map((t) => raiz[t]).find((x): x is Raiz => !!x);
    if (!r) continue;
    if (g.aplica && !g.aplica(ctx)) continue;
    const of = g.oficial?.(ctx) ?? null;
    const exigido = of ? true : g.exige ? g.exige(ctx) : g.evidencia !== "fraca" || r.sinais >= 2;
    if (!exigido) continue;
    efeitos.push({ id: g.id, raiz: r.tipo, faixa: g.faixa, evidencia: of?.evidencia ?? g.evidencia, base: of?.base ?? g.base,
      texto: typeof g.texto === "function" ? g.texto(ctx) : g.texto, acao: g.acao,
      estado: g.confirma?.(ctx) ? "confirmado" : "provavel", horizonte: g.quando(ctx, r), card: r.card });
  }
  efeitos.sort((a, b) => PESO_FAIXA[a.faixa] - PESO_FAIXA[b.faixa]
    || (a.estado === b.estado ? 0 : a.estado === "confirmado" ? -1 : 1)
    || PESO_EVID[a.evidencia] - PESO_EVID[b.evidencia]
    || a.horizonte.ordem - b.horizonte.ordem);
  return { raizes: rs, efeitos, correlacoes: correlacoes(rs.map((r) => r.tipo)) };
}

/** Modo da Visao geral. Usa o nivel ja calculado (que a cadeia nao altera) e quantas falhas de origem existem.
 *  Greve no transporte sozinha nao muda o modo (uma noticia isolada e pouco); junto com outra falha, conta. */
export function modoVisao(estado: Estado, cadeia: Cadeia): Modo {
  const outras = cadeia.raizes.filter((r) => r.tipo !== "transporte").length;
  const pesam = outras > 0 ? cadeia.raizes.length : 0;
  if (estado.geral === 3 || pesam >= 2) return "crise";   // Perigo (medido ou aviso maximo)
  if ((estado.geral ?? 0) >= 1 || pesam === 1) return "atencao";   // Atencao ou Alerta
  return "normal";
}
