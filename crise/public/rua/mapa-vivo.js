// Modo Rua · mapa com ruas (MapLibre GL + OpenFreeMap) para o modo dirigindo. Carrega a biblioteca so na primeira vez
// que e usado e com internet (vendor/ fica fora do manifesto: o celular so baixa se usar). Sem WebGL, sem rede ou com
// erro, `usavel` fica falso e a tela usa o desenho vetorial (mapaEstrada). Fica num elemento fixo fora do que e
// redesenhado a cada leitura do GPS, para o mapa nao piscar nem perder o contexto WebGL.
// Privacidade: o servidor de pecas ve a area do mapa (decisao do usuario, AGENTS.md); nada mais sai do aparelho.
import { pontoNaLinha } from "./viagem.js";

const BASE = new URL("./vendor/maplibre/", import.meta.url);
import { ESTILO, lerMeta } from "./mapa-offline.js";   // dia e noite (a noite recolore, ver NOITE)
// risco na linha da rota, mesma escala do painel: 1 Atencao (amarelo), 2 Alerta (laranja), 3 Perigo (vermelho)
const COR = { claro: { 0: "#1a56db", 1: "#ca8a04", 2: "#ea580c", 3: "#dc2626" }, escuro: { 0: "#5b9bff", 1: "#facc15", 2: "#fb923c", 3: "#f87171" } };
const COR_PONTO = { posto: "#b26a00", hospital: "#d63a3a", upa: "#d63a3a", policia: "#2559c9", farmacia: "#148a55", estacao: "#6d48c7", terminal: "#6d48c7" };

// Noite: o estilo "dark" da OpenFreeMap e minimo demais para dirigir (agua rgb(27,27,29) num fundo rgb(12,12,12), ruas
// sem cor). A noite usa o mesmo Liberty do dia com esta paleta: fundo grafite, agua azul visivel, rodovias em ambar,
// avenidas claras, ruas em cinza medio, nomes claros com contorno escuro.
const NOITE = {
  fundo: "#1e232a", agua: "#1f4a73", rio: "#3a7cb8", verde: "#24352b", areia: "#2e2b24", residencial: "#22272e",
  hospital: "#3b2a30", escola: "#302d24", aeroporto: "#2a2f37", pista: "#4a515c", predio: "#2b3038", contorno: "#0d1014",
  rodovia: "#e2a54b", principal: "#d9dde3", secundaria: "#aab1bb", rua: "#7f8792", caminho: "#464d57", trilho: "#5a606a",
  limite: "#6b6f78", texto: "#eef0f3", textoAgua: "#9cc8f2", textoPoi: "#cfd4da", halo: "#14181d",
};

/** Cores da noite para uma camada do estilo Liberty ({propriedade: valor}); {} = fica como esta. Funcao pura (testada). */
export function coresNoite(camada) {
  const id = camada.id || "", fonte = camada["source-layer"] || "", t = camada.type;
  const temTexto = !!(camada.layout && camada.layout["text-field"]);
  if (t === "background") return { "background-color": NOITE.fundo };
  if (t === "raster") return { "raster-brightness-max": 0.35, "raster-saturation": -0.5 };
  if (t === "symbol") {
    if (!temTexto) return {};
    const cor = /water/.test(id) ? NOITE.textoAgua : /^poi|airport/.test(id) ? NOITE.textoPoi : NOITE.texto;
    return { "text-color": cor, "text-halo-color": NOITE.halo, "text-halo-width": 1.6 };
  }
  // padrao de imagem (mangue, areia...) ignora a cor e fica claro demais a noite: quase transparente
  if (t === "fill" && camada.paint && camada.paint["fill-pattern"]) return { "fill-opacity": 0.12 };
  if (fonte === "water" && t === "fill") return { "fill-color": NOITE.agua };
  if (fonte === "waterway") return { "line-color": NOITE.rio };
  if (fonte === "building" && t === "fill") return { "fill-color": NOITE.predio };
  if (fonte === "boundary") return { "line-color": NOITE.limite };
  if (fonte === "aeroway") return t === "fill" ? { "fill-color": NOITE.aeroporto } : { "line-color": NOITE.pista };
  if (fonte === "park" || fonte === "landcover" || fonte === "landuse") {
    if (t === "line") return { "line-color": "#2f4a39" };
    const cor = /sand/.test(id) ? NOITE.areia : /residential/.test(id) ? NOITE.residencial : /hospital/.test(id) ? NOITE.hospital
      : /school/.test(id) ? NOITE.escola : NOITE.verde;
    return { "fill-color": cor };
  }
  if (fonte === "transportation") {
    if (t === "fill") return { "fill-opacity": 0.15 };
    if (t !== "line") return {};
    if (/casing/.test(id)) return { "line-color": NOITE.contorno };
    if (/hatching/.test(id)) return { "line-color": NOITE.contorno };
    if (/rail/.test(id)) return { "line-color": NOITE.trilho };
    if (/motorway/.test(id)) return { "line-color": NOITE.rodovia };
    if (/trunk_primary/.test(id)) return { "line-color": NOITE.principal };
    if (/secondary_tertiary/.test(id)) return { "line-color": NOITE.secundaria };
    if (/path|pedestrian/.test(id)) return { "line-color": NOITE.caminho };
    return { "line-color": NOITE.rua };   // minor, street, link, service, track
  }
  return {};
}

let carregando = null;
/** Carrega o MapLibre (build CSP: o worker vem de arquivo proprio, sem blob:). */
export function carregarMapLibre(doc = document) {
  if (globalThis.maplibregl) return Promise.resolve(globalThis.maplibregl);
  if (!carregando) {
    carregando = new Promise((ok, erro) => {
      const css = doc.createElement("link");
      css.rel = "stylesheet"; css.href = new URL("maplibre-gl.css", BASE).href;
      doc.head.appendChild(css);
      const s = doc.createElement("script");
      s.src = new URL("maplibre-gl-csp.js", BASE).href;
      s.onload = () => {
        const ml = globalThis.maplibregl;
        if (!ml) { erro(new Error("MapLibre ausente")); return; }
        ml.setWorkerUrl(new URL("maplibre-gl-csp-worker.js", BASE).href);
        ok(ml);
      };
      s.onerror = () => { carregando = null; erro(new Error("MapLibre nao carregou")); };
      doc.head.appendChild(s);
    });
  }
  return carregando;
}

const temWebGL = (doc) => {
  try { const c = doc.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
};

/** Zoom do MapLibre (pecas de 512 px) para caber `alcanceKm` entre a seta (74 % da altura) e o topo, com inclinacao. */
export function zoomPara(alcanceKm, lat, alturaPx, inclinacao = 45) {
  const metrosPorPx = (alcanceKm * 1000) / (alturaPx * 0.62 * (1 + inclinacao / 60));
  return Math.max(3, Math.min(18, Math.log2((78271.517 * Math.cos(lat * Math.PI / 180)) / metrosPorPx)));
}

export class MapaVivo {
  constructor(doc = document) {
    this.doc = doc;
    this.el = doc.createElement("div");
    this.el.className = "mapa-vivo";
    this.el.setAttribute("aria-hidden", "true");
    this.map = null; this.usavel = false; this.falhou = false; this.tema = null; this.chaveRota = null; this.pendente = null;
    this.ml = null; this.seta = null;
  }

  /** Tenta ligar (uma vez): so com internet e WebGL. Devolve se esta usavel agora. */
  ligar(tema) {
    // sem internet so com o mapa offline guardado (rua/mapa-offline.js); sem WebGL nunca
    if (this.falhou || (!globalThis.navigator?.onLine && !lerMeta()) || !temWebGL(this.doc)) return false;
    if (!this.el.isConnected) this.doc.body.appendChild(this.el);
    this.el.hidden = false;
    if (this.map) { if (tema !== this.tema) this.trocarTema(tema); return this.usavel; }
    if (this.iniciando) return false;
    this.iniciando = true;
    carregarMapLibre(this.doc).then((ml) => {
      this.ml = ml;
      this.tema = tema;
      this.map = new ml.Map({ container: this.el, style: ESTILO, interactive: false, attributionControl: { compact: true },
        center: [0, 0], zoom: 2, pitch: 45, fadeDuration: 0 });
      this.map.on("style.load", () => { this.camadas(); this.usavel = true; if (this.pendente) this.atualizar(this.pendente); });
      this.map.on("error", (e) => { if (!this.usavel && /style|webgl/i.test(String(e?.error?.message || ""))) this.desistir(); });
      const div = this.doc.createElement("div");
      div.className = "mapa-vivo-seta";
      this.seta = new ml.Marker({ element: div, rotationAlignment: "viewport", pitchAlignment: "viewport" }).setLngLat([0, 0]).addTo(this.map);
    }).catch(() => this.desistir());
    return false;
  }

  desistir() { this.falhou = true; this.usavel = false; this.el.hidden = true; }
  desligar() { this.el.hidden = true; }

  /** A pe: o mesmo mapa (sem recriar) dentro do painel "A caminho", que e redesenhado a cada leitura do GPS. */
  encaixar(caixa) {
    if (this.el.parentNode !== caixa) caixa.appendChild(this.el);
    this.el.classList.add("embutido");
    this.el.hidden = false;
    if (this.map) requestAnimationFrame(() => this.map && this.map.resize());
  }

  /** Dirigindo: volta para a tela cheia (fixo, fora do que e redesenhado). */
  soltar() {
    if (!this.el.classList.contains("embutido")) return;
    this.el.classList.remove("embutido");
    this.doc.body.appendChild(this.el);
    if (this.map) requestAnimationFrame(() => this.map && this.map.resize());
  }

  /** Dia/noite sem baixar o estilo de novo: aplica a paleta da noite guardando as cores originais, ou as devolve. */
  trocarTema(tema) {
    this.tema = tema;
    if (!this.usavel) return;   // ainda carregando: camadas() aplica o tema no style.load
    this.aplicarTema();
    const cor = COR[tema] || COR.claro;
    if (this.map.getLayer("rota")) this.map.setPaintProperty("rota", "line-color", ["match", ["get", "nivel"], 1, cor[1], 2, cor[2], 3, cor[3], cor[0]]);
  }

  aplicarTema() {
    const m = this.map;
    this.originais ??= new Map();
    for (const camada of m.getStyle().layers) {
      if (["rota-feita", "rota-borda", "rota", "pontos", "manobras"].includes(camada.id)) continue;
      const noite = coresNoite(camada);
      for (const [prop, valor] of Object.entries(noite)) {
        try {
          const chave = `${camada.id}|${prop}`;
          if (!this.originais.has(chave)) this.originais.set(chave, m.getPaintProperty(camada.id, prop));
          m.setPaintProperty(camada.id, prop, this.tema === "escuro" ? valor : this.originais.get(chave));
        } catch { /* propriedade que a camada nao aceita: fica como esta */ }
      }
    }
  }

  camadas() {
    const m = this.map;
    const vazio = { type: "FeatureCollection", features: [] };
    for (const id of ["rota-feita", "rota", "pontos", "manobras"]) if (!m.getSource(id)) m.addSource(id, { type: "geojson", data: vazio });
    // dirigindo, predios em 3D so poluem: some com eles (ruas, nomes e pontos ficam)
    for (const l of m.getStyle().layers) if (l.type === "fill-extrusion") m.setLayoutProperty(l.id, "visibility", "none");
    if (this.tema === "escuro") this.aplicarTema();
    const cor = COR[this.tema] || COR.claro;
    // rota acima de todas as ruas e abaixo dos nomes que vem depois delas (no estilo escuro ha nomes antes das ruas)
    const camadasEstilo = m.getStyle().layers;
    const ultimaLinha = camadasEstilo.map((l) => l.type).lastIndexOf("line");
    const antes = camadasEstilo.find((l, i) => i > ultimaLinha && l.type === "symbol")?.id;
    m.addLayer({ id: "rota-feita", type: "line", source: "rota-feita", layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#9aa3ad", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 4, 16, 12], "line-opacity": 0.8 } }, antes);
    m.addLayer({ id: "rota-borda", type: "line", source: "rota", layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 7, 16, 18] } }, antes);
    m.addLayer({ id: "rota", type: "line", source: "rota", layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["match", ["get", "nivel"], 1, cor[1], 2, cor[2], 3, cor[3], cor[0]], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 5, 16, 13] } }, antes);
    m.addLayer({ id: "manobras", type: "circle", source: "manobras",
      paint: { "circle-radius": 7, "circle-color": "#ffffff", "circle-stroke-color": "#0b3d2e", "circle-stroke-width": 3 } });
    m.addLayer({ id: "pontos", type: "circle", source: "pontos",
      paint: { "circle-radius": 8, "circle-color": ["get", "cor"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
  }

  /** Dados da rota (so quando o plano muda) e camera seguindo a posicao, girada para `rumo`, com o zoom do alcance. */
  atualizar(o) {
    if (!this.usavel) { this.pendente = o; return; }
    this.pendente = null;
    const { plano, pos, p, rumo, alcance, trechos } = o;
    const m = this.map;
    const chave = `${plano.criado}|${plano.recalculado || 0}|${Math.round(p.km * 10)}`;
    if (chave !== this.chaveRota) {
      this.chaveRota = chave;
      const linha = plano.linha || [];
      const aqui = pontoNaLinha(linha, p.km);
      const feito = [...linha.filter((q) => q.km <= p.km), ...(aqui ? [aqui] : [])].map((q) => [q.lon, q.lat]);
      m.getSource("rota-feita").setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: feito.length > 1 ? feito : [] } });
      m.getSource("rota").setData({ type: "FeatureCollection", features: trechos.filter((t) => t.pontos.length > 1).map((t) => ({ type: "Feature",
        properties: { nivel: t.nivel }, geometry: { type: "LineString", coordinates: t.pontos.map((q) => [q.lon, q.lat]) } })) });
      m.getSource("pontos").setData({ type: "FeatureCollection", features: (o.pontos || plano.pontos || []).filter((q) => q.lat != null && q.km >= p.km - 0.5)
        .map((q) => ({ type: "Feature", properties: { cor: COR_PONTO[q.tipo] || "#5b6573" }, geometry: { type: "Point", coordinates: [q.lon, q.lat] } })) });
      const ponto = (km) => pontoNaLinha(linha, km);
      m.getSource("manobras").setData({ type: "FeatureCollection", features: (plano.passos || []).filter((x) => !x.leve && x.km > p.km)
        .slice(0, 6).map((x) => ponto(x.km)).filter(Boolean).map((q) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [q.lon, q.lat] } })) });
    }
    const altura = this.el.clientHeight || 600;
    this.seta.setLngLat([pos.lon, pos.lat]);
    // a pe: plano (sem inclinacao), voce perto do centro e a quadra a frente; dirigindo: inclinado, voce embaixo
    const aPe = !!o.aPe, inclinacao = aPe ? 0 : 45;
    m.easeTo({ center: [pos.lon, pos.lat], bearing: rumo, pitch: inclinacao, zoom: zoomPara(alcance, pos.lat, altura, inclinacao),
      padding: { top: Math.round(altura * (aPe ? 0.2 : 0.45)), bottom: 0, left: 0, right: 0 }, duration: aPe ? 600 : 900, easing: (t) => t });
  }
}
