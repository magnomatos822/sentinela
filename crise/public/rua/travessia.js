// Modo Rua · conferência opcional da travessia a pé. A posição de origem vai arredondada (~1 km).
import { amostrar, avisosNaRota, lerRota, rotaNoBrasil, tempoNaRota } from "./viagem.js";

async function json(url, prazo = 30000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), prazo);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

async function rota(origem, destino) {
  const q = { locations: [
    { lat: Number(origem.lat.toFixed(2)), lon: Number(origem.lon.toFixed(2)) },
    { lat: destino.lat, lon: destino.lon },
  ], costing: "pedestrian", units: "kilometers", shape_format: "polyline6" };
  return lerRota(await json(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`, 45000));
}

async function tempo(amostras) {
  const la = amostras.map((p) => p.lat.toFixed(2)).join(","), lo = amostras.map((p) => p.lon.toFixed(2)).join(",");
  return json(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}`
    + "&hourly=precipitation,wind_gusts_10m,visibility,weather_code&timeformat=unixtime&timezone=GMT&forecast_days=2", 30000);
}

export async function planejarTravessia(origem, destino, saidaMs = Date.now(), aviso = () => {}) {
  aviso("Calculando caminho a pé…");
  const r = await rota(origem, destino);
  const amostras = amostrar(r, saidaMs, Math.max(0.5, Math.ceil(r.km / 20)));
  const plano = { destino, origem: { lat: Number(origem.lat.toFixed(2)), lon: Number(origem.lon.toFixed(2)) },
    rota: { km: r.km, segundos: r.segundos, fonte: r.fonte }, amostras, criado: Date.now(), fora: [] };
  aviso("Conferindo chuva, vento e visibilidade por trecho…");
  try { plano.tempo = tempoNaRota(await tempo(amostras), amostras); } catch { plano.fora.push("tempo por trecho (Open-Meteo)"); }
  if (rotaNoBrasil(amostras)) {
    aviso("Conferindo avisos oficiais que cruzam o caminho…");
    try { plano.avisos = avisosNaRota(await json("https://apiprevmet3.inmet.gov.br/avisos/ativos"), amostras); }
    catch { plano.fora.push("avisos oficiais (INMET)"); }
  }
  return plano;
}
