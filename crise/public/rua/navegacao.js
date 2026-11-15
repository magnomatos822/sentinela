// Navegacao do Modo Rua: rota por ruas, progresso, recalculo e instrucoes.
// A geometria fica no pacote local depois de calculada; o mapa de fundo externo e opcional.
import { distanciaKm } from "./logica.js";
import { lerRota, progresso } from "./viagem.js";

async function json(url, opcoes = {}, prazo = 30000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), prazo);
  try {
    const r = await fetch(url, { ...opcoes, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

const LADO = { left: "à esquerda", right: "à direita", "slight left": "levemente à esquerda", "slight right": "levemente à direita",
  "sharp left": "acentuadamente à esquerda", "sharp right": "acentuadamente à direita", straight: "em frente", uturn: "fazendo o retorno" };
const distTexto = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1).replace(".", ",")} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);

/** Passo do OSRM (tipo + modificador em ingles) em instrucao curta em portugues, com a via quando houver. */
export function textoManobra(s) {
  const m = s.maneuver || {}, lado = LADO[m.modifier] || "";
  const via = s.name ? ` na ${s.name}${s.ref ? ` (${s.ref})` : ""}` : s.ref ? ` na ${s.ref}` : "";
  const saida = m.exit ? `${m.exit}ª saída` : "saída indicada";
  let t;
  switch (m.type) {
    case "depart": t = `Saia${lado && lado !== "em frente" ? ` ${lado}` : ""}${via}`; break;
    case "arrive": t = `Chegada ao destino${lado && lado !== "em frente" ? `, ${lado}` : ""}`; break;
    case "turn": case "end of road":
      t = m.modifier === "uturn" ? `Faça o retorno${via}` : `${m.type === "end of road" ? "No fim da via, vire" : "Vire"} ${lado || "em frente"}${via}`; break;
    case "continue": case "new name": t = m.modifier === "uturn" ? `Faça o retorno${via}` : `Siga ${lado && lado !== "em frente" ? lado : "em frente"}${via}`; break;
    case "merge": t = `Entre na via${lado ? ` ${lado}` : ""}${via}`; break;
    case "on ramp": t = `Pegue o acesso${lado ? ` ${lado}` : ""}${via}`; break;
    case "off ramp": t = `Pegue a saída${lado ? ` ${lado}` : ""}${via}`; break;
    case "fork": t = `Na bifurcação, mantenha-se ${lado || "em frente"}${via}`; break;
    case "roundabout": case "rotary": case "roundabout turn": t = `Na rotatória, pegue a ${saida}${via}`; break;
    case "exit roundabout": case "exit rotary": t = `Saia da rotatória${via}`; break;
    default: t = `Siga ${lado || "em frente"}${via}`;
  }
  return s.distance > 0 && m.type !== "arrive" ? `${t} e continue por ${distTexto(s.distance)}` : t;
}

const passosOsrm = (r) => (r.routes?.[0]?.legs || r.legs || []).flatMap((l) => l.steps || []).map((s) => ({
  texto: textoManobra(s),
  lat: s.maneuver?.location?.[1], lon: s.maneuver?.location?.[0],
}));
const passosValhalla = (r) => (r.trip?.legs || []).flatMap((l) => l.maneuvers || []).map((m) => ({
  texto: m.instruction || m.verbal_pre_transition_instruction || "Siga em frente",
  lat: m.begin_shape ? null : null, lon: null,
}));

export async function planejarNavegacao(origem, destino, modo = "pedestre") {
  const o = { lat: Number(origem.lat.toFixed(2)), lon: Number(origem.lon.toFixed(2)) };
  if (modo === "carro") {
    const par = `${o.lon},${o.lat};${destino.lon.toFixed(5)},${destino.lat.toFixed(5)}`;
    try {
      const r = await json(`https://router.project-osrm.org/route/v1/driving/${par}?overview=full&geometries=geojson&steps=true`);
      const rota = lerRota(r);
      return { ...rota, passos: passosOsrm(r), modo };
    } catch {
      const q = { locations: [o, { lat: destino.lat, lon: destino.lon }], costing: "auto", units: "kilometers", shape_format: "polyline6", directions_options: { language: "pt-BR" } };
      const r = await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`, {}, 45000);
      const rota = lerRota(r);
      return { ...rota, passos: passosValhalla(r), modo };
    }
  }
  const q = { locations: [o, { lat: destino.lat, lon: destino.lon }], costing: "pedestrian", units: "kilometers", shape_format: "polyline6", directions_options: { language: "pt-BR" } };
  const r = await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`, {}, 45000);
  const rota = lerRota(r);
  return { ...rota, passos: passosValhalla(r), modo };
}

export const pontoMaisPerto = (pos, rota) => {
  if (!pos || !rota?.coords?.length) return null;
  return progresso(pos, rota.coords.map(([lon, lat], i) => ({ lat, lon, km: i })));
};

export const foraDaRota = (pos, rota, limiteKm = 0.08) => {
  if (!pos || !rota?.coords?.length) return false;
  const linha = rota.coords.map(([lon, lat], i) => ({ lat, lon, km: i }));
  return distanciaKm(pos, linha[Math.round(pontoMaisPerto(pos, rota)?.km || 0)]) > limiteKm;
};
