// Visao geral estrategica: briefing (por que o nivel), proximas 48 h, matriz de dominios, saude das fontes e
// "desde sua ultima visita". Tudo a partir dos cards ja calculados para a posicao do usuario.
import type { TarefaAdiante } from "./adiante";
import type { Periodico } from "./api";
import { servicosEmCrise } from "./servicos";
import type { Alagamentos, Avisos, Conectividade, EconomiaCard, Estado, InfraCard, MarCosta, Nivel, NoticiasCard, RiscosCard, SaudeCard, Tempestade, TempoCard, Tendencias } from "./tipos";
import { ALERTA, ATENCAO, NORMAL, PERIGO, nivelAviso } from "./tipos";

export interface Cards {
  avisos?: Periodico<Avisos>;
  tempo?: Periodico<TempoCard>;
  saude?: Periodico<SaudeCard>;
  riscos?: Periodico<RiscosCard>;
  mar?: Periodico<MarCosta>;
  conectividade?: Periodico<Conectividade>;
  infra?: Periodico<InfraCard>;
  noticias?: Periodico<NoticiasCard>;
  tendencias?: Periodico<Tendencias>;
  economia?: Periodico<EconomiaCard>;
  tempestade?: Periodico<Tempestade>;
  alagamentos?: Periodico<Alagamentos>;
}

/** Resposta sem a estrutura esperada (ex.: {} de um servidor com problema) conta como "sem dados", nao quebra a tela. */
export function validos(c: Cards): Cards {
  const ok: Record<keyof Cards, (d: never) => boolean> = {
    avisos: (d: Avisos) => Array.isArray(d.ativos), tempo: (d: TempoCard) => !!d.agora && Array.isArray(d.serie),
    saude: (d: SaudeCard) => !!d.erros, riscos: (d: RiscosCard) => !!d.erros && Array.isArray(d.motivos),
    mar: (d: MarCosta) => Array.isArray(d.serie), conectividade: (d: Conectividade) => !!d.historico,
    infra: (d: InfraCard) => !!d.erros, noticias: (d: NoticiasCard) => !!d.erros && Array.isArray(d.linha),
    tendencias: (d: Tendencias) => !!d.erros,
    economia: (d: EconomiaCard) => !!d.erros && !!d.cadeia,
    tempestade: (d: Tempestade) => Array.isArray(d.celulas) && Array.isArray(d.motivos),
    alagamentos: (d: Alagamentos) => Array.isArray(d.pontos) && Array.isArray(d.areas),
  };
  const saida: Cards = {};
  for (const k of Object.keys(c) as (keyof Cards)[]) {
    const p = c[k];
    if (p) saida[k] = (p.dados && !ok[k](p.dados as never) ? { ...p, dados: null } : p) as never;
  }
  return saida;
}

// --- V1: por que este nivel ------------------------------------------------------------------
/** Camada do mapa de situacao que mostra o motivo ("Ver no mapa"); `alvo` = id do aviso oficial. So por ligacao exata
 *  (id do aviso, card de origem ou bloco do backend em `motivos_bloco`), nunca procurando palavras no texto. */
export type CamadaMotivo = "avisos" | "tempestade" | "fogo" | "sismos" | "desastres" | "vias";
export interface Motivo { nivel: number; texto: string; card: string; fonte: string; camada?: CamadaMotivo; alvo?: string }
/** Pedido de "Ver no mapa": `n` cresce a cada clique, para o mesmo botao funcionar de novo. */
export interface FocoMapa { camada: CamadaMotivo; alvo?: string; n: number }

const maiusc = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** Bloco do backend (mesma chave de BLOCOS em riscos.py e infraestrutura.py) -> camada do mapa. */
const CAMADA_DO_BLOCO: Record<string, CamadaMotivo> = { fogo: "fogo", sismos: "sismos", desastres: "desastres", vias: "vias" };
/** Camada de um motivo de card de blocos: o texto e o mesmo de `motivos_bloco` (avaliar so junta os textos por bloco). */
const camadaPorBloco = (texto: string, mb: { bloco: string; texto: string }[] | undefined): CamadaMotivo | undefined =>
  CAMADA_DO_BLOCO[mb?.find((x) => x.texto === texto)?.bloco ?? ""];

export function motivos(estado: Estado, c: Cards): Motivo[] {
  const lista: Motivo[] = [];
  const add = (nivel: Nivel | undefined, textos: string[] | undefined, card: string, fonte: string,
    camada: (t: string) => CamadaMotivo | undefined = () => undefined) => {
    if (!nivel) return;
    for (const t of textos ?? []) {
      const cm = camada(t);
      lista.push({ nivel, texto: maiusc(t), card, fonte, ...(cm ? { camada: cm } : {}) });
    }
  };
  const av = c.avisos?.dados;
  for (const a of av?.ativos?.filter((x) => x.atinge) ?? []) {
    lista.push({ nivel: Math.max(ATENCAO, nivelAviso(a.grau)), texto: `${a.evento} (${a.severidade}) na sua localização`, card: "avisos", fonte: a.fonte,
      camada: "avisos", alvo: a.id });
  }
  add(c.tempo?.dados?.nivel, c.tempo?.dados?.motivos, "clima", "Open-Meteo");
  if (c.tempestade?.dados?.cobertura) add(c.tempestade.dados.nivel, c.tempestade.dados.motivos, "clima", c.tempestade.dados.fonte, () => "tempestade");
  add(c.saude?.dados?.nivel, c.saude?.dados?.motivos, "saude", "várias (card Saúde)");
  const rk = c.riscos?.dados, inf = c.infra?.dados;
  add(rk?.nivel, rk?.motivos, "riscos", "várias (card Riscos)", (t) => camadaPorBloco(t, rk?.motivos_bloco));
  if (c.mar?.dados?.litoral) add(c.mar.dados.nivel, c.mar.dados.motivos, "mar", "Open-Meteo Marine");
  add(inf?.nivel, inf?.motivos, "conectividade", "ONS/ANA", (t) => camadaPorBloco(t, inf?.motivos_bloco));
  add(c.economia?.dados?.nivel, c.economia?.dados?.motivos, "economia", "IBGE, BCB, maquininhas e imprensa");
  const con = c.conectividade?.dados;
  if (con?.nivel) lista.push({ nivel: con.nivel, texto: `Internet: ${con.resumo ?? "problema detectado"}`, card: "conectividade", fonte: "medida própria/IODA" });
  // cards que so existem no backend (ponto fixo): voos, economia
  for (const s of estado.setores.filter((x) => (x.chave === "voos" || (x.chave === "economia" && !c.economia?.dados)) && x.nivel)) {
    lista.push({ nivel: s.nivel!, texto: s.resumo, card: s.chave, fonte: "coleta de 15 min" });
  }
  return lista.sort((a, b) => b.nivel - a.nivel);
}

export interface Acao { texto: string; card: string; nivel: number }

/** Ate 3 coisas a fazer agora: recomendacoes de saude com nivel e servicos essenciais em atencao.
 *  As acoes das falhas em cadeia ficam na propria cadeia (FalhasEmCadeia) e nao se repetem aqui. */
export function acoes(c: Cards): Acao[] {
  const recs = (c.saude?.dados?.recomendacoes ?? []).filter((r) => r.nivel >= 1)
    .map((r) => ({ texto: r.texto, card: r.card === "saude" ? "saude" : r.card, nivel: r.nivel }));
  const serv = servicosEmCrise(c.infra?.dados ?? null, c.conectividade?.dados ?? null, c.saude?.dados ?? null)
    .filter((l) => l.estado === "n1" || l.estado === "n2" || l.estado === "n3")
    .map((l) => ({ texto: `${l.servico}: ${l.texto}`, card: l.card ?? "conectividade", nivel: Number(l.estado.slice(1)) }));
  return [...serv, ...recs].sort((a, b) => b.nivel - a.nivel).slice(0, 3);
}

/** Uma lista so de acoes (coluna Alertas e acoes): primeiro o que a condicao medida pede agora (recomendacoes, da mais
 *  grave), depois as tarefas do Prepare-se. Mesmo texto nunca aparece duas vezes. Servico fora do ar e estado, nao
 *  acao: vai para o bloco Status (status.ts). As acoes da falha em cadeia ficam junto do efeito que as explica. */
export function planoDeAcao(c: Cards, preparo: TarefaAdiante[], max = 6): TarefaAdiante[] {
  const recs = (c.saude?.dados?.recomendacoes ?? []).filter((r) => r.nivel >= 1).sort((a, b) => b.nivel - a.nivel);
  const agir: TarefaAdiante[] = recs.map((a) => ({ id: `agir:${a.card}:${a.texto}`, texto: a.texto, card: a.card,
    de: `Agir agora · ${ROTULO_NIVEL[a.nivel] ?? "Atenção"}`, horizonte: "agora", ate: null }));
  const vistos = new Set<string>();
  const chave = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  return [...agir, ...preparo].filter((t) => !vistos.has(chave(t.texto)) && !!vistos.add(chave(t.texto))).slice(0, max);
}
const ROTULO_NIVEL: Record<number, string> = { 1: "Atenção", 2: "Alerta", 3: "Perigo" };

// --- V2: proximas 48 h -----------------------------------------------------------------------
export interface Evento { ini: number; fim: number | null; nivel: number; rotulo: string; detalhe: string; card: string }

// limiares de destaque na linha do tempo (espelham backend/app/config.py: LIMIAR, MAR_RESSACA_M, AMB_AQI)
const CHUVA_FORTE_MM_H = 10;
const RAJADA_KMH = 60;
const ONDA_RESSACA_M = 2.5;
const AQI_SENSIVEIS = 101;
const MAX_EVENTOS = 12;

/** Horas seguidas acima do limiar viram um evento com o pico. */
function trechos<T extends { t: string }>(serie: T[], valor: (p: T) => number | null, limiar: number, de: number, ate: number) {
  const saida: { ini: number; fim: number; pico: number }[] = [];
  for (const p of serie) {
    const t = Date.parse(p.t);
    const v = valor(p);
    if (t < de || t > ate || v === null || v < limiar) continue;
    const ult = saida[saida.length - 1];
    if (ult && t - ult.fim <= 3_600_000) { ult.fim = t; ult.pico = Math.max(ult.pico, v); } else saida.push({ ini: t, fim: t, pico: v });
  }
  return saida;
}

/** "ter 21:00": dia da semana abreviado e hora, sem pontuacao no meio. */
export const diaHora = (t: number) =>
  `${new Date(t).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")} ${new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;

export function eventos48h(c: Cards, agora: number): Evento[] {
  // tempestade a caminho, com ou sem raios (observada pelo satelite): a chegada prevista vira evento
  const tp = c.tempestade?.dados;
  const chegando = tp?.cobertura ? tp.celulas.find((x) => x.chega && x.eta_min != null) : null;
  const evTempestade: Evento[] = chegando ? [{ ini: agora + (chegando.eta_min as number) * 60_000, fim: null, nivel: Math.max(1, tp!.nivel ?? 1),
    rotulo: chegando.com_raios === false ? "Tempestade (chuva forte, sem raios)" : "Tempestade com raios", detalhe: `${chegando.intensidade}, vindo de ${chegando.de}${chegando.vel_kmh ? ` a ${chegando.vel_kmh} km/h` : ""}`, card: "clima" }] : [];
  const ate = agora + 48 * 3_600_000;
  const ev: Evento[] = [];
  const hora = (t: number) => diaHora(t);
  for (const a of [...(c.avisos?.dados?.ativos ?? []), ...(c.avisos?.dados?.proximos ?? [])].filter((x) => x?.atinge)) {
    const ini = Math.max(agora, a.inicio ? Date.parse(a.inicio) : agora);
    if (ini > ate) continue;
    ev.push({ ini, fim: a.fim ? Math.min(ate, Date.parse(a.fim)) : null, nivel: Math.max(ATENCAO, nivelAviso(a.grau)), rotulo: `Aviso de ${a.evento}`,
      detalhe: `${a.fonte}, ${a.severidade}${a.fim ? `, até ${hora(Date.parse(a.fim))}` : ""}`, card: "avisos" });
  }
  const serie = Array.isArray(c.tempo?.dados?.serie) ? c.tempo!.dados!.serie : [];
  for (const x of trechos(serie, (p) => p.chuva, CHUVA_FORTE_MM_H, agora, ate)) {
    ev.push({ ini: x.ini, fim: x.fim > x.ini ? x.fim : null, nivel: 1, rotulo: "Chuva forte", detalhe: `até ${x.pico.toFixed(0)} mm/h`, card: "clima" });
  }
  for (const x of trechos(serie, (p) => p.rajada, RAJADA_KMH, agora, ate)) {
    ev.push({ ini: x.ini, fim: x.fim > x.ini ? x.fim : null, nivel: x.pico >= 90 ? 2 : 1, rotulo: "Rajadas", detalhe: `até ${x.pico.toFixed(0)} km/h`, card: "clima" });
  }
  const ar = c.saude?.dados?.ar?.pico;
  if (ar && ar.aqi >= AQI_SENSIVEIS && Date.parse(ar.t) <= ate) {   // previsao: no maximo Alerta
    ev.push({ ini: Date.parse(ar.t), fim: null, nivel: ar.aqi >= 151 ? ALERTA : ATENCAO, rotulo: "Pico de poluição", detalhe: `AQI ${ar.aqi.toFixed(0)} (${ar.categoria})`, card: "saude" });
  }
  const calor = c.saude?.dados?.calor;
  if (calor && calor.risco >= 2 && calor.dia_sensacao) {
    const t = Math.max(agora, Date.parse(`${calor.dia_sensacao}T15:00:00`));
    if (t <= ate) ev.push({ ini: t, fim: null, nivel: calor.risco >= 3 ? ALERTA : ATENCAO, rotulo: `Calor ${calor.categoria}`,
      detalhe: calor.sensacao_max !== null ? `sensação até ${calor.sensacao_max.toFixed(0)} °C` : "", card: "saude" });
  }
  const mar = c.mar?.dados;
  if (mar?.litoral) {
    for (const x of trechos(mar.serie ?? [], (p) => p.onda, ONDA_RESSACA_M, agora, ate)) {
      ev.push({ ini: x.ini, fim: x.fim > x.ini ? x.fim : null, nivel: x.pico >= 4 ? 2 : 1, rotulo: "Ressaca", detalhe: `ondas até ${x.pico.toFixed(1)} m`, card: "mar" });
    }
    const altas = (mar.proximas_mares ?? []).filter((m) => m.tipo === "alta" && Date.parse(m.t) <= ate);
    const maior = altas.reduce<typeof altas[number] | null>((a, m) => (!a || m.altura > a.altura ? m : a), null);
    if (maior) ev.push({ ini: Date.parse(maior.t), fim: null, nivel: 0, rotulo: mar.sizigia?.ativa ? "Maior preamar (sizígia)" : "Maior preamar",
      detalhe: `${maior.altura >= 0 ? "+" : ""}${maior.altura.toFixed(1)} m`, card: "mar" });
  }
  ev.push(...evTempestade);
  return ev.sort((a, b) => b.nivel - a.nivel || a.ini - b.ini).slice(0, MAX_EVENTOS).sort((a, b) => a.ini - b.ini);
}

// --- V3: matriz de dominios ------------------------------------------------------------------
export interface Dominio {
  chave: string; // card de destino
  nome: string;
  nivel: Nivel;
  valor: string; // numero-chave
  detalhe: string;
  tendencia?: "sobe" | "desce" | "estavel";
  atualizado: string | null;
  fora?: string | null; // fonte com erro
  historico?: string; // chave no /api/historico
}

const n0 = (v: number | null | undefined, casas = 0) => (v == null ? "—" : v.toFixed(casas).replace(".", ","));

export function dominios(estado: Estado, c: Cards): Dominio[] {
  const setor = (k: string) => estado.setores.find((s) => s.chave === k);
  const lista: Dominio[] = [];
  const av = c.avisos?.dados;
  const atinge = av?.ativos?.filter((a) => a.atinge).length ?? 0;
  lista.push({ chave: "avisos", nome: "Alertas oficiais", nivel: setor("avisos")?.nivel ?? null, valor: av ? String(atinge) : "—",
    detalhe: av ? (av.cobertura ? `aviso(s) na sua localização · ${av.fonte ?? ""}` : "fonte não cobre sua região") : "carregando",
    atualizado: av?.atualizado ?? null, fora: c.avisos?.erro ?? av?.erro, historico: "avisos" });
  const t = c.tempo?.dados;
  lista.push({ chave: "clima", nome: "Tempo", nivel: setor("clima")?.nivel ?? null, valor: t?.agora ? `${n0(t.agora.sensacao)} °C` : "—",
    detalhe: t?.agora ? `sensação · ${t.agora.condicao?.toLowerCase() ?? ""}` : "carregando", atualizado: t?.atualizado ?? null,
    fora: c.tempo?.erro, historico: "clima" });
  const s = c.saude?.dados;
  if (s?.ar?.aqi != null) lista.push({ chave: "saude", nome: "Qualidade do ar", nivel: s.ar.aqi >= 201 ? PERIGO : s.ar.aqi >= 151 ? ALERTA : s.ar.aqi >= 101 ? ATENCAO : NORMAL,
    valor: String(s.ar.aqi), detalhe: `AQI · ${s.ar.categoria?.toLowerCase() ?? ""}`, atualizado: s.atualizado, fora: s.erros?.ar });
  const dengue = s?.mosquitos?.doencas?.find((d) => d.chave === "dengue");
  // calor: o protocolo municipal (quando cobre o ponto) manda no lugar da regra generica da previsao
  const oficial = s?.calor_oficial?.cobertura && s.calor_oficial.nivel ? s.calor_oficial : null;
  const calorForte = oficial ? (oficial.nivel! >= 3 ? `calor: ${oficial.nivel_nome}` : null)
    : s?.calor && s.calor.risco >= 2 ? `calor ${s.calor.categoria}` : null;
  const calorFraco = oficial ? (oficial.nivel! < 3 ? `calor: ${oficial.nivel_nome}` : null)
    : s?.calor && s.calor.risco === 1 ? `calor ${s.calor.categoria}` : null;
  lista.push({ chave: "saude", nome: "Saúde", nivel: setor("saude")?.nivel ?? null,
    // o numero-chave e o que mais pesa: calor alto/extremo, senao o nivel da dengue
    valor: calorForte ?? (dengue ? `dengue ${dengue.nivel_nome}` : "—"),
    detalhe: [dengue && !calorForte ? null : dengue && `dengue ${dengue.nivel_nome}`,
      dengue?.rt != null ? `Rt ${n0(dengue.rt, 2)}` : null, calorFraco]
      .filter(Boolean).join(" · ") || (s ? "sem alerta de saúde" : "carregando"),
    tendencia: !calorForte && dengue?.rt != null ? (dengue.rt > 1.05 ? "sobe" : dengue.rt < 0.95 ? "desce" : "estavel") : undefined,
    atualizado: s?.atualizado ?? null, fora: c.saude?.erro, historico: "saude" });
  const m = c.mar?.dados;
  if (!m || m.litoral) lista.push({ chave: "mar", nome: "Mar e costa", nivel: setor("mar")?.nivel ?? null, valor: m?.agora?.onda != null ? `${n0(m.agora.onda, 1)} m` : "—",
    detalhe: m ? `ondas${m.sizigia?.ativa ? " · sizígia" : ""}` : "carregando", atualizado: m?.atualizado ?? null, fora: c.mar?.erro, historico: "mar" });
  const r = c.riscos?.dados;
  lista.push({ chave: "riscos", nome: "Riscos naturais", nivel: setor("riscos")?.nivel ?? null, valor: r?.motivos ? String(r.motivos.length) : "—",
    detalhe: r?.motivos ? (r.motivos.length ? "ocorrência(s) que pesam no nível" : "nada perto de você") : "carregando",
    atualizado: r?.atualizado ?? null, fora: c.riscos?.erro, historico: "riscos" });
  const e = c.infra?.dados?.energia;
  if (e?.cobertura) lista.push({ chave: "conectividade", nome: "Energia elétrica", nivel: Math.max(e.queda ?? 0, e.ear && e.ear.pct < 25 ? 1 : 0) as Nivel, valor: e.razao_pct != null ? `${e.razao_pct}%` : "—",
    detalhe: `da carga programada (${e.area_nome})${e.ear ? ` · reservatórios ${n0(e.ear.pct)}%` : ""}`
      + (e.ear?.variacao_30d != null ? ` (${e.ear.variacao_30d > 0 ? "▲" : "▼"}${n0(Math.abs(e.ear.variacao_30d), 1)} p.p. em 30 dias)` : ""),
    atualizado: e.ultimo ?? null, fora: c.infra?.dados?.erros?.energia });
  const a = c.infra?.dados?.agua;
  if (a?.cobertura && a.agregado_pct != null) lista.push({ chave: "conectividade", nome: "Água (reservatórios)", nivel: a.agregado_pct < 20 ? 1 : 0,
    valor: `${n0(a.agregado_pct)}%`, detalhe: `do volume a até ${a.raio_km} km`, atualizado: c.infra?.dados?.atualizado ?? null, fora: c.infra?.dados?.erros?.agua });
  const cb = c.infra?.dados?.combustivel;
  const gas = cb?.cobertura ? cb.produtos?.find((x) => x.nome === "Gasolina comum") : undefined;
  if (gas) {
    const alta = (cb!.produtos ?? []).some((x) => x.alerta && (x.variacao_pct ?? 0) >= 10);
    lista.push({ chave: "conectividade", nome: "Combustível", nivel: alta ? 1 : 0, valor: `R$ ${n0(gas.preco, 2)}`,
      detalhe: `gasolina em ${cb!.lugar}${gas.variacao_pct != null ? ` · ${gas.variacao_pct > 0 ? "+" : ""}${n0(gas.variacao_pct, 1)}% em ${gas.semanas} sem.` : ""}`,
      tendencia: gas.variacao_pct != null ? (gas.variacao_pct > 1 ? "sobe" : gas.variacao_pct < -1 ? "desce" : "estavel") : undefined,
      atualizado: c.infra?.dados?.atualizado ?? null, fora: c.infra?.dados?.erros?.combustivel });
  }
  const al = c.infra?.dados?.alimentos;
  if (al?.cobertura && al.ultimo) lista.push({ chave: "conectividade", nome: "Preço dos alimentos", nivel: 0,
    valor: `${al.ultimo.variacao > 0 ? "+" : ""}${n0(al.ultimo.variacao, 2)}%`, detalhe: `${al.ultimo.nome} · ${al.propria ? al.area : "Brasil"} (IPCA)`,
    tendencia: al.ultimo.variacao > 0.3 ? "sobe" : al.ultimo.variacao < -0.3 ? "desce" : "estavel", atualizado: c.infra?.dados?.atualizado ?? null,
    fora: c.infra?.dados?.erros?.alimentos });
  const vi = c.infra?.dados?.vias;
  if (vi?.ativo) lista.push({ chave: "conectividade", nome: "Vias e trânsito",
    nivel: (vi.alagamentos ?? 0) > 0 || (vi.interdicoes_novas ?? 0) >= 3 ? 1 : 0, valor: String(vi.interdicoes_novas ?? 0),
    detalhe: `interdição(ões) nova(s) em 6 h${vi.alagamentos ? ` · ${vi.alagamentos} alagamento(s)` : ""} · ${vi.total ?? 0} ocorrência(s) a até ${vi.raio_km} km`,
    atualizado: c.infra?.dados?.atualizado ?? null, fora: c.infra?.dados?.erros?.vias });
  const con = c.conectividade?.dados;
  const reg = con?.regional?.find((x) => x.estado);
  lista.push({ chave: "conectividade", nome: "Internet", nivel: con?.nivel ?? setor("conectividade")?.nivel ?? null,
    valor: reg ? { normal: "normal", instavel: "instável", queda: "queda" }[reg.estado!] : "—", detalhe: reg ? `${reg.nome} (IODA)` : "visão regional indisponível",
    atualizado: con?.agora?.ts ?? null, fora: c.conectividade?.erro, historico: "conectividade" });
  const ec = c.economia?.dados;
  if (ec) {
    const casa = ec.cadeia.elos.find((x) => x.camada === "casa");
    const top = ec.cesta?.mais_subiram?.[0];
    lista.push({ chave: "economia", nome: "Economia", nivel: ec.nivel, valor: ec.macro?.dolar ? `R$ ${n0(ec.macro.dolar.valor, 2)}` : "—",
      detalhe: [ec.macro?.dolar?.variacao_30d != null ? `dólar ${ec.macro.dolar.variacao_30d > 0 ? "+" : ""}${n0(ec.macro.dolar.variacao_30d, 1)}% em 4 sem.` : null,
        top ? `${top.nome.toLowerCase()} ${top.acum_12m > 0 ? "+" : ""}${n0(top.acum_12m)}% em 12 m` : null,
        casa ? `pagamentos ${casa.valor}` : null].filter(Boolean).join(" · "),
      tendencia: ec.macro?.dolar?.variacao_30d != null ? (ec.macro.dolar.variacao_30d > 1 ? "sobe" : ec.macro.dolar.variacao_30d < -1 ? "desce" : "estavel") : undefined,
      atualizado: ec.atualizado, fora: c.economia?.erro, historico: "economia" });
  }
  for (const k of ec ? ["voos"] : ["voos", "economia"]) {
    const x = setor(k);
    if (x) lista.push({ chave: k, nome: x.titulo, nivel: x.nivel, valor: k === "economia" ? (x.resumo.match(/R\$ [\d.,]+/)?.[0] ?? "—") : (x.resumo.match(/^\d+/)?.[0] ?? "—"),
      detalhe: k === "economia" ? (x.resumo.match(/\(.*\)/)?.[0] ?? "") : "aeronaves no raio (ponto de coleta)",
      tendencia: k === "economia" ? (/\+0\.00|\+0,00/.test(x.resumo) ? "estavel" : /\(\+/.test(x.resumo) ? "sobe" : /\(-/.test(x.resumo) ? "desce" : undefined) : undefined,
      atualizado: estado.atualizado_em, historico: k });
  }
  const nt = c.noticias?.dados;
  const crise = nt?.cidade?.itens?.filter((i) => i.categorias.length).length;
  lista.push({ chave: "noticias", nome: "Notícias", nivel: null, valor: crise != null ? String(crise) : "—",
    detalhe: nt?.cidade?.lugar ? `com sinal de crise em ${nt.cidade.lugar} (informativo)` : "carregando", atualizado: nt?.atualizado ?? null, fora: c.noticias?.erro });
  const peso = (n: Nivel) => (n === null ? -1 : n);
  return lista.map((d, i) => ({ d, i })).sort((x, y) => peso(y.d.nivel) - peso(x.d.nivel) || x.i - y.i).map((x) => x.d);
}

// --- V5: saude das fontes --------------------------------------------------------------------
export interface Fontes { ok: number; total: number; fora: string[] }

const NOMES: Record<string, string> = {
  ar: "qualidade do ar (CAMS)", calor: "calor", mosquitos: "InfoDengue", respiratorios: "FluNet (OMS)", srag: "SRAG (SIVEP-Gripe)", medicamentos: "BNAFAR",
  surtos: "surtos (OMS)", sismos: "sismos (USGS)", fogo: "incêndios (FIRMS)", rios: "rios (GloFAS)", desastres: "GDACS",
  chuva: "chuva (Cemaden)", energia: "energia (ONS)", agua: "água (ANA)", combustivel: "combustível (ANP)", alimentos: "alimentos (IBGE)", vias: "trânsito (TomTom)", gps: "interferência de GPS (ADS-B)", cabos: "cabos submarinos (TeleGeography)", clima: "clima histórico (Open-Meteo)", enso: "El Niño (NOAA)", atlantico: "Atlântico tropical (NOAA)",
  "economia:mundo": "alimentos no mundo (FAO)", safra: "safra (IBGE)", macro: "Banco Central", cesta: "cesta (IPCA)", pagamentos: "meios de pagamento", cidade: "notícias da cidade", pais: "notícias do país",
  mundo: "notícias do mundo",
  calor_oficial: "protocolo de calor (prefeitura)", chuva_municipal: "estações municipais", ocorrencias: "Defesa Civil municipal",
  recursos: "canais e lagoas (prefeitura)", radar: "tráfego de internet (Cloudflare Radar)",
};
/** Fontes municipais: so contam onde cobrem o ponto (ou falharam dentro da cobertura). */
const MUNICIPAIS: Record<string, string[]> = { saude: ["calor_oficial"], riscos: ["chuva_municipal", "ocorrencias", "recursos"],
  infra: ["radar", "gps", "cabos"] };   // opcionais: so contam onde ativos/cobrem
const BLOCOS: Record<string, string[]> = {
  saude: ["ar", "calor", "mosquitos", "respiratorios", "srag", "medicamentos", "surtos"], riscos: ["sismos", "fogo", "rios", "desastres", "chuva"],
  infra: ["energia", "agua", "combustivel", "alimentos", "vias"], noticias: ["cidade", "pais", "mundo"],
  tendencias: ["clima", "enso", "atlantico"], economia: ["mundo", "safra", "macro", "cesta", "pagamentos"],
};
const UNICAS: [keyof Cards, string][] = [["avisos", "avisos oficiais"], ["tempo", "previsão do tempo"], ["mar", "mar (Open-Meteo Marine)"], ["conectividade", "conectividade"]];

export function fontes(c: Cards): Fontes {
  const fora: string[] = [];
  let total = 0;
  for (const [k, nome] of UNICAS) {
    total += 1;
    if (c[k]?.erro && !c[k]?.dados) fora.push(nome);
  }
  for (const [k, blocos] of Object.entries(BLOCOS)) {
    const p = c[k as keyof Cards];
    total += blocos.length;
    if (!p?.dados) { if (p?.erro) fora.push(...blocos.map((b) => NOMES[`${k}:${b}`] ?? NOMES[b])); continue; }
    const erros = (p.dados as { erros?: Record<string, string> }).erros ?? {};
    fora.push(...blocos.filter((b) => erros[b]).map((b) => NOMES[`${k}:${b}`] ?? NOMES[b]));
    const d = p.dados as unknown as Record<string, { cobertura?: boolean } | null | undefined>;
    const presentes = (MUNICIPAIS[k] ?? []).filter((b) => erros[b] || d[b]?.cobertura);
    total += presentes.length;
    fora.push(...presentes.filter((b) => erros[b]).map((b) => NOMES[b]));
  }
  for (const f of c.noticias?.dados?.mundo?.falhas ?? []) fora.push(f.replace(/ \(.*\)$/, ""));
  return { ok: Math.max(0, total - fora.length), total, fora };
}

// --- V4: desde sua ultima visita -------------------------------------------------------------
// por lugar: ver outra cidade nao pode gerar "mudancas" falsas em relacao a sua localizacao
const CHAVE_VISTOS = "sentinela:vistos";
const chaveVistos = (lugar: string) => (lugar === "minha" ? CHAVE_VISTOS : `${CHAVE_VISTOS}:${lugar}`);
export interface Vistos { ts: number; niveis: Record<string, Nivel> }

export function lerVistos(lugar = "minha"): Vistos | null {
  try {
    const v = JSON.parse(localStorage.getItem(chaveVistos(lugar)) ?? "null");
    return v && typeof v.ts === "number" && v.niveis ? v : null;
  } catch {
    return null;
  }
}

export function gravarVistos(estado: Estado, agora = Date.now(), lugar = "minha") {
  try {
    localStorage.setItem(chaveVistos(lugar), JSON.stringify({ ts: agora, niveis: Object.fromEntries(estado.setores.map((s) => [s.chave, s.nivel])) }));
  } catch { /* sem armazenamento: so nao lembra */ }
}

export interface Mudanca { chave: string; titulo: string; de: Nivel; para: Nivel }

export function mudancas(anterior: Vistos | null, estado: Estado): Mudanca[] {
  if (!anterior) return [];
  return estado.setores.filter((s) => s.chave in anterior.niveis && anterior.niveis[s.chave] !== s.nivel)
    .map((s) => ({ chave: s.chave, titulo: s.titulo, de: anterior.niveis[s.chave], para: s.nivel }));
}
