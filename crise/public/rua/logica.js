// Modo Rua: contas feitas no aparelho, sem internet e sem mandar a posicao para ninguem. Funcoes puras (testadas em
// frontend/src/rua.test.js): distancia, rumo, por do sol, tempo a pe, pontos mais perto, guias e texto do SMS.

const RAD = Math.PI / 180;
export const PASSO_KMH = 4.5;

/** Converte os eventos de orientação para graus a partir do norte, corrigindo a rotação da tela. */
export function direcaoDoSensor(ev, orientacao = 0) {
  // iPhone: webkitCompassHeading e medido a partir do topo do aparelho em pe; com a tela girada (celular deitado costuma
  // virar a pagina para paisagem) o "para cima" da tela e outro lado do aparelho: soma o angulo da tela, como no Android
  if (typeof ev?.webkitCompassHeading === "number") return (ev.webkitCompassHeading + orientacao + 720) % 360;
  if (typeof ev?.alpha !== "number") return null;
  return (360 - ev.alpha + orientacao + 360) % 360;
}

/** Média circular para suavizar a leitura sem quebrar na passagem 359° -> 0°. */
export function mediaCircular(graus) {
  if (!graus.length) return null;
  const x = graus.reduce((s, g) => s + Math.cos(g * RAD), 0);
  const y = graus.reduce((s, g) => s + Math.sin(g * RAD), 0);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** Azimute do topo do telefone a partir do quaternion do AbsoluteOrientationSensor. */
export function direcaoDoQuaternion(q) {
  if (!q || q.length < 4 || q.some((v) => typeof v !== "number" || !Number.isFinite(v))) return null;
  const [x, y, z, w] = q;
  const l = Math.hypot(x, y, z, w);
  if (!l) return null;
  const [qx, qy, qz, qw] = [x / l, y / l, z / l, w / l];
  const leste = 2 * (qx * qy - qw * qz);
  const norte = 1 - 2 * (qx * qx + qz * qz);
  return (Math.atan2(leste, norte) / RAD + 360) % 360;
}

/** Distancia em km (haversine). */
export function distanciaKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rumo inicial de a para b, em graus a partir do norte (0..360). */
export function rumo(a, b) {
  const y = Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

const PONTOS = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
/** 0 -> "N", 45 -> "NE", 90 -> "L" (leste), ... */
export const pontoCardeal = (graus) => PONTOS[Math.round((((graus % 360) + 360) % 360) / 45) % 8];

/** Nascer e por do sol (equacao do nascer do sol, refracao de -0,833 grau) para o dia UTC de `ms`. Polo: null. */
function solDoDia(lat, lon, ms) {
  const d = new Date(ms);
  const jd = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000 + 2440587.5;
  const n = Math.ceil(jd - 2451545.0 + 0.0008);
  const j = n - lon / 360;
  const m = (357.5291 + 0.98560028 * j) % 360;
  const c = 1.9148 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 0.0003 * Math.sin(3 * m * RAD);
  const l = (m + c + 180 + 102.9372) % 360;
  const transito = 2451545.0 + j + 0.0053 * Math.sin(m * RAD) - 0.0069 * Math.sin(2 * l * RAD);
  const dec = Math.asin(Math.sin(l * RAD) * Math.sin(23.4397 * RAD));
  const cosw = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * Math.sin(dec)) / (Math.cos(lat * RAD) * Math.cos(dec));
  if (cosw < -1 || cosw > 1) return null;
  const w = Math.acos(cosw) / RAD;
  const ms_ = (jj) => (jj - 2440587.5) * 86400000;
  return { nascer: ms_(transito - w / 360), por: ms_(transito + w / 360) };
}

/** Situacao da luz agora: {dia, porMs (proximo por do sol de dia, ultimo de noite), nascerMs (proximo nascer)}. */
export function luz(lat, lon, agora = Date.now()) {
  const dias = [-1, 0, 1].map((k) => solDoDia(lat, lon, agora + k * 86400000)).filter(Boolean);
  if (!dias.length) return null;
  const nasceres = dias.map((d) => d.nascer), pores = dias.map((d) => d.por);
  const ultimoNascer = Math.max(...nasceres.filter((t) => t <= agora), -Infinity);
  const ultimoPor = Math.max(...pores.filter((t) => t <= agora), -Infinity);
  const proximoPor = Math.min(...pores.filter((t) => t > agora), Infinity);
  const proximoNascer = Math.min(...nasceres.filter((t) => t > agora), Infinity);
  const dia = ultimoNascer > ultimoPor;
  return { dia, porMs: dia ? proximoPor : ultimoPor, nascerMs: proximoNascer };
}

/** Minutos a pe ate a distancia (linha reta x 1,3: ruas nao sao retas). */
export const minutosAPe = (km) => Math.round(((km * 1.3) / PASSO_KMH) * 60);

// --- contexto urbano/rural (adapta o Modo Rua ao ponto; funciona offline com os pontos do aparelho) -----------------
// Limiares de densidade dos apoios essenciais ja no aparelho (pacote da casa + Overpass). Heuristica calibravel.
export const CONTEXTO = { urbano_1km: 6, urbano_3km: 15, rural_3km: 2 };

/** Contexto do ponto pela densidade de apoios a 1 km e 3 km, com histerese: na faixa intermediaria mantem o contexto
 * anterior (`ant`) para nao piscar durante o deslocamento periurbano <-> rural. `ant` null = primeira classificacao
 * (cai no urbano, que e o comportamento atual). Devolve tambem as contagens para o selo da tela. */
export function contexto(pos, pontos, ant = null, cobre = true) {
  // sem dados de apoios para este lugar (longe da casa sem rede, Overpass fora): contar zero nao quer dizer rural;
  // mantem o contexto anterior (ou o urbano, o comportamento padrao) e avisa
  if (!cobre) return { ctx: ant || "urbano", serv1: 0, serv3: 0, semDados: true };
  let s1 = 0, s3 = 0;
  for (const p of pontos || []) {
    if (typeof p.lat !== "number" || typeof p.lon !== "number") continue;
    const d = distanciaKm(pos, p);
    if (d <= 1) s1++;
    if (d <= 3) s3++;
  }
  let ctx;
  if (s1 >= CONTEXTO.urbano_1km || s3 >= CONTEXTO.urbano_3km) ctx = "urbano";
  else if (s3 <= CONTEXTO.rural_3km) ctx = "rural";
  else ctx = ant === "rural" ? "rural" : "urbano";
  return { ctx, serv1: s1, serv3: s3 };
}

/** Os apoios do aparelho cobrem a posicao? Pacote da casa (com pontos) ate `pacoteKm` da casa, ou a ultima busca perto
 * de voce (`pertoEm` = centro arredondado e meia-largura da caixa). Busca que voltou vazia cobre: ai e rural de verdade. */
export function apoiosCobrem(pos, { casa = null, pacoteTemPontos = false, pacoteKm = 13, pertoEm = null } = {}) {
  if (!pos) return false;
  if (casa && pacoteTemPontos && distanciaKm(pos, casa) <= pacoteKm) return true;
  return !!(pertoEm && distanciaKm(pos, pertoEm) <= pertoEm.km);
}

/** O que muda por contexto: raio dos apoios, caixa de busca, modo para o tempo de chegada e guia extra. */
export function ajustesContexto(ctx) {
  const rural = ctx === "rural";
  return { rural, raioTipoKm: rural ? 25 : 5, caixaKm: rural ? 10 : 3, cacheMin: rural ? 60 : 15,
    modo: rural ? "carro" : "a_pe", guiasExtra: rural ? ["acesso_rural"] : [] };
}

/** Minutos de carro ate a distancia (linha reta x 1,2: desvio das vias), velocidade media ilustrativa. */
export const MIN_CARRO_KMH = 50;
export const minutosVeiculo = (km, kmh = MIN_CARRO_KMH) => Math.round(((km * 1.2) / kmh) * 60);

export function duracao(min) {
  const m = Math.max(0, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** Frase da casa: chegada a pe comparada com o por do sol. */
export function chegada(km, l, agora = Date.now()) {
  const min = minutosAPe(km);
  if (!l) return `a pé: cerca de ${duracao(min)}`;
  if (!l.dia) return `a pé: cerca de ${duracao(min)}, já está escuro`;
  const folga = (l.porMs - agora) / 60000 - min;
  return folga >= 0 ? `a pé: cerca de ${duracao(min)}, chega ${duracao(folga)} antes de escurecer`
    : `a pé: cerca de ${duracao(min)}, chega ${duracao(-folga)} depois de escurecer`;
}

/** Os `n` pontos mais perto da posicao, com distancia e rumo (tipos opcionais). */
export function maisPerto(pontos, pos, n = 8, tipos = null) {
  return (pontos || [])
    .filter((p) => !tipos || tipos.includes(p.tipo))
    .map((p) => ({ ...p, km: distanciaKm(pos, p), graus: rumo(pos, p) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}

/** Um de cada tipo primeiro (o mais perto de cada, se a ate `raioTipoKm`), depois o resto por distancia. */
export function pontosEssenciais(pontos, pos, n = 8, raioTipoKm = 5) {
  const todos = [];
  for (const p of maisPerto(pontos, pos, Infinity)) {   // o OSM cadastra o mesmo lugar como ponto e como area
    if (!p.nome || !todos.some((q) => q.tipo === p.tipo && q.nome === p.nome && distanciaKm(p, q) < 0.15)) todos.push(p);
  }
  const vistos = new Set(), primeiro = [];
  for (const p of todos) if (p.km <= raioTipoKm && !vistos.has(p.tipo)) { vistos.add(p.tipo); primeiro.push(p); }
  const resto = todos.filter((p) => !primeiro.includes(p));
  return [...primeiro, ...resto].slice(0, n).sort((a, b) => a.km - b.km);
}

/** Guias a mostrar primeiro: os do diagnostico, depois anoitecer (se escuro ou escurecendo em 1 h), sem duplicar. */
export function guiasPara(diag, l, agora = Date.now(), semRede = false) {
  const g = [...((diag && diag.guias) || [])];
  if (l && (!l.dia || l.porMs - agora < 3600_000)) g.push("anoitecer");
  if (semRede) g.push("sem_sinal");
  return [...new Set(g)];
}

/** Texto do SMS (posicao com 4 casas, ~10 m: e para a familia, nao para um servico de terceiros). A hora da posicao e
 * a da leitura do GPS (`posT`), nao a de agora: dentro de um predio a ultima leitura pode ter dezenas de minutos. */
export const SMS_POSICAO_VELHA_MIN = 5;
export function textoSms(tipo, pos, agora = Date.now(), extra = null, posT = null) {
  const hm = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const inicio = tipo === "ajuda" ? "PRECISO DE AJUDA." : "Estou bem.";
  const fim = extra ? ` ${extra}` : "";   // ex.: acesso pavimentado mais proximo, para quem vem buscar
  if (!pos) return `${inicio} (${hm(agora)}, sem localização no momento)${fim}`;
  const ll = `${pos.lat.toFixed(4)},${pos.lon.toFixed(4)}`;
  const lida = Number.isFinite(posT) ? Math.min(posT, agora) : agora;
  const idade = Math.round((agora - lida) / 60000);
  const velha = idade > SMS_POSICAO_VELHA_MIN ? ` (há ${duracao(idade)})` : "";
  return `${inicio} Minha posição às ${hm(lida)}${velha}: ${ll} https://maps.google.com/?q=${ll}${fim}`;
}

/** Leituras do GPS: dois vigias (o economico, que aceita leitura de ate 1 min, e o preciso da aba Viagem) entregam no
 * mesmo lugar, fora de ordem. Vale so a mais nova e, com uma leitura boa ha menos de 30 s, a muito pior (rede/Wi-Fi com
 * centenas de metros) e recusada: faria a posicao voltar e a velocidade disparar. Sem leitura boa recente, aceita. */
export const LEITURA = { recenteMs: 30000, piorFator: 3, piorMinM: 100, velocidadeMaxPrecisaoM: 50 };
export function aceitarLeitura(ant, nova) {
  if (!ant) return true;
  if (!(nova.t > ant.t)) return false;
  const ruim = Number.isFinite(nova.precisao) && Number.isFinite(ant.precisao)
    && nova.precisao > Math.max(LEITURA.piorMinM, ant.precisao * LEITURA.piorFator);
  return !(ruim && nova.t - ant.t < LEITURA.recenteMs);
}

/** Velocidade (km/h) entre duas leituras aceitas, so quando as duas sao precisas (<= 50 m) e distam >= 1 s; senao null
 * (salto de uma posicao de rede nao vira "dirigindo"). */
export function velocidadeDerivada(ant, nova) {
  if (!ant || !(nova.t - ant.t >= 1000)) return null;
  const precisa = (x) => Number.isFinite(x.precisao) && x.precisao <= LEITURA.velocidadeMaxPrecisaoM;
  if (!precisa(ant) || !precisa(nova)) return null;
  return distanciaKm(ant, nova) / ((nova.t - ant.t) / 3_600_000);
}

/** Rumo pelo GPS (so quando nao ha bussola): o `heading` vale enquanto a pessoa anda; parada, o GPS nao informa e o
 * rumo antigo expira em GPS_RUMO_VALIDO_MS (a seta volta a ser relativa ao norte, com o "N", em vez de mentir).
 * Leitura de bussola (fonte que nao e o GPS) sempre manda. `atual` = {direcao, fonte, t}; `coords` null so expira. */
export const FONTE_GPS = "GPS em movimento";
export const GPS_RUMO_VALIDO_MS = 20000;
export function direcaoPeloGps(atual, coords, t) {
  if (atual.fonte && atual.fonte !== FONTE_GPS) return atual;
  const h = coords && coords.heading, v = coords && coords.speed;
  const valido = typeof h === "number" && Number.isFinite(h) && h >= 0 && !(typeof v === "number" && v < 0.5);
  if (valido) return { direcao: h, fonte: FONTE_GPS, t };
  if (atual.fonte === FONTE_GPS && t - (atual.t ?? 0) > GPS_RUMO_VALIDO_MS) return { direcao: null, fonte: null, t: null };
  return atual;
}

// --- telefones de emergencia do pais onde a pessoa ESTA (AGENTS.md, regras 1-3) -----------------------------------------
// O pacote traz os do pais da casa (`emergencia`) e a tabela por pais (`emergencia_paises`). O pais atual vem de uma
// consulta com a posicao arredondada (rua.js `buscarPais`), refeita ao andar mais de 20 km e guardada para usar sem rede
// enquanto a pessoa estiver a ate 50 km dela; fora disso, sem saber, ficam os numeros da casa.
export const PAIS = { consultarKm: 20, validoKm: 50 };
export const precisaConsultarPais = (ant, pos) => !!pos && (!ant || distanciaKm(ant, pos) > PAIS.consultarKm);
export const paisValido = (ant, pos) => (ant && pos && ant.codigo && distanciaKm(ant, pos) <= PAIS.validoKm ? ant : null);
const GSM = [{ nome: "Emergência", numero: "112" }];
/** {lista, fora (outro pais que o da casa), pais (nome), gsm (so o 112, sem tabela para esse pais)} */
export function numerosEmergencia(r, paisAqui) {
  const casa = (r && r.emergencia && r.emergencia.length ? r.emergencia : GSM);
  if (!paisAqui || !r || !r.pais || paisAqui.codigo === r.pais) return { lista: casa, fora: false, pais: null, gsm: casa === GSM };
  const daqui = r.emergencia_paises && r.emergencia_paises[paisAqui.codigo];
  return { lista: daqui && daqui.length ? daqui : GSM, fora: true, pais: paisAqui.nome || paisAqui.codigo, gsm: !(daqui && daqui.length) };
}

/** Link sms: para varios numeros ("?&body=" funciona no Android e no iPhone). */
export function linkSms(numeros, texto) {
  const lista = (numeros || []).map((n) => String(n).replace(/[^0-9+]/g, "")).filter(Boolean).join(",");
  return `sms:${lista}?&body=${encodeURIComponent(texto)}`;
}

/** Diagnostico mais novo entre o da casa (retrato) e o do vigia na nuvem. {d, gerado, origem: "casa"|"vigia"|null}. */
export function escolherDiagnostico(rua, vigia) {
  const casa = rua && rua.diagnostico ? { d: rua.diagnostico, gerado: rua.gerado, origem: "casa" } : null;
  const nuvem = vigia && vigia.diagnostico && vigia.gerado ? { d: vigia.diagnostico, gerado: vigia.gerado, origem: "vigia" } : null;
  if (casa && nuvem) return Date.parse(nuvem.gerado) > Date.parse(casa.gerado) ? nuvem : casa;
  return casa || nuvem || { d: null, gerado: null, origem: null };
}

export function idadeMin(iso, agora = Date.now()) {
  return Math.max(0, Math.round((agora - Date.parse(iso)) / 60000));
}

// Dado velho marcado no lugar (ISA-101), o mesmo criterio do painel (frontend/src/frescor.ts): o pacote da casa sai a
// cada 15 min e o vigia a cada 30; mais de 3 intervalos sem novidade = atrasado, mais de 8 = velho.
export const PACOTE_MIN = 15, VIGIA_MIN = 30;
export function frescorPacote(gerado, agora = Date.now(), passoMin = PACOTE_MIN) {
  if (!gerado) return { estado: "sem", idade: null };
  const idade = idadeMin(gerado, agora);
  return { estado: idade > 8 * passoMin ? "velho" : idade > 3 * passoMin ? "atrasado" : "vivo", idade };
}

// --- tempestade com raios (observada, GOES-19): usada pelo cenario e pelo adiante ---------------------------------------
const RAD_T = Math.PI / 180;
const PONTOS_T = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
/** Mesma conta de app/raios.py e de frontend/src/adiante.ts: a celula e levada ate `agora` pela velocidade (sem rede). */
export function chegadaNoPonto(cel, observado, ponto, agora, horizonteMin = 120, margemKm = 5) {
  const kx = 111.32 * Math.cos(ponto.lat * RAD_T), ky = 110.57;
  const vx = cel.vel_kmh && cel.rumo != null ? (cel.vel_kmh * Math.sin(cel.rumo * RAD_T)) / 60 : 0;   // km/min
  const vy = cel.vel_kmh && cel.rumo != null ? (cel.vel_kmh * Math.cos(cel.rumo * RAD_T)) / 60 : 0;
  const passados = Math.max(0, (agora - observado) / 60000);
  const x = (cel.lon - ponto.lon) * kx + vx * passados, y = (cel.lat - ponto.lat) * ky + vy * passados;
  const dist = Math.hypot(x, y), alcance = cel.raio_km + margemKm;
  const de = PONTOS_T[Math.floor((((Math.atan2(x, y) / RAD_T + 360) % 360) + 22.5) / 45) % 8];
  if (dist <= alcance) return { dist_km: dist, de, chega: true, eta_min: 0, menor_km: dist };
  const v2 = vx * vx + vy * vy;
  if (!v2) return { dist_km: dist, de, chega: false, eta_min: null, menor_km: dist };
  const tMenor = Math.max(0, -(x * vx + y * vy) / v2);
  const menor = Math.hypot(x + vx * tMenor, y + vy * tMenor);
  if (menor > alcance || tMenor > horizonteMin) return { dist_km: dist, de, chega: false, eta_min: null, menor_km: menor };
  const b = 2 * (x * vx + y * vy), cc = x * x + y * y - alcance * alcance;
  const t = (-b - Math.sqrt(Math.max(0, b * b - 4 * v2 * cc))) / (2 * v2);
  return { dist_km: dist, de, chega: true, eta_min: Math.max(0, Math.round(t)), menor_km: menor };
}

/** Pacote (rua.tempestade, com `observado` em ISO) -> {observado (ms), fonte, celulas}; ausente ou estranho -> null. */
export function tempestadeDoPacote(r) {
  const tp = r && r.rua && r.rua.tempestade;
  if (!tp || !Array.isArray(tp.celulas) || !tp.celulas.length) return null;
  const obs = Date.parse(tp.observado);
  if (!Number.isFinite(obs)) return null;
  // cada celula com o seu instante (a de nuvem vem do quadro do infravermelho, mais atrasado que os raios)
  const celulas = tp.celulas.map((c) => ({ ...c, observado: c.observado ? Date.parse(c.observado) : obs }));
  return { observado: obs, fonte: tp.fonte || "GOES-19 (NOAA)", celulas };
}

/** A celula que chega primeiro ao ponto (ou null). */
export function primeiraChegada(tp, pos, agora) {
  if (!tp || !pos) return null;
  const lista = tp.celulas.map((cel) => ({ cel, ch: chegadaNoPonto(cel, typeof cel.observado === "number" ? cel.observado : tp.observado, pos, agora) }))
    .filter((x) => x.ch.chega).sort((a, b) => a.ch.eta_min - b.ch.eta_min);
  return lista[0] || null;
}

