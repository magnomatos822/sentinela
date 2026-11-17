// Modo Rua · telas. Cada funcao desenha uma aba a partir do estado `e` (sem rede, sem efeitos): testaveis.
// e = {r (retrato decifrado), vigia, vigiaErro, pos, precisao, direcao (bussola), online, agora, perto (pontos buscados
// longe da casa), casaPropria (casa marcada neste aparelho), contatos, tema, filtro, aberto (ponto expandido),
// guia (guia aberto), lembrada (chave guardada)}.
// Nada vindo dos dados vira HTML: so textContent e atributos.
import { GUIAS, ordemPara, passosDe } from "./guias.js";
import { ICONE_TIPO, icone } from "./icones.js";
import { pontoMaisPerto } from "./navegacao.js";
import { FICHAS, cenario, plano, pontoPreferido } from "./cenarios.js";
import { distanciaKm, duracao, escolherDiagnostico, guiasPara, idadeMin, linkSms, luz, minutosAPe, pontoCardeal,
  pontosEssenciais, rumo, textoSms, ajustesContexto, minutosVeiculo } from "./logica.js";

export const NIVEIS = [
  { palavra: "Normal", classe: "n0", icone: "ok" },
  { palavra: "Atenção", classe: "n1", icone: "atencao" },
  { palavra: "Perigo", classe: "n2", icone: "perigo" },
];
export const NOMES_TIPO = { policia: "Polícia", bombeiros: "Bombeiros", hospital: "Hospital", upa: "Clínica/UPA", farmacia: "Farmácia",
  posto: "Posto", estacao: "Estação", terminal: "Terminal", casa: "Casa" };
export const FILTROS = [
  ["todos", "Todos", null], ["saude", "Saúde", ["hospital", "upa"]], ["policia", "Polícia", ["policia"]],
  ["farmacia", "Farmácia", ["farmacia"]], ["posto", "Posto", ["posto"]], ["transporte", "Transporte", ["estacao", "terminal"]],
  ["bombeiros", "Bombeiros", ["bombeiros"]],
];
const ICONE_GUIA = { apagao: "raio", transporte: "onibus", anoitecer: "lua", chuva: "chuva", calor: "calor", sem_sinal: "semSinal", acesso_rural: "carro" };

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

const MAPA_W = 360, MAPA_H = 220;
const limitarLat = (lat) => Math.max(-85.05112878, Math.min(85.05112878, lat));
function mundo(lon, lat, zoom) {
  const escala = 256 * 2 ** zoom;
  const x = (lon + 180) / 360 * escala;
  const y = (1 - Math.asinh(Math.tan(limitarLat(lat) * Math.PI / 180)) / Math.PI) / 2 * escala;
  return [x, y];
}
function zoomMapa(pontos) {
  const lons = pontos.map(([lon]) => lon), lats = pontos.map(([, lat]) => lat);
  const centroLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const span = Math.max(
    (Math.max(...lons) - Math.min(...lons)) * Math.cos(centroLat * Math.PI / 180),
    Math.max(...lats) - Math.min(...lats),
    0.0005,
  ) * 256 / 360;
  return Math.max(8, Math.min(18, Math.floor(Math.log2(Math.min(MAPA_W, MAPA_H) * 0.78 / span))));
}
function imagemMapa(svg, x, y, url) {
  const img = document.createElementNS("http://www.w3.org/2000/svg", "image");
  img.setAttribute("x", String(x)); img.setAttribute("y", String(y));
  img.setAttribute("width", "256"); img.setAttribute("height", "256");
  img.setAttribute("href", url);
  img.setAttribute("preserveAspectRatio", "none");
  img.addEventListener("error", () => img.remove(), { once: true });
  svg.appendChild(img);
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
  const cen = cenario({ diag: d, luz: l, agora: e.agora, pos: e.pos, casa, ctx: e.ctx, online: e.online !== false });
  const pl = plano({ cen, pos: e.pos, casa, pontos: pontosDe(e), luz: l, agora: e.agora, ctx: e.ctx });
  const p = cen.principal;
  let frase = d ? d.frase : "Ainda sem diagnóstico: o Sentinela da casa não publicou o Modo Rua.";
  if (p && (!d || d.situacao === "normal")) {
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
  return { nivel: cen.nivel, frase, acao: pl.texto, diag: d, origem: esc.origem, gerado: esc.gerado, cen, plano: pl };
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
  if (c.tipo === "aviso") for (const t of c.eventos || itens.filter((i) => i.tipo === "aviso").map((i) => i.texto)) linhas.push(t);
  if (c.tipo === "chuva" && item("chuva")) linhas.push(`${item("chuva").texto}${item("chuva").t ? ` por volta de ${hora(Date.parse(item("chuva").t))}` : ""}`);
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

function cartaoCondicao(c, e, s) {
  const f = FICHAS[c.tipo];
  const card = el("section", `cond n${c.nivel}`);
  const cab = el("div", "cond-cab");
  cab.appendChild(icone(f.icone, "ic"));
  cab.appendChild(el("h2", "cond-tit", f.titulo));
  card.appendChild(cab);
  card.appendChild(el("p", "cond-acao", f.acao));
  const det = detalhesCondicao(c, e, s);
  if (det.length) {
    const ul = el("ul", "cond-det");
    det.forEach((t) => ul.appendChild(el("li", "", t)));
    card.appendChild(ul);
  }
  if (f.guia && GUIAS[f.guia]) card.appendChild(botao("Como agir · passo a passo", "abrir-guia", "bt fraco-bt", { valor: f.guia }));
  return card;
}

export function renderAgora(e, raiz) {
  raiz.textContent = "";
  const s = situacao(e);
  const n = NIVEIS[s.nivel] || NIVEIS[0];
  const faixa = el("section", `faixa ${n.classe}`);
  faixa.setAttribute("aria-label", `Estado: ${n.palavra}`);
  const topo = el("div", "faixa-topo");
  topo.appendChild(icone(n.icone, "ic grande"));
  topo.appendChild(el("span", "faixa-palavra", n.palavra.toUpperCase()));
  faixa.appendChild(topo);
  faixa.appendChild(el("p", "faixa-frase", s.frase));
  // detalhes e fontes so se pedir
  const por = el("details", "porque");
  por.appendChild(el("summary", "", "Por quê? Motivos e fontes"));
  const ul = el("ul");
  for (const i of (s.diag && s.diag.itens) || []) {
    const li = el("li", `n${i.nivel}`, `${i.texto}${i.t ? ` (${hora(Date.parse(i.t))})` : ""}`);
    li.appendChild(el("span", "fonte", ` · ${i.fonte}`));
    for (const m of i.manchetes || []) li.appendChild(el("div", "manchete", m));
    ul.appendChild(li);
  }
  if (!ul.children.length) ul.appendChild(el("li", "", "Nenhuma falha nas fontes conferidas."));
  por.appendChild(ul);
  const fora = s.diag && s.diag.fontes_fora;
  if (fora && fora.length) por.appendChild(el("p", "fraco", `Não foi possível conferir: ${fora.join(", ")}.`));
  if (s.origem === "vigia") por.appendChild(el("p", "fraco", "Diagnóstico do vigia na nuvem (a casa parou de publicar)."));
  if (e.vigiaErro) por.appendChild(el("p", "fraco", e.vigiaErro));
  faixa.appendChild(por);
  raiz.appendChild(faixa);

  // seu plano: UMA decisao e o botao para ir
  const pl = s.plano;
  const sec = el("section", `plano p-${pl.tipo}`);
  sec.appendChild(el("h2", "sub", "Seu plano"));
  const frase = el("p", "plano-frase faixa-acao");
  frase.appendChild(icone("avancar"));
  frase.appendChild(el("span", "", pl.texto));
  sec.appendChild(frase);
  if (pl.destino) {
    sec.appendChild(botao(pl.destino.tipo === "casa" ? "Ir para casa" : `Ir até ${NOMES_TIPO[pl.destino.tipo] || "o ponto"}`, "ir-plano", "bt cheio",
      { valor: `${pl.destino.lat},${pl.destino.lon}`, tipo: pl.destino.tipo, nome: pl.destino.nome || "" }));
  }
  raiz.appendChild(sec);

  // ate 3 cartoes de condicao (as que decidem); modificadores (sem rede, rural) viram notas curtas
  const conds = s.cen.condicoes.filter((c) => !FICHAS[c.tipo].modificador).slice(0, 3);
  for (const c of conds) raiz.appendChild(cartaoCondicao(c, e, s));
  const mods = s.cen.condicoes.filter((c) => FICHAS[c.tipo].modificador);
  if (mods.length) {
    const notas = el("ul", "cond-notas");
    for (const c of mods) {
      const li = el("li", "");
      li.appendChild(icone(FICHAS[c.tipo].icone, "ic"));
      li.appendChild(el("span", "", `${FICHAS[c.tipo].titulo}: ${FICHAS[c.tipo].acao}`));
      notas.appendChild(li);
    }
    raiz.appendChild(notas);
  }

  // blocos: so os relevantes para o cenario (casa sempre; escurece com risco de escuro; apoio no normal; rede com problema)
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
  const idade = s.gerado ? idadeMin(s.gerado, e.agora) : null;
  const redeRuim = !e.online || idade == null || idade > 75;
  if (redeRuim || !s.cen.principal) {
    grade.appendChild(tile(e.online ? "Internet" : "Sem internet", e.online ? "conectado" : "offline",
      idade == null ? "sem dados da casa"
        : `dados de ${hora(Date.parse(s.gerado))}${idade > 60 ? ` (há ${duracao(idade)})` : ""}${s.origem === "vigia" ? " · vigia" : ""}`,
      e.online ? "sinal" : "semSinal", redeRuim ? "n1" : ""));
  }
  raiz.appendChild(grade);
  const destino = e.seguro;
  if (destino) {
    const trav = el("section", "travessia");
    trav.appendChild(el("h2", "sub", "Travessia até ponto seguro"));
    trav.appendChild(el("p", "fraco", `${NOMES_TIPO[destino.tipo] || "Ponto"} · ${curto(destino.nome, 42) || "sem nome"}`));
    if (!e.pos) trav.appendChild(el("p", "vazio", "Esperando a localização para calcular distância e tempo."));
    else {
      const kmDestino = distanciaKm(e.pos, destino);
      const min = minutosAPe(kmDestino);
      const chegada = e.agora + min * 60000;
      const ld = luzDe(e);
      const indicadores = el("div", "travessia-indicadores");
      indicadores.appendChild(tile("Distância", km(kmDestino), "em linha reta; ruas podem ser mais longas", "local"));
      indicadores.appendChild(tile("A pé", duracao(min), ld && ld.dia ? `chegada estimada ${hora(chegada)}` : "já está escuro", "casa", ld && ld.dia && chegada > ld.porMs ? "n1" : ""));
      trav.appendChild(indicadores);
      const faixa = el("div", "tempo-travessia");
      faixa.appendChild(el("span", "", "agora"));
      faixa.appendChild(el("span", "tempo-barra"));
      faixa.appendChild(el("span", "", ld && ld.dia ? `chegada ${hora(chegada)}` : "no escuro"));
      trav.appendChild(faixa);
    }
    const previsao = (e.r && e.r.rua && e.r.rua.previsao) || [];
    if (previsao.length) {
      const graf = el("div", "grafico-risco");
      graf.appendChild(el("p", "fraco", "Previsão no ponto de referência · próximas 12 h"));
      const maxChuva = Math.max(1, ...previsao.map((p) => Number(p.chuva) || 0));
      const maxRajada = Math.max(1, ...previsao.map((p) => Number(p.rajada) || 0));
      for (const p of previsao.slice(0, 12)) {
        const col = el("div", "grafico-col");
        col.title = `${hora(Date.parse(p.t))}: chuva ${p.chuva ?? 0} mm/h · rajada ${p.rajada ?? 0} km/h`;
        const chuva = el("span", "barra chuva");
        chuva.style.height = `${Math.max(3, Math.round((Number(p.chuva) || 0) / maxChuva * 100))}%`;
        const rajada = el("span", "barra rajada");
        rajada.style.height = `${Math.max(3, Math.round((Number(p.rajada) || 0) / maxRajada * 100))}%`;
        col.appendChild(el("span", "hora-graf", hora(Date.parse(p.t))));
        const barras = el("span", "barras");
        barras.appendChild(chuva); barras.appendChild(rajada); col.appendChild(barras);
        graf.appendChild(col);
      }
      trav.appendChild(graf);
      trav.appendChild(el("p", "fraco", "Azul = chuva · laranja = rajada. A previsão é do ponto de referência; o trecho pode ter condições diferentes."));
    } else trav.appendChild(el("p", "fraco", "Sem série meteorológica disponível para desenhar o risco da travessia."));
    if (e.travessia && e.travessia.erro) trav.appendChild(el("p", "alerta", e.travessia.erro));
    else if (e.travessia && e.travessia.rota) {
      trav.appendChild(el("h3", "sub", `Trajeto conferido · ${km(e.travessia.rota.km)} · ${duracao(e.travessia.rota.segundos / 60)}`));
      const riscosRota = [...(e.travessia.tempo && e.travessia.tempo.trechos || []).map((x) => `${x.texto} por volta de ${hora(x.tIni)}`),
        ...(e.travessia.avisos || []).map((x) => `Aviso de ${x.evento} entre km ${Math.round(x.kmIni)} e ${Math.round(x.kmFim)}`)];
      if (riscosRota.length) {
        const ul = el("ul", "riscos-travessia");
        riscosRota.forEach((x) => ul.appendChild(el("li", "n2", x)));
        trav.appendChild(ul);
      } else trav.appendChild(el("p", "", "Nenhum risco de chuva forte, rajada, baixa visibilidade ou aviso oficial foi encontrado nas amostras."));
      if (e.travessia.fora && e.travessia.fora.length) trav.appendChild(el("p", "alerta", `Não foi possível conferir: ${e.travessia.fora.join(", ")}.`));
      trav.appendChild(el("p", "fraco", `Conferido às ${hora(e.travessia.criado)}. Previsão e mapas podem mudar.`));
      trav.appendChild(botao("Apagar conferência", "apagar-travessia", "bt fraco-bt"));
    } else if (e.online && e.pos) {
      trav.appendChild(botao("Conferir trajeto e riscos pela rede", "conferir-travessia", "bt"));
    } else trav.appendChild(el("p", "fraco", "Para conferir o trajeto, conecte-se e permita a localização."));
    const riscos = (s.diag && s.diag.itens || []).filter((i) => i.nivel > 0);
    if (riscos.length) {
      const ul = el("ul", "riscos-travessia");
      for (const i of riscos) ul.appendChild(el("li", `n${i.nivel}`, `${i.texto} · ${i.fonte}`));
      trav.appendChild(el("h3", "sub", "Situações conhecidas na área"));
      trav.appendChild(ul);
    }
    trav.appendChild(el("p", "fraco", "O Modo Rua não confirma bloqueios, violência ou segurança de um caminho sem fonte local. Confira os avisos antes de sair."));
    trav.appendChild(botao("Trocar ponto seguro", "ir-perto", "bt fraco-bt"));
    trav.appendChild(botao("Remover ponto seguro", "limpar-seguro", "bt fraco-bt"));
    raiz.appendChild(trav);
  }
}

// --- PERTO ------------------------------------------------------------------------------------------------------
/** Rota pelas ruas calculada dentro do app (mapa de pecas, linha, passos e voz). */
function desenharRotaNavegacao(e, nav, p, raiz) {
  const map = el("div", "navegacao-mapa");
  map.setAttribute("role", "img");
  map.setAttribute("aria-label", "Mapa de ruas com a rota até o destino");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const coords = nav.rota.coords;
  const pontosMapa = [...coords, [e.pos.lon, e.pos.lat], [p.lon, p.lat]];
  const zoom = zoomMapa(pontosMapa);
  const centro = mundo(
    (Math.min(...pontosMapa.map(([lon]) => lon)) + Math.max(...pontosMapa.map(([lon]) => lon))) / 2,
    (Math.min(...pontosMapa.map(([, lat]) => lat)) + Math.max(...pontosMapa.map(([, lat]) => lat))) / 2,
    zoom,
  );
  const pontoSvg = ([lo, la]) => {
    const xy = mundo(lo, la, zoom);
    return [xy[0] - centro[0] + MAPA_W / 2, xy[1] - centro[1] + MAPA_H / 2];
  };
  svg.setAttribute("viewBox", `0 0 ${MAPA_W} ${MAPA_H}`);
  const tileX = Math.floor(centro[0] / 256), tileY = Math.floor(centro[1] / 256);
  for (let ty = tileY - 1; ty <= tileY + 1; ty++) {
    for (let tx = tileX - 1; tx <= tileX + 1; tx++) {
      const n = 2 ** zoom, x = (tx % n + n) % n;
      imagemMapa(svg, tx * 256 - centro[0] + MAPA_W / 2, ty * 256 - centro[1] + MAPA_H / 2,
        `https://tile.openstreetmap.org/${zoom}/${x}/${ty}.png`);
    }
  }
  const linha = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  linha.setAttribute("points", coords.map((c) => pontoSvg(c).join(",")).join(" "));
  linha.setAttribute("class", "navegacao-rota");
  svg.appendChild(linha);
  const destino = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const dxy = pontoSvg([p.lon, p.lat]);
  destino.setAttribute("cx", String(dxy[0])); destino.setAttribute("cy", String(dxy[1]));
  destino.setAttribute("r", "3.5"); destino.setAttribute("class", "navegacao-destino");
  svg.appendChild(destino);
  const origem = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const oxy = pontoSvg([e.pos.lon, e.pos.lat]);
  origem.setAttribute("cx", String(oxy[0])); origem.setAttribute("cy", String(oxy[1]));
  origem.setAttribute("r", "3.5"); origem.setAttribute("class", "navegacao-origem");
  svg.appendChild(origem);
  const atual = pontoMaisPerto(e.pos, nav.rota);
  if (atual && coords[Math.round(atual.km)]) {
    const marcador = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    const axy = pontoSvg(coords[Math.round(atual.km)]);
    marcador.setAttribute("cx", String(axy[0])); marcador.setAttribute("cy", String(axy[1]));
    marcador.setAttribute("r", "3"); marcador.setAttribute("class", "navegacao-atual");
    svg.appendChild(marcador);
  }
  map.appendChild(svg); raiz.appendChild(map);
  raiz.appendChild(el("p", "navegacao-mapa-fonte", "Mapa © OpenStreetMap · atualiza quando houver internet"));
  raiz.appendChild(el("p", "navegacao-instrucao",
    `${nav.modo === "carro" ? "De carro" : "A pé"} · ${km(nav.rota.km)} · ${duracao(nav.rota.segundos / 60)}`));
  const passos = (nav.rota.passos || []).slice(0, 3);
  if (passos.length) {
    const lista = el("ul", "navegacao-passos");
    passos.forEach((passo) => lista.appendChild(el("li", "", passo.texto)));
    raiz.appendChild(lista);
  }
  raiz.appendChild(botao("Ouvir instruções", "voz-navegacao", "bt"));
}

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
  info.appendChild(e.precisao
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

  // 3) rota calculada dentro do app (quando houver)
  if (nav.carregando) raiz.appendChild(el("p", "vazio", "Calculando a rota pelas ruas…"));
  if (nav.erro) raiz.appendChild(el("p", "alerta", nav.erro));
  if (nav.rota && nav.rota.coords && nav.rota.coords.length && !nav.carregando) desenharRotaNavegacao(e, nav, p, raiz);
  raiz.appendChild(el("p", "rodape", "A bússola usa só o GPS e os sensores do aparelho: funciona sem internet. Ponto do OpenStreetMap: onde fica, não se está aberto."));
}

export function renderPerto(e, raiz) {
  raiz.textContent = "";
  if (e.navegacao) { renderNavegacao(e, raiz); return; }
  raiz.appendChild(el("h1", "titulo", "Perto de você"));
  raiz.appendChild(el("p", "titulo-sub", "Serviços essenciais ordenados pela distância. Toque para ver o caminho."));
  const chips = el("div", "chips");
  chips.setAttribute("role", "toolbar");
  for (const [id, rotulo] of FILTROS) {
    const b = botao(rotulo, "filtro", `chip${(e.filtro || "todos") === id ? " ativo" : ""}`, { valor: id });
    b.setAttribute("aria-pressed", String((e.filtro || "todos") === id));
    chips.appendChild(b);
  }
  raiz.appendChild(chips);
  if (!e.pos) { raiz.appendChild(el("p", "vazio", "Esperando a localização do aparelho (permita o acesso à localização).")); return; }
  const tipos = (FILTROS.find(([id]) => id === (e.filtro || "todos")) || FILTROS[0])[2];
  const todos = pontosDe(e);
  const aj = ajustesContexto(e.ctx);
  const pts = tipos ? pontosEssenciais(todos.filter((p) => tipos.includes(p.tipo)), e.pos, 20, aj.raioTipoKm)
    : pontosEssenciais(todos, e.pos, 20, aj.raioTipoKm);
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
      const idPonto = `${p.tipo}:${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
      det.appendChild(botao(e.seguro && `${e.seguro.tipo}:${e.seguro.lat.toFixed(4)},${e.seguro.lon.toFixed(4)}` === idPonto
        ? "Ponto seguro escolhido" : "Escolher como ponto seguro", "seguro", "bt", { valor: idPonto }));
      li.appendChild(det);
    }
    ul.appendChild(li);
    if (i === 0 && p.km > 5) raiz.appendChild(el("p", "aviso-txt", "Você está fora da área guardada: os pontos podem estar longe."));
  });
  raiz.appendChild(ul);
  raiz.appendChild(el("p", "rodape", "Do OpenStreetMap: mostra onde fica, não se está aberto agora."));
}

// --- SOS --------------------------------------------------------------------------------------------------------
const PRINCIPAIS = ["190", "192", "193", "112", "911"];
export function renderSos(e, raiz) {
  raiz.textContent = "";
  raiz.appendChild(el("h1", "titulo perigo", "Pedir ajuda"));
  raiz.appendChild(el("p", "titulo-sub", "Toque para ligar. A ligação de emergência é gratuita e funciona sem crédito."));
  const nums = (e.r && e.r.emergencia) || [{ nome: "Emergência", numero: "112" }];
  const principais = nums.filter((t) => PRINCIPAIS.includes(String(t.numero))).slice(0, 3);
  const lista = principais.length ? principais : nums.slice(0, 3);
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

  raiz.appendChild(el("h2", "sub", "Avisar a família por SMS"));
  const sms = el("div", "acoes");
  const contatos = e.contatos || [];
  sms.appendChild(link("Estou bem", linkSms(contatos, textoSms("bem", e.pos, e.agora)), "bt"));
  sms.appendChild(link("Preciso de ajuda", linkSms(contatos, textoSms("ajuda", e.pos, e.agora)), "bt perigo"));
  raiz.appendChild(sms);
  raiz.appendChild(el("p", "fraco", contatos.length ? `Para: ${contatos.join(", ")}` : "Sem contatos salvos: o SMS abre para você escolher. Salve em ajustes."));

  raiz.appendChild(el("h2", "sub", "Sua posição (para ditar)"));
  const coord = el("div", "coord");
  if (e.pos) {
    coord.appendChild(el("div", "coord-num", `${e.pos.lat.toFixed(5)}, ${e.pos.lon.toFixed(5)}`));
    if (e.precisao) coord.appendChild(el("div", "fraco", `precisão de ±${Math.round(e.precisao)} m`));
    coord.appendChild(botao("Copiar", "copiar", "bt fraco-bt", { valor: `${e.pos.lat.toFixed(5)}, ${e.pos.lon.toFixed(5)}` }));
  } else coord.appendChild(el("div", "fraco", "Esperando a localização do aparelho."));
  raiz.appendChild(coord);
}

// --- GUIAS ------------------------------------------------------------------------------------------------------
export function renderGuias(e, raiz) {
  raiz.textContent = "";
  const s = situacao(e);
  const destaque = guiasPara(s.diag, luzDe(e), e.agora, !e.online);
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
