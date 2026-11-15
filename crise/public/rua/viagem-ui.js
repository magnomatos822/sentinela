// Modo Rua · Viagem de carro (aba #viagem). Planeja com internet (rota, tempo na hora de passagem, avisos do
// INMET, postos/hospitais/policia ao longo da estrada) e guarda o plano no aparelho para a estrada sem sinal.
// Terceiros recebem so o necessario: o nome digitado (Nominatim), a origem arredondada (~1 km) e a rota publica.
// Nada vindo dos dados vira HTML: tudo e textContent.
import { duracao, linkSms, luz } from "./logica.js";
import { lerOverpass } from "./rua.js";
import { alertas, amostrar, avisosNaRota, escuroNaRota, lerRota, maiorTrechoSem, passoPara, progresso, projetar,
  proximoAFrente, rotaNoBrasil, tempoNaRota, textoSmsViagem } from "./viagem.js";

const ARMAZEM = { plano: "rua-viagem", contatos: "rua-contatos" };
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
const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dia = (ms) => new Date(ms).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
const km = (v) => `${Math.round(v)} km`;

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

async function calcularRota(o, d) {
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
export const ESPERAS_OVERPASS = [3000];   // uma repeticao curta; a segunda tentativa usa um espelho
export const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

/** Consulta um corredor retangular; a projecao posterior elimina pontos fora dos 3 km da rota. */
export function montarConsultaPontos(trecho) {
  const lat = trecho.map((p) => p.lat), lon = trecho.map((p) => p.lon);
  const margemLat = 3 / 111, centro = (Math.min(...lat) + Math.max(...lat)) / 2;
  const margemLon = 3 / (111 * Math.max(0.1, Math.cos(centro * Math.PI / 180)));
  const sul = (Math.min(...lat) - margemLat).toFixed(4), norte = (Math.max(...lat) + margemLat).toFixed(4);
  const oeste = (Math.min(...lon) - margemLon).toFixed(4), leste = (Math.max(...lon) + margemLon).toFixed(4);
  return `[out:json][timeout:25];nwr["amenity"~"^(fuel|hospital|police)$"](${sul},${oeste},${norte},${leste});out center tags;`;
}

async function pontosAoLongo(linha, aoParcial) {
  const guia = linha.filter((p, i) => i % 5 === 0 || i === linha.length - 1);   // um ponto a cada ~5 km
  const todos = [], falhas = [];
  for (let i = 0; i < guia.length; i += 20) {                                    // corredores de ~100 km
    const trecho = guia.slice(i, i + 21);
    const q = montarConsultaPontos(trecho);
    let ok = false;
    for (let tentativa = 0; !ok && tentativa <= ESPERAS_OVERPASS.length; tentativa++) {
      if (tentativa) await espera(ESPERAS_OVERPASS[tentativa - 1]);
      const base = OVERPASS[tentativa % OVERPASS.length];
      try {
        todos.push(...lerOverpass(await json(`${base}?data=${encodeURIComponent(q)}`, {}, 35000)));
        ok = true;
      } catch { /* tenta de novo */ }
    }
    if (!ok) falhas.push({ kmIni: trecho[0].km, kmFim: trecho[trecho.length - 1].km });
    aoParcial(Math.min(1, (i + trecho.length) / guia.length), falhas.length);
  }
  return { pontos: todos, falhas };
}

/** Monta o plano completo; cada fonte falha sozinha (o plano diz o que nao pode conferir). */
export async function planejar(origem, destino, saidaMs, aviso = () => {}) {
  aviso("Calculando a rota…");
  const rota = await calcularRota(origem, destino);
  const linha = amostrar(rota, saidaMs, 1).map((p) => ({ lat: Math.round(p.lat * 1e4) / 1e4, lon: Math.round(p.lon * 1e4) / 1e4, km: p.km, t: p.t }));
  const amostras = amostrar(rota, saidaMs, passoPara(rota.km));
  const plano = { destino, origem: { lat: Number(origem.lat.toFixed(2)), lon: Number(origem.lon.toFixed(2)) }, saida: saidaMs,
    rota: { km: rota.km, segundos: rota.segundos, fonte: rota.fonte }, linha, amostras, fora: [], criado: Date.now() };
  aviso("Tempo na hora em que você passa em cada trecho…");
  try { plano.tempo = tempoNaRota(await tempo(amostras), amostras); } catch { plano.fora.push("tempo (Open-Meteo)"); }
  plano.avisosCobertos = rotaNoBrasil(linha);
  if (plano.avisosCobertos) {
    aviso("Avisos oficiais na rota…");
    try { plano.avisos = avisosNaRota(await json("https://apiprevmet3.inmet.gov.br/avisos/ativos"), linha); } catch { plano.fora.push("avisos (INMET)"); }
  }
  plano.escuro = escuroNaRota(linha);
  aviso("Postos, hospitais e polícia ao longo da estrada (pode levar 1 min)…");
  const { pontos, falhas } = await pontosAoLongo(linha, (frac, nf) => aviso(`Postos e hospitais: ${Math.round(frac * 100)}%${nf ? ` (${nf} trecho(s) sem resposta)` : ""}`));
  plano.pontos = projetar(pontos.filter((p) => NOMES[p.tipo]), linha);
  plano.falhasPontos = falhas;
  if (falhas.length) plano.fora.push("parte dos postos e hospitais (OpenStreetMap fora do ar; veja os trechos no caminho)");
  plano.semPosto = maiorTrechoSem(plano.pontos, "posto", rota.km, falhas);
  plano.semHospital = maiorTrechoSem(plano.pontos, "hospital", rota.km, falhas);
  return plano;
}

// --- tela ----------------------------------------------------------------------------------------------------------
/** Plano + posicao atual (pode ser null). */
export function renderPlano(plano, raiz, pos = null, agora = Date.now()) {
  raiz.textContent = "";
  const chegada = plano.saida + plano.rota.segundos * 1000;
  const lista = alertas(plano);
  const pior = lista.reduce((m, a) => Math.max(m, a.nivel), 0);

  const s1 = secao(raiz, "Viagem", `n${pior}`);
  s1.appendChild(el("p", "frase", plano.destino.nome.split(",").slice(0, 2).join(",")));
  s1.appendChild(el("p", "grande", `${km(plano.rota.km)} · ${duracao(plano.rota.segundos / 60)}`));
  s1.appendChild(el("p", "", `Saída ${dia(plano.saida)} ${hora(plano.saida)} · chegada prevista ${hora(chegada)}`));
  const lDest = luz(plano.destino.lat, plano.destino.lon, chegada);
  if (lDest) s1.appendChild(el("p", lDest.dia ? "fraco" : "alerta", lDest.dia ? `Chega com luz (pôr do sol no destino às ${hora(lDest.porMs)}).` : `Chega no escuro (pôr do sol no destino às ${hora(lDest.porMs)}).`));
  s1.appendChild(el("p", "fraco", `Rota ${plano.rota.fonte} sem trânsito; previsão do tempo por hora, com incerteza. Plano de ${hora(plano.criado)}, guardado neste aparelho.`));

  const s2 = secao(raiz, "No caminho", `n${pior}`);
  if (!lista.length) s2.appendChild(el("p", "", "Nada de chuva forte, rajada, neblina, aviso oficial ou trecho longo sem posto na rota."));
  else {
    const ul = el("ul");
    for (const a of lista) ul.appendChild(el("li", `n${a.nivel}`, `${a.texto} · ${a.fonte}`));
    s2.appendChild(ul);
  }
  if (!plano.avisosCobertos) s2.appendChild(el("p", "fraco", "Avisos oficiais: a fonte (INMET) só cobre o Brasil; não cobre esta rota."));
  if (plano.tempo && plano.tempo.semDados) s2.appendChild(el("p", "fraco", `${plano.tempo.semDados} trecho(s) além do horizonte da previsão.`));
  if (plano.fora.length) s2.appendChild(el("p", "alerta", `Não foi possível conferir: ${plano.fora.join(", ")}.`));

  const s3 = secao(raiz, "Na estrada");
  const p = pos && progresso(pos, plano.linha);
  if (!p) s3.appendChild(el("p", "fraco", "Esperando a localização do aparelho. Funciona sem internet."));
  else {
    s3.appendChild(el("p", "grande", `km ${Math.round(p.km)} de ${km(plano.rota.km)}`));
    if (p.fora) s3.appendChild(el("p", "alerta", `Você está a ${p.desvioKm} km da rota planejada.`));
    const resta = plano.rota.km - p.km;
    const previsto = agora + (plano.rota.segundos * 1000 * resta) / plano.rota.km;
    s3.appendChild(el("p", "", `Faltam ${km(resta)} · chegada às ${hora(previsto)} no ritmo planejado`));
    const ul = el("ul", "pontos");
    for (const tipo of ["posto", "hospital", "policia"]) {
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
  s3.appendChild(el("p", "fraco", "Postos e hospitais do OpenStreetMap a até 3 km da estrada: onde ficam, não se estão abertos."));

  const s4 = secao(raiz, "Avisar");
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
  raiz.textContent = "";
  const cab = el("h1", "titulo", "Viagem de carro");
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
  for (const x of [cab, form, rotSaida, msg, res, nota]) planejamento.appendChild(x);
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
            plano.atual = await planejar(estado.pos, d, quando, (t) => { msg.textContent = t; });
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
