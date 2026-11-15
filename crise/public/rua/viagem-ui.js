// Modo Rua · Viagem a pé ou de veículo (aba #viagem). Planeja com internet (rota, tempo na hora de passagem, avisos do
// INMET, postos/hospitais/policia ao longo da estrada) e guarda o plano no aparelho para a estrada sem sinal.
// Terceiros recebem so o necessario: o nome digitado (Nominatim), a origem arredondada (~1 km) e a rota publica.
// Nada vindo dos dados vira HTML: tudo e textContent.
import { duracao, linkSms, luz } from "./logica.js";
import { lerOverpass } from "./rua.js";
import { alertas, amostrar, avisosNaRota, escuroNaRota, lerRota, maiorTrechoSem, passoPara, progresso, projetar,
  proximoAFrente, rotaNoBrasil, tempoNaRota, textoSmsViagem } from "./viagem.js";

const ARMAZEM = { plano: "rua-viagem", contatos: "rua-contatos", pontos: "rua-pontos-cache-v1" };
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
function acoesSeguras(aPe, lista, luzDestino) {
  const temMauTempo = lista.some((x) => /chuva|rajada|neblina|trovoada|alag/i.test(x.texto));
  return [
    ["Antes de sair", aPe
      ? "Avise alguém do caminho, leve água e telefone carregado; prefira sair com luz."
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

async function calcularRota(o, d, modo = "veiculo") {
  if (modo === "a_pe") {
    const q = { locations: [{ lat: Number(o.lat.toFixed(2)), lon: Number(o.lon.toFixed(2)) }, { lat: d.lat, lon: d.lon }],
      costing: "pedestrian", units: "kilometers", shape_format: "polyline6" };
    return lerRota(await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`));
  }
  const par = `${o.lon.toFixed(2)},${o.lat.toFixed(2)};${d.lon.toFixed(5)},${d.lat.toFixed(5)}`;
  try {
    return lerRota(await json(`https://router.project-osrm.org/route/v1/driving/${par}?overview=full&geometries=geojson`));
  } catch {
    const q = { locations: [{ lat: Number(o.lat.toFixed(2)), lon: Number(o.lon.toFixed(2)) }, { lat: d.lat, lon: d.lon }], costing: "auto" };
    return lerRota(await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`));
  }
}

async function tempo(amostras) {
  const la = amostras.map((p) => p.lat.toFixed(2)).join(","), lo = amostras.map((p) => p.lon.toFixed(2)).join(",");
  return json(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=precipitation,wind_gusts_10m,visibility,weather_code`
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
export async function planejar(origem, destino, saidaMs, aviso = () => {}, modo = "veiculo") {
  aviso("Calculando a rota…");
  const rota = await calcularRota(origem, destino, modo);
  const linha = amostrar(rota, saidaMs, 1).map((p) => ({ lat: Math.round(p.lat * 1e4) / 1e4, lon: Math.round(p.lon * 1e4) / 1e4, km: p.km, t: p.t }));
  const amostras = amostrar(rota, saidaMs, passoPara(rota.km));
  const plano = { modo, destino, origem: { lat: Number(origem.lat.toFixed(2)), lon: Number(origem.lon.toFixed(2)) }, saida: saidaMs,
    rota: { km: rota.km, segundos: rota.segundos, fonte: rota.fonte }, linha, amostras, fora: [], criado: Date.now() };
  aviso("Postos, hospitais e polícia ao longo da estrada (em paralelo)…");
  const pontosPromise = pontosAoLongo(linha, (frac, nf) => aviso(`Postos e hospitais: ${Math.round(frac * 100)}%${nf ? ` (${nf} trecho(s) sem resposta)` : ""}`));
  aviso("Tempo na hora em que você passa em cada trecho…");
  try { plano.tempo = tempoNaRota(await tempo(amostras), amostras); } catch { plano.fora.push("tempo (Open-Meteo)"); }
  plano.avisosCobertos = rotaNoBrasil(linha);
  if (plano.avisosCobertos) {
    aviso("Avisos oficiais na rota…");
    try { plano.avisos = avisosNaRota(await json("https://apiprevmet3.inmet.gov.br/avisos/ativos"), linha); } catch { plano.fora.push("avisos (INMET)"); }
  }
  plano.escuro = escuroNaRota(linha);
  const { pontos: pontosTempo, falhas: falhasTempo, total: totalTrechosPontos } = await pontosPromise;
  plano.pontos = projetar(pontosTempo.filter((p) => NOMES[p.tipo]), linha);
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
/** Plano + posicao atual (pode ser null). */
export function renderPlano(plano, raiz, pos = null, agora = Date.now()) {
  raiz.textContent = "";
  raiz.classList.add("plano-viagem");
  const aPe = plano.modo === "a_pe";
  const chegada = plano.saida + plano.rota.segundos * 1000;
  const lista = alertas(plano);
  const pior = lista.reduce((m, a) => Math.max(m, a.nivel), 0);

  const s1 = secao(raiz, aPe ? "Caminhada" : "Viagem de veículo", `n${pior} ${aPe ? "plano-a-pe" : "plano-veiculo"}`);
  s1.dataset.modo = aPe ? "a-pe" : "veiculo";
  s1.appendChild(el("p", "frase", plano.destino.nome.split(",").slice(0, 2).join(",")));
  s1.appendChild(el("p", "grande", `${km(plano.rota.km)} · ${duracao(plano.rota.segundos / 60)}`));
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
  for (const [titulo, texto] of acoesSeguras(aPe, lista, lDest)) {
    const acao = el("div", "viagem-acao");
    acao.appendChild(el("strong", "", titulo));
    acao.appendChild(el("span", "", texto));
    acoes.appendChild(acao);
  }
  s1.appendChild(acoes);

  const s2 = detalhes(raiz, "Ver riscos e condições no caminho", `n${pior}`);
  s2.appendChild(el("p", "fraco", aPe
    ? `Rota para pedestres · fonte ${plano.rota.fonte} · conferida às ${hora(plano.criado)}.`
    : `Rota para veículos sem trânsito · fonte ${plano.rota.fonte} · conferida às ${hora(plano.criado)}.`));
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
  const p = pos && progresso(pos, plano.linha);
  if (!p) s3.appendChild(el("p", "fraco", "Esperando a localização do aparelho. Funciona sem internet."));
  else {
    s3.appendChild(el("p", "grande", `km ${Math.round(p.km)} de ${km(plano.rota.km)}`));
    if (p.fora) s3.appendChild(el("p", "alerta", `Você está a ${p.desvioKm} km da rota planejada.`));
    const resta = plano.rota.km - p.km;
    const previsto = agora + (plano.rota.segundos * 1000 * resta) / plano.rota.km;
    s3.appendChild(el("p", "", `Faltam ${km(resta)} · chegada às ${hora(previsto)} no ritmo planejado`));
    const ul = el("ul", "pontos");
    for (const tipo of (aPe ? ["hospital", "policia"] : ["posto", "hospital", "policia"])) {
      const q = proximoAFrente(plano.pontos || [], tipo, p.km);
      const buraco = (plano.falhasPontos || []).find((f) => f.kmFim >= p.km && (!q || f.kmIni < q.km));
      const nota = buraco ? ` (km ${Math.round(buraco.kmIni)}–${Math.round(buraco.kmFim)} não conferido)` : "";
      ul.appendChild(el("li", "", q ? `${NOMES[tipo]} em ${km(Math.max(0, q.km - p.km))}${q.nome ? ` · ${q.nome}` : ""}${q.h24 ? " · 24 h" : ""}${q.desvioKm >= 1 ? ` (${q.desvioKm} km da estrada)` : ""}${nota}`
        : `${NOMES[tipo]}: nenhum mapeado no resto da rota${nota}`));
    }
    s3.appendChild(ul);
    const adiante = lista.filter((a) => a.km >= p.km - 1);
    if (adiante.length) s3.appendChild(el("p", `n${adiante[0].nivel} alerta`, `Próximo: ${adiante[0].texto}`));
  }
  s3.appendChild(el("p", "fraco", aPe
    ? "Hospitais e polícia do OpenStreetMap a até 3 km do trajeto: onde ficam, não se estão abertos."
    : "Postos, hospitais e polícia do OpenStreetMap a até 3 km da estrada: onde ficam, não se estão abertos."));

  const s4 = detalhes(raiz, "Ver avisos e contatos");
  const contatos = ler(ARMAZEM.contatos) || [];
  const a = el("a", "botao", "Avisar a saída por SMS");
  a.href = linkSms(contatos, textoSmsViagem(plano, agora));
  s4.appendChild(a);
  s4.appendChild(el("p", "fraco", contatos.length ? `Para: ${contatos.join(", ")} (contatos do Modo Rua)` : "Sem contatos salvos: defina no Modo Rua."));
  const tel = el("ul", "tel");
  for (const [nome, n] of plano.avisosCobertos ? [["PRF (rodovias federais)", "191"], ["SAMU", "192"], ["Bombeiros", "193"], ["Polícia", "190"]] : [["Emergência", "112"]]) {
    const li = el("li"), l = el("a", "", `${nome} · ${n}`);
    l.href = `tel:${n}`; li.appendChild(l); tel.appendChild(li);
  }
  s4.appendChild(tel);
  const bt = el("button", "secundario", "Apagar esta viagem");
  bt.dataset.acao = "apagar";
  raiz.appendChild(bt);
}

/** Aba Viagem dentro do Modo Rua (app.js): formulario de planejamento ou o plano guardado. `estado` traz a posicao
 * do GPS compartilhado (estado.pos); `redesenhar` atualiza a aba quando a posicao muda. Devolve {desenhar}. */
export function montarViagem(raiz, estado) {
  const plano = { atual: ler(ARMAZEM.plano) };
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
  const desenhar = () => {
    planejamento.hidden = !!plano.atual;
    vista.hidden = !plano.atual;
    if (plano.atual) renderPlano(plano.atual, vista, estado.pos);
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
            plano.atual = await planejar(estado.pos, d, quando, (t) => { msg.textContent = t; }, modo.atual);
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
    if (alvo && alvo.dataset && alvo.dataset.acao === "apagar") { plano.atual = null; gravar(ARMAZEM.plano, null); desenhar(); }
  });
  desenhar();
  return { desenhar };
}
