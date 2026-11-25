// Faixa de numeros de destaque no topo de cada card: 2 a 4 numeros lidos do que o painel ja recebe. Sem regra nova: o NIVEL de
// um numero so aparece quando o backend ja da o nivel daquele bloco (`niveis[bloco]`, a regua unica); nunca se recalcula limiar
// no frontend (AGENTS.md). Onde o backend so da o nivel do card inteiro (Tempo, Mar, Economia) o numero fica neutro, para nao
// rotular a temperatura como "Atencao" por causa de uma chuva. Falta de dado vira "—"; fora da cobertura, a frase da regra 3.
import { hora } from "./formato";
import type { Avisos, Conectividade, EconomiaCard, InfraCard, MarCosta, Nivel, RiscosCard, SaudeCard, TempoCard } from "./tipos";

export interface Numero {
  rotulo: string;
  valor: string;        // ja formatado (pt-BR); "—" quando falta
  prefixo?: string;     // "R$": pequeno, antes do valor
  unidade?: string;     // "°C", "%", "km/h": pequeno, depois do valor
  detalhe?: string;     // uma linha de contexto
  nivel?: Nivel;        // so quando o backend ja da o nivel deste numero
}
/** `aviso`: no lugar dos numeros (fora da cobertura, sem dados). */
export interface Faixa { numeros: Numero[]; aviso?: string }

export interface DadosDaFaixa {
  avisos?: Avisos | null; tempo?: TempoCard | null; mar?: MarCosta | null; riscos?: RiscosCard | null; saude?: SaudeCard | null;
  conectividade?: Conectividade | null; infra?: InfraCard | null; economia?: EconomiaCard | null;
}

export const SEM_COBERTURA = "Fonte não cobre sua região.";
const T = "—";
const num = (v: number | null | undefined, casas = 0) =>
  v == null || !Number.isFinite(v) ? T : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const sinal = (v: number) => (v > 0 ? "+" : "");
const H = 3_600_000;

function avisosFaixa(d: Avisos): Faixa {
  if (!d.cobertura) return { numeros: [], aviso: SEM_COBERTURA };
  const meus = d.ativos.filter((a) => a.atinge === true).length;
  return { numeros: [
    { rotulo: "Atingem você", valor: String(meus), detalhe: d.fonte ?? undefined, nivel: meus > 0 ? d.nivel : undefined },
    { rotulo: "Previstos para você", valor: String(d.proximos.filter((a) => a.atinge === true).length) },
    { rotulo: "No país, longe de você", valor: String(d.longe_no_pais), detalhe: "contexto, não muda o nível" },
  ] };
}

/** O cabecalho do card Tempo ja mostra a temperatura, a sensacao e a grade de medidas (umidade, vento...): a faixa traz so o que
 *  ele nao mostra. Mar segue a mesma regra: a grade "mar-agora" ja tem onda, vento e agua. */
function tempoFaixa(d: TempoCard): Faixa | null {
  if (!d.agora) return null;
  const t0 = Date.parse(d.atualizado);
  const prox = d.serie.filter((p) => { const t = Date.parse(p.t); return t > t0 && t <= t0 + 24 * H; });
  const probs = prox.map((p) => p.chuva_prob).filter((v): v is number => v != null);
  const chuvas = prox.map((p) => p.chuva).filter((v): v is number => v != null);
  const hoje = d.dias[0];
  return { numeros: [
    { rotulo: "Chance de chuva", valor: probs.length ? num(Math.max(...probs)) : T, unidade: probs.length ? "%" : undefined, detalhe: "máxima nas próximas 24 h" },
    { rotulo: "Chuva prevista", valor: chuvas.length ? num(chuvas.reduce((s, v) => s + v, 0), 1) : T, unidade: chuvas.length ? "mm" : undefined, detalhe: "soma das próximas 24 h" },
    { rotulo: "UV máximo", valor: num(d.uv?.max), detalhe: d.uv?.categoria ?? undefined },
    { rotulo: "Máxima de hoje", valor: num(hoje?.max), unidade: hoje?.max == null ? undefined : "°C", detalhe: hoje?.min == null ? undefined : `mínima de ${num(hoje.min)} °C` },
  ] };
}

function marFaixa(d: MarCosta): Faixa | null {
  if (!d.litoral || !d.agora) return null;
  const prox = d.proximas_mares[0];
  return { numeros: [
    { rotulo: "Maré agora", valor: num(d.agora.mare, 2), unidade: d.agora.mare == null ? undefined : "m", detalhe: "em relação ao nível médio" },
    { rotulo: "Próxima maré", valor: prox ? hora(prox.t) : T,
      detalhe: prox ? `${prox.tipo === "alta" ? "Preamar" : "Baixa-mar"}, ${prox.altura >= 0 ? "+" : ""}${num(prox.altura, 2)} m` : undefined },
  ] };
}

function riscosFaixa(d: RiscosCard): Faixa {
  const n = d.niveis ?? {};
  const rec = (d.sismos ?? []).filter((s) => s.horas <= 24);
  const maior = rec.length ? Math.max(...rec.map((s) => s.mag)) : null;
  const inc = d.fogo?.incendios ?? [];
  const perto = (d.desastres?.perto ?? []).filter((e) => e.grau >= 1);
  return { numeros: [
    { rotulo: "Sismos em 24 h", valor: d.sismos ? String(rec.length) : T, detalhe: maior == null ? undefined : `maior M${num(maior, 1)}`, nivel: n.sismos },
    { rotulo: "Incêndios a até 25 km", valor: d.fogo?.ativo ? String(inc.length) : T,
      detalhe: !d.fogo?.ativo ? "fonte não configurada" : inc.length ? `o mais perto a ${num(Math.min(...inc.map((i) => i.km)))} km` : "nenhum nas últimas 24 h", nivel: n.fogo },
    { rotulo: "Alertas GDACS perto", valor: d.desastres ? String(perto.length) : T, detalhe: "laranja ou vermelho, até 500 km", nivel: n.desastres },
  ] };
}

function saudeFaixa(d: SaudeCard): Faixa {
  const n = d.niveis ?? {};
  const m = d.mosquitos;
  const dengue = m?.doencas.find((x) => x.chave === "dengue");
  return { numeros: [
    { rotulo: "Qualidade do ar", valor: num(d.ar?.aqi), unidade: d.ar?.aqi == null ? undefined : "AQI", detalhe: d.ar?.categoria ?? undefined, nivel: n.ar },
    { rotulo: "Sensação máxima", valor: num(d.calor?.sensacao_max), unidade: d.calor?.sensacao_max == null ? undefined : "°C",
      detalhe: d.calor?.categoria ? `calor ${d.calor.categoria}` : undefined, nivel: n.calor },
    { rotulo: "Dengue", valor: !m?.cobertura ? T : dengue?.nivel_nome ?? T, nivel: n.mosquitos,
      detalhe: !m?.cobertura ? SEM_COBERTURA : dengue?.casos_est == null ? undefined : `${num(dengue.casos_est)} casos estimados por semana` },
  ] };
}

function conectividadeFaixa(c: Conectividade | null | undefined, i: InfraCard | null | undefined): Faixa | null {
  if (!c && !i) return null;
  const n = i?.niveis ?? {};
  const dest = c?.agora?.destinos ?? [];
  const ok = dest.filter((x) => x.ms != null && !x.erro).length;
  const gasolina = i?.combustivel?.produtos?.find((p) => /gasolina/i.test(p.nome));
  const e = i?.energia, a = i?.agua;
  return { numeros: [
    { rotulo: "Destinos respondendo", valor: dest.length ? `${ok}/${dest.length}` : T, detalhe: "medidos do servidor do Sentinela" },
    { rotulo: "Energia vs. programado", valor: e?.cobertura ? num(e.razao_pct) : T, unidade: e?.cobertura && e.razao_pct != null ? "%" : undefined,
      detalhe: e && !e.cobertura ? SEM_COBERTURA : e?.area_nome ?? undefined, nivel: n.energia },
    { rotulo: "Reservatórios", valor: a?.cobertura ? num(a.agregado_pct) : T, unidade: a?.cobertura && a.agregado_pct != null ? "%" : undefined,
      detalhe: a && !a.cobertura ? SEM_COBERTURA : a?.principal ?? undefined, nivel: n.agua },
    { rotulo: "Gasolina", prefixo: gasolina ? "R$" : undefined, valor: gasolina ? num(gasolina.preco, 2) : T,
      detalhe: gasolina?.variacao_pct == null ? i?.combustivel && !i.combustivel.cobertura ? SEM_COBERTURA : undefined
        : `${sinal(gasolina.variacao_pct)}${num(gasolina.variacao_pct, 1)}% na semana`, nivel: n.combustivel },
  ] };
}

function economiaFaixa(d: EconomiaCard): Faixa | null {
  const m = d.macro;
  if (!m) return null;
  if (!m.cobertura) return { numeros: [], aviso: SEM_COBERTURA };
  const dol = m.dolar;
  return { numeros: [
    { rotulo: "Dólar", prefixo: dol ? "R$" : undefined, valor: num(dol?.valor, 2),
      detalhe: dol?.variacao_dia == null ? undefined : `${sinal(dol.variacao_dia)}${num(dol.variacao_dia, 2)}% no dia` },
    { rotulo: "Selic", valor: num(m.selic, 2), unidade: m.selic == null ? undefined : "%" },
    { rotulo: "IPCA em 12 meses", valor: num(m.ipca_12m, 2), unidade: m.ipca_12m == null ? undefined : "%", detalhe: m.ipca_12m_mes },
  ] };
}

/** A faixa do card `chave` (chave do setor), ou null quando o card nao tem faixa (Noticias, Trafego aereo) ou ainda nao ha dado. */
export function faixaDoSetor(chave: string, c: DadosDaFaixa): Faixa | null {
  const f = ((): Faixa | null => {
    switch (chave) {
      case "avisos": return c.avisos ? avisosFaixa(c.avisos) : null;
      case "clima": return c.tempo ? tempoFaixa(c.tempo) : null;
      case "mar": return c.mar ? marFaixa(c.mar) : null;
      case "riscos": return c.riscos ? riscosFaixa(c.riscos) : null;
      case "saude": return c.saude ? saudeFaixa(c.saude) : null;
      case "conectividade": return conectividadeFaixa(c.conectividade, c.infra);
      case "economia": return c.economia ? economiaFaixa(c.economia) : null;
      default: return null;
    }
  })();
  // todos vazios: uma linha so no lugar de quatro "—"
  if (f && f.numeros.length && f.numeros.every((x) => x.valor === T)) return { numeros: [], aviso: "Sem dados no momento." };
  return f;
}
