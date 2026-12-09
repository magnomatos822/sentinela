// Modo Rua · Viagem a pé ou de veículo (aba #viagem). Planeja com internet (rota, tempo na hora de passagem, avisos do
// INMET, postos/hospitais/policia ao longo da estrada) e guarda o plano no aparelho para a estrada sem sinal.
// Terceiros recebem so o necessario: o nome digitado (Nominatim), a origem com 3 casas (~100 m; excecao a regra 7 decidida pelo usuario) e a rota publica.
// Nada vindo dos dados vira HTML: tudo e textContent.
import { duracao, escolherDiagnostico, linkSms, luz, rumo, textoSms } from "./logica.js";
import { gpsInterferido } from "./cenarios.js";
import { icone } from "./icones.js";
import { MapaVivo } from "./mapa-vivo.js";
import { lerOverpass } from "./rua.js";
import { alertas, amostrar, avisosNaRota, escuroNaRota, lerRota, maiorTrechoSem, passoPara, progresso, projetar,
  proximoAFrente, riscoPorKm, rotaNoBrasil, tempoNaRota, textoSmsViagem, checkin, textoSmsChegada, LIMIAR, FORA_A_PE_KM, PERTO_A_PE_KM, PERTO_DA_ROTA_KM,
  grausManobra, alcanceDirigindo, manobraAFrente, modoDirigindo, FORA_CARRO_KM, reancorar, formaManobra, linhaDaRota,
  linhaGrossa, pontoNaLinha, anuncioVoz, semVia, pedagiosNaRota, chuvaForte, alagouDoPacote, areasEvitar, alagouNaRota, marcarPartida, marcarPrivado, destinoParaServico } from "./viagem.js";

const ARMAZEM = { plano: "rua-viagem", contatos: "rua-contatos", pontos: "rua-pontos-cache-v1", voz: "rua-voz-dirigindo" };
const VALIDADE_PONTOS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_AREAS_PONTOS = 600;
const NOMES = { posto: "Posto", hospital: "Hospital", policia: "Polícia" };
const ler = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const gravar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined && texto !== null) e.textContent = String(texto);
  return e;
}
function secao(raiz, titulo, classe = "") {
  const s = el("section", `bloco ${classe}`);
  s.appendChild(el("h2", "", titulo));
  raiz.appendChild(s);
  return s;
}
function detalhes(raiz, titulo, classe = "") {
  const d = el("details", `detalhes-viagem ${classe}`);
  d.appendChild(el("summary", "", titulo));
  const s = el("section", "bloco");
  d.appendChild(s);
  raiz.appendChild(d);
  return s;
}
const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dia = (ms) => new Date(ms).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
const km = (v) => `${Math.round(v)} km`;
const urlMaps = (destino, modo) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${destino.lat},${destino.lon}`)}&travelmode=${modo === "a_pe" ? "walking" : "driving"}`;
function acoesSeguras(aPe, lista, luzDestino, serie = []) {
  const temMauTempo = lista.some((x) => /chuva|rajada|neblina|trovoada|alag/i.test(x.texto));
  const vals = (c) => (serie || []).map((s) => s[c]).filter((v) => v != null);
  const sens = Math.max(-99, ...vals("sensacao")), uv = Math.max(0, ...vals("uv"));
  const sol = aPe && (sens >= LIMIAR.conforto_c || uv >= LIMIAR.uv_alto)
    ? ` Sensação de até ${Math.round(sens)} °C${uv >= LIMIAR.uv_alto ? ` e UV ${Math.round(uv)}` : ""}: leve água, use o lado da sombra${uv >= LIMIAR.uv_alto ? ", boné e protetor" : ""}.` : "";
  return [
    ["Antes de sair", aPe
      ? `Avise alguém do caminho, leve água e telefone carregado; prefira sair com luz.${sol}`
      : "Cinto afivelado, telefone guardado e combustível suficiente; avise alguém do caminho."],
    ["Durante", temMauTempo
      ? "Reduza o ritmo e pare em local seguro; não atravesse água ou área alagada."
      : aPe
        ? "Prefira ruas iluminadas e movimentadas; evite atalhos vazios e use o telefone só parado."
        : "Dirija descansado, respeite a velocidade e pare se chuva, neblina ou cansaço reduzirem a visibilidade."],
    ["Se sentir perigo", luzDestino && !luzDestino.dia
      ? "Não continue a pé no escuro: entre em comércio, posto, hospital ou outro local movimentado e peça ajuda."
      : "Entre em um local movimentado, mande sua posição por SMS e ligue 190, 192 ou 193 se necessário."],
  ];
}

async function json(url, opcoes = {}, prazo = 30000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), prazo);
  try {
    const r = await fetch(url, { ...opcoes, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// --- fontes ------------------------------------------------------------------------------------------------------
export async function buscarDestino(texto) {
  const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=pt-BR&q=${encodeURIComponent(texto)}`;
  const r = await json(u, { referrerPolicy: "strict-origin-when-cross-origin" }, 15000);   // politica do Nominatim: origem identificada
  return r.map((x) => ({ nome: x.display_name, lat: Number(x.lat), lon: Number(x.lon) }));
}

async function calcularRota(o, d, modo = "veiculo", evitar = []) {
  // origem com 3 casas (~100 m) a pe e de carro, decisao do usuario registrada no AGENTS.md: com ~1 km a rota comecava
  // em outra rua e as primeiras manobras nao batiam
  const ori = { lat: Number(o.lat.toFixed(3)), lon: Number(o.lon.toFixed(3)) };
  d = destinoParaServico(d);   // casa: 3 casas (~100 m), como a origem; lugar publico: exato
  // chuva forte: desvia dos pontos que ja alagaram. So o Valhalla aceita area a evitar; sem rota assim, cai na normal
  if (evitar && evitar.length) {
    const q = { locations: [ori, { lat: d.lat, lon: d.lon }], costing: modo === "a_pe" ? "pedestrian" : "auto", units: "kilometers",
      shape_format: "polyline6", directions_options: { language: "pt-BR" }, exclude_polygons: evitar };
    try {
      return { ...lerRota(await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`)), desvio: evitar.length };
    } catch { /* segue sem desvio; o plano avisa */ }
    const r = await calcularRota(o, d, modo);
    return { ...r, desvioFalhou: evitar.length };
  }
  if (modo === "a_pe") {
    const q = { locations: [ori, { lat: d.lat, lon: d.lon }],
      costing: "pedestrian", units: "kilometers", shape_format: "polyline6", directions_options: { language: "pt-BR" } };
    return lerRota(await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`));
  }
  const par = `${ori.lon},${ori.lat};${d.lon.toFixed(5)},${d.lat.toFixed(5)}`;
  try {
    return lerRota(await json(`https://router.project-osrm.org/route/v1/driving/${par}?overview=full&geometries=geojson&steps=true`));
  } catch {
    const q = { locations: [ori, { lat: d.lat, lon: d.lon }], costing: "auto", directions_options: { language: "pt-BR" } };
    return lerRota(await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`));
  }
}

/** Linha da rota que segue as ruas (tracado real, esquinas incluidas; `linhaDaRota`) e a versao de 1 km para as
 * consultas pesadas (avisos, escuro, pontos). A pe, pontos extras a cada 50 m nas retas; de carro, a cada 500 m. */
function linhasDaRota(rota, saidaMs, aPe) {
  const linha = linhaDaRota(rota, saidaMs, { maxPassoKm: aPe ? 0.05 : 0.5 });
  return { linha, grossa: linhaGrossa(linha, 1) };
}

async function tempo(amostras) {
  const la = amostras.map((p) => p.lat.toFixed(2)).join(","), lo = amostras.map((p) => p.lon.toFixed(2)).join(",");
  return json(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=precipitation,wind_gusts_10m,visibility,weather_code,apparent_temperature,uv_index`
    + "&timeformat=unixtime&timezone=GMT&forecast_days=4");
}

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const ESPERAS_OVERPASS = [1500];   // uma repeticao curta; a segunda tentativa usa um espelho
export const CONCORRENCIA_OVERPASS = 2;  // limita carga no serviço público e reduz a espera total
export const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const NOMINATIM = [
  ["posto", "gas station"],
  ["hospital", "hospital"],
  ["policia", "police station"],
];
let filaNominatim = Promise.resolve();

/** Consulta pequenos raios ao longo da rota, evitando carregar uma caixa inteira de 100 km. */
export function montarConsultaPontos(trecho) {
  const buscas = trecho.map((p) =>
    `nwr["amenity"~"^(fuel|hospital|police)$"](around:3500,${p.lat.toFixed(4)},${p.lon.toFixed(4)});`);
  return `[out:json][timeout:15];(${buscas.join("")});out center tags;`;
}

function caixaNominatim(trecho) {
  const lat = trecho.map((p) => p.lat), lon = trecho.map((p) => p.lon);
  const margemLat = 3 / 111, centro = (Math.min(...lat) + Math.max(...lat)) / 2;
  const margemLon = 3 / (111 * Math.max(0.1, Math.cos(centro * Math.PI / 180)));
  return [
    Math.min(...lon) - margemLon, Math.max(...lat) + margemLat,
    Math.max(...lon) + margemLon, Math.min(...lat) - margemLat,
  ].map((v) => v.toFixed(4));
}

async function pontosNominatim(trecho) {
  const [oeste, norte, leste, sul] = caixaNominatim(trecho);
  const pontos = [];
  for (const [tipo, busca] of NOMINATIM) {
    const u = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=50&dedupe=1"
      + `&bounded=1&viewbox=${oeste},${norte},${leste},${sul}&q=${encodeURIComponent(busca)}`;
    const consulta = filaNominatim.then(() => json(u, { referrerPolicy: "strict-origin-when-cross-origin" }, 10000));
    filaNominatim = consulta.then(() => espera(1100), () => espera(1100));
    const resposta = await consulta;
    for (const x of resposta) {
      const lat = Number(x.lat), lon = Number(x.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) pontos.push({ tipo, lat, lon, nome: x.display_name?.split(",")[0] || null, h24: false, tel: null });
    }
  }
  return pontos;
}

const areaPonto = (p) => `${(Math.round(p.lat * 100) / 100).toFixed(2)},${(Math.round(p.lon * 100) / 100).toFixed(2)}`;
const distanciaKm = (a, b) => {
  const rad = Math.PI / 180, dLat = (a.lat - b.lat) * rad, dLon = (a.lon - b.lon) * rad;
  const x = dLon * Math.cos((a.lat + b.lat) * rad / 2);
  return 111.2 * Math.sqrt(dLat * dLat + x * x);
};
const lerCachePontos = () => {
  const cache = ler(ARMAZEM.pontos);
  return cache && typeof cache === "object" ? cache : {};
};
function guardarCachePontos(cache) {
  const entradas = Object.entries(cache).sort((a, b) => b[1].atualizado - a[1].atualizado).slice(0, MAX_AREAS_PONTOS);
  gravar(ARMAZEM.pontos, Object.fromEntries(entradas));
}
function cacheDoTrecho(trecho) {
  const agora = Date.now(), cache = lerCachePontos(), pontos = [], vencidos = [], faltantes = [];
  for (const chave of [...new Set(trecho.map(areaPonto))]) {
    const entrada = cache[chave], [lat, lon] = chave.split(",").map(Number);
    if (!entrada || !Array.isArray(entrada.pontos)) {
      faltantes.push({ lat, lon });
      continue;
    }
    pontos.push(...entrada.pontos);
    if (agora - Number(entrada.atualizado) > VALIDADE_PONTOS_MS) {
      vencidos.push({ lat, lon, atualizado: Number(entrada.atualizado) });
      faltantes.push({ lat, lon });
    }
  }
  return { cache, pontos, vencidos, faltantes };
}
function guardarPontosCache(cache, centros, pontos, fonte) {
  const agora = Date.now();
  for (const centro of centros) {
    const chave = areaPonto(centro);
    cache[chave] = {
      atualizado: agora,
      fonte,
      pontos: pontos.filter((p) => distanciaKm(p, centro) <= 4),
    };
  }
  guardarCachePontos(cache);
}
const unicosPontos = (pontos) => [...new Map(pontos.map((p) => [`${p.tipo}|${p.lat.toFixed(5)}|${p.lon.toFixed(5)}|${p.nome || ""}`, p])).values()];

async function consultarTrecho(trecho) {
  const cacheado = cacheDoTrecho(trecho);
  if (!cacheado.faltantes.length) return { pontos: unicosPontos(cacheado.pontos), falha: null, vencidos: cacheado.vencidos };
  const consulta = cacheado.faltantes.map((p) => ({ ...p, km: trecho.find((q) => areaPonto(q) === areaPonto(p))?.km || trecho[0].km }));
  const q = montarConsultaPontos(consulta);
  let pontos = null, fonte = "Overpass";
  for (let tentativa = 0; pontos === null && tentativa <= ESPERAS_OVERPASS.length; tentativa++) {
    if (tentativa) await espera(ESPERAS_OVERPASS[tentativa - 1]);
    try { pontos = lerOverpass(await json(`${OVERPASS[tentativa % OVERPASS.length]}?data=${encodeURIComponent(q)}`, {}, 10000)); }
    catch { /* tenta a fonte seguinte */ }
  }
  if (pontos === null) {
    try { pontos = await pontosNominatim(consulta); fonte = "Nominatim"; }
    catch { /* mantem as areas sem confirmacao nova */ }
  }
  if (pontos !== null) guardarPontosCache(cacheado.cache, cacheado.faltantes, pontos, fonte);
  return {
    pontos: unicosPontos([...cacheado.pontos, ...(pontos || [])]),
    falha: pontos === null ? { kmIni: trecho[0].km, kmFim: trecho[trecho.length - 1].km } : null,
    vencidos: cacheado.vencidos,
  };
}

async function pontosAoLongo(linha, aoParcial) {
  const guia = linha.filter((p, i) => i % 5 === 0 || i === linha.length - 1);   // um ponto a cada ~5 km
  const trechos = [];
  for (let i = 0; i < guia.length; i += 10) trechos.push(guia.slice(i, i + 11)); // ~50 km e 3,5 km de cada amostra
  const resultados = Array(trechos.length);
  let proximo = 0, concluido = 0;
  const buscar = async () => {
    while (proximo < trechos.length) {
      const indice = proximo++, trecho = trechos[indice], resultado = await consultarTrecho(trecho);
      resultados[indice] = resultado;
      concluido++;
      aoParcial(concluido / trechos.length, resultados.filter((x) => x && x.falha).length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA_OVERPASS, trechos.length) }, buscar));
  return { pontos: resultados.flatMap((x) => x.pontos), falhas: resultados.filter((x) => x.falha).map((x) => x.falha), total: trechos.length };
}

/** Monta o plano completo; cada fonte falha sozinha (o plano diz o que nao pode conferir). */
export async function planejar(origem, destino, saidaMs, aviso = () => {}, modo = "veiculo", r = null) {
  destino = marcarPrivado(destino, r && r.rua && r.rua.casa);   // a casa nao vai exata ao servico de rotas (nem no recalculo)
  const alagou = alagouDoPacote(r), chuva = chuvaForte(r, saidaMs);
  const evitar = chuva ? areasEvitar(alagou, origem, destino) : [];
  aviso(evitar.length ? `Chuva forte: calculando a rota desviando de ${evitar.length} ponto(s) que já alagaram…` : "Calculando a rota…");
  const rota = await calcularRota(origem, destino, modo, evitar);
  const aPe = modo === "a_pe";
  // linha fina (a 1 km nao se sabe em que quarteirao voce esta) e previsao: a pe em ate ~9 pontos
  const { linha, grossa } = linhasDaRota(rota, saidaMs, aPe);
  const amostras = amostrar(rota, saidaMs, aPe ? Math.max(0.3, rota.km / 8) : passoPara(rota.km));
  const plano = { modo, destino, origem: { lat: Number(origem.lat.toFixed(2)), lon: Number(origem.lon.toFixed(2)) }, saida: saidaMs,
    rota: { km: rota.km, segundos: rota.segundos, fonte: rota.fonte }, linha, amostras, fora: [], criado: Date.now() };
  if (rota.passos) plano.passos = rota.passos;   // manobras: a pe (Valhalla) e de carro (OSRM com steps)
  plano.chuva = chuva;
  if (evitar.length) { plano.evitar = evitar; plano.desvio = { pontos: evitar.length, ok: !rota.desvioFalhou }; }
  plano.alagou = alagouNaRota(alagou, linha);
  aviso(aPe ? "Hospitais e polícia perto do caminho…" : "Postos, hospitais e polícia ao longo da estrada (em paralelo)…");
  const pontosPromise = pontosAoLongo(grossa, (frac, nf) => aviso(`${aPe ? "Apoio no caminho" : "Postos e hospitais"}: ${Math.round(frac * 100)}%${nf ? ` (${nf} trecho(s) sem resposta)` : ""}`));
  aviso("Tempo na hora em que você passa em cada trecho…");
  try { plano.tempo = tempoNaRota(await tempo(amostras), amostras); } catch { plano.fora.push("tempo (Open-Meteo)"); }
  plano.avisosCobertos = rotaNoBrasil(grossa);   // a pe a linha ja e curta; de carro, 1 km basta
  if (plano.avisosCobertos) {
    aviso("Avisos oficiais na rota…");
    try { plano.avisos = avisosNaRota(await json("https://apiprevmet3.inmet.gov.br/avisos/ativos"), aPe ? linha : grossa); } catch { plano.fora.push("avisos (INMET)"); }
  }
  plano.escuro = escuroNaRota(aPe ? linha : grossa);
  const { pontos: pontosTempo, falhas: falhasTempo, total: totalTrechosPontos } = await pontosPromise;
  plano.pontos = projetar(pontosTempo.filter((p) => NOMES[p.tipo] && (!aPe || p.tipo !== "posto")), aPe ? linha : grossa, aPe ? 1 : PERTO_DA_ROTA_KM);
  plano.falhasPontos = falhasTempo;
  if (falhasTempo.length) {
    plano.fora.push(falhasTempo.length === totalTrechosPontos
      ? "postos, hospitais e polícia (OpenStreetMap indisponível)"
      : "parte dos postos, hospitais e polícia (trechos não conferidos; veja os quilômetros no caminho)");
  }
  plano.semPosto = maiorTrechoSem(plano.pontos, "posto", rota.km, falhasTempo);
  plano.semHospital = maiorTrechoSem(plano.pontos, "hospital", rota.km, falhasTempo);
  return plano;
}

// --- tela ----------------------------------------------------------------------------------------------------------
const SVG = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs = {}, classe = "") {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (classe) e.setAttribute("class", classe);
  return e;
}
const fmtKm = (v) => (v < 1 ? `${Math.max(0, Math.round(v * 1000 / 50) * 50)} m` : `${v < 10 ? v.toFixed(1).replace(".", ",") : Math.round(v)} km`);

/** Pontos consecutivos da linha agrupados pelo mesmo risco; cada trecho repete o ultimo ponto do anterior (sem buraco). */
function trechosPorRisco(pontos, risco) {
  const saida = [];
  for (const q of pontos) {
    const r = risco(q.km), atual = saida[saida.length - 1];
    if (atual && atual.nivel === r.nivel && atual.escuro === r.escuro) atual.pontos.push(q);
    else saida.push({ nivel: r.nivel, escuro: r.escuro, pontos: atual ? [atual.pontos[atual.pontos.length - 1], q] : [q] });
  }
  return saida;
}

/** Perfil da viagem: faixa horizontal por km e hora de passagem — chuva, rajada, luz, alertas e apoios. So SVG. */
export function perfilViagem(plano, pos = null, apoios = null) {
  const aPe = plano.modo === "a_pe";
  const W = 360, L = 62, R = 10, PW = W - L - R;
  const total = plano.rota.km || 1;
  const x = (k) => (L + (Math.min(total, Math.max(0, k)) / total) * PW);
  const risco = riscoPorKm(plano);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} 214`, role: "img",
    "aria-label": "Perfil da viagem: chuva, rajadas, luz do dia, alertas e postos ao longo da rota" }, "perfil-svg");
  const txt = (xx, y, s, classe, ancora = "start") => { const t = svgEl("text", { x: xx.toFixed(1), y, "text-anchor": ancora }, classe); t.textContent = s; svg.appendChild(t); };
  const ret = (x1, y, x2, h, classe) => svg.appendChild(svgEl("rect", { x: x1.toFixed(1), y, width: Math.max(1.5, x2 - x1).toFixed(1), height: h }, classe));
  // eixo: km e hora de passagem
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    const k = aPe ? total * f : Math.round(total * f), xx = x(k), anc = f === 0 ? "start" : f === 1 ? "end" : "middle";
    txt(xx, 11, aPe ? (f === 0 ? "início" : fmtKm(k)) : `km ${k}`, "perfil-eixo", anc);
    txt(xx, 24, hora(plano.saida + (plano.rota.segundos * 1000 * k) / total), "perfil-hora", anc);
    svg.appendChild(svgEl("line", { x1: xx.toFixed(1), x2: xx.toFixed(1), y1: 30, y2: 206 }, "perfil-grade"));
  }
  const linhas = [["Chuva", 36, 34], [aPe ? "Calor" : "Rajada", 78, 30], ["Luz", 116, 16], ["Alertas", 140, 16], ["Apoio", 164, 40]];
  for (const [rot, y, h] of linhas) txt(4, y + h / 2 + 4, rot, "perfil-rot");
  // chuva e rajada (a pe: sensacao termica) na hora de passagem; plano antigo (sem serie) mostra so os trechos acima do limiar
  const serie = plano.tempo?.serie;
  const barras = (campo, y, h, limiar, base = 0, morno = null) => {
    const vals = serie.filter((s) => s[campo] != null);
    const max = Math.max(base + (limiar - base) * 1.25, ...vals.map((s) => s[campo]));
    const larg = Math.max(3, (PW / Math.max(serie.length, 1)) * 0.55);
    const altura = (v) => Math.max(1.5, ((Math.max(base, v) - base) / (max - base)) * h);
    for (const s of serie) {
      if (s[campo] == null) { ret(x(s.km) - larg / 2, y + h - 2, x(s.km) + larg / 2, 2, "perfil-semdado"); continue; }
      const alt = altura(s[campo]);
      const nivel = s[campo] >= limiar ? " forte" : morno != null && s[campo] >= morno ? " morno" : "";
      ret(x(s.km) - larg / 2, y + h - alt, x(s.km) + larg / 2, alt, `perfil-${campo}${nivel}`);
    }
    const yl = (y + h - altura(limiar)).toFixed(1);
    svg.appendChild(svgEl("line", { x1: L, x2: W - R, y1: yl, y2: yl }, "perfil-limiar"));
  };
  if (serie && serie.length) {
    barras("chuva", 36, 34, LIMIAR.chuva_mmh);
    if (aPe) barras("sensacao", 78, 30, LIMIAR.sensacao_c[0], 20, LIMIAR.conforto_c);
    else barras("rajada", 78, 30, LIMIAR.rajada_kmh);
  }
  else {
    for (const t of plano.tempo?.trechos || []) {
      if (t.tipo === "chuva" || t.tipo === "trovoada") ret(x(t.kmIni), 50, x(Math.max(t.kmFim, t.kmIni + 4)), 20, "perfil-chuva forte");
      if (t.tipo === "rajada") ret(x(t.kmIni), 92, x(Math.max(t.kmFim, t.kmIni + 4)), 16, "perfil-rajada forte");
    }
    if (!plano.tempo) txt(L + PW / 2, 75, "previsão não conferida", "perfil-nota", "middle");
  }
  // luz e alertas por km
  const passo = aPe ? total / 150 : Math.max(1, total / 150);
  for (let k = 0; k < total; k += passo) {
    const r = risco(k + passo / 2);
    ret(x(k), 116, x(k + passo) + 0.6, 16, r.escuro ? "perfil-noite" : "perfil-dia");
    if (r.nivel) ret(x(k), 140, x(k + passo) + 0.6, 16, `perfil-alerta n${r.nivel}`);
  }
  // apoios: trechos sem posto ou nao conferidos, postos e hospitais
  const g = plano.semPosto;
  if (g && g.km >= 80) ret(x(g.kmIni), 166, x(g.kmFim), 36, `perfil-sem n${g.km >= 150 ? 2 : 1}`);
  for (const f of plano.falhasPontos || []) ret(x(f.kmIni), 166, x(f.kmFim), 36, "perfil-falha");
  if (aPe) {
    // quatro trilhas de apoio de pedestre: farmacia, policia, saude, transporte
    const trilha = { farmacia: 171, policia: 181, hospital: 191, upa: 191, estacao: 201, terminal: 201 };
    for (const q of apoios || apoiosAPe(plano)) {
      if (trilha[q.tipo]) svg.appendChild(svgEl("circle", { cx: x(q.km).toFixed(1), cy: trilha[q.tipo], r: 3.6 }, `perfil-ponto t-${q.tipo}`));
    }
  } else {
    for (const q of plano.pontos || []) {
      if (q.tipo === "posto") svg.appendChild(svgEl("circle", { cx: x(q.km).toFixed(1), cy: 176, r: 4 }, "perfil-ponto t-posto"));
      if (q.tipo === "hospital") svg.appendChild(svgEl("circle", { cx: x(q.km).toFixed(1), cy: 193, r: 4 }, "perfil-ponto t-hospital"));
    }
  }
  // voce
  const p = pos && progresso(pos, plano.linha || [], aPe ? FORA_A_PE_KM : FORA_CARRO_KM);
  if (p && !p.fora) {
    svg.appendChild(svgEl("line", { x1: x(p.km).toFixed(1), x2: x(p.km).toFixed(1), y1: 30, y2: 206 }, "perfil-voce"));
    svg.appendChild(svgEl("circle", { cx: x(p.km).toFixed(1), cy: 30, r: 4 }, "perfil-voce-ponto"));
  }
  return svg;
}

function legendaPerfil(aPe = false) {
  const d = el("div", "perfil-legenda");
  const itens = aPe
    ? [["perfil-chuva", "chuva"], ["perfil-sensacao", "sensação ≥ 32 °C"], ["forte", "acima do limite"], ["perfil-noite", "noite"],
      ["t-farmacia", "farmácia"], ["t-policia", "polícia"], ["t-hospital", "saúde"], ["t-estacao", "transporte"]]
    : [["perfil-chuva", "chuva"], ["perfil-rajada", "rajada"], ["forte", "acima do limite"], ["perfil-noite", "noite"],
      ["t-posto", "posto"], ["t-hospital", "hospital"], ["perfil-sem", "sem posto"]];
  for (const [classe, texto] of itens) {
    const c = el("span", "estrada-chave");
    c.appendChild(el("i", classe));
    c.appendChild(document.createTextNode(texto));
    d.appendChild(c);
  }
  return d;
}

/** Mapa vetorial offline da linha da rota em volta da posicao, girado (frente = para cima). Opcoes, para a caminhada:
 * `aPe` (escala de quarteirao, manobras com o nome da rua), `direcao` (bussola: topo = para onde o celular aponta) e
 * `pontos` (apoios a desenhar; padrao: os do plano). */
export function mapaEstrada(plano, pos, p, op = {}) {
  const W = 360, H = op.alto || 240, cx = W / 2, cy = H * 0.74;
  const linha = plano.linha || [];
  const total = plano.rota.km, resta = Math.max(0, total - p.km);
  const alcance = op.alcance ? op.alcance : op.aPe ? Math.min(0.6, Math.max(0.2, resta + 0.05)) : Math.min(25, Math.max(2, resta + 0.5));   // km visiveis a frente
  const esc = (cy - 18) / alcance;                                         // px por km
  const kx = 111.32 * Math.cos(pos.lat * Math.PI / 180), ky = 110.57;
  const xy = (q) => [((q.lon - pos.lon) * kx * esc).toFixed(1), (-(q.lat - pos.lat) * ky * esc).toFixed(1)];
  const frente = linha.find((q) => q.km >= p.km + (op.aPe ? 0.03 : Math.min(1.5, alcance / 3))) || linha[linha.length - 1];
  const pelaBussola = op.direcao != null;
  const giro = pelaBussola ? Math.round(op.direcao) : frente ? Math.round(rumo(pos, frente)) : 0;
  const janela = linha.filter((q) => q.km >= p.km - alcance * 0.6 && q.km <= p.km + alcance * 1.6);

  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": `Mapa da rota à frente; o topo é ${pelaBussola ? "para onde o celular aponta" : "o sentido do trajeto"}`,
    preserveAspectRatio: op.alto ? "xMidYMid slice" : "xMidYMid meet" }, "estrada-mapa");
  const g = svgEl("g", { transform: `translate(${cx} ${cy}) rotate(${-giro})` });
  const feito = janela.filter((q) => q.km <= p.km), falta = janela.filter((q) => q.km >= p.km);
  if (feito.length > 1) g.appendChild(svgEl("polyline", { points: feito.map((q) => xy(q).join(",")).join(" ") }, "estrada-feito"));
  // a frente, pintada por risco (azul, ambar, vermelho; tracejada a noite). Na rota, a linha parte de voce; fora dela,
  // nao: uma reta ate a estrada pareceria caminho
  const r0 = riscoPorKm(plano);
  const risco = op.semNoite ? (km) => ({ nivel: r0(km).nivel, escuro: false }) : r0;   // dirigindo de noite, tudo seria tracejado
  for (const [i, t] of trechosPorRisco(falta, risco).entries()) {
    const pts = t.pontos.map(xy);
    if (i === 0 && !p.fora) pts.unshift(["0", "0"]);
    if (pts.length > 1) g.appendChild(svgEl("polyline", { points: pts.map((c) => c.join(",")).join(" ") }, `estrada-falta n${t.nivel}${t.escuro ? " escuro" : ""}`));
  }
  const rotulo = (x, y, texto) => {
    const t = svgEl("text", { x, y, dx: 9, dy: 4, transform: `rotate(${giro} ${x} ${y})` }, "estrada-marco");
    t.textContent = texto;
    g.appendChild(t);
  };
  if (op.aPe || op.manobras) {
    // manobras a frente: ponto branco e o nome da rua (o que se le na placa da esquina)
    const coordKm = (km) => pontoNaLinha(linha, km);
    for (const m of (plano.passos || []).filter((m) => !m.leve && m.km > p.km + 0.01 && m.km <= p.km + alcance * 1.6 && m.km < total - 0.01)) {
      const q = coordKm(m.km);
      if (!q) continue;
      const [x, y] = xy(q);
      g.appendChild(svgEl("circle", { cx: x, cy: y, r: 5 }, "estrada-manobra"));
      const nome = m.rua || m.via;
      if (nome) rotulo(x, y, nome.length > 26 ? `${nome.slice(0, 25)}…` : nome);
    }
  } else {
    for (let k = Math.ceil((p.km + 0.01) / 10) * 10; k < Math.min(total - 2, p.km + alcance * 1.6); k += 10) {   // marcos de 10 em 10 km
      const q = pontoNaLinha(linha, k);
      if (q) { const [x, y] = xy(q); rotulo(x, y, `km ${k}`); }
    }
  }
  const folgaPonto = op.aPe ? 0.05 : 1;
  for (const q of (op.pontos || plano.pontos || []).filter((x) => x.km >= p.km - folgaPonto && x.km <= p.km + alcance * 1.6 && x.lat != null)) {
    const [x, y] = xy(q);
    g.appendChild(svgEl("circle", { cx: x, cy: y, r: 6 }, `estrada-ponto t-${q.tipo}`));
  }
  const ultimo = linha[linha.length - 1];
  if (ultimo && resta <= alcance * 1.6) {
    const [x, y] = xy(ultimo);
    g.appendChild(svgEl("circle", { cx: x, cy: y, r: 8 }, "estrada-destino"));
  }
  svg.appendChild(g);
  // escala (a pe: 100 m de referencia) e voce: seta fixa no centro, sempre para cima
  if (op.aPe) {
    const l100 = 0.1 * esc;
    svg.appendChild(svgEl("line", { x1: 14, x2: (14 + l100).toFixed(1), y1: H - 14, y2: H - 14 }, "estrada-escala"));
    const t = svgEl("text", { x: 14, y: H - 20 }, "estrada-marco");
    t.textContent = "100 m";
    svg.appendChild(t);
  }
  svg.appendChild(svgEl("circle", { cx, cy, r: 17 }, "estrada-voce-halo"));
  svg.appendChild(svgEl("path", { d: `M${cx} ${cy - 13} L${cx + 10} ${cy + 10} L${cx} ${cy + 5} L${cx - 10} ${cy + 10} Z` }, "estrada-voce"));
  // norte: letra N no anel, girando junto com o mapa
  const nx = W - (op.alto ? 48 : 28), ny = 28, a = (-giro * Math.PI) / 180;   // em tela cheia (slice) as bordas laterais sao cortadas
  svg.appendChild(svgEl("circle", { cx: nx, cy: ny, r: 16 }, "estrada-norte-anel"));
  const n = svgEl("text", { x: (nx + Math.sin(a) * 9).toFixed(1), y: (ny - Math.cos(a) * 9 + 4).toFixed(1) }, "estrada-norte");
  n.textContent = "N";
  svg.appendChild(n);
  return svg;
}

/** Painel "na estrada": o que importa de relance com o celular no suporte. Sem posicao, nao aparece. */
const AVISO_GPS = "Há interferência de GPS na região: a posição pode estar errada; confira pelas placas.";

function painelEstrada(plano, raiz, pos, agora, lista, extra = {}) {
  const p = pos && progresso(pos, plano.linha || [], FORA_CARRO_KM);
  if (!p) return;
  const aPe = plano.modo === "a_pe";
  const total = plano.rota.km, resta = Math.max(0, total - p.km);
  const previsto = agora + (plano.rota.segundos * 1000 * resta) / total;
  const s = el("section", `estrada${p.fora ? " fora" : ""}`);
  s.setAttribute("aria-label", aPe ? "No trajeto" : "Na estrada");
  const cab = el("div", "estrada-cab");
  cab.appendChild(el("span", "estrada-rot", aPe ? "No trajeto" : "Na estrada"));
  cab.appendChild(el("span", "estrada-chegada", `chegada ${hora(previsto)}`));
  s.appendChild(cab);
  if (p.fora) {
    const f = el("div", "estrada-fora");
    f.appendChild(icone("atencao"));
    f.appendChild(el("span", "", `Fora da rota planejada (${fmtKm(p.desvioKm)}). Volte para a estrada; com internet, a rota é recalculada.`
      + (extra.gps ? ` ${AVISO_GPS}` : "")));
    s.appendChild(f);
  }
  const resumo = el("div", "estrada-resumo");
  resumo.appendChild(el("strong", "estrada-resta", fmtKm(resta)));
  resumo.appendChild(el("span", "estrada-resta-rot", `até ${plano.destino.nome.split(",")[0]}`));
  s.appendChild(resumo);
  s.appendChild(mapaEstrada(plano, pos, p));

  // barra de progresso com apoios e alertas
  const barra = el("div", "estrada-barra");
  barra.setAttribute("aria-hidden", "true");
  const pct = (k) => `${Math.min(100, Math.max(0, (k / total) * 100)).toFixed(2)}%`;
  for (const a of lista) {
    const m = el("span", `estrada-alerta n${a.nivel}`);
    m.style.left = pct(a.km);
    barra.appendChild(m);
  }
  const feito = el("span", "estrada-barra-feito");
  feito.style.width = pct(p.km);
  barra.appendChild(feito);
  for (const q of plano.pontos || []) {
    if (q.tipo === "policia") continue;
    const m = el("span", `estrada-marca t-${q.tipo}`);
    m.style.left = pct(q.km);
    barra.appendChild(m);
  }
  const eu = el("span", "estrada-barra-eu");
  eu.style.left = pct(p.km);
  barra.appendChild(eu);
  s.appendChild(barra);
  const legenda = el("div", "estrada-legenda");
  legenda.appendChild(el("span", "", `km ${Math.round(p.km)} de ${km(total)}`));
  const chaves = el("span", "estrada-chaves");
  for (const [classe, texto] of [["t-posto", "posto"], ["t-hospital", "hospital"], ["n1", "alerta"]]) {
    const c = el("span", "estrada-chave");
    c.appendChild(el("i", classe));
    c.appendChild(document.createTextNode(texto));
    chaves.appendChild(c);
  }
  legenda.appendChild(chaves);
  s.appendChild(legenda);

  // proximos apoios a frente
  const ul = el("ul", "estrada-frente");
  for (const tipo of (aPe ? ["hospital", "policia"] : ["posto", "hospital", "policia"])) {
    const q = proximoAFrente(plano.pontos || [], tipo, p.km);
    const li = el("li");
    const selo = el("span", `selo-tipo t-${tipo}`);
    selo.appendChild(icone(tipo, "ic tipo"));
    li.appendChild(selo);
    const txt = el("span", "linha-txt");
    txt.appendChild(el("span", "linha-nome", q ? (q.nome || NOMES[tipo]) : NOMES[tipo]));
    txt.appendChild(el("span", "linha-sub", q ? `${NOMES[tipo]}${q.h24 ? " · 24 h" : ""}${q.desvioKm >= 1 ? ` · ${String(q.desvioKm).replace(".", ",")} km da estrada` : ""}`
      : "nenhum mapeado no resto da rota"));
    li.appendChild(txt);
    li.appendChild(el("span", "estrada-dist", q ? fmtKm(Math.max(0, q.km - p.km)) : "—"));
    ul.appendChild(li);
  }
  s.appendChild(ul);
  const adiante = lista.filter((a) => a.km >= p.km - 1);
  if (adiante.length) {
    const a = adiante[0];
    const box = el("div", `estrada-proximo n${a.nivel}`);
    box.appendChild(icone(a.nivel > 1 ? "perigo" : "atencao"));
    box.appendChild(el("span", "", `Em ${fmtKm(Math.max(0, a.km - p.km))}: ${a.desc || a.texto.replace(/^km [\d–]+: /, "")}`));
    s.appendChild(box);
  }
  const dir = el("button", "bt cheio", "Modo dirigindo");
  dir.type = "button";
  dir.dataset.acao = "entrar-dirigindo";
  s.appendChild(dir);
  s.appendChild(el("p", "fraco", "Entra sozinho acima de 15 km/h e sai quando o carro fica parado."));
  raiz.appendChild(s);
}

// --- caminhada -------------------------------------------------------------------------------------------------------
const APOIO_A_PE = [["farmacia", "Farmácia", "farmacia"], ["policia", "Polícia", "policia"], [["hospital", "upa"], "Saúde", "hospital"],
  [["estacao", "terminal"], "Transporte", "onibus"]];

/** Categorias de apoio a pe; com crise, as que tem os tipos preferidos da ficha (cenarios.js) vem primeiro. */
export function ordemApoios(preferidos) {
  if (!preferidos || !preferidos.length) return APOIO_A_PE;
  const tem = ([t]) => (Array.isArray(t) ? t : [t]).some((x) => preferidos.includes(x));
  return [...APOIO_A_PE.filter(tem), ...APOIO_A_PE.filter((c) => !tem(c))];
}

/** Apoios de pedestre ao longo do trajeto: os do plano (Overpass, ate 1 km) e os do pacote do aparelho a ate 300 m. */
export function apoiosAPe(plano, locais = []) {
  const tipos = new Set(APOIO_A_PE.flatMap(([t]) => (Array.isArray(t) ? t : [t])));
  const perto = projetar((locais || []).filter((p) => tipos.has(p.tipo) && p.lat != null), plano.linha || [], PERTO_A_PE_KM);
  const doPlano = (plano.pontos || []).filter((p) => tipos.has(p.tipo));
  const todos = [...perto, ...doPlano].sort((a, b) => a.km - b.km);
  return todos.filter((p, i) => !todos.slice(0, i).some((u) => u.tipo === p.tipo && Math.abs(u.km - p.km) < 0.05
    && (!u.nome || !p.nome || u.nome === p.nome)));
}

/** Minutos a pe para `km` no ritmo do plano. */
const minutosNoRitmo = (plano, km) => (plano.rota.km ? (plano.rota.segundos / 60) * (km / plano.rota.km) : km * 13);
const fmtMin = (m) => (m < 1 ? "menos de 1 min" : m < 60 ? `${Math.round(m)} min` : duracao(m));

/** Painel "a caminho": celular na mao — tempo que falta, proxima manobra, mapa de quarteirao pela bussola, apoios. */
/** A pe, o mapa mostra ~350 m a frente: a quadra e a proxima esquina (zoom ~15,7). */
const ALCANCE_A_PE_KM = 0.35;

function painelCaminhada(plano, raiz, pos, agora, lista, extra) {
  const p = pos && progresso(pos, plano.linha || [], FORA_A_PE_KM);
  if (!p) return;
  const total = plano.rota.km, resta = Math.max(0, total - p.km);
  const faltaMin = minutosNoRitmo(plano, resta);
  const previsto = agora + faltaMin * 60000;
  const s = el("section", `estrada caminhada${p.fora ? " fora" : ""}`);
  s.setAttribute("aria-label", "A caminho");
  const cab = el("div", "estrada-cab");
  cab.appendChild(el("span", "estrada-rot", "A caminho"));
  cab.appendChild(el("span", "estrada-chegada", `chegada ${hora(previsto)}`));
  s.appendChild(cab);
  if (p.fora) {
    const f = el("div", "estrada-fora");
    f.appendChild(icone("atencao"));
    f.appendChild(el("span", "", `Você saiu do trajeto (${fmtKm(p.desvioKm)} da rota). Volte para a rota ou planeje de novo daqui.`
      + (extra.gps ? ` ${AVISO_GPS}` : "")));
    s.appendChild(f);
  }
  const resumo = el("div", "estrada-resumo");
  resumo.appendChild(el("strong", "estrada-resta", resta < 0.03 ? "Chegou" : fmtMin(faltaMin)));
  resumo.appendChild(el("span", "estrada-resta-rot", resta < 0.03 ? plano.destino.nome.split(",")[0] : `${fmtKm(resta)} até ${plano.destino.nome.split(",")[0]}`));
  s.appendChild(resumo);

  // luz: o que mais muda a seguranca de quem anda
  const l = luz(pos.lat, pos.lon, agora);
  if (l && !l.dia) s.appendChild(caixa("lua", 1, "Já escureceu: prefira ruas iluminadas e movimentadas."));
  else if (l && l.porMs < previsto) s.appendChild(caixa("lua", 1, `Escurece às ${hora(l.porMs)}, antes de você chegar (${hora(previsto)}).`));

  // proxima manobra
  const prox = (plano.passos || []).find((m) => m.km > p.km + 0.015);
  if (prox && !p.fora) {
    const m = el("div", "manobra");
    const seta = icone("seta", "ic manobra-seta");
    seta.style.transform = `rotate(${prox.graus ?? grausManobra(prox.tipo)}deg)`;
    m.appendChild(seta);
    const t = el("div", "manobra-txt");
    t.appendChild(el("strong", "manobra-dist", `Em ${fmtKm(Math.max(0, prox.km - p.km))}`));
    t.appendChild(el("span", "manobra-instrucao", prox.texto));
    m.appendChild(t);
    s.appendChild(m);
  }

  const apoios = apoiosAPe(plano, extra.pontos);
  // mapa de ruas real (MapLibre; sem internet so com o mapa offline guardado) ou, sem ele, o desenho vetorial
  const vivo = extra.mapaVivo;
  if (vivo && vivo.ligar(extra.tema || "claro")) {
    const caixaMapa = el("div", "caminhada-mapa");
    s.appendChild(caixaMapa);
    vivo.encaixar(caixaMapa);
    const r = riscoPorKm(plano);
    const aqui = pontoNaLinha(plano.linha, p.km);
    const falta = [...(aqui ? [aqui] : []), ...(plano.linha || []).filter((q) => q.km > p.km && q.km <= p.km + 2)];
    vivo.atualizar({ plano, pos, p, aPe: true, rumo: extra.direcao ?? rumoNaRota(plano, pos, p, 0.3), alcance: ALCANCE_A_PE_KM, pontos: apoios,
      trechos: trechosPorRisco(falta, (km) => ({ nivel: r(km).nivel, escuro: false })) });
  } else {
    if (vivo) vivo.desligar();
    s.appendChild(mapaEstrada(plano, pos, p, { aPe: true, direcao: extra.direcao, pontos: apoios }));
  }
  const leg = el("div", "estrada-legenda");
  leg.appendChild(el("span", "", extra.direcao != null ? "Topo do mapa = para onde o celular aponta" : "Topo do mapa = sentido do trajeto"));
  s.appendChild(leg);
  if (extra.direcao == null) {
    const b = el("button", "bt fraco-bt", "Girar o mapa com a bússola");
    b.type = "button";
    b.dataset.acao = "bussola";
    s.appendChild(b);
  }

  // apoios a frente
  const ul = el("ul", "estrada-frente");
  for (const [tipos, nome, ic] of ordemApoios(plano.crise && plano.crise.preferidos)) {
    const q = proximoAFrente(apoios, tipos, p.km, 0.03);
    if (!q) continue;
    const li = el("li");
    const selo = el("span", `selo-tipo t-${Array.isArray(tipos) ? tipos[0] : tipos}`);
    selo.appendChild(icone(ic, "ic tipo"));
    li.appendChild(selo);
    const txt = el("span", "linha-txt");
    txt.appendChild(el("span", "linha-nome", q.nome || nome));
    const d = Math.max(0, q.km - p.km);
    txt.appendChild(el("span", "linha-sub", `${nome} · ${fmtMin(minutosNoRitmo(plano, d))}${q.desvioKm >= 0.05 ? ` · ${fmtKm(q.desvioKm)} da rota` : ""}${q.h24 ? " · 24 h" : ""}`));
    li.appendChild(txt);
    li.appendChild(el("span", "estrada-dist", fmtKm(d)));
    ul.appendChild(li);
  }
  if (ul.children.length) s.appendChild(ul);
  else s.appendChild(el("p", "fraco", "Nenhuma farmácia, polícia, saúde ou transporte mapeado perto do resto do trajeto."));

  const adiante = lista.filter((a) => a.km >= p.km - 0.05);
  if (adiante.length) {
    const a = adiante[0];
    s.appendChild(caixa(a.nivel > 1 ? "perigo" : "atencao", a.nivel, a.km - p.km < 0.05 ? (a.desc || a.texto) : `Em ${fmtKm(a.km - p.km)}: ${a.desc || a.texto}`));
  }
  raiz.appendChild(s);
}

function caixa(ic, nivel, texto) {
  const b = el("div", `estrada-proximo n${nivel}`);
  b.appendChild(icone(ic));
  b.appendChild(el("span", "", texto));
  return b;
}

// --- modo dirigindo ----------------------------------------------------------------------------------------------------
/** Tela cheia para dirigir (olhadas de ate 2 s): manobra no topo, mapa girado no meio, uma faixa embaixo. Nada a rolar
 * nem a ler em paragrafo; o resto do plano volta quando o carro para. */
function painelDirigindo(plano, raiz, pos, agora, lista, extra) {
  const s = el("section", "dirigindo");
  s.setAttribute("aria-label", "Modo dirigindo");
  const p = pos && progresso(pos, plano.linha || [], FORA_CARRO_KM);
  if (!p) {
    s.appendChild(el("p", "dir-espera", "Esperando o GPS…"));
    s.appendChild(barraDirigindo(null, extra.voz));
    raiz.appendChild(s);
    return;
  }
  const total = plano.rota.km, resta = Math.max(0, total - p.km);
  const { proxima, depois, via } = manobraAFrente(plano.passos, p.km);
  const ate = proxima ? Math.max(0, proxima.km - p.km) : null;

  // topo: cartao da manobra (ou recalculando / fora da rota / so a via, se o plano nao tem manobras)
  const cartao = el("div", `dir-manobra${p.fora ? " fora" : ""}`);
  const linha1 = el("div", "dir-linha");
  const ic = (nome) => icone(nome, "ic dir-seta");
  const txt = el("div", "dir-txt");
  if (p.fora) {
    linha1.appendChild(ic(extra.recalculando ? "relogio" : "atencao"));
    txt.appendChild(el("strong", "dir-dist", extra.recalculando ? "Recalculando…" : "Fora da rota"));
    txt.appendChild(el("span", "dir-texto", extra.recalculando ? "Buscando o caminho a partir daqui"
      : `${fmtKm(p.desvioKm)} da rota${navigator.onLine ? "; recalcula em instantes" : "; sem internet para recalcular"}`));
    if (extra.gps) txt.appendChild(el("span", "dir-texto", AVISO_GPS));
  } else {
    linha1.appendChild(ic(`m-${formaManobra(proxima)}`));
    txt.appendChild(el("strong", "dir-dist", proxima ? fmtKm(ate) : fmtKm(resta)));
    txt.appendChild(el("span", "dir-texto", proxima ? semVia(proxima.texto) : "Siga na rota"));
  }
  linha1.appendChild(txt);
  cartao.appendChild(linha1);
  const placa = !p.fora && (proxima?.via || via);
  if (placa) cartao.appendChild(el("span", "dir-via", placa));
  if (depois && !p.fora) {
    const d = el("div", "dir-depois");
    d.appendChild(el("span", "", "Depois"));
    d.appendChild(icone(`m-${formaManobra(depois)}`, "ic"));
    d.appendChild(el("span", "", semVia(depois.texto)));
    cartao.appendChild(d);
  }
  s.appendChild(cartao);
  const ped = extra.pedagios ? pedagiosNaRota(plano.grossa || plano.linha, extra.pedagios).find((x) => x.km > p.km + 0.5 && x.km <= p.km + 30) : null;
  if (ped) s.appendChild(el("p", "dir-pedagio", `Pedágio em ${fmtKm(ped.km - p.km)} (${ped.rodovia})`));

  // meio: mapa com ruas (fixo, por baixo desta tela) ou o desenho vetorial
  const alcance = alcanceDirigindo(extra.velocidade, ate, resta);
  const meio = el("div", "dir-mapa");
  const vivo = extra.mapaVivo;
  const aqui = pontoNaLinha(plano.linha, p.km);
  const falta = [...(aqui ? [aqui] : []), ...(plano.linha || []).filter((q) => q.km > p.km && q.km <= p.km + Math.max(20, alcance * 3))];
  if (vivo && vivo.ligar(extra.tema || "claro")) {
    vivo.soltar();
    meio.classList.add("vivo");
    const r = riscoPorKm(plano);
    vivo.atualizar({ plano, pos, p, rumo: rumoNaRota(plano, pos, p, alcance), alcance, trechos: trechosPorRisco(falta, (km) => ({ nivel: r(km).nivel, escuro: false })) });
  } else {
    if (vivo) vivo.desligar();
    meio.appendChild(mapaEstrada(plano, pos, p, { alcance, alto: 400, manobras: true, semNoite: true }));
  }
  s.appendChild(meio);

  // um alerta, o mais perto nos proximos 30 km
  const a = lista.find((x) => x.km >= p.km - 0.5 && x.km - p.km <= 30);
  if (a) {
    const b = el("div", `dir-alerta n${a.nivel}`);
    b.appendChild(icone(a.nivel > 1 ? "perigo" : "atencao"));
    b.appendChild(el("span", "", `${a.km - p.km < 0.5 ? "Agora" : `Em ${fmtKm(a.km - p.km)}`}: ${curtoAlerta(a)}`));
    s.appendChild(b);
  }
  // baixo: SOS, chegada/faltam/tempo, sair
  const previsto = agora + (plano.rota.segundos * 1000 * resta) / total;
  s.appendChild(barraDirigindo([["chegada", hora(previsto)], ["faltam", fmtKm(resta)], ["tempo", duracao((plano.rota.segundos / 60) * (resta / total))]], extra.voz));
  raiz.appendChild(s);
}

/** Direcao da rota logo a frente (graus): o topo do mapa. */
function rumoNaRota(plano, pos, p, alcance) {
  const linha = plano.linha || [];
  const frente = linha.find((q) => q.km >= p.km + Math.min(1.5, Math.max(0.15, alcance / 3))) || linha[linha.length - 1];
  return frente ? Math.round(rumo(pos, frente)) : 0;
}

/** Faixa de baixo: SOS sempre a um toque, os tres numeros e a saida manual (o modo tambem sai sozinho parado). */
function barraDirigindo(dados, voz) {
  const b = el("div", "dir-barra");
  const sos = el("a", "dir-sos", "SOS");
  sos.href = "#sos";
  sos.dataset.aba = "sos";
  sos.setAttribute("aria-label", "SOS: pedir ajuda");
  b.appendChild(sos);
  const faixa = el("div", "dir-faixa");
  for (const [rot, val] of dados || []) {
    const c = el("div", "dir-dado");
    c.appendChild(el("strong", "", val));
    c.appendChild(el("span", "", rot));
    faixa.appendChild(c);
  }
  b.appendChild(faixa);
  if (voz != null) {   // voz das manobras: ligar/desligar sem sair da tela (o toque vale como gesto p/ o iOS)
    const vb = el("button", `dir-voz${voz ? "" : " off"}`);
    vb.type = "button";
    vb.dataset.acao = "voz-dirigindo";
    vb.setAttribute("aria-pressed", String(!!voz));
    vb.setAttribute("aria-label", voz ? "Desligar a voz das manobras" : "Ligar a voz das manobras");
    vb.textContent = voz ? "Voz" : "Mudo";
    b.appendChild(vb);
  }
  const sair = el("button", "dir-sair");
  sair.type = "button";
  sair.dataset.acao = "sair-dirigindo";
  sair.setAttribute("aria-label", "Ver plano");
  sair.appendChild(icone("guias"));
  sair.appendChild(el("span", "", "Plano"));
  b.appendChild(sair);
  return b;
}

/** Alerta em poucas palavras para a faixa do modo dirigindo. */
function curtoAlerta(a) {
  const d = (a.desc || a.texto).replace(/ por volta das \d\d:\d\d/, "").replace(/ \((Perigo[^)]*|Grande[^)]*)\) até \d\d:\d\d/, "");
  return d.length > 48 ? `${d.slice(0, 47)}…` : d;
}

/** Plano + posicao atual (pode ser null). `extra` (so a pe): direcao da bussola e pontos guardados no aparelho. */
export function renderPlano(plano, raiz, pos = null, agora = Date.now(), extra = {}) {
  // redesenho a cada leitura do GPS: guarda quais detalhes estavam abertos para nao fecha-los sozinho
  const abertos = new Set([...raiz.querySelectorAll("details[open] > summary")].map((x) => x.textContent));
  raiz.textContent = "";
  raiz.classList.add("plano-viagem");
  const aPe = plano.modo === "a_pe";
  const chegada = plano.saida + plano.rota.segundos * 1000;
  const lista = alertas(plano);
  const pior = lista.reduce((m, a) => Math.max(m, a.nivel), 0);
  if (!aPe && extra.dirigindo) { painelDirigindo(plano, raiz, pos, agora, lista, extra); return; }
  faixaCrise(plano, raiz);
  // check-in: chegou/atrasado e o principal (acima); a caminho, o painel vem primeiro e "Avisar que saí" logo abaixo
  const ck = checkin(plano, pos, agora);
  if (ck && ck.estado !== "a_caminho") blocoCheckin(plano, raiz, pos, agora, extra.posT);
  if (aPe) painelCaminhada(plano, raiz, pos, agora, lista, extra);
  else painelEstrada(plano, raiz, pos, agora, lista, extra);
  if (ck && ck.estado === "a_caminho") blocoCheckin(plano, raiz, pos, agora, extra.posT);

  const s1 = secao(raiz, aPe ? "Caminhada" : "Viagem de veículo", `n${pior} ${aPe ? "plano-a-pe" : "plano-veiculo"}`);
  s1.dataset.modo = aPe ? "a-pe" : "veiculo";
  s1.appendChild(el("p", "frase", plano.destino.nome.split(",").slice(0, 2).join(",")));
  s1.appendChild(el("p", "grande", `${aPe ? fmtKm(plano.rota.km) : km(plano.rota.km)} · ${duracao(plano.rota.segundos / 60)}`));
  s1.appendChild(el("p", "", `Saída ${dia(plano.saida)} ${hora(plano.saida)} · chegada prevista ${hora(chegada)}`));
  const lDest = luz(plano.destino.lat, plano.destino.lon, chegada);
  if (lDest) s1.appendChild(el("p", lDest.dia ? "fraco" : "alerta", lDest.dia ? `Chega com luz (pôr do sol no destino às ${hora(lDest.porMs)}).` : `Chega no escuro (pôr do sol no destino às ${hora(lDest.porMs)}).`));
  const destaque = el("div", `viagem-destaque n${pior}`);
  destaque.appendChild(el("strong", "", lista[0] ? lista[0].texto : "Nenhum risco detectado nas fontes consultadas."));
  destaque.appendChild(el("span", "", lista[0] ? "Pare em um lugar seguro e confira os detalhes." : "Confira as condições antes de sair."));
  s1.appendChild(destaque);
  const navegar = el("a", "bt cheio viagem-navegar", aPe ? "Abrir rota para caminhar" : "Abrir navegação");
  navegar.href = urlMaps(plano.destino, plano.modo);
  navegar.target = "_blank";
  navegar.rel = "noopener";
  s1.appendChild(navegar);
  const acoes = el("div", "viagem-acoes");
  for (const [titulo, texto] of acoesSeguras(aPe, lista, lDest, plano.tempo?.serie)) {
    const acao = el("div", "viagem-acao");
    acao.appendChild(el("strong", "", titulo));
    acao.appendChild(el("span", "", texto));
    acoes.appendChild(acao);
  }
  s1.appendChild(acoes);

  const sp = secao(raiz, aPe ? "Perfil da caminhada" : "Perfil da viagem", "perfil");
  sp.appendChild(perfilViagem(plano, pos, aPe ? apoiosAPe(plano, extra.pontos) : null));
  sp.appendChild(legendaPerfil(aPe));
  sp.appendChild(el("p", "fraco", !plano.tempo?.serie
    ? "Este plano guarda só os trechos acima do limite; planeje de novo para ver a previsão completa."
    : aPe ? `Chuva (mm/h) e sensação térmica previstas na hora em que você passa. A linha tracejada é o limite de alerta (${LIMIAR.sensacao_c[0]} °C, o mesmo do card Tempo). Apoios a até 300 m do trajeto.`
      : "Chuva (mm/h) e rajadas (km/h) previstas na hora em que você passa em cada trecho. A linha tracejada é o limite de alerta."));

  if (aPe && plano.passos && plano.passos.length) {
    const sm = detalhes(raiz, "Passo a passo pelas ruas");
    const p = pos && progresso(pos, plano.linha || [], FORA_A_PE_KM);
    const ol = el("ol", "passos-rua");
    plano.passos.forEach((m, i) => {
      const prox = plano.passos[i + 1];
      const li = el("li", !p ? "" : prox && prox.km <= p.km ? "feito" : m.km <= p.km + 0.015 && (!prox || prox.km > p.km) ? "atual" : "");
      const seta = icone("seta", "ic");
      seta.style.transform = `rotate(${m.graus ?? grausManobra(m.tipo)}deg)`;
      li.appendChild(seta);
      const t = el("span", "linha-txt");
      t.appendChild(el("span", "", m.texto));
      if (prox) t.appendChild(el("span", "linha-sub", `${fmtKm(prox.km - m.km)} · ${fmtMin(minutosNoRitmo(plano, prox.km - m.km))}`));
      li.appendChild(t);
      ol.appendChild(li);
    });
    sm.appendChild(ol);
    sm.appendChild(el("p", "fraco", `Instruções do ${plano.rota.fonte}, guardadas neste aparelho: funcionam sem internet.`));
  }

  const s2 = detalhes(raiz, "Ver riscos e condições no caminho", `n${pior}`);
  s2.appendChild(el("p", "fraco", aPe
    ? `Rota para pedestres · fonte ${plano.rota.fonte} · conferida às ${hora(plano.criado)}.`
    : `Rota para veículos sem trânsito · fonte ${plano.rota.fonte} · conferida às ${hora(plano.criado)}.`));
  if (plano.desvio) s2.appendChild(el("p", plano.desvio.ok ? "" : "n1", plano.desvio.ok
    ? `Chuva forte: rota desviando de ${plano.desvio.pontos} ponto(s) que já alagaram.`
    : `Chuva forte: não deu para desviar dos ${plano.desvio.pontos} ponto(s) que já alagaram; atenção aos trechos marcados.`));
  if (!lista.length) s2.appendChild(el("p", "", "Nada de chuva forte, rajada, neblina, aviso oficial ou trecho longo sem posto na rota."));
  else {
    const ul = el("ul");
    for (const a of lista) ul.appendChild(el("li", `n${a.nivel}`, `${a.texto} · ${a.fonte}`));
    s2.appendChild(ul);
  }
  if (!plano.avisosCobertos) s2.appendChild(el("p", "fraco", "Avisos oficiais: a fonte (INMET) só cobre o Brasil; não cobre esta rota."));
  if (plano.tempo && plano.tempo.semDados) s2.appendChild(el("p", "fraco", `${plano.tempo.semDados} trecho(s) além do horizonte da previsão.`));
  if (plano.fora.length) s2.appendChild(el("p", "alerta", `Não foi possível conferir: ${plano.fora.join(", ")}.`));

  const s3 = detalhes(raiz, aPe ? "Ver posição e apoio no trajeto" : "Ver posição e apoio na estrada");
  const p = pos && progresso(pos, plano.linha, aPe ? FORA_A_PE_KM : FORA_CARRO_KM);
  const dist = fmtKm;
  if (!p) s3.appendChild(el("p", "fraco", "Esperando a localização do aparelho. Funciona sem internet."));
  else {
    s3.appendChild(el("p", "grande", aPe ? `${fmtKm(p.km)} de ${fmtKm(plano.rota.km)}` : `km ${Math.round(p.km)} de ${km(plano.rota.km)}`));
    if (p.fora) s3.appendChild(el("p", "alerta", `Você está a ${dist(p.desvioKm)} da rota planejada.`));
    const resta = plano.rota.km - p.km;
    const previsto = agora + (plano.rota.segundos * 1000 * resta) / plano.rota.km;
    s3.appendChild(el("p", "", `Faltam ${dist(resta)} · chegada às ${hora(previsto)} no ritmo planejado`));
    const ul = el("ul", "pontos");
    for (const tipo of (aPe ? ["hospital", "policia"] : ["posto", "hospital", "policia"])) {
      const q = proximoAFrente(plano.pontos || [], tipo, p.km);
      const buraco = (plano.falhasPontos || []).find((f) => f.kmFim >= p.km && (!q || f.kmIni < q.km));
      const nota = buraco ? ` (km ${Math.round(buraco.kmIni)}–${Math.round(buraco.kmFim)} não conferido)` : "";
      ul.appendChild(el("li", "", q ? `${NOMES[tipo]} em ${dist(Math.max(0, q.km - p.km))}${q.nome ? ` · ${q.nome}` : ""}${q.h24 ? " · 24 h" : ""}${q.desvioKm >= 1 ? ` (${q.desvioKm} km da estrada)` : ""}${nota}`
        : `${NOMES[tipo]}: nenhum mapeado no resto da rota${nota}`));
    }
    s3.appendChild(ul);
    const adiante = lista.filter((a) => a.km >= p.km - 1);
    if (adiante.length) s3.appendChild(el("p", `n${adiante[0].nivel} alerta`, `Próximo: ${adiante[0].texto}`));
  }
  s3.appendChild(el("p", "fraco", aPe
    ? "Hospitais e polícia do OpenStreetMap a até 1 km do trajeto; farmácia e transporte guardados no aparelho a até 300 m: onde ficam, não se estão abertos."
    : "Postos, hospitais e polícia do OpenStreetMap a até 3 km da estrada: onde ficam, não se estão abertos."));

  if (!aPe && extra.pedagios) {   // praças ativas da ANTT (ONTL/INFRASA), baixadas com o app: valem sem internet
    const ped = pedagiosNaRota(plano.grossa || plano.linha, extra.pedagios);
    const sPed = detalhes(raiz, ped.length ? `Pedágios na rota (${ped.length})` : "Pedágios na rota");
    if (!ped.length) sPed.appendChild(el("p", "fraco", "Nenhuma praça de pedágio mapeada nesta rota (base ANTT/ONTL: rodovias concedidas de 13 estados)."));
    else {
      const ul = el("ul");
      for (const q of ped) {
        const li = el("li", "", `km ${Math.round(q.km)} · ${q.rodovia} · ${q.nome}`);
        li.appendChild(el("small", " fraco", ` · ${q.concessionaria}${q.sentido ? ` · ${q.sentido}` : ""}`));
        ul.appendChild(li);
      }
      sPed.appendChild(ul);
      sPed.appendChild(el("p", "fraco", "Praças ativas da ANTT via ONTL/INFRASA, posição aproximada pela linha de 1 km; a base não traz valor de tarifa."));
    }
  }

  const s4 = detalhes(raiz, "Ver telefones de emergência");
  const tel = el("ul", "tel");
  for (const [nome, n] of plano.avisosCobertos ? [["PRF (rodovias federais)", "191"], ["SAMU", "192"], ["Bombeiros", "193"], ["Polícia", "190"]] : [["Emergência", "112"]]) {
    const li = el("li"), l = el("a", "", `${nome} · ${n}`);
    l.href = `tel:${n}`; li.appendChild(l); tel.appendChild(li);
  }
  s4.appendChild(tel);
  const bt = el("button", "secundario", "Apagar esta viagem");
  bt.dataset.acao = "apagar";
  raiz.appendChild(bt);
  for (const d of raiz.querySelectorAll("details")) if (abertos.has(d.querySelector("summary").textContent)) d.open = true;
}

/** Faixa do caminho aberto por uma crise (botao Ir do Modo Rua): para onde e por que, e a acao da ficha. */
function faixaCrise(plano, raiz) {
  const c = plano.crise;
  if (!c) return;
  const s = el("section", `faixa-crise n${c.nivel || 0}`);
  s.appendChild(el("strong", "", `Indo para ${plano.destino.nome.split(",")[0]} · ${c.titulo}`));
  if (c.acao) s.appendChild(el("span", "", c.acao));
  raiz.appendChild(s);
}

/** Check-in com a familia sempre a vista: avisar a saida; ao chegar, avisar que chegou; atrasado, perguntar se esta tudo bem. */
function blocoCheckin(plano, raiz, pos, agora, posT = null) {
  const ck = checkin(plano, pos, agora);
  if (!ck) return;
  const contatos = ler(ARMAZEM.contatos) || [];
  const s = el("section", `checkin ck-${ck.estado}`);
  s.setAttribute("aria-label", "Avisar a família");
  const sms = (texto, rotulo, classe = "bt") => { const a = el("a", classe, rotulo); a.href = linkSms(contatos, texto); return a; };
  if (ck.estado === "chegou") {
    s.appendChild(el("strong", "", "Você chegou."));
    s.appendChild(sms(textoSmsChegada(plano, agora), "Avisar que cheguei bem", "bt cheio"));
  } else if (ck.estado === "atrasado") {
    s.appendChild(el("strong", "", `Está tudo bem? A chegada prevista era ${hora(ck.prevista)}.`));
    const acoes = el("div", "acoes");
    acoes.appendChild(sms(textoSms("bem", pos, agora, null, posT), "Estou bem", "bt cheio"));
    acoes.appendChild(sms(textoSms("ajuda", pos, agora, null, posT), "Preciso de ajuda", "bt perigo"));
    s.appendChild(acoes);
  } else {
    s.appendChild(sms(textoSmsViagem(plano, agora), "Avisar que saí", "bt"));
    s.appendChild(el("span", "fraco", `Chegada prevista ${hora(ck.prevista)}. Se passar muito, o app pergunta se está tudo bem.`));
  }
  s.appendChild(el("p", "fraco", contatos.length ? `Para: ${contatos.join(", ")}` : "Sem contatos salvos: defina em Ajustes do Modo Rua."));
  raiz.appendChild(s);
}

/** Caminho aberto pelo plano do Modo Rua (botao Ir): o mesmo motor da aba Viagem, com a crise junto. Guarda no aparelho. */
export async function planejarCaminho(origem, destino, modo, crise = null, aviso = () => {}, r = null) {
  const pl = await planejar(origem, destino, Date.now(), aviso, modo, r);
  if (crise) pl.crise = crise;
  gravar(ARMAZEM.plano, pl);
  return pl;
}

/** Tela acesa enquanto ha um plano em andamento (celular no suporte do carro). */
const telaAcesa = { trava: null };
async function manterTelaAcesa(ligar) {
  try {
    if (ligar && !telaAcesa.trava && typeof navigator !== "undefined" && navigator.wakeLock && document.visibilityState === "visible") {
      telaAcesa.trava = await navigator.wakeLock.request("screen");
      telaAcesa.trava.addEventListener("release", () => { telaAcesa.trava = null; });
    } else if (!ligar && telaAcesa.trava) { await telaAcesa.trava.release(); telaAcesa.trava = null; }
  } catch { telaAcesa.trava = null; }
}

/** Aba Viagem dentro do Modo Rua (app.js): formulario de planejamento ou o plano guardado. `estado` traz a posicao
 * do GPS compartilhado (estado.pos); `redesenhar` atualiza a aba quando a posicao muda. Devolve {desenhar}. */
export function montarViagem(raiz, estado) {
  const plano = { atual: ler(ARMAZEM.plano) };
  if (estado.voz === undefined) estado.voz = ler(ARMAZEM.voz) ?? true;   // voz das manobras: lembrada por aparelho
  const modo = { atual: plano.atual?.modo === "a_pe" ? "a_pe" : "veiculo" };
  raiz.textContent = "";
  const cab = el("h1", "titulo", "Planejar trajeto");
  const seletor = el("div", "modo-viagem");
  seletor.setAttribute("role", "group");
  seletor.setAttribute("aria-label", "Modo de deslocamento");
  seletor.appendChild(el("span", "modo-viagem-titulo", "Como você vai?"));
  const opcoesModo = el("div", "modo-viagem-opcoes");
  for (const [valor, texto] of [["a_pe", "A pé"], ["veiculo", "Veículo"]]) {
    const b = el("button", `modo-viagem-opcao${modo.atual === valor ? " ativo" : ""}`, texto);
    b.type = "button";
    b.dataset.modo = valor;
    b.addEventListener("click", () => {
      modo.atual = valor;
      for (const x of opcoesModo.children) x.classList.toggle("ativo", x.dataset.modo === valor);
    });
    opcoesModo.appendChild(b);
  }
  seletor.appendChild(opcoesModo);
  const form = el("form", "form-contatos");
  form.setAttribute("role", "search");
  const destino = el("input");
  destino.type = "search"; destino.placeholder = "Para onde? (cidade, estado)"; destino.required = true;
  destino.setAttribute("aria-label", "Destino");
  const buscar = el("button", "bt", "Buscar");
  buscar.type = "submit";
  form.appendChild(destino); form.appendChild(buscar);
  const rotSaida = el("label", "fraco", "Saída (vazio = agora)");
  const saida = el("input", "campo");
  saida.type = "datetime-local";
  rotSaida.appendChild(saida);
  const msg = el("p", "msg");
  msg.setAttribute("role", "status");
  const res = el("div", "opcoes");
  const nota = el("p", "fraco", "Planeje com internet antes de sair: o plano fica neste aparelho e funciona sem sinal na estrada.");
  const planejamento = el("section", "planejar");
  for (const x of [cab, seletor, form, rotSaida, msg, res, nota]) planejamento.appendChild(x);
  const vista = el("div", "plano");
  raiz.appendChild(planejamento);
  raiz.appendChild(vista);
  // modo dirigindo: automatico pela velocidade; o toque em "Modo dirigindo"/"Ver plano" vale ate o automatico mudar
  const dirigir = { auto: null, manual: null, voz: null };   // voz: estado do anuncio entre leituras do GPS
  let mapaVivo = null;
  let pedagios = undefined, pedagiosBuscado = false;   // pracas ANTT/ONTL: undefined = ainda buscando
  const carregarPedagios = () => {
    pedagiosBuscado = true;
    fetch("dados/pedagios.json").then((r) => (r.ok ? r.json() : []))
      .then((d) => { pedagios = Array.isArray(d) ? d : []; desenhar(); })
      .catch(() => { pedagios = []; });
  };
  const temaEfetivo = () => {
    const t = document.documentElement.dataset.tema;
    if (t === "escuro" || t === "claro") return t;
    return globalThis.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro";
  };
  // recalculo: fora da rota por 8 s, com internet, no maximo um a cada 30 s; o resto do plano e reancorado (sem rede)
  const recalc = { em: false, ultimo: 0, foraDesde: null };
  const vigiarRota = (agora) => {
    const pl = plano.atual;
    if (!pl || !estado.pos || recalc.em) return;
    const p = progresso(estado.pos, pl.linha || [], pl.modo === "a_pe" ? FORA_A_PE_KM : FORA_CARRO_KM);
    if (!p || !p.fora) { recalc.foraDesde = null; return; }
    recalc.foraDesde ??= agora;
    if (agora - recalc.foraDesde < 8000 || agora - recalc.ultimo < 30000 || !navigator.onLine) return;
    recalc.em = true; recalc.ultimo = agora;
    (async () => {
      try {
        const rota = await calcularRota(estado.pos, pl.destino, pl.modo, pl.evitar || []);
        const agoraR = Date.now();
        plano.atual = reancorar(pl, { rota, ...linhasDaRota(rota, agoraR, pl.modo === "a_pe") }, agoraR);
        gravar(ARMAZEM.plano, plano.atual);
        recalc.foraDesde = null;
      } catch { /* sem resposta: tenta de novo em 30 s */ }
      recalc.em = false;
      desenhar();
    })();
  };
  const desenhar = () => {
    planejamento.hidden = !!plano.atual;
    vista.hidden = !plano.atual;
    let dirigindo = false;
    if (plano.atual) {
      const agora = Date.now();
      const vel = estado.velocidadeT && agora - estado.velocidadeT < 30000 ? estado.velocidade : null;   // leitura velha nao vale
      const antes = dirigir.auto?.ativo;
      dirigir.auto = modoDirigindo(dirigir.auto, vel, agora);
      if (dirigir.auto.ativo !== antes) dirigir.manual = null;
      dirigindo = plano.atual.modo !== "a_pe" && (dirigir.manual ?? dirigir.auto.ativo);
      if (plano.atual.modo !== "a_pe" && !pedagiosBuscado) carregarPedagios();
      if (dirigindo && plano.atual.passos && estado.pos) {   // voz (etapa 3): o que falar sai daqui; o efeito e do app
        const pp = progresso(estado.pos, plano.atual.linha || [], FORA_CARRO_KM);
        if (pp && !pp.fora) {
          const an = anuncioVoz(plano.atual.passos, pp.km, vel, dirigir.voz);
          dirigir.voz = an.estado;
          if (an.fala && estado.voz !== false && estado.falar) estado.falar(an.fala);
        }
      }
      vigiarRota(agora);
      const partiu = marcarPartida(plano.atual, estado.pos, agora);   // check-in conta de quando saiu de fato
      if (partiu !== plano.atual) { plano.atual = partiu; gravar(ARMAZEM.plano, partiu); }
      const aPe = plano.atual.modo === "a_pe";
      if ((dirigindo || aPe) && !mapaVivo && typeof document !== "undefined") mapaVivo = new MapaVivo(document);
      if (!dirigindo && !aPe && mapaVivo) mapaVivo.desligar();
      const locais = (estado.perto && estado.perto.length ? estado.perto : estado.r?.rua?.pontos?.lista) || [];
      renderPlano(plano.atual, vista, estado.pos, agora, { direcao: estado.direcao, posT: estado.posT, pontos: locais, velocidade: vel, dirigindo,
        recalculando: recalc.em, mapaVivo: dirigindo || aPe ? mapaVivo : null, tema: temaEfetivo(), voz: estado.voz !== false, pedagios,
        gps: !!gpsInterferido(escolherDiagnostico(estado.r?.rua || {}, estado.vigia).d) });
    }
    if (typeof document !== "undefined" && document.body) document.body.classList.toggle("dirigindo-ativo", dirigindo && location.hash === "#viagem");
    manterTelaAcesa(!!(plano.atual && estado.pos && location.hash === "#viagem"));
  };
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    res.textContent = "";
    msg.textContent = "Buscando…";
    try {
      const lista = await buscarDestino(destino.value);
      msg.textContent = lista.length ? "Escolha o destino:" : "Nada encontrado. Tente cidade e estado.";
      for (const d of lista) {
        const b = el("button", "opcao", d.nome);
        b.type = "button";
        b.addEventListener("click", async () => {
          if (!estado.pos) { msg.textContent = "Esperando a localização do aparelho para saber de onde você sai."; return; }
          res.textContent = "";
          const quando = saida.value ? Date.parse(saida.value) : Date.now();
          try {
            plano.atual = await planejar(estado.pos, d, quando, (t) => { msg.textContent = t; }, modo.atual, estado.r);
            gravar(ARMAZEM.plano, plano.atual);
            msg.textContent = "";
            desenhar();
          } catch { msg.textContent = "Não consegui calcular a rota (sem internet ou serviço fora). Tente de novo."; }
        });
        res.appendChild(b);
      }
    } catch { msg.textContent = "Busca indisponível agora (sem internet?)."; }
  });
  vista.addEventListener("click", (ev) => {
    const alvo = ev.target.closest ? ev.target.closest("[data-acao]") : ev.target;
    const acao = alvo && alvo.dataset && alvo.dataset.acao;
    if (acao === "apagar") { plano.atual = null; gravar(ARMAZEM.plano, null); desenhar(); }
    else if (acao === "entrar-dirigindo") { dirigir.manual = true; window.scrollTo(0, 0); desenhar(); }
    else if (acao === "sair-dirigindo") { dirigir.manual = false; desenhar(); }
    else if (acao === "voz-dirigindo") {
      estado.voz = estado.voz === false;
      gravar(ARMAZEM.voz, estado.voz);
      if (estado.voz && estado.falar) estado.falar("Voz ativada.");   // iOS so libera o audio apos um gesto
      desenhar();
    }
  });
  desenhar();
  return { desenhar };
}
