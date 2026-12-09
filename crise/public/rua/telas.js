// Modo Rua · telas. Cada funcao desenha uma aba a partir do estado `e` (sem rede, sem efeitos): testaveis.
// e = {r (retrato decifrado), vigia, vigiaErro, pos, precisao, direcao (bussola), online, agora, perto (pontos buscados
// longe da casa), casaPropria (casa marcada neste aparelho), contatos, tema, filtro, aberto (ponto expandido),
// guia (guia aberto), lembrada (chave guardada)}.
// Nada vindo dos dados vira HTML: so textContent e atributos.
import { GUIAS, ordemPara, passosDe } from "./guias.js";
import { ICONE_TIPO, icone } from "./icones.js";
import { FICHAS, acaoDe, cenario, gpsInterferido, plano, pontoPreferido } from "./cenarios.js";
import { JANELA_PREPARO_H, aSeguir, adiante, diaLocal, rotuloDia } from "./adiante.js";
import { avisoRede, mapaVelho, planoDaArea } from "./mapa-offline.js";
import { distanciaKm, duracao, escolherDiagnostico, frescorPacote, linkSms, numerosEmergencia, paisValido, tempestadeDoPacote, luz, minutosAPe, pontoCardeal, VIGIA_MIN, PACOTE_MIN,
  pontosEssenciais, rumo, textoSms, ajustesContexto, minutosVeiculo } from "./logica.js";

export const NIVEIS = [
  { palavra: "Normal", classe: "n0", icone: "ok" },
  { palavra: "Atenção", classe: "n1", icone: "atencao" },
  { palavra: "Alerta", classe: "n2", icone: "alerta" },
  { palavra: "Perigo", classe: "n3", icone: "perigo" },
];
export const NOMES_TIPO = { policia: "Polícia", bombeiros: "Bombeiros", hospital: "Hospital", upa: "Clínica/UPA", farmacia: "Farmácia",
  posto: "Posto", estacao: "Estação", terminal: "Terminal", casa: "Casa" };
export const FILTROS = [
  ["todos", "Todos", null], ["saude", "Saúde", ["hospital", "upa"]], ["policia", "Polícia", ["policia"]],
  ["farmacia", "Farmácia", ["farmacia"]], ["posto", "Posto", ["posto"]], ["transporte", "Transporte", ["estacao", "terminal"]],
  ["bombeiros", "Bombeiros", ["bombeiros"]],
];
const ICONE_GUIA = { apagao: "raio", transporte: "onibus", anoitecer: "lua", chuva: "chuva", incendio: "bombeiros", desordem: "escudo", protesto: "atencao", calor: "calor", sem_sinal: "semSinal", gps: "bussola", acesso_rural: "carro" };

// --- utilitarios -------------------------------------------------------------------------------------------------
export function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined && texto !== null) e.textContent = String(texto);
  return e;
}
const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
export const km = (v) => (v < 1 ? `${Math.round(v * 1000)} m` : `${v.toFixed(1).replace(".", ",")} km`);
const tel = (n) => `tel:${String(n).replace(/[^0-9+]/g, "")}`;
const curto = (nome, max = 34) => (nome && nome.length > max ? `${nome.slice(0, max - 1)}…` : nome);

function seta(graus, direcao, classe = "seta") {
  const s = icone("seta", `ic ${classe}`);
  s.style.transform = `rotate(${Math.round(direcao == null ? graus : graus - direcao)}deg)`;
  return s;
}
/** Icone do tipo de ponto num selo com a cor da categoria (saude, policia, farmacia...). */
function seloTipo(tipo, extra = "") {
  const s = el("span", `selo-tipo t-${tipo || "local"}${extra ? ` ${extra}` : ""}`);
  s.appendChild(icone(ICONE_TIPO[tipo] || "local", "ic tipo"));
  return s;
}
function botao(texto, acao, classe = "bt", extra = {}) {
  const b = el("button", classe, texto);
  b.type = "button";
  b.dataset.acao = acao;
  for (const [k, v] of Object.entries(extra)) b.dataset[k] = v;
  return b;
}
function link(texto, href, classe = "bt") {
  const a = el("a", classe, texto);
  a.href = href;
  return a;
}
export function urlGoogleMaps(ponto, modo = "walking") {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${ponto.lat},${ponto.lon}`)}&travelmode=${modo}`;
}

export const casaDe = (e) => e.casaPropria || (e.r && e.r.rua && e.r.rua.casa) || null;
export const pontosDe = (e) => (e.perto && e.perto.length ? e.perto : (e.r && e.r.rua && e.r.rua.pontos && e.r.rua.pontos.lista)) || [];
export const luzDe = (e) => { const p = e.pos || casaDe(e); return p ? luz(p.lat, p.lon, e.agora) : null; };

/** Estado geral: cenario (condicoes combinadas), plano (uma decisao) e a frase da faixa. `acao` = texto do plano. */
export function situacao(e) {
  const rua = (e.r && e.r.rua) || {};
  const esc = escolherDiagnostico(rua, e.vigia);
  const d = esc.d;
  const l = luzDe(e);
  const casa = casaDe(e);
  const cen = cenario({ diag: d, luz: l, agora: e.agora, pos: e.pos, casa, ctx: e.ctx, online: e.online !== false, tempestade: tempestadeDoPacote(e.r) });
  const pl = plano({ cen, pos: e.pos, casa, pontos: pontosDe(e), luz: l, agora: e.agora, ctx: e.ctx });
  const p = cen.principal;
  let frase = d ? d.frase : "Ainda sem diagnóstico: o Sentinela da casa não publicou o Modo Rua.";
  if (p && p.tipo === "tempestade") {
    // so o aparelho sabe quando chega aqui (recalculada para a posicao atual): vale mais que a frase do backend
    frase = p.raios === false
      ? (p.eta ? `Tempestade ${p.intensidade} sem raios chega em ~${p.eta} min, vindo de ${p.de}: chuva forte e vento.` : "Tempestade sobre você agora: chuva forte e vento.")
      : (p.eta ? `Tempestade ${p.intensidade} com raios chega em ~${p.eta} min, vindo de ${p.de}.` : "Tempestade com raios sobre você agora.");
  } else if (p && (!d || d.situacao === "normal")) {
    // condicao que a `situacao` do backend nao cobre (calor) ou que so o aparelho ve (anoitecer)
    if (p.tipo === "anoitecer") {
      const longe = km(cen.longeKm), modo = ajustesContexto(e.ctx).rural ? "de carro" : "a pé";
      frase = l && !l.dia ? `Escureceu e você está a ${longe} de casa.`
        : `Você está a ${longe} de casa (${duracao(p.minutos)} ${modo}) e o dia está acabando.`;
    } else {
      const item = d && (d.itens || []).find((i) => i.tipo === p.tipo);
      frase = item ? `${item.texto}.` : `${FICHAS[p.tipo].titulo}.`;
    }
  }
  const ad = adiante({ r: e.r, agora: e.agora, luz: l, pos: e.pos, casa, ctx: e.ctx, cen });
  return { nivel: cen.nivel, frase, acao: pl.texto, diag: d, origem: esc.origem, gerado: esc.gerado, cen, plano: pl, ad, agora: e.agora };
}

/** Blocos da aba Agora, na ordem, conforme o momento: crise real, crise provavel (prepare-se) ou normal. */
export function montarAgora(s) {
  const ad = s.ad;
  if (ad.modo === "crise") {
    return ["faixa", "plano", "condicoes", "notas", aSeguir(ad, s.cen, s.agora).length ? "aSeguir" : null, "tiles"].filter(Boolean);
  }
  if (ad.modo === "preparar") {
    return ["faixa", "plano", tarefasPreparo(s).length ? "preparo" : null, ad.linha.length ? "linha" : null, "notas", "tiles",
      ad.semana.length ? "semana" : null].filter(Boolean);
  }
  return ["faixa", "plano", "notas", "tiles", ad.tarefas.length ? "vantagem" : null, ad.semana.length ? "semana" : null].filter(Boolean);
}

// --- AGORA ------------------------------------------------------------------------------------------------------
function tile(rotulo, valor, sub, ic, classe = "", acao = null) {
  const t = el(acao ? "button" : "div", `tile ${classe}`);
  if (acao) { t.type = "button"; t.dataset.acao = acao; }
  const cab = el("div", "tile-rot");
  cab.appendChild(icone(ic));
  cab.appendChild(el("span", "", rotulo));
  t.appendChild(cab);
  const v = el("div", "tile-val");
  if (valor instanceof Node) v.appendChild(valor); else v.textContent = valor;
  t.appendChild(v);
  if (sub) t.appendChild(el("div", "tile-sub", sub));
  return t;
}

/** Linhas de detalhe de cada condicao: so o que ajuda a decidir naquela crise (dados do pacote e do aparelho). */
function detalhesCondicao(c, e, s) {
  const itens = (s.diag && s.diag.itens) || [];
  const item = (tipo) => itens.find((i) => i.tipo === tipo);
  const linhas = [];
  const aj = ajustesContexto(e.ctx);
  const apoio = (ficha, rotulo) => {
    if (!e.pos) return;
    const p = pontoPreferido(ficha, pontosDe(e), e.pos, aj.raioTipoKm);
    if (p) linhas.push(`${rotulo}: ${curto(p.nome, 30) || NOMES_TIPO[p.tipo]} (${NOMES_TIPO[p.tipo]}${p.h24 ? ", 24 h" : ""}) a ${km(p.km)}`);
  };
  if (c.tipo === "tempestade") {
    linhas.push(c.eta ? `Chega em ~${c.eta} min (${hora(e.agora + c.eta * 60000)}), vindo de ${c.de}${c.vel ? ` a ${Math.round(c.vel)} km/h` : ""}` : "Sobre você agora");
    linhas.push(`Tempestade ${c.intensidade}, observada há ${Math.round((e.agora - c.observado) / 60000)} min (${c.raios === false
      ? `nuvem vista pelo satélite GOES-19, sem raios${c.chuva ? `; chuva estimada de ~${Math.round(c.chuva)} mm/h` : ""}` : "raios do satélite GOES-19"})`);
  }
  if (c.tipo === "aviso") for (const t of c.eventos || itens.filter((i) => i.tipo === "aviso").map((i) => i.texto)) linhas.push(t);
  if (c.tipo === "chuva" && item("chuva")) linhas.push(`${item("chuva").texto}${item("chuva").t ? ` por volta de ${hora(Date.parse(item("chuva").t))}` : ""}`);
  if (c.tipo === "incendio") {
    const i = item("incendio");
    const casa = casaDe(e);
    const onde = casa && c.lat != null ? `, ${pontoCardeal(rumo(casa, { lat: c.lat, lon: c.lon }))} da casa` : "";
    linhas.push(`${i ? i.texto : "Incêndio perto"}${c.km != null ? ` · a ${km(c.km)}${onde}` : ""}`);
    if (i && i.fonte) linhas.push(`Fonte: ${i.fonte}`);
  }
  if (c.tipo === "desordem" || c.tipo === "protesto") {
    const i = item(c.tipo);
    linhas.push(`Notícias da cidade, sem localização exata${c.veiculos ? ` · ${c.veiculos} veículos em 6 h` : ""}`);
    for (const m of (i && i.manchetes) || []) linhas.push(`“${curto(m, 90)}”`);
    if (c.tipo === "protesto" && (c.ruas || []).length) linhas.push(`Ruas fechadas agora perto da casa (TomTom): ${c.ruas.join("; ")}`);
    if (c.tipo === "desordem") apoio(FICHAS.desordem, "Lugar movimentado mais perto");
  }
  if (c.tipo === "calor" && item("calor")) linhas.push(`${item("calor").texto}${item("calor").t ? ` por volta de ${hora(Date.parse(item("calor").t))}` : ""}`);
  if (c.tipo === "apagao_regional" || c.tipo === "queda_energia") apoio(FICHAS[c.tipo], "Costuma ter gerador");
  if (c.tipo === "transporte") apoio(FICHAS.transporte, "Terminal mais perto");
  if (c.tipo === "calor") apoio(FICHAS.calor, "Para se refrescar ou pedir ajuda");
  if (c.tipo === "anoitecer") {
    const l = luzDe(e);
    linhas.push(l && l.dia ? `Escurece em ${duracao((l.porMs - e.agora) / 60000)}, às ${hora(l.porMs)}` : `Escuro desde ${l ? hora(l.porMs) : "—"}`);
    if (c.minutos != null) linhas.push(`Casa: ${duracao(c.minutos)} ${aj.rural ? "de carro" : "a pé"}`);
  }
  return linhas;
}

/** Selo com a forma e a palavra do nivel (nunca so cor): triangulo Atencao, losango Alerta, octogono Perigo. */
function seloNivel(nivel) {
  const n = NIVEIS[nivel] || NIVEIS[0];
  const s = el("span", `selo-nivel ${n.classe}`);
  s.appendChild(icone(n.icone, "ic"));
  s.appendChild(el("span", "", n.palavra));
  return s;
}

function cartaoCondicao(c, e, s) {
  const f = FICHAS[c.tipo];
  const card = el("section", `cond n${c.nivel}`);
  const cab = el("div", "cond-cab");
  cab.appendChild(icone(f.icone, "ic"));
  cab.appendChild(el("h2", "cond-tit", f.titulo));
  cab.appendChild(seloNivel(c.nivel));
  card.appendChild(cab);
  card.appendChild(el("p", "cond-acao", acaoDe(c)));
  const det = detalhesCondicao(c, e, s);
  if (det.length) {
    const ul = el("ul", "cond-det");
    det.forEach((t) => ul.appendChild(el("li", "", t)));
    card.appendChild(ul);
  }
  if (f.guia && GUIAS[f.guia]) card.appendChild(botao("Como agir · passo a passo", "abrir-guia", "bt fraco-bt", { valor: f.guia }));
  return card;
}

const PREPARE = { palavra: "Prepare-se", classe: "prep", icone: "relogio" };

function blocoFaixa(e, s) {
  const ad = s.ad;
  const prep = ad.modo === "preparar" && ad.janela;
  const n = prep ? PREPARE : NIVEIS[s.nivel] || NIVEIS[0];
  const faixa = el("section", `faixa ${n.classe}`);
  faixa.setAttribute("aria-label", `Estado: ${n.palavra}`);
  const topo = el("div", "faixa-topo");
  topo.appendChild(icone(n.icone, "ic grande"));
  topo.appendChild(el("span", "faixa-palavra", n.palavra.toUpperCase()));
  faixa.appendChild(topo);
  faixa.appendChild(el("p", "faixa-frase", prep ? `${ad.janela.titulo}.` : s.frase));
  const fr = frescorPacote(s.gerado, e.agora, s.origem === "vigia" ? VIGIA_MIN : PACOTE_MIN);
  if (fr.estado === "atrasado" || fr.estado === "velho") {
    const selo = el("p", `selo-frescor ${fr.estado}`);
    selo.appendChild(icone("relogio", "ic"));
    selo.appendChild(el("span", "", `${fr.estado === "velho" ? "Dados velhos" : "Dados atrasados"}: de ${hora(Date.parse(s.gerado))}, há ${duracao(fr.idade)}`));
    faixa.appendChild(selo);
  }
  // detalhes e fontes so se pedir
  const por = el("details", "porque");
  por.appendChild(el("summary", "", "Por quê? Motivos e fontes"));
  const ul = el("ul");
  if (prep) {
    for (const t of ad.janela.porque) ul.appendChild(el("li", `n${ad.janela.nivel}`, t));
  }
  for (const i of (s.diag && s.diag.itens) || []) {
    const li = el("li", `n${i.nivel}`, `${i.texto}${i.t ? ` (${hora(Date.parse(i.t))})` : ""}`);
    li.appendChild(el("span", "fonte", ` · ${i.fonte}`));
    for (const m of i.manchetes || []) li.appendChild(el("div", "manchete", m));
    ul.appendChild(li);
  }
  if (!ul.children.length) ul.appendChild(el("li", "", "Nenhuma falha nas fontes conferidas."));
  por.appendChild(ul);
  if (prep) por.appendChild(el("p", "fraco", "Previsão, não falha medida: o nível só sobe quando a fonte confirmar."));
  const fora = s.diag && s.diag.fontes_fora;
  if (fora && fora.length) por.appendChild(el("p", "fraco", `Não foi possível conferir: ${fora.join(", ")}.`));
  if (s.origem === "vigia") por.appendChild(el("p", "fraco", "Diagnóstico do vigia na nuvem (a casa parou de publicar)."));
  if (e.vigiaErro) por.appendChild(el("p", "fraco", e.vigiaErro));
  faixa.appendChild(por);
  return faixa;
}

/** Seu plano: UMA decisao e o botao para ir. Em "prepare-se", o plano e a janela (o que fazer antes e ate quando). */
function blocoPlano(e, s) {
  const ad = s.ad;
  const prep = ad.modo === "preparar" && ad.janela;
  const pl = s.plano;
  const casa = casaDe(e);
  const sec = el("section", `plano p-${prep ? "preparar" : pl.tipo}`);
  sec.appendChild(el("h2", "sub", prep ? "Antes que aconteça" : "Seu plano"));
  const frase = el("p", "plano-frase faixa-acao");
  frase.appendChild(icone("avancar"));
  frase.appendChild(el("span", "", prep ? ad.janela.acao : pl.texto));
  sec.appendChild(frase);
  if (prep && ad.janela.prazo && ad.janela.prazo > e.agora) {
    sec.appendChild(el("p", "plano-prazo", `Você tem ${duracao((ad.janela.prazo - e.agora) / 60000)}, até ${hora(ad.janela.prazo)}.`));
  }
  const destino = prep ? (ad.janela.destinoCasa && casa ? { tipo: "casa", lat: casa.lat, lon: casa.lon, nome: "Casa" } : null) : pl.destino;
  if (destino) {
    sec.appendChild(botao(destino.tipo === "casa" ? "Ir para casa" : `Ir até ${NOMES_TIPO[destino.tipo] || "o ponto"}`, "ir-plano", "bt cheio",
      { valor: `${destino.lat},${destino.lon}`, tipo: destino.tipo, nome: destino.nome || "" }));
  }
  if (prep && ad.janela.guia && GUIAS[ad.janela.guia]) sec.appendChild(botao("Como agir · passo a passo", "abrir-guia", "bt fraco-bt", { valor: ad.janela.guia }));
  return sec;
}

/** Ate 3 cartoes de condicao (as que decidem). */
function blocoCondicoes(e, s) {
  const frag = document.createDocumentFragment();
  for (const c of s.cen.condicoes.filter((x) => !FICHAS[x.tipo].modificador).slice(0, 3)) frag.appendChild(cartaoCondicao(c, e, s));
  return frag;
}

/** Modificadores (sem rede, rural) viram notas curtas. */
function blocoNotas(e, s) {
  const mods = s.cen.condicoes.filter((c) => FICHAS[c.tipo].modificador);
  if (!mods.length) return null;
  const notas = el("ul", "cond-notas");
  for (const c of mods) {
    const li = el("li", "");
    li.appendChild(icone(FICHAS[c.tipo].icone, "ic"));
    li.appendChild(el("span", "", `${FICHAS[c.tipo].titulo}: ${FICHAS[c.tipo].acao}`));
    notas.appendChild(li);
  }
  return notas;
}

/** Um sinal do que vem: titulo, acao e o porque (fontes cruzadas), recolhido. */
function cartaoSinal(sn) {
  const card = el("article", `sinal n${sn.nivel}`);
  const cab = el("div", "sinal-cab");
  cab.appendChild(icone(sn.icone || "atencao", "ic"));
  cab.appendChild(el("h3", "sinal-tit", sn.titulo));
  cab.appendChild(seloNivel(sn.nivel));
  if (sn.correlacoes > 0) cab.appendChild(el("span", "selo-cruzado", "cruzado"));
  card.appendChild(cab);
  card.appendChild(el("p", "sinal-acao", sn.acao));
  if (sn.porque && sn.porque.length) {
    const d = el("details", "sinal-porque");
    d.appendChild(el("summary", "", sn.correlacoes > 0 ? `Por quê? ${sn.correlacoes + 1} fontes cruzadas` : "Por quê?"));
    const ul = el("ul");
    sn.porque.forEach((t) => ul.appendChild(el("li", "", t)));
    d.appendChild(ul);
    card.appendChild(d);
  }
  return card;
}

/** Numa crise real: o que ela costuma trazer nas proximas horas (sinais que nao repetem os cartoes acima). */
function blocoASeguir(e, s) {
  const lista = aSeguir(s.ad, s.cen, e.agora).slice(0, 4);
  const sec = el("section", "a-seguir");
  sec.appendChild(el("h2", "sub", "O que vem a seguir"));
  lista.forEach((sn) => sec.appendChild(cartaoSinal(sn)));
  return sec;
}

/** Lista de preparo: o que fazer antes (curto prazo) e o que as tendencias pedem. Marcar guarda so neste aparelho. */
function listaTarefas(e, tarefas, titulo, classe, max) {
  const feito = e.feito || {};
  const ordenadas = tarefas.slice(0, max).map((t, i) => ({ t, i })).sort((a, b) => (feito[a.t.id] ? 1 : 0) - (feito[b.t.id] ? 1 : 0) || a.i - b.i).map((x) => x.t);
  const sec = el("section", classe);
  sec.appendChild(el("h2", "sub", titulo));
  const ul = el("ul", "tarefas");
  for (const t of ordenadas) {
    const li = el("li", feito[t.id] ? "tarefa feita" : "tarefa");
    const b = botao("", "feito", "tarefa-bt", { valor: t.id });
    b.setAttribute("aria-pressed", feito[t.id] ? "true" : "false");
    b.appendChild(el("span", "tarefa-caixa", feito[t.id] ? "✓" : ""));
    const txt = el("span", "tarefa-txt");
    txt.appendChild(el("span", "tarefa-o-que", t.texto));
    const prazo = !t.ate || t.ate <= e.agora ? "" : t.horizonte === "dias" ? ` · antes de ${rotuloDia(diaLocal(t.ate), e.agora)}` : ` · até ${hora(t.ate)}`;
    txt.appendChild(el("span", "tarefa-porque", `${t.de}${prazo}`));
    b.appendChild(txt);
    li.appendChild(b);
    ul.appendChild(li);
  }
  sec.appendChild(ul);
  sec.appendChild(el("p", "fraco miudo", "Marcar como feito fica só neste aparelho."));
  return sec;
}
/** Prepare-se: so o que vence nas proximas 48 h e o que as tendencias pedem (o resto aparece na semana). */
const tarefasPreparo = (s) => s.ad.tarefas.filter((t) => t.horizonte === "tendencia" || t.ate == null || t.ate - s.agora <= JANELA_PREPARO_H * 3_600_000);
const blocoPreparo = (e, s) => listaTarefas(e, tarefasPreparo(s), "Faça agora", "preparo", 5);
/** Dia normal: ate 3 tarefas que dao vantagem quando a crise vier (tendencias), mais os sinais que as geraram. */
function blocoVantagem(e, s) {
  const sec = listaTarefas(e, s.ad.tarefas, "Vantagem de hoje", "preparo vantagem", 3);
  const tend = s.ad.sinais.filter((x) => x.horizonte === "tendencia");
  if (tend.length) {
    const d = el("details", "sinal-porque");
    d.appendChild(el("summary", "", `O que está mudando devagar (${tend.length})`));
    tend.forEach((sn) => d.appendChild(cartaoSinal(sn)));
    sec.appendChild(d);
  }
  return sec;
}

/** Linha do tempo das proximas 48 h: riscos previstos, avisos, por e nascer do sol, preamar. */
function blocoLinha(e, s) {
  const sec = el("section", "linha-tempo");
  sec.appendChild(el("h2", "sub", "Próximas 48 h"));
  const ul = el("ol", "l48");
  for (const ev of s.ad.linha) {
    const li = el("li", `n${ev.nivel}`);
    const d = rotuloDia(diaLocal(ev.t), e.agora);
    li.appendChild(el("span", "l48-hora", ev.diaTodo ? d : `${d === "hoje" ? "" : `${d} `}${hora(ev.t)}`));
    li.appendChild(icone(ev.icone || "info", "ic"));
    li.appendChild(el("span", "l48-txt", ev.texto));
    ul.appendChild(li);
  }
  sec.appendChild(ul);
  return sec;
}

/** Os 7 dias numa faixa: dia com risco ganha a cor e o que ele traz escrito (a cor nunca e a unica pista). */
function blocoSemana(e, s) {
  const sec = el("section", "semana");
  sec.appendChild(el("h2", "sub", "Próximos 7 dias"));
  const grade = el("div", "semana-dias");
  for (const d of s.ad.semana) {
    const c = el("div", `sem-dia n${d.nivel}`);
    c.appendChild(el("span", "dia-rot", d.rotulo));
    c.appendChild(el("span", "dia-temp", `${d.max != null ? Math.round(d.max) : "—"}° / ${d.min != null ? Math.round(d.min) : "—"}°`));
    c.appendChild(el("span", "dia-chuva", d.chuva != null ? `${Math.round(d.chuva)} mm` : "—"));
    if (d.riscos.length) c.appendChild(el("span", "dia-risco", d.riscos.join(", ")));
    c.setAttribute("aria-label", `${d.rotulo}: ${d.condicao || ""}, máxima ${d.max ?? "—"}, mínima ${d.min ?? "—"}, chuva ${d.chuva ?? "—"} mm${d.riscos.length ? `; ${d.riscos.join(", ")}` : ""}`);
    grade.appendChild(c);
  }
  sec.appendChild(grade);
  return sec;
}

/** Blocos curtos: so os relevantes (casa sempre; escurece com risco de escuro; apoio no normal; rede com problema). */
function blocoTiles(e, s) {
  const grade = el("div", "tiles");
  const l = luzDe(e);
  const casa = casaDe(e);
  const ajCasa = ajustesContexto(e.ctx);
  const escuroImporta = s.cen.condicoes.some((c) => (FICHAS[c.tipo].conferir || []).includes("escuro")) || (l && (!l.dia || l.porMs - e.agora < 2 * 3600_000));
  if (!casa) grade.appendChild(tile("Casa", "—", "defina em ajustes", "casa", "", "ir-ajustes"));
  else if (!e.pos) grade.appendChild(tile("Casa", "—", "esperando localização", "casa"));
  else {
    const dist = distanciaKm(e.pos, casa), g = rumo(e.pos, casa);
    const v = el("span", "com-seta");
    v.appendChild(seta(g, e.direcao));
    v.appendChild(document.createTextNode(km(dist)));
    const minCasa = ajCasa.rural ? minutosVeiculo(dist) : minutosAPe(dist);
    const modoCasa = ajCasa.rural ? "de carro" : "a pé";
    grade.appendChild(tile("Casa", v, dist < 0.1 ? "você está em casa" : `${duracao(minCasa)} ${modoCasa} · ${pontoCardeal(g)}`, "casa"));
  }
  if (escuroImporta) {
    if (!l) grade.appendChild(tile("Escurece", "—", "sem localização", "sol"));
    else if (l.dia) grade.appendChild(tile("Escurece em", duracao((l.porMs - e.agora) / 60000), `às ${hora(l.porMs)}`, "sol", l.porMs - e.agora < 3600_000 ? "n1" : ""));
    else grade.appendChild(tile("Escuro desde", hora(l.porMs), `amanhece ${hora(l.nascerMs)}`, "lua", "n1"));
  }
  if (!s.cen.principal) {
    const lista = e.pos ? pontosEssenciais(pontosDe(e).filter((p) => ["hospital", "upa", "policia"].includes(p.tipo)), e.pos, 1, ajCasa.raioTipoKm) : [];
    if (lista.length) {
      const p = lista[0];
      const v = el("span", "com-seta");
      v.appendChild(seta(p.graus, e.direcao));
      v.appendChild(document.createTextNode(km(p.km)));
      grade.appendChild(tile(NOMES_TIPO[p.tipo], v, curto(p.nome, 22) || "mais perto", ICONE_TIPO[p.tipo], "", "ir-perto"));
    } else grade.appendChild(tile("Mais perto", "—", e.pos ? "nenhum ponto guardado aqui" : "esperando localização", "hospital", "", "ir-perto"));
  }
  const fr = frescorPacote(s.gerado, e.agora, s.origem === "vigia" ? VIGIA_MIN : PACOTE_MIN);
  const idade = fr.idade;
  const redeRuim = !e.online || fr.estado !== "vivo";
  if (redeRuim || !s.cen.principal) {
    grade.appendChild(tile(e.online ? "Internet" : "Sem internet", e.online ? "conectado" : "offline",
      idade == null ? "sem dados da casa"
        : `dados de ${hora(Date.parse(s.gerado))}${idade > 60 ? ` (há ${duracao(idade)})` : ""}${s.origem === "vigia" ? " · vigia" : ""}`,
      e.online ? "sinal" : "semSinal", redeRuim ? "n1" : ""));
  }
  return grade;
}

const BLOCOS = { faixa: blocoFaixa, plano: blocoPlano, condicoes: blocoCondicoes, notas: blocoNotas, aSeguir: blocoASeguir,
  preparo: blocoPreparo, vantagem: blocoVantagem, linha: blocoLinha, semana: blocoSemana, tiles: blocoTiles };

/** Aba Agora montada pelo momento (montarAgora): crise real, crise provavel ou dia normal. */
export function renderAgora(e, raiz) {
  raiz.textContent = "";
  const s = situacao(e);
  raiz.dataset.modo = s.ad.modo;
  for (const k of montarAgora(s)) {
    const no = BLOCOS[k](e, s);
    if (no) raiz.appendChild(no);
  }
}

// --- PERTO ------------------------------------------------------------------------------------------------------
export function renderNavegacao(e, raiz) {
  raiz.textContent = "";
  const nav = e.navegacao;
  const p = nav.destino || nav;
  raiz.appendChild(botao("‹ Perto", "navegacao-voltar", "voltar"));
  const titulo = el("h1", "titulo navegacao-titulo");
  titulo.appendChild(icone(ICONE_TIPO[p.tipo] || (p.tipo === "casa" ? "casa" : "local"), "ic grande"));
  titulo.appendChild(document.createTextNode(NOMES_TIPO[p.tipo] || "Destino"));
  raiz.appendChild(titulo);
  raiz.appendChild(el("p", "navegacao-nome", curto(p.nome, 60) || "Ponto sem nome no mapa"));
  if (!e.pos) {
    raiz.appendChild(el("p", "vazio", "Esperando a localização do aparelho para apontar o caminho."));
    return;
  }
  const kmDestino = distanciaKm(e.pos, p);

  // 1) bussola primeiro: so GPS e sensores do aparelho, funciona sem internet
  const graus = rumo(e.pos, p);
  const n = pontoCardeal(graus);
  const painel = el("section", "navegacao-painel");
  if (kmDestino < 0.03) {
    painel.appendChild(icone("ok", "ic navegacao-seta chegou"));
    painel.appendChild(el("strong", "navegacao-distancia", "Você chegou"));
    painel.appendChild(el("span", "navegacao-cardinal", `a ${km(kmDestino)} do ponto marcado no mapa`));
  } else {
    if (e.direcao == null) painel.appendChild(el("span", "navegacao-norte", "N"));   // sem bussola a seta e relativa ao norte
    painel.appendChild(seta(graus, e.direcao, `navegacao-seta${e.direcao == null ? " sem-bussola" : ""}`));
    painel.appendChild(el("strong", "navegacao-distancia", km(kmDestino)));
    painel.appendChild(el("span", "navegacao-cardinal", `em linha reta · ${n} · ${Math.round(graus)}°`));
    if (e.direcao == null) {
      painel.appendChild(el("p", "alerta", e.bussolaErro || "Ligue a bússola para a seta apontar o caminho."));
      painel.appendChild(botao(e.bussolaErro ? "Tentar novamente" : "Ligar bússola", "bussola", "bt cheio"));
      painel.appendChild(el("p", "fraco", `Sem bússola, siga para ${n} (${Math.round(graus)}° a partir do norte).`));
    } else {
      painel.appendChild(el("p", "navegacao-instrucao", "Segure o celular deitado e gire até a seta ficar para cima: essa é a direção."));
      painel.appendChild(el("p", "fraco", `Bússola ativa${e.bussolaFonte ? ` · ${e.bussolaFonte}` : ""}${e.declinacao != null ? ` · declinação magnética de ${Math.round(e.declinacao)}° corrigida` : ""}.`));
      painel.appendChild(botao("Recalibrar bússola", "bussola", "bt fraco-bt"));
    }
  }
  raiz.appendChild(painel);
  const info = el("div", "navegacao-info");
  info.appendChild(tile("A pé", duracao(minutosAPe(kmDestino)), "em linha reta; pelas ruas costuma ser mais", "local"));
  // interferencia de GPS na regiao (avioes ADS-B): o celular pode informar boa precisao numa posicao falsa
  const gpsRuim = gpsInterferido(escolherDiagnostico((e.r && e.r.rua) || {}, e.vigia).d);
  info.appendChild(gpsRuim
    ? tile("GPS", e.precisao ? `±${Math.round(e.precisao)} m` : "—", "interferência de GPS na região: confira por placas e ruas", "sinal", "n1")
    : e.precisao
      ? tile("GPS", `±${Math.round(e.precisao)} m`, e.precisao > 100 ? "impreciso: vá para céu aberto" : "precisão da posição agora", "sinal", e.precisao > 100 ? "n1" : "")
      : tile("GPS", "—", "esperando a precisão", "sinal"));
  raiz.appendChild(info);

  // 2) rota pelas ruas: precisa de internet
  const acoes = el("div", "acoes");
  if (e.online) {
    const externo = link("Rota pelas ruas (Google Maps)", urlGoogleMaps(p, nav.modo === "carro" ? "driving" : "walking"), "bt cheio");
    externo.target = "_blank";
    externo.rel = "noopener";
    acoes.appendChild(externo);
  }
  if (p.tel) acoes.appendChild(link(`Ligar ${p.tel}`, tel(p.tel), "bt"));
  if (acoes.children.length) raiz.appendChild(acoes);
  if (!e.online) raiz.appendChild(el("p", "aviso-txt", "Sem internet: siga a seta da bússola. A rota pelas ruas abre quando houver sinal."));

  // 3) caminho pelas ruas: motor da aba Viagem (rota, tempo e avisos no trajeto, apoios); abre o painel "A caminho"
  if (nav.planejando) raiz.appendChild(el("p", "vazio planejando", nav.aviso || "Calculando o caminho pelas ruas…"));
  if (nav.erro) raiz.appendChild(el("p", "alerta", nav.erro));
  if (e.online && e.pos && !nav.planejando) {
    const modos = el("div", "acoes");
    modos.appendChild(botao("Caminho a pé", "modo-navegacao", "bt", { valor: "a_pe" }));
    modos.appendChild(botao("Caminho de carro", "modo-navegacao", "bt", { valor: "veiculo" }));
    raiz.appendChild(modos);
  }
  raiz.appendChild(el("p", "rodape", "A bússola usa só o GPS e os sensores do aparelho: funciona sem internet. Ponto do OpenStreetMap: onde fica, não se está aberto."));
}

/** Rotulo do filtro da crise na aba Perto ("Para o apagão") e a linha que explica a escolha. */
const PARA_CRISE = { aviso: "o aviso", chuva: "a chuva", incendio: "o incêndio", desordem: "a desordem", protesto: "o protesto", apagao_regional: "o apagão", queda_energia: "a falta de luz",
  transporte: "a greve", anoitecer: "a noite", calor: "o calor" };
function notaCrise(f) {
  const nomes = (f.preferidos || []).map((t) => NOMES_TIPO[t].toLowerCase());
  const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0];
  const base = f.destino === "abrigo" && !f.preferidos ? "o lugar firme mais perto, de qualquer tipo"
    : f.preferidos && f.preferidos.includes("posto") ? `lugares que costumam ter gerador: ${lista}` : lista;
  return `${f.titulo}: ${base}${f.h24 ? " (abertos 24 h primeiro)" : ""}.`;
}

export function renderPerto(e, raiz) {
  raiz.textContent = "";
  if (e.navegacao) { renderNavegacao(e, raiz); return; }
  raiz.appendChild(el("h1", "titulo", "Perto de você"));
  raiz.appendChild(el("p", "titulo-sub", "Serviços essenciais ordenados pela distância. Toque para ver o caminho."));
  // com crise: um primeiro filtro "Para {crise}" com os tipos da ficha, escolhido ate a pessoa tocar em outro (filtro null)
  const principal = situacao(e).cen.principal;
  const ficha = principal ? FICHAS[principal.tipo] : null;
  const filtro = e.filtro === "crise" && !ficha ? "todos" : (e.filtro || (ficha ? "crise" : "todos"));
  const chips = el("div", "chips");
  chips.setAttribute("role", "toolbar");
  const opcoes = ficha ? [["crise", `Para ${PARA_CRISE[principal.tipo] || ficha.titulo.toLowerCase()}`, ficha.preferidos], ...FILTROS] : FILTROS;
  for (const [id, rotulo] of opcoes) {
    const b = botao(rotulo, "filtro", `chip${filtro === id ? " ativo" : ""}${id === "crise" ? " chip-crise" : ""}`, { valor: id });
    b.setAttribute("aria-pressed", String(filtro === id));
    chips.appendChild(b);
  }
  raiz.appendChild(chips);
  if (filtro === "crise") raiz.appendChild(el("p", "crise-nota", notaCrise(ficha)));
  if (!e.pos) { raiz.appendChild(el("p", "vazio", "Esperando a localização do aparelho (permita o acesso à localização).")); return; }
  const tipos = (opcoes.find(([id]) => id === filtro) || FILTROS[0])[2];
  const todos = pontosDe(e);
  const aj = ajustesContexto(e.ctx);
  const pts = tipos ? pontosEssenciais(todos.filter((p) => tipos.includes(p.tipo)), e.pos, 20, aj.raioTipoKm)
    : pontosEssenciais(todos, e.pos, 20, aj.raioTipoKm);
  if (filtro === "crise" && ficha.h24) {   // apagao, anoitecer: os abertos 24 h dentro do raio primeiro, depois pela distancia
    const aberto = (p) => (p.h24 && p.km <= aj.raioTipoKm ? 1 : 0);
    pts.sort((a, b) => aberto(b) - aberto(a) || a.km - b.km);
  }
  if (aj.rural) raiz.appendChild(el("p", "ctx-selo", `Área rural · apoios a até ${aj.raioTipoKm} km · considere ir de carro`));
  if (!pts.length) {
    const pend = e.r && e.r.rua && e.r.rua.pontos && e.r.rua.pontos.pendente;
    raiz.appendChild(el("p", "vazio", pend ? "A lista de pontos ainda está sendo montada pelo Sentinela da casa." : "Nenhum ponto deste tipo guardado para esta área."));
    return;
  }
  const ul = el("ul", "lista");
  pts.forEach((p, i) => {
    const id = `${p.tipo}:${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    const li = el("li", e.aberto === id ? "aberto" : "");
    const linha = botao("", "navegar", "linha", { valor: id });
    linha.setAttribute("aria-label", `Navegar para ${curto(p.nome) || NOMES_TIPO[p.tipo]}`);
    linha.appendChild(seloTipo(p.tipo));
    const txt = el("span", "linha-txt");
    txt.appendChild(el("span", "linha-nome", curto(p.nome) || NOMES_TIPO[p.tipo]));
    txt.appendChild(el("span", "linha-sub", `${p.nome ? NOMES_TIPO[p.tipo] : "sem nome no mapa"}${p.h24 ? " · 24 h" : ""}`));
    linha.appendChild(txt);
    const dist = el("span", "linha-dist");
    dist.appendChild(seta(p.graus, e.direcao, "seta peq"));
    dist.appendChild(document.createTextNode(km(p.km)));
    linha.appendChild(dist);
    li.appendChild(linha);
    if (e.aberto === id) {
      const det = el("div", "linha-det");
      if (p.nome && p.nome.length > 34) det.appendChild(el("p", "", p.nome));
      const acoes = el("div", "acoes");
      acoes.appendChild(link("Ir com o Google Maps", `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking`, "bt"));
      if (p.tel) acoes.appendChild(link(`Ligar ${p.tel}`, tel(p.tel), "bt"));
      det.appendChild(acoes);
      li.appendChild(det);
    }
    ul.appendChild(li);
    if (i === 0 && p.km > 5) raiz.appendChild(el("p", "aviso-txt", "Você está fora da área guardada: os pontos podem estar longe."));
  });
  raiz.appendChild(ul);
  raiz.appendChild(el("p", "rodape", "Do OpenStreetMap: mostra onde fica, não se está aberto agora."));
}

// --- SOS --------------------------------------------------------------------------------------------------------
export function renderSos(e, raiz) {
  raiz.textContent = "";
  raiz.appendChild(el("h1", "titulo perigo", "Pedir ajuda"));
  raiz.appendChild(el("p", "titulo-sub", "Toque para ligar. A ligação de emergência é gratuita e funciona sem crédito."));
  // numeros do pais onde voce esta (fora do pais da casa, os da casa nao valem); sem saber o pais, os da casa
  const em = numerosEmergencia(e.r, paisValido(e.paisAqui, e.pos));
  const nums = em.lista;
  if (em.fora) {
    raiz.appendChild(el("p", "aviso-txt", `Você está em ${em.pais}: estes são os números daqui, não os do país da casa.`));
  }
  if (em.gsm) raiz.appendChild(el("p", "fraco", "112 é o número de emergência dos celulares: na maioria dos países chega ao serviço local."));
  // a tabela (crise.EMERGENCIA) vem na ordem de importancia: os 3 primeiros grandes, o resto em "Mais numeros"
  const lista = nums.slice(0, 3);
  const grade = el("div", "ligar");
  for (const t of lista) {
    const a = link("", tel(t.numero), "ligar-bt");
    a.appendChild(icone("telefone"));
    a.appendChild(el("span", "ligar-num", t.numero));
    a.appendChild(el("span", "ligar-nome", t.nome));
    grade.appendChild(a);
  }
  raiz.appendChild(grade);
  const resto = nums.filter((t) => !lista.includes(t));
  if (resto.length) {
    const mais = el("details", "mais");
    mais.appendChild(el("summary", "", "Mais números"));
    const ul = el("ul", "mais-lista");
    for (const t of resto) { const li = el("li"); li.appendChild(link(`${t.nome} · ${t.numero}`, tel(t.numero), "bt fraco-bt")); ul.appendChild(li); }
    mais.appendChild(ul);
    raiz.appendChild(mais);
  }

  // rural: estrada pavimentada mais proxima, para quem vem buscar (guardada no aparelho; vale sem sinal)
  const acesso = ajustesContexto(e.ctx).rural && e.acesso && !e.acesso.nenhum && e.pos ? e.acesso : null;
  let extraSms = null;
  if (acesso) {
    const kmAc = distanciaKm(e.pos, acesso), g = rumo(e.pos, acesso);
    const nome = acesso.nome || "estrada pavimentada";
    const bloco = el("section", "acesso");
    bloco.appendChild(el("h2", "sub", "Acesso pavimentado mais próximo"));
    const v = el("p", "acesso-val com-seta");
    v.appendChild(seta(g, e.direcao));
    v.appendChild(document.createTextNode(`${nome} a ${km(kmAc)} · ${pontoCardeal(g)}`));
    bloco.appendChild(v);
    bloco.appendChild(el("p", "fraco", `Onde um carro ou ambulância chega mais fácil. Conferido às ${hora(acesso.em)} (OpenStreetMap).`));
    raiz.appendChild(bloco);
    extraSms = `Acesso pela ${nome} a ~${Math.max(1, Math.round(kmAc))} km daqui.`;
  } else if (ajustesContexto(e.ctx).rural && e.acesso && e.acesso.nenhum) {
    raiz.appendChild(el("p", "fraco", `Nenhuma estrada pavimentada mapeada a até ${e.acesso.raioKm} km.`));
  }

  raiz.appendChild(el("h2", "sub", "Avisar a família por SMS"));
  const sms = el("div", "acoes");
  const contatos = e.contatos || [];
  sms.appendChild(link("Estou bem", linkSms(contatos, textoSms("bem", e.pos, e.agora, null, e.posT)), "bt"));
  sms.appendChild(link("Preciso de ajuda", linkSms(contatos, textoSms("ajuda", e.pos, e.agora, extraSms, e.posT)), "bt perigo"));
  raiz.appendChild(sms);
  raiz.appendChild(el("p", "fraco", contatos.length ? `Para: ${contatos.join(", ")}` : "Sem contatos salvos: o SMS abre para você escolher. Salve em ajustes."));

  raiz.appendChild(el("h2", "sub", "Sua posição (para ditar)"));
  const coord = el("div", "coord");
  if (e.pos) {
    coord.appendChild(el("div", "coord-num", `${e.pos.lat.toFixed(5)}, ${e.pos.lon.toFixed(5)}`));
    const lida = Number.isFinite(e.posT) ? `lida às ${hora(e.posT)}` : null;
    const prec = e.precisao ? `precisão de ±${Math.round(e.precisao)} m` : null;
    if (lida || prec) coord.appendChild(el("div", "fraco", [prec, lida].filter(Boolean).join(", ")));
    coord.appendChild(botao("Copiar", "copiar", "bt fraco-bt", { valor: `${e.pos.lat.toFixed(5)}, ${e.pos.lon.toFixed(5)}` }));
  } else coord.appendChild(el("div", "fraco", "Esperando a localização do aparelho."));
  raiz.appendChild(coord);
}

// --- GUIAS ------------------------------------------------------------------------------------------------------
export function renderGuias(e, raiz) {
  raiz.textContent = "";
  const s = situacao(e);
  const destaque = s.cen.guias.filter((g) => GUIAS[g]);   // condicoes do cenario, na prioridade das fichas
  const { rural } = ajustesContexto(e.ctx);
  if (e.guia && GUIAS[e.guia]) {
    const g = GUIAS[e.guia];
    raiz.appendChild(botao("‹ Guias", "guia-voltar", "voltar"));
    const t = el("h1", "titulo");
    t.appendChild(icone(ICONE_GUIA[e.guia] || "guias", "ic grande"));
    t.appendChild(document.createTextNode(g.titulo));
    raiz.appendChild(t);
    if (rural && g.rural) raiz.appendChild(el("p", "ctx-selo", "Área rural · passos adaptados"));
    const ol = el("ol", "passos");
    for (const p of passosDe(e.guia, rural)) ol.appendChild(el("li", "", p));
    raiz.appendChild(ol);
    raiz.appendChild(el("p", "rodape", "Orientação geral; siga sempre a instrução das autoridades locais."));
    return;
  }
  raiz.appendChild(el("h1", "titulo", "O que fazer"));
  raiz.appendChild(el("p", "titulo-sub", "Passo a passo para cada situação. Funciona sem internet."));
  if (rural) raiz.appendChild(el("p", "ctx-selo", "Área rural · passos adaptados"));
  const grade = el("div", "guias");
  for (const k of [...destaque, ...ordemPara(rural).filter((x) => !destaque.includes(x))]) {
    const b = botao("", "guia", `guia-bt${destaque.includes(k) ? " destaque" : ""}`, { valor: k });
    const ic = el("span", "guia-ic");
    ic.appendChild(icone(ICONE_GUIA[k] || "guias"));
    b.appendChild(ic);
    b.appendChild(el("span", "guia-nome", GUIAS[k].titulo));
    if (destaque.includes(k)) b.appendChild(el("span", "selo", "agora"));
    b.appendChild(icone("avancar", "ic chevron"));
    grade.appendChild(b);
  }
  raiz.appendChild(grade);
}

// --- AJUSTES ----------------------------------------------------------------------------------------------------
const mb = (b) => `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace(".", ",")} MB`;
const data = (ms) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Mapa offline (R4b): estado, estimativa antes de baixar, progresso e apagar. Baixar so a pedido (app.js confirma). */
export function renderMapaOffline(e, g) {
  const m = e.mapa || {};
  const meta = m.meta || null;
  if (m.baixando) {
    const { feitas, total, bytes } = m.baixando;
    g.appendChild(el("p", "mapa-progresso", `Baixando: ${feitas} de ${total} peças (${mb(bytes)})`));
    const barra = el("progress");
    barra.max = total || 1; barra.value = feitas; barra.setAttribute("aria-label", "Progresso do mapa offline");
    g.appendChild(barra);
    g.appendChild(botao("Cancelar", "mapa-cancelar", "bt fraco-bt"));
    return;
  }
  if (meta) {
    g.appendChild(el("p", "fraco", `Guardado em ${data(meta.em)}: ${meta.pecas} peças (${mb(meta.bytes)}), cerca de ${meta.raioKm} km em volta da casa. `
      + "O mapa de ruas abre sem internet, dirigindo e a pé."));
    if (mapaVelho(meta, e.agora)) g.appendChild(el("p", "aviso-mapa", "Tem mais de 3 meses: vale atualizar quando estiver no Wi-Fi."));
    if (meta.falhas) g.appendChild(el("p", "fraco", `${meta.falhas} peça(s) não vieram; atualizar tenta de novo.`));
  } else {
    g.appendChild(el("p", "fraco", "Sem mapa guardado. Com ele, o mapa de ruas da área da casa abre sem internet (dirigindo e a pé)."));
  }
  const casa = casaDe(e);
  if (!casa) { g.appendChild(el("p", "fraco", "Defina a residência para baixar o mapa da área dela.")); return; }
  const plano = planoDaArea(casa);
  g.appendChild(el("p", "fraco", `Área: ~${plano.raioKm} km em volta da casa, ${plano.pecas.length} peças (estimativa de ${plano.estimativaMB} MB). Fonte: OpenFreeMap.`));
  const aviso = avisoRede();
  if (aviso) g.appendChild(el("p", "aviso-mapa", `${aviso} Prefira baixar no Wi-Fi.`));
  if (m.erro) g.appendChild(el("p", "aviso-mapa", `Não foi possível baixar: ${m.erro}`));
  const ac = el("div", "acoes");
  const b = botao(meta ? "Atualizar mapa" : "Baixar mapa da casa", "mapa-baixar", meta ? "bt fraco-bt" : "bt");
  b.disabled = e.online === false;
  if (e.online === false) b.title = "Precisa de internet para baixar";
  ac.appendChild(b);
  if (meta) ac.appendChild(botao("Apagar mapa", "mapa-apagar", "bt fraco-bt"));
  g.appendChild(ac);
}

function grupo(raiz, titulo) {
  const g = el("section", "grupo");
  g.appendChild(el("h2", "sub", titulo));
  raiz.appendChild(g);
  return g;
}
export function renderAjustes(e, raiz) {
  raiz.textContent = "";
  raiz.appendChild(el("h1", "titulo", "Ajustes"));
  const c = grupo(raiz, "Residência");
  c.appendChild(el("p", "fraco", e.casaPropria
    ? "Residência pessoal marcada neste aparelho. Agora e Perto continuam usando sua localização atual."
    : e.r && e.r.rua && e.r.rua.casa
      ? "Residência do seu pacote. Agora e Perto continuam usando sua localização atual."
      : "Nenhuma residência definida. Agora e Perto usam sua localização atual."));
  const ac = el("div", "acoes");
  const aqui = botao("Definir residência aqui", "casa-aqui", "bt");
  aqui.disabled = !e.pos;
  aqui.title = e.pos ? "Usar a localização atual do aparelho" : "Aguardando a localização do aparelho";
  ac.appendChild(aqui);
  if (e.casaPropria) ac.appendChild(botao("Usar a casa do Sentinela", "casa-padrao", "bt fraco-bt"));
  c.appendChild(ac);

  const f = grupo(raiz, "Contatos da família (SMS)");
  const form = el("form", "form-contatos");
  const inp = el("input");
  inp.name = "contatos"; inp.type = "tel"; inp.placeholder = "telefones separados por vírgula"; inp.value = (e.contatos || []).join(", ");
  inp.setAttribute("aria-label", "Telefones da família");
  const salvar = el("button", "bt", "Salvar");
  salvar.type = "submit";
  form.appendChild(inp); form.appendChild(salvar);
  f.appendChild(form);
  f.appendChild(el("p", "fraco", "Ficam só neste aparelho."));

  const b = grupo(raiz, "Bússola");
  b.appendChild(el("p", "fraco", e.direcao == null ? "Será ativada automaticamente ao escolher um objetivo em Perto." : `Ligada: as setas apontam para a frente do celular (${e.bussolaFonte || "sensor"}${e.declinacao != null ? `; declinação magnética de ${Math.round(e.declinacao)}° corrigida` : ""}).`));

  renderMapaOffline(e, grupo(raiz, "Mapa offline"));

  const t = grupo(raiz, "Tema");
  const tem = el("div", "chips");
  for (const [id, rotulo] of [["auto", "Automático"], ["claro", "Claro"], ["escuro", "Escuro"]]) {
    const bt = botao(rotulo, "tema", `chip${(e.tema || "auto") === id ? " ativo" : ""}`, { valor: id });
    bt.setAttribute("aria-pressed", String((e.tema || "auto") === id));
    tem.appendChild(bt);
  }
  t.appendChild(tem);

  const s = grupo(raiz, "Senha");
  s.appendChild(el("p", "fraco", e.lembrada ? "A chave está lembrada neste aparelho: abre sem digitar a senha." : "A senha não está lembrada neste aparelho."));
  if (e.lembrada) s.appendChild(botao("Esquecer neste aparelho", "esquecer", "bt fraco-bt"));

  if (e.pessoal) {
    const p = grupo(raiz, "Este aparelho");
    p.appendChild(el("p", "fraco", "Abre o seu pacote pessoal (a sua casa), cifrado com a senha da sua conta."));
    p.appendChild(botao("Desvincular este aparelho", "desvincular", "bt fraco-bt"));
  }

  const o = grupo(raiz, "Mais");
  const ao = el("div", "acoes");
  const voltar = link("Voltar ao painel", "#", "bt fraco-bt");
  voltar.dataset.acao = "voltar";
  ao.appendChild(voltar);
  o.appendChild(ao);
  const rua = (e.r && e.r.rua) || {};
  if (rua.gerado) o.appendChild(el("p", "fraco", `Dados da casa de ${new Date(rua.gerado).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`));
}
