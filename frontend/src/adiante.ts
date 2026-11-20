// Adiante no painel: o mesmo motor do Modo Rua (crise/public/rua/adiante.js), em TypeScript, porque o build do
// frontend so enxerga frontend/. Cruza previsao horaria (12 h), 7 dias, mares, avisos que comecam depois, energia
// armazenada, reservatorios, combustivel, dengue e farmacia com a posicao, a casa e a luz, e devolve sinais por horizonte
// (agora, horas, dias, tendencia) com prazo, acao e porque. Puro e sem rede. Deduzido nunca muda o nivel.
// As duas copias tem de concordar: frontend/src/adiante.test.ts roda as duas com a mesma entrada (paridade).
import { distKm } from "./geo";
import type { Cards } from "./visao";
import { nivelAviso } from "./tipos";

export const H = 3_600_000;
const MIN = 60_000;

// espelham backend/app/config.py (e o LIM de rua/adiante.js)
export const LIM = {
  chuvaMmH: 10, chuvaDia: [50, 100], rajada: [60, 90], sensacao: [41, 46], granizo: [96, 99],
  combustivelPct: 10, aguaPct: 20, earPct: 25, farmaciaPct: -20, dengue: 3,
} as const;
export const HORAS_PREVISAO = 12;
export const JANELA_PREPARO_H = 48;
const MARGEM_MIN = 15;
const MARE_JANELA_H = 2;
const CHUVA_SEGUIDA_MM = 20;
const CHUVA_ACUMULADA_MM = 100;
const PASSO_KMH = 4.5; // rua/logica.js: minutosAPe

export type Horizonte = "agora" | "horas" | "dias" | "tendencia";
const ORDEM_HORIZONTE: Record<Horizonte, number> = { agora: 0, horas: 1, dias: 2, tendencia: 3 };

export interface Tarefa { id: string; texto: string }
export interface TarefaAdiante extends Tarefa { de: string; horizonte: Horizonte; ate: number | null; card: string }
export interface Sinal {
  id: string; tipo: string; cobre?: string | null; horizonte: Horizonte; nivel: number; t: number | null; fim?: number;
  titulo: string; acao: string; prazo?: number | null; destinoCasa?: boolean; porque: string[]; correlacoes: number;
  fonte: string; card: string; guia?: string; oficial?: boolean; tarefas: Tarefa[];
}
export interface DiaSemana { dia: string; rotulo: string; min: number | null; max: number | null; chuva: number | null;
  chuvaProb: number | null; condicao: string | null; nivel: number; riscos: string[] }
export type ModoAdiante = "crise" | "preparar" | "normal";
export interface Adiante { modo: ModoAdiante; sinais: Sinal[]; janela: Sinal | null; tarefas: TarefaAdiante[]; semana: DiaSemana[] }

/** Entrada normalizada: o mesmo conteudo no pacote do celular e nos cards do painel. */
export interface HoraPrev { t: string; chuva?: number | null; rajada?: number | null; sensacao?: number | null }
export interface DiaPrev { dia: string; condicao?: string | null; codigo?: number | null; min?: number | null; max?: number | null;
  sensacao_max?: number | null; chuva?: number | null; chuva_prob?: number | null; rajada?: number | null }
export interface AvisoProx { evento: string; severidade?: string | null; grau?: number | null; inicio: string | null; fim?: string | null;
  riscos?: string[]; instrucoes?: string[] }
export interface Entrada {
  previsao: HoraPrev[]; dias: DiaPrev[];
  mar: { nivel: number | null; motivos: string[]; mares: { t: string; tipo: string; altura: number }[] } | null;
  avisos: { fonte: string | null; proximos: AvisoProx[] };
  ear: number | null; agua: number | null;
  combustivel: { lugar?: string | null; semana?: string | null; produtos: { nome: string; variacao_pct: number | null }[] } | null;
  dengue: { nivel: string; nivel_n: number; casos_est: number | null; semana: string | null } | null;
  farmacia: { variacao_pct: number | null } | null;
  /** Tempestades com raios observadas (GOES-19): celulas com posicao, velocidade e rumo no instante `observado` (ms). */
  tempestade?: { observado: number; fonte: string; celulas: CelulaObs[] } | null;
}
export interface CelulaObs { lat: number; lon: number; raio_km: number; vel_kmh: number | null; rumo: number | null;
  intensidade: string; salto: boolean; com_raios?: boolean; chuva_mmh?: number | null; observado?: string | number | null }
/** Instante (ms) em que a celula foi vista: a de nuvem tem o seu (o quadro do infravermelho), a de raios usa o do retrato. */
export const observadoDe = (cel: CelulaObs, tp: { observado: number }) =>
  typeof cel.observado === "number" ? cel.observado : typeof cel.observado === "string" && Number.isFinite(Date.parse(cel.observado))
    ? Date.parse(cel.observado) : tp.observado;
export interface Luz { dia: boolean; porMs: number; nascerMs: number }
export interface Ida { km: number; min: number; modo: string }

export const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const num = (v: number | null | undefined, c = 0) => (v == null ? "—" : Number(v).toFixed(c).replace(".", ","));
export const diaLocal = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const inicioDia = (dia: string) => Date.parse(`${dia}T00:00:00`);
export function rotuloDia(dia: string, agora: number): string {
  if (dia === diaLocal(agora)) return "hoje";
  if (dia === diaLocal(agora + 24 * H)) return "amanhã";
  return new Date(Date.parse(`${dia}T12:00:00`)).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" }).replace(".", "").replace(",", "");
}
const quando = (ms: number, agora: number) => `${rotuloDia(diaLocal(ms), agora)} às ${hora(ms)}`;
export function duracao(min: number) {
  const m = Math.max(0, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}
export const minutosAPe = (km: number) => Math.round(((km * 1.3) / PASSO_KMH) * 60);

/** Caminho ate a casa (a pe, como no Modo Rua urbano); null sem posicao real ou sem casa. */
export function idaParaCasa(pos: { lat: number; lon: number } | null, casa: { lat: number; lon: number } | null): Ida | null {
  if (!pos || !casa) return null;
  const km = distKm(pos, casa);
  return { km, min: minutosAPe(km), modo: "a pé" };
}

type P = HoraPrev & { ms: number };
const previsaoHoraria = (e: Entrada, agora: number): P[] => (e.previsao || [])
  .map((p) => ({ ...p, ms: Date.parse(p.t) }))
  .filter((p) => Number.isFinite(p.ms) && p.ms >= agora - H && p.ms <= agora + HORAS_PREVISAO * H)
  .sort((a, b) => a.ms - b.ms);
const maresAltas = (e: Entrada) => ((e.mar && e.mar.mares) || []).filter((m) => m.tipo === "alta")
  .map((m) => ({ ...m, ms: Date.parse(m.t) })).filter((m) => Number.isFinite(m.ms));
const sairAte = (t: number, ida: Ida | null) => (!ida || ida.km < 0.1 ? null : t - (ida.min + MARGEM_MIN) * MIN);

interface Ctx { e: Entrada; agora: number; luz: Luz | null; ida: Ida | null; ativas: Set<string> }

function sinalChuva(prev: P[], c: Ctx): Sinal | null {
  const { e, agora, luz, ida } = c;
  const fortes = prev.filter((p) => (p.chuva ?? 0) >= LIM.chuvaMmH && p.ms >= agora - H);
  if (!fortes.length) return null;
  const ini = fortes[0].ms, fim = fortes[fortes.length - 1].ms + H;
  const pico = Math.max(...fortes.map((p) => p.chuva as number));
  const ja = ini <= agora + MARGEM_MIN * MIN;
  const porque = [`Previsão: até ${num(pico)} mm/h ${ja ? "agora" : `a partir das ${hora(ini)}`} (Open-Meteo, ponto da casa).`];
  const correl: string[] = [];
  const mare = maresAltas(e).find((m) => m.ms >= ini - MARE_JANELA_H * H && m.ms <= fim + MARE_JANELA_H * H);
  if (mare) correl.push(`Preamar às ${hora(mare.ms)} (${num(mare.altura, 1)} m) na mesma janela: ruas e canais escoam pior para o mar; alagamento mais provável perto da orla e dos canais.`);
  if (luz && (!luz.dia || fim > luz.porMs)) correl.push("Vai chover no escuro: buracos e ruas alagadas ficam difíceis de ver.");
  const tarefas: Tarefa[] = [];
  if (e.dengue && (e.dengue.nivel_n ?? 0) >= LIM.dengue) {
    correl.push(`Dengue em ${e.dengue.nivel} no município: água parada depois da chuva vira criadouro.`);
    tarefas.push({ id: `agua-parada-${diaLocal(ini)}`, texto: "Depois da chuva, esvazie vasos, pneus e baldes com água parada" });
  }
  let acao: string, prazo = ini, destinoCasa = false;
  const sair = sairAte(ini, ida);
  if (!ida || ida.km < 0.1) {
    acao = ida ? `Você está em casa: recolha o que está do lado de fora e evite sair a partir das ${hora(ini)}.`
      : `Evite estar na rua a partir das ${hora(ini)}.`;
    tarefas.unshift({ id: `recolher-${diaLocal(ini)}`, texto: "Recolha roupa, objetos soltos e o que pode molhar do lado de fora" });
  } else if (sair != null && sair > agora) {
    acao = `Para chegar em casa antes da chuva (${duracao(ida.min)} ${ida.modo}), saia até ${hora(sair)}.`;
    prazo = sair; destinoCasa = true;
  } else {
    acao = "Não dá para chegar em casa antes: quando começar, abrigue-se num prédio firme e espere passar.";
  }
  return { id: "chuva", tipo: "chuva", cobre: "chuva", horizonte: ja ? "agora" : "horas", nivel: 1, t: ini, fim,
    titulo: ja ? "Chuva forte agora" : `Chuva forte às ${hora(ini)}`, acao, prazo, destinoCasa,
    porque: [...porque, ...correl], correlacoes: correl.length, fonte: "Open-Meteo", card: "clima", guia: "chuva", tarefas };
}

function sinalVento(prev: P[], c: Ctx, chuva: Sinal | null): Sinal | null {
  const fortes = prev.filter((p) => (p.rajada ?? 0) >= LIM.rajada[0] && p.ms >= c.agora - H);
  if (!fortes.length) return null;
  const ini = fortes[0].ms, pico = Math.max(...fortes.map((p) => p.rajada as number));
  const correl = chuva && (chuva.t as number) <= fortes[fortes.length - 1].ms + H && (chuva.fim as number) >= ini
    ? ["Junto com chuva forte: queda de árvores, galhos e fios fica mais provável (e falta de energia com ela)."] : [];
  return { id: "vento", tipo: "vento", cobre: null, horizonte: ini <= c.agora + MARGEM_MIN * MIN ? "agora" : "horas",
    nivel: pico >= LIM.rajada[1] ? 2 : 1, t: ini, titulo: `Rajadas de até ${num(pico)} km/h ${ini <= c.agora ? "agora" : `às ${hora(ini)}`}`,
    acao: "Fique longe de árvores, placas e fios; guarde objetos soltos da varanda.", prazo: ini,
    porque: [`Previsão de rajadas a partir das ${hora(ini)} (Open-Meteo).`, ...correl], correlacoes: correl.length,
    fonte: "Open-Meteo", card: "clima", tarefas: [] };
}

const ACAO_CALOR = "Beba água, fique na sombra e evite esforço entre 10 h e 16 h."; // FICHAS.calor.acao (rua/cenarios.js)

function sinalCalor(prev: P[], c: Ctx): Sinal | null {
  const { agora, ida, ativas } = c;
  const quentes = prev.filter((p) => (p.sensacao ?? -99) >= LIM.sensacao[0] && p.ms >= agora - H);
  if (!quentes.length) return null;
  const ini = quentes[0].ms, pico = Math.max(...quentes.map((p) => p.sensacao as number));
  const correl: string[] = [];
  if (ativas.has("apagao_regional") || ativas.has("queda_energia"))
    correl.push("Sem energia: sem ventilador, ar nem geladeira. Procure um lugar refrigerado com gerador (hospital, shopping).");
  if (ida && ida.km >= 0.1 && ida.min > 30 && ida.modo === "a pé")
    correl.push(`Volta a pé de ${duracao(ida.min)} no calor: leve água e prefira a sombra.`);
  return { id: "calor", tipo: "calor", cobre: "calor", horizonte: ini <= agora + MARGEM_MIN * MIN ? "agora" : "horas",
    nivel: pico >= LIM.sensacao[1] ? 2 : 1, t: ini, titulo: `Sensação de ${num(pico)} °C ${ini <= agora ? "agora" : `às ${hora(ini)}`}`,
    acao: ACAO_CALOR, prazo: ini, porque: [`Previsão de sensação térmica (Open-Meteo); atenção a partir de ${LIM.sensacao[0]} °C.`, ...correl],
    correlacoes: correl.length, fonte: "Open-Meteo", card: "saude", guia: "calor",
    tarefas: [{ id: `agua-calor-${diaLocal(ini)}`, texto: "Leve água e algo para cobrir a cabeça" }] };
}

function sinaisAvisos(e: Entrada, agora: number): Sinal[] {
  const fonte = e.avisos.fonte || "serviço meteorológico";
  const saida: Sinal[] = [];
  e.avisos.proximos.forEach((a, i) => {
    const ini = Date.parse(a.inicio ?? ""), fim = Date.parse(a.fim ?? "");
    if (!(ini > agora)) return;
    const instr = (a.instrucoes || [])[0];
    saida.push({ id: `aviso-${i}`, tipo: "aviso", cobre: null, horizonte: ini - agora <= HORAS_PREVISAO * H ? "horas" : "dias",
      nivel: nivelAviso(a.grau ?? 1) || 1, t: ini, titulo: `Aviso de ${String(a.evento || "evento").toLowerCase()} começa ${quando(ini, agora)}`,
      acao: instr || "Prepare-se antes do início: abasteça, carregue o celular e evite sair no período.", prazo: ini,
      porque: [`${fonte}: ${a.severidade || "aviso"} para a sua casa, ${quando(ini, agora)}${Number.isFinite(fim) ? ` até ${quando(fim, agora)}` : ""}.`,
        ...(a.riscos || []).slice(0, 2)],
      correlacoes: 0, fonte, card: "avisos", guia: "chuva", oficial: true,
      tarefas: [{ id: `aviso-${a.evento}-${diaLocal(ini)}`, texto: `Antes ${quando(ini, agora)}: celular e power bank carregados, água e remédios em casa` }] });
  });
  return saida;
}

function sinalMar(e: Entrada): Sinal | null {
  const m = e.mar;
  if (!m || !((m.nivel ?? 0) >= 1)) return null;
  return { id: "mar", tipo: "mar", cobre: null, horizonte: "horas", nivel: m.nivel as number, t: null, titulo: "Mar agitado",
    acao: "Fique longe da faixa de areia, de pedras e espigões; não entre no mar.", prazo: null,
    porque: (m.motivos || []).map((x) => `${x.charAt(0).toUpperCase()}${x.slice(1)}.`), correlacoes: 0, fonte: "Open-Meteo Marine",
    card: "mar", tarefas: [] };
}

// --- tempestade com raios (observada) ---------------------------------------------------------------------------------
const RAD_T = Math.PI / 180;
const PONTOS_T = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
/** Mesma conta de app/raios.py (chegada), com a celula levada ate `agora` pela velocidade: funciona sem rede no aparelho. */
export function chegadaNoPonto(cel: CelulaObs, observado: number, ponto: { lat: number; lon: number }, agora: number,
  horizonteMin = 120, margemKm = 5) {
  const kx = 111.32 * Math.cos(ponto.lat * RAD_T), ky = 110.57;
  const vx = cel.vel_kmh && cel.rumo != null ? (cel.vel_kmh * Math.sin(cel.rumo * RAD_T)) / 60 : 0;   // km/min
  const vy = cel.vel_kmh && cel.rumo != null ? (cel.vel_kmh * Math.cos(cel.rumo * RAD_T)) / 60 : 0;
  const passados = Math.max(0, (agora - observado) / 60_000);
  const x = (cel.lon - ponto.lon) * kx + vx * passados, y = (cel.lat - ponto.lat) * ky + vy * passados;
  const dist = Math.hypot(x, y), alcance = cel.raio_km + margemKm;
  const de = PONTOS_T[Math.floor((((Math.atan2(x, y) / RAD_T + 360) % 360) + 22.5) / 45) % 8];
  if (dist <= alcance) return { dist_km: dist, de, chega: true, eta_min: 0, menor_km: dist };
  const v2 = vx * vx + vy * vy;
  if (!v2) return { dist_km: dist, de, chega: false, eta_min: null as number | null, menor_km: dist };
  const tMenor = Math.max(0, -(x * vx + y * vy) / v2);
  const menor = Math.hypot(x + vx * tMenor, y + vy * tMenor);
  if (menor > alcance || tMenor > horizonteMin) return { dist_km: dist, de, chega: false, eta_min: null as number | null, menor_km: menor };
  const b = 2 * (x * vx + y * vy), cc = x * x + y * y - alcance * alcance;
  const t = (-b - Math.sqrt(Math.max(0, b * b - 4 * v2 * cc))) / (2 * v2);
  return { dist_km: dist, de, chega: true, eta_min: Math.max(0, Math.round(t)), menor_km: menor };
}

function sinalTempestade(e: Entrada, c: Ctx, pos: { lat: number; lon: number } | null, prev: P[]): Sinal | null {
  const tp = e.tempestade;
  if (!tp || !pos || !tp.celulas.length) return null;
  const { agora, luz, ida } = c;
  const lista = tp.celulas.map((cel) => ({ cel, ch: chegadaNoPonto(cel, observadoDe(cel, tp), pos, agora) }))
    .filter((x) => x.ch.chega).sort((a, b) => (a.ch.eta_min as number) - (b.ch.eta_min as number));
  if (!lista.length) return null;
  const { cel, ch } = lista[0];
  const eta = ch.eta_min as number, t = agora + eta * 60_000;
  const raios = cel.com_raios !== false;   // sem raios = nuvem de tempestade vista pelo infravermelho (chuva estimada)
  const forte = cel.intensidade === "forte" && cel.salto;
  const nivel = eta === 0 ? 2 : forte && raios && eta <= 30 ? 3 : eta <= 60 ? 2 : 1;   // so a nuvem: no maximo Alerta
  const idade = Math.round((agora - observadoDe(cel, tp)) / 60_000);
  const chuva = !raios && cel.chuva_mmh ? `, chuva estimada de ~${num(cel.chuva_mmh)} mm/h` : "";
  const porque = [`Tempestade ${cel.intensidade}${raios ? "" : " sem raios"}${cel.salto ? (raios ? " com raios aumentando" : " se fortalecendo") : ""} a ${num(ch.dist_km)} km, vindo de ${ch.de}${cel.vel_kmh ? ` a ${num(cel.vel_kmh)} km/h` : ""}${chuva} (${raios ? "raios do satélite" : "nuvem vista pelo satélite"}, observada há ${idade} min).`];
  const correl: string[] = [];
  const h = prev.find((p) => Math.abs(p.ms - t) <= 30 * MIN);
  if (h && (h.rajada ?? 0) >= LIM.rajada[0]) correl.push(`Rajadas de até ${num(h.rajada)} km/h previstas para a chegada (Open-Meteo): galhos, placas e fios.`);
  if (h && (h.chuva ?? 0) >= LIM.chuvaMmH) correl.push(`Chuva de até ${num(h.chuva)} mm/h prevista para a chegada: ruas alagam em pontos baixos e perto de canais.`);
  if (luz && (!luz.dia || t > luz.porMs)) correl.push("Vai chegar no escuro: abrigo e caminho ficam mais difíceis.");
  let acao: string, prazo = t, destinoCasa = false;
  const sair = sairAte(t, ida);
  if (eta === 0) acao = raios ? "Abrigue-se agora num prédio ou carro fechado; longe de árvores, postes e água."
    : "Fique num lugar fechado; evite ruas baixas, passagens sob viadutos e água corrente.";
  else if (ida && ida.km < 0.1) acao = "Fique em casa, longe de janelas; recolha o que pode voar e tire aparelhos sensíveis da tomada.";
  else if (sair != null && sair > agora) { acao = `Para chegar em casa antes (${duracao(ida!.min)} ${ida!.modo}), saia até ${hora(sair)}; senão, abrigue-se num prédio.`; prazo = sair; destinoCasa = true; }
  else acao = raios ? `Abrigue-se num prédio ou carro fechado antes das ${hora(t)}; nunca embaixo de árvore.`
    : `Chegue a um lugar fechado antes das ${hora(t)}; evite ruas que alagam e não atravesse água corrente.`;
  return { id: "tempestade", tipo: "tempestade", cobre: "tempestade", horizonte: eta <= 15 ? "agora" : "horas", nivel, t, prazo, destinoCasa,
    titulo: eta === 0 ? (raios ? "Tempestade com raios sobre você" : "Tempestade sobre você (chuva forte)")
      : raios ? `Tempestade com raios chega às ${hora(t)}` : `Tempestade chega às ${hora(t)} (chuva forte, sem raios)`, acao,
    porque: [...porque, ...correl], correlacoes: correl.length, fonte: tp.fonte, card: "clima", guia: "chuva",
    tarefas: eta > 0 ? [{ id: `tempestade-recolher-${diaLocal(t)}`, texto: "Recolha o que pode voar e tire da tomada aparelhos sensíveis" }] : [] };
}

export function riscosDoDia(d: DiaPrev) {
  const itens: { tipo: string; nivel: number; texto: string }[] = [];
  if ((d.chuva ?? 0) >= LIM.chuvaDia[0]) itens.push({ tipo: "chuva", nivel: (d.chuva as number) >= LIM.chuvaDia[1] ? 2 : 1, texto: `chuva de até ${num(d.chuva)} mm` });
  if ((d.sensacao_max ?? -99) >= LIM.sensacao[0]) itens.push({ tipo: "calor", nivel: (d.sensacao_max as number) >= LIM.sensacao[1] ? 2 : 1, texto: `sensação de ${num(d.sensacao_max)} °C` });
  if ((d.rajada ?? 0) >= LIM.rajada[0]) itens.push({ tipo: "vento", nivel: (d.rajada as number) >= LIM.rajada[1] ? 2 : 1, texto: `rajadas de ${num(d.rajada)} km/h` });
  if ((LIM.granizo as readonly number[]).includes(d.codigo as number)) itens.push({ tipo: "granizo", nivel: 1, texto: "trovoada com granizo" });
  return itens;
}

const ACAO_DIA: Record<string, string> = {
  chuva: "Antecipe compras e compromissos para antes; evite marcar viagem ou obra para esse dia.",
  granizo: "Deixe o carro coberto e fique em lugar fechado durante a trovoada.",
  calor: "Marque o que for fora de casa para cedo ou para o fim da tarde.",
  vento: "Guarde objetos soltos e evite estradas com muitas árvores.",
};

function sinaisDias(c: Ctx): Sinal[] {
  const { e, agora } = c;
  const hoje = diaLocal(agora);
  const dias = (e.dias || []).filter((d) => d && d.dia);
  const saida: Sinal[] = [];
  for (const d of dias) {
    if (d.dia <= hoje) continue;
    const itens = riscosDoDia(d);
    if (!itens.length) continue;
    const t = inicioDia(d.dia);
    const principal = itens.slice().sort((a, b) => b.nivel - a.nivel)[0];
    const porque = [`Previsão para ${rotuloDia(d.dia, agora)}: ${itens.map((i) => i.texto).join(", ")} (Open-Meteo).`];
    const tarefas: Tarefa[] = [];
    if (itens.some((i) => i.tipo === "calor") && e.ear != null && e.ear < LIM.earPct) {
      porque.push(`Energia armazenada do subsistema em ${num(e.ear)}% (abaixo de ${LIM.earPct}%): calor aumenta o consumo de energia.`);
    }
    if (principal.tipo === "chuva") tarefas.push({ id: `chuva-dia-${d.dia}`, texto: `Faça antes de ${rotuloDia(d.dia, agora)} o que exige sair de casa` });
    saida.push({ id: `dia-${d.dia}`, tipo: `dia_${principal.tipo}`, cobre: null, horizonte: "dias", nivel: Math.max(...itens.map((i) => i.nivel)), t,
      titulo: `${rotuloDia(d.dia, agora).replace(/^./, (x) => x.toUpperCase())}: ${itens.map((i) => i.texto).join(", ")}`,
      acao: ACAO_DIA[principal.tipo], prazo: t, porque, correlacoes: porque.length - 1, fonte: "Open-Meteo",
      card: principal.tipo === "calor" ? "saude" : "clima", tarefas });
  }
  let seq: DiaPrev[] = [];
  let melhor: DiaPrev[] = [];
  const soma = (l: DiaPrev[]) => l.reduce((s, x) => s + (x.chuva ?? 0), 0);
  for (const d of dias.filter((x) => x.dia >= hoje)) {
    if ((d.chuva ?? 0) >= CHUVA_SEGUIDA_MM) seq.push(d); else seq = [];
    if (seq.length >= 2 && soma(seq) > soma(melhor)) melhor = [...seq];
  }
  const total = soma(melhor);
  if (melhor.length >= 2 && total >= CHUVA_ACUMULADA_MM) {
    const t = Math.max(agora, inicioDia(melhor[0].dia));
    saida.push({ id: "chuva-seguida", tipo: "chuva_seguida", cobre: null, horizonte: "dias", nivel: 1, t,
      titulo: `${num(total)} mm em ${melhor.length} dias seguidos (${rotuloDia(melhor[0].dia, agora)} a ${rotuloDia(melhor[melhor.length - 1].dia, agora)})`,
      acao: "Solo encharcado: alagamento e deslizamento ficam mais prováveis a cada dia, mesmo com chuva menor. Evite encostas e margens.",
      prazo: t, porque: [melhor.map((x) => `${rotuloDia(x.dia, agora)} ${num(x.chuva)} mm`).join(" · ") + " (Open-Meteo)."], correlacoes: 1,
      fonte: "Open-Meteo", card: "riscos", guia: "chuva",
      tarefas: [{ id: `calhas-${melhor[0].dia}`, texto: "Limpe calhas e ralos e tire do chão o que pode molhar" }] });
  }
  return saida;
}

function sinaisTendencia(e: Entrada): Sinal[] {
  const saida: Sinal[] = [];
  const comb = e.combustivel && (e.combustivel.produtos || []).filter((p) => (p.variacao_pct ?? 0) >= LIM.combustivelPct);
  if (e.combustivel && comb && comb.length) {
    const max = Math.max(...comb.map((p) => p.variacao_pct as number));
    saida.push({ id: "combustivel", tipo: "combustivel", horizonte: "tendencia", nivel: 1, t: null,
      titulo: `${comb.map((p) => p.nome).join(", ")} subiu até ${num(max, 1)}% em 4 semanas`,
      acao: "Abasteça antes de precisar; alta forte costuma vir com fila e falta em alguns postos.",
      porque: [`ANP, resumo semanal${e.combustivel.semana ? ` de ${e.combustivel.semana}` : ""} (${e.combustivel.lugar || "sua região"}).`],
      correlacoes: 0, fonte: "ANP", card: "conectividade",
      tarefas: [{ id: `combustivel-${e.combustivel.semana || "semana"}`, texto: "Abasteça quando passar por um posto e mantenha pelo menos meio tanque" }] });
  }
  if (e.agua != null && e.agua < LIM.aguaPct) {
    saida.push({ id: "agua", tipo: "agua", horizonte: "tendencia", nivel: 1, t: null, titulo: `Reservatórios da região em ${num(e.agua)}%`,
      acao: "Com reservatório baixo, rodízio e falta de água ficam mais prováveis.",
      porque: [`ANA/SAR: volume dos reservatórios a até 100 km da casa (abaixo de ${LIM.aguaPct}% é atenção).`], correlacoes: 0, fonte: "ANA", card: "conectividade",
      tarefas: [{ id: "agua-reserva", texto: "Guarde água potável para 3 dias (cerca de 4 L por pessoa por dia)" }] });
  }
  if (e.ear != null && e.ear < LIM.earPct) {
    saida.push({ id: "energia", tipo: "energia", horizonte: "tendencia", nivel: 1, t: null, titulo: `Energia armazenada em ${num(e.ear)}%`,
      acao: "Risco de racionamento e cortes programados no subsistema.",
      porque: [`ONS: energia armazenada do subsistema abaixo de ${LIM.earPct}%.`], correlacoes: 0, fonte: "ONS", card: "conectividade",
      tarefas: [{ id: "lanterna", texto: "Deixe lanterna, pilhas e power bank carregados" }] });
  }
  if (e.dengue && (e.dengue.nivel_n ?? 0) >= LIM.dengue) {
    saida.push({ id: "dengue", tipo: "dengue", horizonte: "tendencia", nivel: 1, t: null, titulo: `Dengue em ${e.dengue.nivel} no município`,
      acao: "Febre com dor no corpo ou manchas: procure atendimento e não se automedique.",
      porque: [`InfoDengue, semana ${e.dengue.semana || "—"}${e.dengue.casos_est != null ? `: ~${num(e.dengue.casos_est)} casos estimados` : ""}.`],
      correlacoes: 0, fonte: "InfoDengue", card: "saude",
      tarefas: [{ id: `dengue-${e.dengue.semana || "semana"}`, texto: "Use repelente e elimine água parada em casa" }] });
  }
  const f = e.farmacia;
  if (f && f.variacao_pct != null && f.variacao_pct <= LIM.farmaciaPct) {
    saida.push({ id: "farmacia", tipo: "farmacia", horizonte: "tendencia", nivel: 1, t: null,
      titulo: `Farmácia municipal com ${num(Math.abs(f.variacao_pct))}% menos produtos`,
      acao: "Remédios da rede pública podem faltar nas próximas semanas.",
      porque: ["BNAFAR/Hórus: produtos distintos em estoque frente a 3 semanas atrás."], correlacoes: 0, fonte: "BNAFAR", card: "saude",
      tarefas: [{ id: "remedios-30d", texto: "Garanta 30 dias dos remédios de uso contínuo da casa" }] });
  }
  return saida;
}

/** O motor. `crise`: ha crise real agora (o painel usa o modo da Visao geral; o Modo Rua, o cenario). `ativas`: condicoes
 *  ativas (apagao_regional, queda_energia, chuva, calor...) para os cruzamentos e para nao repetir cartoes. */
export function adiante({ entrada, agora, luz = null, ida = null, ativas = new Set<string>(), crise = false, pos = null }: {
  entrada: Entrada; agora: number; luz?: Luz | null; ida?: Ida | null; ativas?: Set<string>; crise?: boolean;
  pos?: { lat: number; lon: number } | null;   // onde a pessoa esta (chegada da tempestade); sem posicao, sem esse sinal
}): Adiante {
  const c: Ctx = { e: entrada, agora, luz, ida, ativas };
  const prev = previsaoHoraria(entrada, agora);
  const chuva = sinalChuva(prev, c);
  const sinais = [sinalTempestade(entrada, c, pos, prev), chuva, sinalVento(prev, c, chuva), sinalCalor(prev, c), sinalMar(entrada), ...sinaisAvisos(entrada, agora), ...sinaisDias(c), ...sinaisTendencia(entrada)]
    .filter((s): s is Sinal => !!s)
    .sort((a, b) => ORDEM_HORIZONTE[a.horizonte] - ORDEM_HORIZONTE[b.horizonte] || b.nivel - a.nivel || (a.t ?? Infinity) - (b.t ?? Infinity));
  const proximos = sinais.filter((s) => s.nivel >= 1 && s.horizonte !== "tendencia" && (s.t == null || s.t - agora <= JANELA_PREPARO_H * H));
  const modo: ModoAdiante = crise ? "crise" : proximos.length ? "preparar" : "normal";
  const janela = proximos.slice().sort((a, b) => (a.prazo ?? a.t ?? Infinity) - (b.prazo ?? b.t ?? Infinity) || (b.oficial ? 1 : 0) - (a.oficial ? 1 : 0))[0] || null;
  const vistas = new Set<string>();
  const tarefas: TarefaAdiante[] = [];
  for (const s of sinais) for (const t of s.tarefas) {
    if (vistas.has(t.id)) continue;
    vistas.add(t.id);
    tarefas.push({ ...t, de: s.titulo, horizonte: s.horizonte, ate: s.horizonte === "tendencia" ? null : s.prazo ?? s.t, card: s.card });
  }
  const hoje = diaLocal(agora);
  const semana = (entrada.dias || []).filter((d) => d && d.dia >= hoje).slice(0, 7).map((d) => {
    const itens = riscosDoDia(d);
    return { dia: d.dia, rotulo: rotuloDia(d.dia, agora), min: d.min ?? null, max: d.max ?? null, chuva: d.chuva ?? null,
      chuvaProb: d.chuva_prob ?? null, condicao: d.condicao ?? null, nivel: Math.max(0, ...itens.map((i) => i.nivel)), riscos: itens.map((i) => i.texto) };
  });
  return { modo, sinais, janela, tarefas, semana };
}

/** Numa crise: sinais que nao repetem uma condicao ja na tela, a menos que tragam correlacao. */
export function aSeguir(ad: Adiante, ativas: Set<string>, agora: number): Sinal[] {
  return ad.sinais.filter((s) => s.horizonte !== "tendencia" && (s.t == null || s.t - agora <= JANELA_PREPARO_H * H)
    && (!s.cobre || !ativas.has(s.cobre) || s.correlacoes > 0));
}

/** Prepare-se: tarefas que vencem nas proximas 48 h e as das tendencias. */
export const tarefasPreparo = (ad: Adiante, agora: number) =>
  ad.tarefas.filter((t) => t.horizonte === "tendencia" || t.ate == null || t.ate - agora <= JANELA_PREPARO_H * H);

// --- adaptadores ------------------------------------------------------------------------------------------------------

/** Pacote do Modo Rua (retrato decifrado) -> entrada. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function entradaDoPacote(r: any): Entrada {
  const inf = (r && r.infraestrutura) || {};
  const s = (r && r.saude) || {};
  return {
    previsao: (r && r.rua && r.rua.previsao) || [], dias: (r && r.tempo && r.tempo.dias) || [],
    mar: r && r.mar ? { nivel: r.mar.nivel ?? null, motivos: r.mar.motivos || [], mares: r.mar.mares || [] } : null,
    avisos: { fonte: (r && r.avisos && r.avisos.fonte) || null, proximos: (r && r.avisos && r.avisos.proximos) || [] },
    ear: inf.energia ? inf.energia.armazenada_pct ?? null : null,
    agua: inf.agua ? inf.agua.agregado_pct ?? null : null,
    combustivel: inf.combustivel ? { lugar: inf.combustivel.lugar, semana: inf.combustivel.semana, produtos: inf.combustivel.produtos || [] } : null,
    dengue: s.dengue ? { nivel: s.dengue.nivel, nivel_n: s.dengue.nivel_n ?? 0, casos_est: s.dengue.casos_est ?? null, semana: s.dengue.semana ?? null } : null,
    farmacia: s.farmacia ? { variacao_pct: s.farmacia.variacao_pct ?? null } : null,
    tempestade: tempestadeDoPacote(r),
  };
}

/** rua.tempestade do pacote do celular (mesma leitura de crise/public/rua/logica.js). */
function tempestadeDoPacote(r: any): Entrada["tempestade"] {
  const tp = r && r.rua && r.rua.tempestade;
  if (!tp || !Array.isArray(tp.celulas) || !tp.celulas.length) return null;
  const obs = Date.parse(tp.observado);
  if (!Number.isFinite(obs)) return null;
  const celulas = tp.celulas.map((c: any) => ({ ...c, observado: c.observado ? Date.parse(c.observado) : obs }));
  return { observado: obs, fonte: tp.fonte || "GOES-19 (NOAA)", celulas };
}

/** Cards do painel (ja calculados para a posicao) -> entrada. So avisos futuros que atingem o ponto. */
export function entradaDosCards(c: Cards): Entrada {
  const t = c.tempo?.dados, m = c.mar?.dados, a = c.avisos?.dados, i = c.infra?.dados, s = c.saude?.dados, tp = c.tempestade?.dados;
  const dengue = s?.mosquitos?.doencas?.find((d) => d.chave === "dengue");
  const med = s?.medicamentos;
  return {
    previsao: t?.serie ?? [], dias: t?.dias ?? [],
    mar: m && m.litoral ? { nivel: m.nivel, motivos: m.motivos ?? [], mares: m.mares ?? [] } : null,
    avisos: { fonte: a?.fonte ?? null, proximos: (a?.proximos ?? []).filter((x) => x.atinge) },
    ear: i?.energia?.ear?.pct ?? null,
    agua: i?.agua?.cobertura ? i.agua.agregado_pct ?? null : null,
    combustivel: i?.combustivel?.cobertura ? { lugar: i.combustivel.lugar, semana: i.combustivel.semana, produtos: i.combustivel.produtos ?? [] } : null,
    dengue: dengue ? { nivel: dengue.nivel_nome, nivel_n: dengue.nivel, casos_est: dengue.casos_est, semana: dengue.semana ?? null } : null,
    farmacia: med?.reporta ? { variacao_pct: med.variacao_pct } : null,
    tempestade: tp?.cobertura && Array.isArray(tp.celulas)
      ? { observado: tp.observado ? Date.parse(tp.observado) : Date.now(), fonte: tp.fonte, celulas: tp.celulas } : null,
  };
}

/** Luz pelo card Tempo: por do sol de hoje e o proximo nascer (dias[].nascer/por). */
export function luzDosCards(c: Cards, agora: number): Luz | null {
  const dias = c.tempo?.dados?.dias ?? [];
  const hoje = dias.find((d) => d.dia === diaLocal(agora));
  const por = hoje?.por ? Date.parse(hoje.por) : NaN;
  const nascerHoje = hoje?.nascer ? Date.parse(hoje.nascer) : NaN;
  if (!Number.isFinite(por)) return null;
  const proximoNascer = dias.map((d) => (d.nascer ? Date.parse(d.nascer) : NaN)).find((ms) => Number.isFinite(ms) && ms > agora) ?? NaN;
  return { dia: Number.isFinite(nascerHoje) ? agora >= nascerHoje && agora < por : agora < por, porMs: por, nascerMs: proximoNascer };
}

// --- tarefas feitas (so neste navegador) -----------------------------------------------------------------------------
const CHAVE_FEITO = "sentinela:feito";
export function lerFeito(agora = Date.now()): Record<string, number> {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE_FEITO) || "{}") as Record<string, unknown>;
    const saida: Record<string, number> = {};
    for (const [k, v] of Object.entries(bruto)) if (typeof v === "number" && agora - v < 7 * 24 * H) saida[k] = v;
    return saida;
  } catch { return {}; }
}
export function gravarFeito(feito: Record<string, number>) {
  try { localStorage.setItem(CHAVE_FEITO, JSON.stringify(feito)); } catch { /* sem armazenamento */ }
}
