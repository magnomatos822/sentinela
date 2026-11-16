// Modo Rua · mapa com ruas (MapLibre GL + OpenFreeMap) para o modo dirigindo. Carrega a biblioteca so na primeira vez
// que e usado e com internet (vendor/ fica fora do manifesto: o celular so baixa se usar). Sem WebGL, sem rede ou com
// erro, `usavel` fica falso e a tela usa o desenho vetorial (mapaEstrada). Fica num elemento fixo fora do que e
// redesenhado a cada leitura do GPS, para o mapa nao piscar nem perder o contexto WebGL.
// Privacidade: o servidor de pecas ve a area do mapa (decisao do usuario, AGENTS.md); nada mais sai do aparelho.
import { pontoNaLinha } from "./viagem.js";

const BASE = new URL("./vendor/maplibre/", import.meta.url);
const ESTILO = { claro: "https://tiles.openfreemap.org/styles/liberty", escuro: "https://tiles.openfreemap.org/styles/dark" };
const COR = { claro: { 0: "#1a56db", 1: "#d97706", 2: "#dc2626" }, escuro: { 0: "#5b9bff", 1: "#fbbf24", 2: "#f87171" } };
const COR_PONTO = { posto: "#b26a00", hospital: "#d63a3a", upa: "#d63a3a", policia: "#2559c9", farmacia: "#148a55", estacao: "#6d48c7", terminal: "#6d48c7" };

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
    if (this.falhou || !globalThis.navigator?.onLine || !temWebGL(this.doc)) return false;
    if (!this.el.isConnected) this.doc.body.appendChild(this.el);
    this.el.hidden = false;
    if (this.map) { if (tema !== this.tema) this.trocarTema(tema); return this.usavel; }
    if (this.iniciando) return false;
    this.iniciando = true;
    carregarMapLibre(this.doc).then((ml) => {
      this.ml = ml;
      this.tema = tema;
      this.map = new ml.Map({ container: this.el, style: ESTILO[tema] || ESTILO.claro, interactive: false, attributionControl: { compact: true },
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

  trocarTema(tema) {
    this.tema = tema; this.usavel = false; this.chaveRota = null;
    this.map.setStyle(ESTILO[tema] || ESTILO.claro);   // style.load recria as camadas
  }

  camadas() {
    const m = this.map;
    const vazio = { type: "FeatureCollection", features: [] };
    for (const id of ["rota-feita", "rota", "pontos", "manobras"]) if (!m.getSource(id)) m.addSource(id, { type: "geojson", data: vazio });
    // dirigindo, predios em 3D so poluem: some com eles (ruas, nomes e pontos ficam)
    for (const l of m.getStyle().layers) if (l.type === "fill-extrusion") m.setLayoutProperty(l.id, "visibility", "none");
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
      paint: { "line-color": ["match", ["get", "nivel"], 1, cor[1], 2, cor[2], cor[0]], "line-width": ["interpolate", ["linear"], ["zoom"], 8, 5, 16, 13] } }, antes);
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
    m.easeTo({ center: [pos.lon, pos.lat], bearing: rumo, pitch: 45, zoom: zoomPara(alcance, pos.lat, altura),
      padding: { top: Math.round(altura * 0.45), bottom: 0, left: 0, right: 0 }, duration: 900, easing: (t) => t });
  }
}
