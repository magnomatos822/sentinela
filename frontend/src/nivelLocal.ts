// Cards calculados para a posicao do usuario substituem o que o backend coletou no ponto fixo (AGENTS.md,
// regras 5 e 8): o nivel e o resumo do card mudam, e o nivel geral do painel e recalculado.
import { resumoAvisos } from "./avisos";
import { distKm } from "./geo";
import type { Avisos, Conectividade, EconomiaCard, Estado, InfraCard, MarCosta, Nivel, NoticiasCard, Ponto, RiscosCard, SaudeCard, Tempestade, TempoCard } from "./tipos";
import { ROTULO } from "./tipos";

export interface Substituto {
  nivel: Nivel;
  resumo: string;
  oculto?: boolean; // o card nao se aplica a este usuario (ex.: mar longe da costa): sai da barra e da visao geral
}

export function deAvisos(av: Avisos | null): Substituto | null {
  return av && { nivel: av.cobertura ? av.nivel : null, resumo: resumoAvisos(av) };
}

export function resumoSaude(a: SaudeCard): string {
  const partes: string[] = [];
  if (a.ar?.aqi != null && a.ar.categoria) partes.push(`Ar ${a.ar.categoria.toLowerCase()} (AQI ${a.ar.aqi})`);
  if (a.fumaca?.provavel) partes.push("fumaça provável");
  const oficial = a.calor_oficial?.cobertura && a.calor_oficial.nivel ? a.calor_oficial : null;
  if (oficial) partes.push(`protocolo de calor: ${oficial.nivel_nome}`);   // mesmo texto de saude.resumo no backend
  else if (a.calor && a.calor.risco >= 1) partes.push(`calor ${a.calor.categoria}`);
  const doencas = a.mosquitos?.doencas ?? [];
  const d = doencas.find((x) => x.chave === "dengue") ?? doencas[0];
  if (d) partes.push(`${d.nome.toLowerCase()} ${d.nivel_nome}`);
  const med = a.medicamentos;
  if (med?.reporta && med.variacao_pct !== null && med.variacao_pct <= -20) partes.push(`farmácia municipal com ${Math.abs(med.variacao_pct).toFixed(0)}% menos produtos`);
  const meus = a.surtos?.lista.filter((s) => s.seu_pais && s.recente).length ?? 0;
  if (meus) partes.push(`${meus} surto(s) recente(s) no seu país`);
  return partes.join(" · ") || "Sem dados de saúde para este ponto";
}

export function resumoRiscos(r: RiscosCard): string {
  const partes: string[] = [];
  if (r.sismos) partes.push(`${r.sismos.filter((s) => s.horas <= 24).length} sismo(s) em 24 h`);
  if (r.fogo?.ativo) {
    const n = r.fogo.incendios?.length ?? 0;
    partes.push(n ? `${n} incêndio(s) a até 25 km` : "nenhum incêndio a até 25 km");
  }
  if (r.chuva?.max_24h) partes.push(`chuva ${r.chuva.max_24h.toFixed(0)} mm em 24 h (Cemaden)`);
  if (r.desastres) {
    const sev = r.desastres.perto.filter((e) => e.grau >= 1).length;
    partes.push(sev ? `${sev} alerta(s) GDACS perto de você` : "nenhum alerta GDACS perto de você");
  }
  return partes.join(" · ") || "Sem dados de riscos naturais para este ponto";
}

export const deSaude = (a: SaudeCard | null): Substituto | null => a && { nivel: a.nivel, resumo: resumoSaude(a) };
export const deRiscos = (r: RiscosCard | null): Substituto | null => r && { nivel: r.nivel, resumo: resumoRiscos(r) };

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function resumoTempo(t: TempoCard): string {
  const a = t.agora;
  const partes: string[] = [];
  if (a.temp !== null) partes.push(`${a.temp.toFixed(0)} °C${a.condicao ? ` (${a.condicao.toLowerCase()})` : ""}`);
  if (a.temp !== null && a.sensacao !== null && Math.abs(a.sensacao - a.temp) >= 2) partes.push(`sensação ${a.sensacao.toFixed(0)} °C`);
  const hoje = t.dias[0];
  if (hoje?.min != null && hoje.max != null) partes.push(`hoje ${hoje.min.toFixed(0)}–${hoje.max.toFixed(0)} °C`);
  if (hoje?.chuva_prob != null) partes.push(`chuva ${hoje.chuva_prob.toFixed(0)}%`);
  return partes.join(" · ") || "Sem previsão do tempo para este ponto";
}

/** Resposta sem `agora` (malformada) nao substitui nada: fica o card do backend. */
export function deTempo(t: TempoCard | null, tp: Tempestade | null = null): Substituto | null {
  if (!t?.agora) return null;
  // tempestade com raios (observada, GOES-19) soma ao nivel do Tempo; a frase vai na frente do resumo
  const tem = tp?.cobertura && (tp.nivel ?? 0) > 0;
  const nivel = tem ? (Math.max(t.nivel ?? 0, tp!.nivel as number) as Nivel) : t.nivel;
  return { nivel, resumo: tem && tp!.motivos[0] ? `${tp!.motivos[0].charAt(0).toUpperCase()}${tp!.motivos[0].slice(1)} · ${resumoTempo(t)}` : resumoTempo(t) };
}

/** Espelho de infraestrutura.resumo no backend. */
export function resumoInfra(i: InfraCard): string {
  const partes: string[] = [];
  const e = i.energia;
  const a = i.agua;
  if (e?.cobertura && e.razao_pct != null) partes.push(e.queda ? `energia ${e.area} ${e.razao_pct}% da programada` : `energia ${e.area} normal`);
  if (a?.cobertura && a.agregado_pct != null) partes.push(`reservatórios ${a.agregado_pct.toFixed(0)}%`);
  const gas = i.combustivel?.produtos?.find((p) => p.nome === "Gasolina comum");
  if (gas) partes.push(`gasolina R$ ${gas.preco.toFixed(2).replace(".", ",")}`);
  if (e && !e.cobertura) partes.push("energia e água: fontes só cobrem o Brasil");
  return partes.join(" · ");
}

/** Conectividade: nivel e resumo da rede ja vem calculados para o ponto pelo backend (precisa da medida da rede);
 * energia e agua (mesmo card) somam ao nivel e ao resumo. */
export function deConectividade(c: Conectividade | null, infra: InfraCard | null = null): Substituto | null {
  if (!c?.agora || !c.resumo) return null;
  const extra = infra ? resumoInfra(infra) : "";
  const niveis = [c.nivel, infra?.nivel ?? null].filter((n): n is Exclude<Nivel, null> => n !== null);
  return { nivel: niveis.length ? (Math.max(...niveis) as Nivel) : null, resumo: extra ? `${c.resumo} · ${extra}` : c.resumo };
}

export function resumoMar(m: MarCosta): string {
  if (!m.litoral) return "Longe do mar: não se aplica";
  const partes: string[] = [];
  if (m.agora?.onda != null) partes.push(`ondas ${m.agora.onda.toFixed(1)} m`);
  const prox = m.proximas_mares[0];
  if (prox) partes.push(`${prox.tipo === "alta" ? "preamar" : "baixa-mar"} ${hora(prox.t)} (${prox.altura >= 0 ? "+" : ""}${prox.altura.toFixed(1)} m)`);
  if (m.agora?.agua != null) partes.push(`água ${m.agora.agua.toFixed(0)} °C`);
  if (m.sizigia?.ativa) partes.push("maré de sizígia");
  return partes.join(" · ");
}

export function deMar(m: MarCosta | null): Substituto | null {
  return m && { nivel: m.litoral ? m.nivel : null, resumo: resumoMar(m), oculto: !m.litoral };
}

/** Espelho de noticias.resumo no backend. Noticias sao informativas: o nivel vem sempre VERDE. */
export function resumoNoticias(n: NoticiasCard): string {
  const partes: string[] = [];
  const c = n.cidade;
  if (c?.cobertura) {
    const crise = c.itens.filter((i) => i.categorias.length).length;
    partes.push(`${c.lugar}: ${c.itens.length} notícia(s)${crise ? `, ${crise} com sinal de crise` : ""}`);
  }
  if (n.mundo) partes.push(`mundo: ${n.mundo.itens.length} sinal(is) de crise`);
  return partes.join(" · ") || "Sem notícias para este ponto";
}

export const deNoticias = (n: NoticiasCard | null): Substituto | null => n && { nivel: n.nivel, resumo: resumoNoticias(n) };

/** Espelho de economia.resumo no backend. */
export function resumoEconomia(e: EconomiaCard): string {
  const partes: string[] = [];
  const d = e.macro?.dolar;
  if (d) partes.push(`Dólar R$ ${d.valor.toFixed(2)}${d.variacao_dia != null ? ` (${d.variacao_dia > 0 ? "+" : ""}${d.variacao_dia.toFixed(2)}% no dia)` : ""}`);
  const top = e.cesta?.mais_subiram?.[0];
  if (top) partes.push(`${top.nome.toLowerCase()} ${top.acum_12m > 0 ? "+" : ""}${top.acum_12m.toFixed(0)}% em 12 meses`);
  const casa = e.cadeia?.elos.find((x) => x.camada === "casa");
  partes.push(casa && casa.estado > 0 ? "pagamentos com alerta" : "pagamentos normais");
  return partes.join(" · ");
}

export const deEconomia = (e: EconomiaCard | null): Substituto | null => (e?.cadeia ? { nivel: e.nivel, resumo: resumoEconomia(e) } : null);

/** Card por posicao sem resposta (ainda carregando ou fonte fora) num ponto que nao e o do servidor: sem nivel, nunca o
 *  do .env. */
export const AGUARDANDO_LUGAR = "Ainda sem dados deste lugar.";

/** Ponto do usuario longe do ponto de coleta do servidor (mais de 1 km): o card do backend e de outro lugar. */
export function outroPonto(estado: Estado, ponto: Ponto | null): boolean {
  return !!ponto && distKm(ponto, estado.local) > 1;
}

/** Troca o card do backend (ponto fixo do servidor) pelo calculado na posicao do usuario. Com `porPonto` (o usuario esta
 *  em outro lugar, `outroPonto`), card de `subs` ainda sem resposta fica sem nivel em vez de mostrar o do servidor
 *  (AGENTS.md regra 3: nunca dado de outro lugar como se fosse local). */
export function ajustarEstado(estado: Estado, subs: Record<string, Substituto | null>, porPonto = false): Estado {
  if (!porPonto && !Object.values(subs).some(Boolean)) return estado;
  const setores = estado.setores
    .filter((s) => !subs[s.chave]?.oculto)
    .map((s) => {
      const novo = subs[s.chave];
      if (novo) return { ...s, nivel: novo.nivel, rotulo: ROTULO[String(novo.nivel)], resumo: novo.resumo };
      if (porPonto && s.chave in subs) return { ...s, nivel: null, rotulo: ROTULO["null"], resumo: AGUARDANDO_LUGAR, detalhes: [], radar: null };
      return s;
    });
  const niveis = setores.map((s) => s.nivel).filter((n): n is Exclude<Nivel, null> => n !== null);
  return { ...estado, setores, geral: niveis.length ? (Math.max(...niveis) as Nivel) : null };
}
