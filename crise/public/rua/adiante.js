// Modo Rua · adiante: cruza as fontes que ja vem no pacote da casa (previsao de 12 h, 7 dias, mares, avisos futuros,
// energia, agua, combustivel, dengue, farmacia) com a posicao e a luz do aparelho, e devolve o que vem pela frente:
// sinais por horizonte (agora, proximas horas, proximos dias, tendencia), com prazo para agir e o porque de cada um.
// Funcoes puras, sem rede: o aparelho decide offline. Deduzido nunca vira Perigo sozinho; a fonte vai junto.
import { distanciaKm, duracao, ajustesContexto, chegadaNoPonto, primeiraChegada, tempestadeDoPacote } from "./logica.js";
export { chegadaNoPonto, primeiraChegada, tempestadeDoPacote };
const observadoDe = (cel, tp) => (typeof cel.observado === "number" ? cel.observado : tp.observado);
import { FICHAS, minutosPara } from "./cenarios.js";

export const H = 3_600_000;
const MIN = 60_000;

// espelham backend/app/config.py (conferido em frontend/src/limiaresParidade.test.js)
export const LIM = {
  chuvaMmH: 10,            // RUA_CHUVA_FORTE_MMH
  chuvaDia: [50, 100],     // LIMIAR["chuva_dia_mm"]
  rajada: [60, 90],        // LIMIAR["rajada_kmh"]
  sensacao: [41, 46],      // LIMIAR["sensacao_c"]
  granizo: [96, 99],       // TEMPO_GRANIZO (codigos WMO)
  combustivelPct: 10,      // ANP_ALTA_PCT (4 semanas)
  aguaPct: 20,             // ANA_VOLUME_BAIXO_PCT
  earPct: 25,              // ONS_EAR_BAIXA_PCT
  farmaciaPct: -20,        // -SAUDE_ESTOQUE_QUEDA_PCT
  dengue: 3,               // SAUDE_INFODENGUE[1]: transmissao sustentada
};
export const HORAS_PREVISAO = 12;   // rua.previsao_compacta
export const JANELA_PREPARO_H = 48; // sinal com nivel nesta janela poe a tela em "Prepare-se"
const MARGEM_MIN = 15;              // folga para sair antes da chuva
const MARE_JANELA_H = 2;            // preamar a ate 2 h da chuva forte conta como "mesma janela"
const CHUVA_SEGUIDA_MM = 20;        // dia que entra na soma de chuva seguida...
const CHUVA_ACUMULADA_MM = 100;     // ...e o total que pesa (o mesmo do vermelho de um dia so)

const ORDEM_HORIZONTE = { agora: 0, horas: 1, dias: 2, tendencia: 3 };

/** Grau CAP/INMET na escala do painel (avisos.nivel_aviso no backend): 1 Atencao, 2 Alerta, 3 Perigo. */
export const nivelAviso = (grau) => (grau >= 3 ? 3 : grau >= 2 ? 2 : 1);
export const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const num = (v, c = 0) => (v == null ? "—" : Number(v).toFixed(c).replace(".", ","));
/** "2026-11-21" no fuso do aparelho. */
export const diaLocal = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const inicioDia = (dia) => Date.parse(`${dia}T00:00:00`);
/** hoje, amanhã ou "sáb 22". */
export function rotuloDia(dia, agora) {
  const hoje = diaLocal(agora), amanha = diaLocal(agora + 24 * H);
  if (dia === hoje) return "hoje";
  if (dia === amanha) return "amanhã";
  return new Date(Date.parse(`${dia}T12:00:00`)).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" }).replace(".", "").replace(",", "");
}
const quando = (ms, agora) => `${rotuloDia(diaLocal(ms), agora)} às ${hora(ms)}`;

/** Previsao horaria do pacote (rua.previsao), so o que fica entre 1 h atras e 12 h a frente, em ordem. */
export function previsaoHoraria(r, agora) {
  return ((r && r.rua && r.rua.previsao) || [])
    .map((p) => ({ ...p, ms: Date.parse(p.t) }))
    .filter((p) => Number.isFinite(p.ms) && p.ms >= agora - H && p.ms <= agora + HORAS_PREVISAO * H)
    .sort((a, b) => a.ms - b.ms);
}

const maresAltas = (r) => ((r && r.mar && r.mar.mares) || []).filter((m) => m.tipo === "alta")
  .map((m) => ({ ...m, ms: Date.parse(m.t) })).filter((m) => Number.isFinite(m.ms));

const condAtivas = (cen) => new Set(((cen && cen.condicoes) || []).filter((c) => c.nivel >= 1 || FICHAS[c.tipo]?.modificador).map((c) => c.tipo));

/** Distancia ate a casa e minutos no modo do contexto; null sem posicao ou sem casa. */
function rumoCasa(pos, casa, ctx) {
  if (!pos || !casa) return null;
  const km = distanciaKm(pos, casa);
  return { km, min: minutosPara(km, ctx), modo: ajustesContexto(ctx).rural ? "de carro" : "a pé" };
}

/** Prazo para sair e chegar em casa antes de `t`. Em casa ou sem casa: null. */
function sairAte(t, ida) {
  if (!ida || ida.km < 0.1) return null;
  return t - (ida.min + MARGEM_MIN) * MIN;
}

// --- proximas horas -------------------------------------------------------------------------------------------------

function sinalChuva(prev, ctx) {
  const { r, agora, luz, ida } = ctx;
  const fortes = prev.filter((p) => (p.chuva ?? 0) >= LIM.chuvaMmH && p.ms >= agora - H);
  if (!fortes.length) return null;
  const ini = fortes[0].ms, fim = fortes[fortes.length - 1].ms + H;
  const pico = Math.max(...fortes.map((p) => p.chuva));
  const ja = ini <= agora + MARGEM_MIN * MIN;
  const porque = [`Previsão: até ${num(pico)} mm/h ${ja ? "agora" : `a partir das ${hora(ini)}`} (Open-Meteo, ponto da casa).`];
  const correl = [];
  // mare: a agua das ruas escoa para canais e mar; com preamar na mesma janela, escoa pior (so no litoral)
  const mare = maresAltas(r).find((m) => m.ms >= ini - MARE_JANELA_H * H && m.ms <= fim + MARE_JANELA_H * H);
  if (mare) correl.push(`Preamar às ${hora(mare.ms)} (${num(mare.altura, 1)} m) na mesma janela: ruas e canais escoam pior para o mar; alagamento mais provável perto da orla e dos canais.`);
  if (luz && (!luz.dia || fim > luz.porMs)) correl.push("Vai chover no escuro: buracos e ruas alagadas ficam difíceis de ver.");
  const dengue = r && r.saude && r.saude.dengue;
  const tarefas = [];
  if (dengue && (dengue.nivel_n ?? 0) >= LIM.dengue) {
    correl.push(`Dengue em ${dengue.nivel} no município: água parada depois da chuva vira criadouro.`);
    tarefas.push({ id: `agua-parada-${diaLocal(ini)}`, texto: "Depois da chuva, esvazie vasos, pneus e baldes com água parada" });
  }
  let acao, prazo = ini, destinoCasa = false;
  const sair = sairAte(ini, ida);
  if (!ida || ida.km < 0.1) {
    acao = ida ? `Você está em casa: recolha o que está do lado de fora e evite sair a partir das ${hora(ini)}.`
      : `Evite estar na rua a partir das ${hora(ini)}.`;
    tarefas.unshift({ id: `recolher-${diaLocal(ini)}`, texto: "Recolha roupa, objetos soltos e o que pode molhar do lado de fora" });
  } else if (sair > agora) {
    acao = `Para chegar em casa antes da chuva (${duracao(ida.min)} ${ida.modo}), saia até ${hora(sair)}.`;
    prazo = sair; destinoCasa = true;
  } else {
    acao = "Não dá para chegar em casa antes: quando começar, abrigue-se num prédio firme e espere passar.";
  }
  return { id: "chuva", tipo: "chuva", cobre: "chuva", horizonte: ja ? "agora" : "horas", nivel: 1, t: ini, fim,
    titulo: ja ? "Chuva forte agora" : `Chuva forte às ${hora(ini)}`, acao, prazo, destinoCasa,
    porque: [...porque, ...correl], correlacoes: correl.length, fonte: "Open-Meteo", icone: "chuva", guia: "chuva", tarefas };
}

function sinalVento(prev, ctx, chuva) {
  const fortes = prev.filter((p) => (p.rajada ?? 0) >= LIM.rajada[0] && p.ms >= ctx.agora - H);
  if (!fortes.length) return null;
  const ini = fortes[0].ms, pico = Math.max(...fortes.map((p) => p.rajada));
  const correl = chuva && chuva.t <= fortes[fortes.length - 1].ms + H && chuva.fim >= ini
    ? ["Junto com chuva forte: queda de árvores, galhos e fios fica mais provável (e falta de energia com ela)."] : [];
  return { id: "vento", tipo: "vento", cobre: null, horizonte: ini <= ctx.agora + MARGEM_MIN * MIN ? "agora" : "horas",
    nivel: pico >= LIM.rajada[1] ? 2 : 1, t: ini, titulo: `Rajadas de até ${num(pico)} km/h ${ini <= ctx.agora ? "agora" : `às ${hora(ini)}`}`,
    acao: "Fique longe de árvores, placas e fios; guarde objetos soltos da varanda.", prazo: ini,
    porque: [`Previsão de rajadas a partir das ${hora(ini)} (Open-Meteo).`, ...correl], correlacoes: correl.length,
    fonte: "Open-Meteo", icone: "atencao", tarefas: [] };
}

function sinalCalor(prev, ctx) {
  const { agora, ida, ativas } = ctx;
  const quentes = prev.filter((p) => (p.sensacao ?? -99) >= LIM.sensacao[0] && p.ms >= agora - H);
  if (!quentes.length) return null;
  const ini = quentes[0].ms, pico = Math.max(...quentes.map((p) => p.sensacao));
  const correl = [];
  if (ativas.has("apagao_regional") || ativas.has("queda_energia"))
    correl.push("Sem energia: sem ventilador, ar nem geladeira. Procure um lugar refrigerado com gerador (hospital, shopping).");
  if (ida && ida.km >= 0.1 && ida.min > 30 && ida.modo === "a pé")
    correl.push(`Volta a pé de ${duracao(ida.min)} no calor: leve água e prefira a sombra.`);
  return { id: "calor", tipo: "calor", cobre: "calor", horizonte: ini <= agora + MARGEM_MIN * MIN ? "agora" : "horas",
    nivel: pico >= LIM.sensacao[1] ? 2 : 1, t: ini, titulo: `Sensação de ${num(pico)} °C ${ini <= agora ? "agora" : `às ${hora(ini)}`}`,
    acao: FICHAS.calor.acao, prazo: ini, porque: [`Previsão de sensação térmica (Open-Meteo); atenção a partir de ${LIM.sensacao[0]} °C.`, ...correl],
    correlacoes: correl.length, fonte: "Open-Meteo", icone: "calor", guia: "calor",
    tarefas: [{ id: `agua-calor-${diaLocal(ini)}`, texto: "Leve água e algo para cobrir a cabeça" }] };
}

/** Avisos oficiais ja publicados que comecam depois (avisos.proximos, so os que atingem a casa). */
function sinaisAvisos(r, agora) {
  const fonte = (r && r.avisos && r.avisos.fonte) || "serviço meteorológico";
  return ((r && r.avisos && r.avisos.proximos) || []).map((a, i) => {
    const ini = Date.parse(a.inicio), fim = Date.parse(a.fim);
    if (!(ini > agora)) return null;
    const instr = (a.instrucoes || [])[0];
    return { id: `aviso-${i}`, tipo: "aviso", cobre: null, horizonte: ini - agora <= HORAS_PREVISAO * H ? "horas" : "dias",
      nivel: nivelAviso(a.grau ?? 1), t: ini, titulo: `Aviso de ${String(a.evento || "evento").toLowerCase()} começa ${quando(ini, agora)}`,
      acao: instr || "Prepare-se antes do início: abasteça, carregue o celular e evite sair no período.", prazo: ini,
      porque: [`${fonte}: ${a.severidade || "aviso"} para a sua casa, ${quando(ini, agora)}${Number.isFinite(fim) ? ` até ${quando(fim, agora)}` : ""}.`,
        ...(a.riscos || []).slice(0, 2)],
      correlacoes: 0, fonte, icone: "atencao", guia: "chuva", oficial: true,
      tarefas: [{ id: `aviso-${a.evento}-${diaLocal(ini)}`, texto: `Antes ${quando(ini, agora)}: celular e power bank carregados, água e remédios em casa` }] };
  }).filter(Boolean);
}

function sinalMar(r) {
  const m = r && r.mar;
  if (!m || !(m.nivel >= 1)) return null;
  return { id: "mar", tipo: "mar", cobre: null, horizonte: "horas", nivel: m.nivel, t: null, titulo: "Mar agitado",
    acao: "Fique longe da faixa de areia, de pedras e espigões; não entre no mar.", prazo: null,
    porque: (m.motivos || []).map((x) => `${x.charAt(0).toUpperCase()}${x.slice(1)}.`), correlacoes: 0, fonte: "Open-Meteo Marine", icone: "atencao", tarefas: [] };
}

// --- proximos dias --------------------------------------------------------------------------------------------------

/** O que cada dia da previsao traz de risco (mesmos limiares do card Tempo). */
// --- tempestade com raios (observada, GOES-19) ------------------------------------------------------------------------
function sinalTempestade(tp, c, pos, prev) {
  const prim = primeiraChegada(tp, pos, c.agora);
  if (!prim) return null;
  const { agora, luz, ida } = c;
  const { cel, ch } = prim;
  const eta = ch.eta_min, t = agora + eta * MIN;
  const raios = cel.com_raios !== false;   // sem raios = nuvem de tempestade vista pelo infravermelho (chuva estimada)
  const forte = cel.intensidade === "forte" && cel.salto;
  const nivel = eta === 0 ? 2 : forte && raios && eta <= 30 ? 3 : eta <= 60 ? 2 : 1;   // so a nuvem: no maximo Alerta
  const idade = Math.round((agora - observadoDe(cel, tp)) / MIN);
  const chuva = !raios && cel.chuva_mmh ? `, chuva estimada de ~${num(cel.chuva_mmh)} mm/h` : "";
  const porque = [`Tempestade ${cel.intensidade}${raios ? "" : " sem raios"}${cel.salto ? (raios ? " com raios aumentando" : " se fortalecendo") : ""} a ${num(ch.dist_km)} km, vindo de ${ch.de}${cel.vel_kmh ? ` a ${num(cel.vel_kmh)} km/h` : ""}${chuva} (${raios ? "raios do satélite" : "nuvem vista pelo satélite"}, observada há ${idade} min).`];
  const correl = [];
  const h = prev.find((p) => Math.abs(p.ms - t) <= 30 * MIN);
  if (h && (h.rajada ?? 0) >= LIM.rajada[0]) correl.push(`Rajadas de até ${num(h.rajada)} km/h previstas para a chegada (Open-Meteo): galhos, placas e fios.`);
  if (h && (h.chuva ?? 0) >= LIM.chuvaMmH) correl.push(`Chuva de até ${num(h.chuva)} mm/h prevista para a chegada: ruas alagam em pontos baixos e perto de canais.`);
  if (luz && (!luz.dia || t > luz.porMs)) correl.push("Vai chegar no escuro: abrigo e caminho ficam mais difíceis.");
  let acao, prazo = t, destinoCasa = false;
  const sair = sairAte(t, ida);
  if (eta === 0) acao = raios ? "Abrigue-se agora num prédio ou carro fechado; longe de árvores, postes e água."
    : "Fique num lugar fechado; evite ruas baixas, passagens sob viadutos e água corrente.";
  else if (ida && ida.km < 0.1) acao = "Fique em casa, longe de janelas; recolha o que pode voar e tire aparelhos sensíveis da tomada.";
  else if (sair != null && sair > agora) { acao = `Para chegar em casa antes (${duracao(ida.min)} ${ida.modo}), saia até ${hora(sair)}; senão, abrigue-se num prédio.`; prazo = sair; destinoCasa = true; }
  else acao = raios ? `Abrigue-se num prédio ou carro fechado antes das ${hora(t)}; nunca embaixo de árvore.`
    : `Chegue a um lugar fechado antes das ${hora(t)}; evite ruas que alagam e não atravesse água corrente.`;
  return { id: "tempestade", tipo: "tempestade", cobre: "tempestade", horizonte: eta <= 15 ? "agora" : "horas", nivel, t, prazo, destinoCasa,
    titulo: eta === 0 ? (raios ? "Tempestade com raios sobre você" : "Tempestade sobre você (chuva forte)")
      : raios ? `Tempestade com raios chega às ${hora(t)}` : `Tempestade chega às ${hora(t)} (chuva forte, sem raios)`, acao,
    porque: [...porque, ...correl], correlacoes: correl.length, fonte: tp.fonte, icone: raios ? "raio" : "chuva", guia: "chuva",
    tarefas: eta > 0 ? [{ id: `tempestade-recolher-${diaLocal(t)}`, texto: "Recolha o que pode voar e tire da tomada aparelhos sensíveis" }] : [] };
}

export function riscosDoDia(d) {
  const itens = [];
  if ((d.chuva ?? 0) >= LIM.chuvaDia[0]) itens.push({ tipo: "chuva", nivel: d.chuva >= LIM.chuvaDia[1] ? 2 : 1, texto: `chuva de até ${num(d.chuva)} mm` });
  if ((d.sensacao_max ?? -99) >= LIM.sensacao[0]) itens.push({ tipo: "calor", nivel: d.sensacao_max >= LIM.sensacao[1] ? 2 : 1, texto: `sensação de ${num(d.sensacao_max)} °C` });
  if ((d.rajada ?? 0) >= LIM.rajada[0]) itens.push({ tipo: "vento", nivel: d.rajada >= LIM.rajada[1] ? 2 : 1, texto: `rajadas de ${num(d.rajada)} km/h` });
  if (LIM.granizo.includes(d.codigo)) itens.push({ tipo: "granizo", nivel: 1, texto: "trovoada com granizo" });
  return itens;
}

const ACAO_DIA = {
  chuva: "Antecipe compras e compromissos para antes; evite marcar viagem ou obra para esse dia.",
  granizo: "Deixe o carro coberto e fique em lugar fechado durante a trovoada.",
  calor: "Marque o que for fora de casa para cedo ou para o fim da tarde.",
  vento: "Guarde objetos soltos e evite estradas com muitas árvores.",
};

function sinaisDias(r, ctx) {
  const { agora } = ctx;
  const hoje = diaLocal(agora);
  const dias = ((r && r.tempo && r.tempo.dias) || []).filter((d) => d && d.dia);
  const inf = (r && r.infraestrutura) || {};
  const ear = inf.energia && inf.energia.armazenada_pct;
  const saida = [];
  for (const d of dias) {
    if (d.dia <= hoje) continue;              // hoje fica com a previsao horaria (mais fina)
    const itens = riscosDoDia(d);
    if (!itens.length) continue;
    const t = inicioDia(d.dia);
    const principal = itens.slice().sort((a, b) => b.nivel - a.nivel)[0];
    const porque = [`Previsão para ${rotuloDia(d.dia, agora)}: ${itens.map((i) => i.texto).join(", ")} (Open-Meteo).`];
    const tarefas = [];
    // a tarefa (lanterna, power bank) vem da tendencia de energia; aqui so o porque do cruzamento
    if (itens.some((i) => i.tipo === "calor") && ear != null && ear < LIM.earPct) {
      porque.push(`Energia armazenada do subsistema em ${num(ear)}% (abaixo de ${LIM.earPct}%): calor aumenta o consumo de energia.`);
    }
    if (principal.tipo === "chuva") tarefas.push({ id: `chuva-dia-${d.dia}`, texto: `Faça antes de ${rotuloDia(d.dia, agora)} o que exige sair de casa` });
    saida.push({ id: `dia-${d.dia}`, tipo: `dia_${principal.tipo}`, cobre: null, horizonte: "dias", nivel: Math.max(...itens.map((i) => i.nivel)), t,
      titulo: `${rotuloDia(d.dia, agora).replace(/^./, (c) => c.toUpperCase())}: ${itens.map((i) => i.texto).join(", ")}`,
      acao: ACAO_DIA[principal.tipo], prazo: t, porque, correlacoes: porque.length - 1, fonte: "Open-Meteo",
      icone: principal.tipo === "calor" ? "calor" : principal.tipo === "vento" ? "atencao" : "chuva", tarefas });
  }
  // chuva de varios dias seguidos: o solo encharca e cada dia pesa mais (hoje entra na soma)
  let seq = [];
  let melhor = [];
  for (const d of dias.filter((x) => x.dia >= hoje)) {
    if ((d.chuva ?? 0) >= CHUVA_SEGUIDA_MM) seq.push(d); else seq = [];
    if (seq.length >= 2 && seq.reduce((s, x) => s + x.chuva, 0) > melhor.reduce((s, x) => s + x.chuva, 0)) melhor = [...seq];
  }
  const total = melhor.reduce((s, x) => s + x.chuva, 0);
  if (melhor.length >= 2 && total >= CHUVA_ACUMULADA_MM) {
    const t = Math.max(agora, inicioDia(melhor[0].dia));
    saida.push({ id: "chuva-seguida", tipo: "chuva_seguida", cobre: null, horizonte: "dias", nivel: 1, t,
      titulo: `${num(total)} mm em ${melhor.length} dias seguidos (${rotuloDia(melhor[0].dia, agora)} a ${rotuloDia(melhor[melhor.length - 1].dia, agora)})`,
      acao: "Solo encharcado: alagamento e deslizamento ficam mais prováveis a cada dia, mesmo com chuva menor. Evite encostas e margens.",
      prazo: t, porque: [melhor.map((x) => `${rotuloDia(x.dia, agora)} ${num(x.chuva)} mm`).join(" · ") + " (Open-Meteo)."], correlacoes: 1,
      fonte: "Open-Meteo", icone: "chuva", guia: "chuva",
      tarefas: [{ id: `calhas-${melhor[0].dia}`, texto: "Limpe calhas e ralos e tire do chão o que pode molhar" }] });
  }
  return saida;
}

// --- tendencias (semanas) -------------------------------------------------------------------------------------------

function sinaisTendencia(r) {
  const inf = (r && r.infraestrutura) || {};
  const s = (r && r.saude) || {};
  const saida = [];
  const comb = inf.combustivel && (inf.combustivel.produtos || []).filter((p) => (p.variacao_pct ?? 0) >= LIM.combustivelPct);
  if (comb && comb.length) {
    const max = Math.max(...comb.map((p) => p.variacao_pct));
    saida.push({ id: "combustivel", tipo: "combustivel", horizonte: "tendencia", nivel: 1, t: null, correlacoes: 0,
      titulo: `${comb.map((p) => p.nome).join(", ")} subiu até ${num(max, 1)}% em 4 semanas`,
      acao: "Abasteça antes de precisar; alta forte costuma vir com fila e falta em alguns postos.",
      porque: [`ANP, resumo semanal${inf.combustivel.semana ? ` de ${inf.combustivel.semana}` : ""} (${inf.combustivel.lugar || "sua região"}).`],
      fonte: "ANP", icone: "posto",
      tarefas: [{ id: `combustivel-${inf.combustivel.semana || "semana"}`, texto: "Abasteça quando passar por um posto e mantenha pelo menos meio tanque" }] });
  }
  const agua = inf.agua && inf.agua.agregado_pct;
  if (agua != null && agua < LIM.aguaPct) {
    saida.push({ id: "agua", tipo: "agua", horizonte: "tendencia", nivel: 1, t: null, correlacoes: 0, titulo: `Reservatórios da região em ${num(agua)}%`,
      acao: "Com reservatório baixo, rodízio e falta de água ficam mais prováveis.",
      porque: [`ANA/SAR: volume dos reservatórios a até 100 km da casa (abaixo de ${LIM.aguaPct}% é atenção).`], fonte: "ANA", icone: "info",
      tarefas: [{ id: "agua-reserva", texto: "Guarde água potável para 3 dias (cerca de 4 L por pessoa por dia)" }] });
  }
  const ear = inf.energia && inf.energia.armazenada_pct;
  if (ear != null && ear < LIM.earPct) {
    saida.push({ id: "energia", tipo: "energia", horizonte: "tendencia", nivel: 1, t: null, correlacoes: 0, titulo: `Energia armazenada em ${num(ear)}%`,
      acao: "Risco de racionamento e cortes programados no subsistema.",
      porque: [`ONS: energia armazenada do subsistema abaixo de ${LIM.earPct}%.`], fonte: "ONS", icone: "raio",
      tarefas: [{ id: "lanterna", texto: "Deixe lanterna, pilhas e power bank carregados" }] });
  }
  if (s.dengue && (s.dengue.nivel_n ?? 0) >= LIM.dengue) {
    saida.push({ id: "dengue", tipo: "dengue", horizonte: "tendencia", nivel: 1, t: null, correlacoes: 0, titulo: `Dengue em ${s.dengue.nivel} no município`,
      acao: "Febre com dor no corpo ou manchas: procure atendimento e não se automedique.",
      porque: [`InfoDengue, semana ${s.dengue.semana || "—"}${s.dengue.casos_est != null ? `: ~${num(s.dengue.casos_est)} casos estimados` : ""}.`],
      fonte: "InfoDengue", icone: "hospital",
      tarefas: [{ id: `dengue-${s.dengue.semana || "semana"}`, texto: "Use repelente e elimine água parada em casa" }] });
  }
  const f = s.farmacia;
  if (f && f.variacao_pct != null && f.variacao_pct <= LIM.farmaciaPct) {
    saida.push({ id: "farmacia", tipo: "farmacia", horizonte: "tendencia", nivel: 1, t: null, correlacoes: 0,
      titulo: `Farmácia municipal com ${num(Math.abs(f.variacao_pct))}% menos produtos`,
      acao: "Remédios da rede pública podem faltar nas próximas semanas.",
      porque: ["BNAFAR/Hórus: produtos distintos em estoque frente a 3 semanas atrás."], fonte: "BNAFAR", icone: "farmacia",
      tarefas: [{ id: "remedios-30d", texto: "Garanta 30 dias dos remédios de uso contínuo da casa" }] });
  }
  return saida;
}

// --- montagem -------------------------------------------------------------------------------------------------------

/**
 * O que vem pela frente para quem esta na rua.
 * entrada: {r (pacote), agora, luz, pos, casa, ctx, cen (de cenario)}
 * saida: {modo: crise|preparar|normal, sinais, janela, tarefas, linha, semana}
 */
export function adiante({ r = null, agora = Date.now(), luz = null, pos = null, casa = null, ctx = null, cen = null } = {}) {
  const ida = rumoCasa(pos, casa, ctx);
  const ativas = condAtivas(cen);
  const c = { r, agora, luz, ida, ativas };
  const prev = previsaoHoraria(r, agora);
  const chuva = sinalChuva(prev, c);
  const sinais = [sinalTempestade(tempestadeDoPacote(r), c, pos, prev), chuva, sinalVento(prev, c, chuva), sinalCalor(prev, c), sinalMar(r), ...sinaisAvisos(r, agora), ...sinaisDias(r, c), ...sinaisTendencia(r)]
    .filter(Boolean)
    .sort((a, b) => ORDEM_HORIZONTE[a.horizonte] - ORDEM_HORIZONTE[b.horizonte] || b.nivel - a.nivel || (a.t ?? Infinity) - (b.t ?? Infinity));

  const crise = !!(cen && cen.principal && cen.nivel >= 1);
  const proximos = sinais.filter((s) => s.nivel >= 1 && s.horizonte !== "tendencia" && (s.t == null || s.t - agora <= JANELA_PREPARO_H * H));
  const modo = crise ? "crise" : proximos.length ? "preparar" : "normal";
  // a janela: o que pede acao primeiro (pelo prazo); oficial ganha empate
  const janela = proximos.slice().sort((a, b) => (a.prazo ?? a.t ?? Infinity) - (b.prazo ?? b.t ?? Infinity) || (b.oficial ? 1 : 0) - (a.oficial ? 1 : 0))[0] || null;

  const vistas = new Set();
  const tarefas = [];
  for (const s of sinais) {
    for (const t of s.tarefas || []) {
      if (vistas.has(t.id)) continue;
      vistas.add(t.id);
      tarefas.push({ ...t, de: s.titulo, horizonte: s.horizonte, ate: s.horizonte === "tendencia" ? null : s.prazo ?? s.t });
    }
  }

  const linha = [];
  for (const s of sinais) if (s.t != null && s.horizonte !== "tendencia" && s.t <= agora + JANELA_PREPARO_H * H && s.horizonte !== "dias") {
    linha.push({ t: Math.max(s.t, agora), texto: s.titulo, nivel: s.nivel, icone: s.icone });
  }
  if (luz && luz.porMs > agora && luz.porMs <= agora + JANELA_PREPARO_H * H) linha.push({ t: luz.porMs, texto: "Pôr do sol", nivel: 0, icone: "lua" });
  if (luz && luz.nascerMs > agora && luz.nascerMs <= agora + JANELA_PREPARO_H * H) linha.push({ t: luz.nascerMs, texto: "Nascer do sol", nivel: 0, icone: "sol" });
  for (const m of maresAltas(r)) if (m.ms > agora && m.ms <= agora + JANELA_PREPARO_H * H) linha.push({ t: m.ms, texto: `Preamar ${num(m.altura, 1)} m`, nivel: 0, icone: "info" });
  for (const s of sinais) if (s.horizonte === "dias" && s.t != null && s.t <= agora + JANELA_PREPARO_H * H && s.id.startsWith("dia-")) {
    linha.push({ t: s.t, texto: s.titulo, nivel: s.nivel, icone: s.icone, diaTodo: true });
  }
  linha.sort((a, b) => a.t - b.t);

  const hoje = diaLocal(agora);
  const semana = ((r && r.tempo && r.tempo.dias) || []).filter((d) => d && d.dia >= hoje).slice(0, 7).map((d) => {
    const itens = riscosDoDia(d);
    return { dia: d.dia, rotulo: rotuloDia(d.dia, agora), min: d.min, max: d.max, chuva: d.chuva, chuvaProb: d.chuva_prob,
      condicao: d.condicao, nivel: Math.max(0, ...itens.map((i) => i.nivel)), riscos: itens.map((i) => i.texto) };
  });

  return { modo, sinais, janela, tarefas, linha: linha.slice(0, 10), semana };
}

/** Sinais para "O que vem a seguir" numa crise: tira o que so repete uma condicao ja na tela, a menos que traga correlacao. */
export function aSeguir(ad, cen, agora = Date.now()) {
  const ativas = new Set(((cen && cen.condicoes) || []).map((c) => c.tipo));
  return ad.sinais.filter((s) => s.horizonte !== "tendencia" && (s.t == null || s.t - agora <= JANELA_PREPARO_H * H)
    && (!s.cobre || !ativas.has(s.cobre) || s.correlacoes > 0));
}

/** Tarefas marcadas como feitas (id -> ms), sem as de mais de 7 dias. */
export function limparFeito(feito, agora = Date.now()) {
  const saida = {};
  for (const [k, v] of Object.entries(feito || {})) if (typeof v === "number" && agora - v < 7 * 24 * H) saida[k] = v;
  return saida;
}
