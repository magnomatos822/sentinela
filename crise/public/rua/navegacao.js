// Navegacao do Modo Rua: rota por ruas, progresso, recalculo e instrucoes.
// A geometria fica no pacote local depois de calculada; o mapa de fundo externo e opcional.
import { distanciaKm } from "./logica.js";
import { lerRota, progresso, textoManobra } from "./viagem.js";

async function json(url, opcoes = {}, prazo = 30000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), prazo);
  try {
    const r = await fetch(url, { ...opcoes, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

export { textoManobra };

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
