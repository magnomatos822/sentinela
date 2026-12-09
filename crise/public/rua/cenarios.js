// Modo Rua · cenario: junta as condicoes ativas (do diagnostico da casa/vigia e do proprio aparelho) e monta UM plano
// para a pessoa se colocar em seguranca. Funcoes puras, sem rede: o aparelho decide offline com o pacote guardado.
// Nunca afirma que um caminho e seguro: so diz que riscos conhecidos ele cruza (violencia e bloqueios nao tem fonte).
import { ajustesContexto, distanciaKm, duracao, maisPerto, minutosAPe, minutosVeiculo, primeiraChegada } from "./logica.js";

/** Ficha de cada condicao. prioridade: menor = decide o plano. destino: "abrigo" (o lugar seguro mais perto) ou
 *  "casa". preferidos: tipos de ponto do pacote (null = qualquer). h24: preferir aberto 24 h. conferir: o que olhar no
 *  trajeto (fase 3). modificador: nao decide o plano, so ajusta (sem rede, rural). */
export const FICHAS = {
  // tempestade chegando, com ou sem raios (GOES-19: raios ou nuvem no infravermelho; calculada no aparelho)
  tempestade: { prioridade: 0, titulo: "Tempestade chegando", destino: "abrigo", preferidos: null, h24: false,
    conferir: ["escuro"], guia: "chuva", icone: "raio",
    acao: "Abrigue-se num prédio ou carro fechado; nunca embaixo de árvore, em campo aberto, em rua alagada ou perto da água." },
  // aviso de Atencao (amarelo) costuma cobrir uma area enorme por 24-48 h: acompanhar, nao abrigar; abrigo a partir de Alerta
  aviso: { prioridade: 1, titulo: "Aviso oficial", destino: "abrigo", abrigoDesde: 2, preferidos: ["hospital", "upa", "bombeiros", "policia"],
    h24: false, conferir: ["avisos"], guia: "chuva", icone: "atencao",
    acao: "Siga o aviso oficial e fique num lugar abrigado até ele passar.",
    acaoAtencao: "Acompanhe o aviso oficial, siga o dia com cuidado e saiba onde se abrigar se piorar." },
  chuva: { prioridade: 2, titulo: "Chuva forte", destino: "abrigo", preferidos: null, h24: false, conferir: ["chuva"], guia: "chuva",
    icone: "chuva", acao: "Abrigue-se num prédio firme; não atravesse rua alagada nem fique perto de canais." },
  incendio: { prioridade: 2, titulo: "Incêndio perto", destino: "casa", preferidos: ["hospital", "upa"], h24: false,
    conferir: ["fumaca"], guia: "incendio", icone: "bombeiros",
    acao: "Afaste-se da fumaça e nunca vá na direção do fogo; em lugar fechado, feche janelas." },
  // desordem por crime e protesto violento: noticias da cidade confirmadas por 3+ veiculos (sem bairro: o texto nao localiza)
  desordem: { prioridade: 3, titulo: "Desordem na cidade", destino: "casa", preferidos: ["hospital", "posto", "policia"], h24: true,
    conferir: ["escuro"], guia: "desordem", icone: "escudo",
    acao: "Volte para casa cedo, enquanto há transporte e movimento; evite ruas vazias e paradas isoladas." },
  protesto: { prioridade: 3, titulo: "Protesto violento", destino: "casa", preferidos: null, h24: false, conferir: ["vias"],
    guia: "protesto", icone: "atencao",
    acao: "Afaste-se de aglomerações e das ruas bloqueadas; não vá ver nem filme perto de confronto." },
  apagao_regional: { prioridade: 3, titulo: "Apagão regional", destino: "casa", preferidos: ["hospital", "posto", "bombeiros"],
    h24: true, conferir: ["escuro"], guia: "apagao", icone: "raio",
    acao: "Economize bateria e chegue a casa ou a um lugar com gerador antes de escurecer." },
  queda_energia: { prioridade: 3, titulo: "Queda de energia", destino: "casa", preferidos: ["hospital", "posto", "bombeiros"],
    h24: true, conferir: ["escuro"], guia: "apagao", icone: "raio", acao: "Economize bateria e planeje a volta para casa." },
  transporte: { prioridade: 4, titulo: "Transporte parado", destino: "casa", preferidos: ["terminal", "estacao"], h24: false,
    conferir: ["escuro"], guia: "transporte", icone: "onibus", acao: "Decida cedo como voltar e avise alguém do caminho." },
  anoitecer: { prioridade: 5, titulo: "Anoitecer longe de casa", destino: "casa", preferidos: null, h24: true, conferir: ["escuro"],
    guia: "anoitecer", icone: "lua", acao: "Volte por ruas iluminadas e movimentadas." },
  calor: { prioridade: 6, titulo: "Calor extremo", destino: "casa", preferidos: ["farmacia", "hospital", "upa"], h24: false,
    conferir: ["calor"], guia: "calor", icone: "calor", acao: "Beba água, fique na sombra e evite esforço entre 10 h e 16 h." },
  sem_internet: { prioridade: 9, modificador: true, titulo: "Internet em queda na região", guia: "sem_sinal", icone: "semSinal",
    acao: "Use SMS e ligação: este app funciona sem internet." },
  sem_rede: { prioridade: 9, modificador: true, titulo: "Aparelho sem internet", guia: "sem_sinal", icone: "semSinal",
    acao: "Tudo aqui funciona offline; dados da casa da última sincronização." },
  // interferencia de GPS perto da casa (avioes ADS-B, regua do GPSJam): nao muda para onde ir, avisa que a posicao engana
  gps: { prioridade: 9, modificador: true, titulo: "Interferência de GPS na região", guia: "gps", icone: "bussola",
    acao: "A posição do celular pode estar errada: confira por placas e nomes de rua." },
  rural: { prioridade: 9, modificador: true, titulo: "Área rural", guia: "acesso_rural", icone: "carro",
    acao: "Apoios distantes: conte o tempo de carro e saia com tanque e bateria." },
};

/** Nivel a partir do qual a condicao manda agir (abrigar ou ir para casa); abaixo disso, so informa. */
export const nivelDeAgir = (ficha) => (ficha && ficha.abrigoDesde) || 1;

/** O que fazer para esta condicao no nivel dela (aviso de Atencao: acompanhar, nao abrigar). */
export function acaoDe(c) {
  const f = FICHAS[c.tipo];
  return f.acaoAtencao && c.nivel < nivelDeAgir(f) ? f.acaoAtencao : f.acao;
}

const NIVEL_SITUACAO = (d, tipos) => Math.max(0, ...(d.itens || []).filter((i) => tipos.includes(i.tipo)).map((i) => i.nivel));

/** Condicoes do diagnostico. Pacote antigo (sem `condicoes`): deriva da `situacao` e dos itens, como antes. */
export function condicoesDoDiagnostico(d) {
  if (!d) return [];
  if (Array.isArray(d.condicoes)) return d.condicoes.filter((c) => FICHAS[c.tipo]);
  const saida = [];
  const mapa = { apagao_regional: ["energia", "internet", "trafego"], queda_energia: ["energia", "noticia_infra"],
    transporte: ["transporte"], aviso: ["aviso"], chuva: ["chuva"], incendio: ["incendio"],
    desordem: ["desordem"], protesto: ["protesto"] };
  if (mapa[d.situacao]) saida.push({ tipo: d.situacao, nivel: NIVEL_SITUACAO(d, mapa[d.situacao]) });
  if (d.situacao !== "apagao_regional" && (d.itens || []).some((i) => i.tipo === "internet" || i.tipo === "trafego"))
    saida.push({ tipo: "sem_internet", nivel: 1 });
  return saida;
}

/** Interferencia de GPS em Atencao ou mais no diagnostico (da casa ou do vigia): a posicao do aparelho pode enganar. */
export const gpsInterferido = (d) => condicoesDoDiagnostico(d).find((c) => c.tipo === "gps" && (c.nivel ?? 0) >= 1) || null;

/** Minutos ate a distancia no modo do contexto (rural = carro). */
export const minutosPara = (km, ctx) => (ajustesContexto(ctx).rural ? minutosVeiculo(km) : minutosAPe(km));

/**
 * Cenario completo: condicoes do diagnostico + as do aparelho (anoitecer longe de casa, sem rede, rural), ordenadas
 * pela ficha (prioridade, depois nivel). `principal` = a primeira que decide o plano (nao modificadora).
 * entrada: {diag, luz, agora, pos, casa, ctx, online}
 */
export function cenario({ diag = null, luz = null, agora = Date.now(), pos = null, casa = null, ctx = null, online = true, tempestade = null } = {}) {
  const lista = condicoesDoDiagnostico(diag).map((c) => ({ ...c }));
  // tempestade: chegada recalculada para onde a pessoa esta (sem rede, pela velocidade e o instante da observacao)
  const prim = primeiraChegada(tempestade, pos || casa, agora);
  if (prim && prim.ch.eta_min <= 60) {
    const raios = prim.cel.com_raios !== false;
    const forte = prim.cel.intensidade === "forte" && prim.cel.salto;
    // so a nuvem (sem raios, chuva estimada) vai no maximo a Alerta
    lista.push({ tipo: "tempestade", nivel: forte && raios && prim.ch.eta_min <= 30 ? 3 : 2, eta: prim.ch.eta_min, de: prim.ch.de, km: prim.ch.dist_km,
      vel: prim.cel.vel_kmh, intensidade: prim.cel.intensidade, raios, chuva: prim.cel.chuva_mmh ?? null,
      observado: typeof prim.cel.observado === "number" ? prim.cel.observado : tempestade.observado });
  }
  const longe = pos && casa ? distanciaKm(pos, casa) : null;
  if (luz && longe != null && longe > 1) {
    const min = minutosPara(longe, ctx);
    const falta = luz.dia ? (luz.porMs - agora) / 60000 : -1;
    // escuro sozinho e toda noite fora de casa: informa (Normal); so pesa (Atencao) junto de uma crise ativa
    const crise = lista.some((c) => !FICHAS[c.tipo].modificador && c.nivel >= 1);
    if (!luz.dia || falta < min + 30) lista.push({ tipo: "anoitecer", nivel: crise ? 1 : 0, minutos: min, faltaMin: luz.dia ? falta : null });
  }
  if (!online) lista.push({ tipo: "sem_rede", nivel: 0 });
  if (ajustesContexto(ctx).rural) lista.push({ tipo: "rural", nivel: 0 });
  const vistos = new Set();
  const condicoes = lista.filter((c) => !vistos.has(c.tipo) && vistos.add(c.tipo))
    .sort((a, b) => FICHAS[a.tipo].prioridade - FICHAS[b.tipo].prioridade || b.nivel - a.nivel);
  const principal = condicoes.find((c) => !FICHAS[c.tipo].modificador) || null;
  const guias = [...new Set(condicoes.map((c) => FICHAS[c.tipo].guia).filter(Boolean))];
  return { condicoes, principal, nivel: Math.max(0, ...condicoes.map((c) => c.nivel)), guias, longeKm: longe };
}

/** Ponto preferido da ficha mais perto, a ate `raioKm`; com h24, um aberto 24 h ganha se estiver a ate 1,5x do mais perto. */
export function pontoPreferido(ficha, pontos, pos, raioKm) {
  const candidatos = maisPerto(pontos, pos, 30, ficha.preferidos || null).filter((p) => p.km <= raioKm);
  if (!candidatos.length) return null;
  if (ficha.h24) {
    const h = candidatos.find((p) => p.h24);
    if (h && h.km <= Math.max(candidatos[0].km * 1.5, candidatos[0].km + 0.3)) return h;
  }
  return candidatos[0];
}

/** Minutos ate a condicao pegar a pessoa (null = sem prazo conhecido). Tempestade: chegada recalculada no aparelho.
 *  Chuva: `t` e a hora do pico previsto e a chuva horaria do Open-Meteo e a soma da hora anterior, entao ela pode
 *  comecar 1 h antes de `t`. Abrigo que nao da para alcancar dentro do prazo nao serve: e o predio mais proximo, agora. */
export function prazoMin(c, agora = Date.now()) {
  if (!c) return null;
  if (c.tipo === "tempestade") return c.eta ?? null;
  if (c.tipo === "chuva" && c.t) {
    const t = Date.parse(c.t);
    if (Number.isFinite(t)) return Math.max(0, Math.round((t - 3600_000 - agora) / 60000));
  }
  return null;
}

const nomeCurto = (p, padrao) => (p.nome ? (p.nome.length > 40 ? `${p.nome.slice(0, 39)}…` : p.nome) : padrao);
export const INCENDIO_CASA_KM = 3, INCENDIO_LONGE_KM = 5;
const kmTxt = (v) => (v < 1 ? `${Math.round(v * 1000)} m` : `${v.toFixed(1).replace(".", ",")} km`);
const destinoCasa = (casa, km) => ({ tipo: "casa", nome: "Casa", lat: casa.lat, lon: casa.lon, km });

/**
 * O plano: UMA decisao para a pessoa se colocar em seguranca agora.
 * tipo: sem_posicao | em_casa | acompanhar (condicao abaixo do nivel de agir: informa) | abrigo | abrigo_agora (nao da
 *   tempo de chegar a um lugar da lista) | abrigo_sem_ponto | casa | ponto_24h | normal
 * entrada: {cen (de cenario), pos, casa, pontos, luz, agora, ctx}
 */
export function plano({ cen, pos = null, casa = null, pontos = [], luz = null, agora = Date.now(), ctx = null }) {
  const p = cen && cen.principal;
  const ficha = p ? FICHAS[p.tipo] : null;
  const aj = ajustesContexto(ctx);
  const modo = aj.rural ? "de carro" : "a pé";
  if (!pos) return { tipo: "sem_posicao", texto: "Ative a localização para montar o plano.", destino: null };
  const kmCasa = casa ? distanciaKm(pos, casa) : null;
  if (kmCasa != null && kmCasa < 0.1) {
    return { tipo: "em_casa", destino: null,
      texto: ficha ? `Você está em casa: fique e acompanhe. ${ficha.acao}` : "Você está em casa." };
  }
  const minCasa = kmCasa != null ? minutosPara(kmCasa, ctx) : null;

  // abaixo do nivel de agir (nivel 0: noticia de greve, escuro sem crise; aviso de Atencao): informa e mostra a casa,
  // sem "vá para casa agora" nem esperar num lugar 24 h
  if (ficha && p.nivel < nivelDeAgir(ficha)) {
    let nota;
    if (p.tipo === "anoitecer") {
      const carona = !aj.rural && minCasa != null && minCasa > 30 ? "; a pé passa de 30 min: prefira transporte ou carona" : "";
      nota = luz && luz.dia ? `Escurece em ${duracao((luz.porMs - agora) / 60000)}: volte por ruas iluminadas e movimentadas${carona}.`
        : `Já escureceu: volte por ruas iluminadas e movimentadas${carona}.`;
    } else if (ficha.acaoAtencao) nota = ficha.acaoAtencao;
    else nota = `${ficha.titulo}: ${ficha.acao.charAt(0).toLowerCase()}${ficha.acao.slice(1)}`;
    return { tipo: "acompanhar", destino: kmCasa != null ? destinoCasa(casa, kmCasa) : null, minutos: minCasa, modo,
      texto: `${nota}${kmCasa != null ? ` Casa a ${kmTxt(kmCasa)} (${duracao(minCasa)} ${modo}).` : ""}` };
  }

  if (ficha && ficha.destino === "abrigo") {
    const ponto = pontoPreferido(ficha, pontos, pos, aj.raioTipoKm) || pontoPreferido({ preferidos: null }, pontos, pos, aj.raioTipoKm);
    const prazo = prazoMin(p, agora);
    const cabe = (min) => prazo == null || min <= prazo;   // chega antes da tempestade/chuva?
    if (kmCasa != null && kmCasa <= 0.5 && (!ponto || kmCasa <= ponto.km) && cabe(minCasa)) {
      return { tipo: "casa", destino: destinoCasa(casa, kmCasa), minutos: minCasa, modo,
        texto: `Abrigue-se em casa: ${kmTxt(kmCasa)}, ${duracao(minCasa)} ${modo}.` };
    }
    const minPonto = ponto ? minutosPara(ponto.km, ctx) : null;
    if (ponto && cabe(minPonto)) {
      return { tipo: "abrigo", destino: ponto, minutos: minPonto, modo,
        texto: `Abrigue-se: ${nomeCurto(ponto, "ponto mais perto")} a ${kmTxt(ponto.km)}${ponto.h24 ? ", aberto 24 h" : ""}.` };
    }
    if (prazo != null) {
      // nao da tempo de chegar a um lugar da lista: qualquer predio firme serve, e andar na tempestade e o risco
      const onde = p.tipo === "tempestade" ? "no prédio firme ou carro fechado mais próximo" : "no prédio firme mais próximo";
      const nome = p.tipo === "tempestade" ? "A tempestade" : "A chuva forte";
      const quando = prazo <= 0 ? `${nome} já está sobre você` : `${nome} chega em ~${duracao(prazo)}`;
      const longe = ponto ? ` (${nomeCurto(ponto, "o lugar da lista mais perto")} fica a ${duracao(minPonto)} ${modo})` : "";
      return { tipo: "abrigo_agora", destino: null, prazo,
        texto: `${quando}: entre agora ${onde} e espere passar${longe}.` };
    }
    return { tipo: "abrigo_sem_ponto", destino: null, texto: "Abrigue-se no prédio firme mais próximo e espere passar." };
  }

  // incendio com a casa a ate 3 km do fogo: ir para casa e ir na direcao dele; o lugar preferido mais perto que fique
  // a 5 km ou mais do fogo, senao so afastar-se
  if (p && p.tipo === "incendio" && p.lat != null && casa && distanciaKm(casa, p) <= INCENDIO_CASA_KM) {
    const longe = pontos.filter((x) => distanciaKm(x, p) >= INCENDIO_LONGE_KM);
    const ponto = pontoPreferido(ficha, longe, pos, aj.raioTipoKm) || pontoPreferido({ preferidos: null }, longe, pos, aj.raioTipoKm);
    if (ponto) {
      return { tipo: "abrigo", destino: ponto, minutos: minutosPara(ponto.km, ctx), modo,
        texto: `O fogo está perto da casa: não vá para lá agora. Vá para ${nomeCurto(ponto, "um lugar longe da fumaça")}, a ${kmTxt(ponto.km)}.` };
    }
    return { tipo: "abrigo_sem_ponto", destino: null, texto: "O fogo está perto da casa: não vá para lá agora. Afaste-se da fumaça e procure um lugar fechado." };
  }

  if (ficha && casa) {
    const escurece = luz && luz.dia ? (luz.porMs - agora) / 60000 : null;
    const chegaComLuz = escurece != null && minCasa <= escurece;
    if (chegaComLuz) {
      return { tipo: "casa", destino: destinoCasa(casa, kmCasa), minutos: minCasa, modo,
        texto: `Vá para casa agora: ${duracao(minCasa)} ${modo}; escurece em ${duracao(escurece)}.` };
    }
    // vai chegar no escuro (ou ja escureceu): perto, vai assim mesmo; longe, um lugar 24 h da ficha
    if (minCasa > 30) {
      const abertos = pontos.filter((x) => x.h24);   // um 24 h dos tipos da ficha; senao qualquer 24 h
      const ponto = pontoPreferido(ficha, abertos, pos, aj.raioTipoKm) || pontoPreferido({ preferidos: null }, abertos, pos, aj.raioTipoKm);
      if (ponto && ponto.km < kmCasa) {
        return { tipo: "ponto_24h", destino: ponto, minutos: minutosPara(ponto.km, ctx), modo,
          texto: `${escurece == null ? "Já escureceu e a casa fica a" : "Vai escurecer antes de chegar: casa a"} ${duracao(minCasa)} ${modo}. `
            + `Espere em ${nomeCurto(ponto, "lugar 24 h")} (24 h, ${kmTxt(ponto.km)}) ou peça carona.` };
      }
    }
    return { tipo: "casa", destino: destinoCasa(casa, kmCasa), minutos: minCasa, modo,
      texto: `Vá para casa por ruas iluminadas e movimentadas: ${duracao(minCasa)} ${modo}${minCasa > 30 ? "; se puder, peça carona" : ""}.` };
  }

  if (ficha) return { tipo: "abrigo_sem_ponto", destino: null, texto: ficha.acao };
  return { tipo: "normal", destino: kmCasa != null ? destinoCasa(casa, kmCasa) : null, minutos: minCasa, modo,
    texto: kmCasa != null ? `Nada fora do normal. Casa a ${kmTxt(kmCasa)} (${duracao(minCasa)} ${modo}).` : "Nada fora do normal agora." };
}
