// Modo Rua · Viagem de carro: contas puras sobre a rota (testadas em frontend/src/viagem.test.js). As consultas as
// fontes (OSRM/Valhalla, Open-Meteo, INMET, Overpass, Nominatim) ficam em viagem-ui.js; aqui nada usa rede.
import { distanciaKm, duracao, luz } from "./logica.js";

export const LIMIAR = { chuva_mmh: 10, rajada_kmh: 60, visibilidade_m: 1000, trovoada: [95, 96, 99] };
export const PERTO_DA_ROTA_KM = 3;
// cobertura do INMET (so Brasil): retangulo do territorio, para dizer "fonte nao cobre" em rota fora dele
const BRASIL = { latMin: -34.0, latMax: 5.5, lonMin: -74.0, lonMax: -28.5 };

/** Polyline codificada (Valhalla usa precisao 6; Google/OSRM 5) -> [[lon, lat], ...]. */
export function decodificar(txt, precisao = 6) {
  const f = 10 ** precisao, saida = [];
  let i = 0, lat = 0, lon = 0;
  while (i < txt.length) {
    for (const eixo of [0, 1]) {
      let b, shift = 0, r = 0;
      do { b = txt.charCodeAt(i++) - 63; r |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = r & 1 ? ~(r >> 1) : r >> 1;
      if (eixo === 0) lat += d; else lon += d;
    }
    saida.push([lon / f, lat / f]);
  }
  return saida;
}

/** Resposta do OSRM ou do Valhalla -> {coords [[lon,lat]], km, segundos, fonte}. */
export function lerRota(resp) {
  if (resp && resp.code === "Ok" && resp.routes && resp.routes[0]) {
    const r = resp.routes[0];
    return { coords: r.geometry.coordinates, km: r.distance / 1000, segundos: r.duration, fonte: "OSRM" };
  }
  if (resp && resp.trip && resp.trip.legs) {
    const coords = resp.trip.legs.flatMap((l) => decodificar(l.shape, 6));
    const km = resp.trip.summary.length * (resp.trip.units === "miles" ? 1.609344 : 1);
    return { coords, km, segundos: resp.trip.summary.time, fonte: "Valhalla" };
  }
  throw new Error("rota fora do formato");
}

/** Pontos a cada `passoKm` ao longo da rota, com km acumulado e a hora prevista de passagem (velocidade media). */
export function amostrar(rota, saidaMs, passoKm = 30) {
  const { coords, segundos } = rota;
  const pts = [];
  let acum = 0, proximo = 0;
  for (let i = 0; i < coords.length; i++) {
    if (i > 0) acum += distanciaKm({ lat: coords[i - 1][1], lon: coords[i - 1][0] }, { lat: coords[i][1], lon: coords[i][0] });
    if (acum >= proximo || i === coords.length - 1) {
      pts.push({ lat: coords[i][1], lon: coords[i][0], km: acum });
      proximo = acum + passoKm;
    }
  }
  const total = acum || 1;
  const escala = rota.km ? rota.km / total : 1;   // km da linha = distancia informada pela rota (geometria simplificada)
  return pts.map((p) => ({ ...p, km: Math.round(p.km * escala * 10) / 10, t: saidaMs + (segundos * 1000 * p.km) / total }));
}

/** Passo para nao passar de `max` pontos (Open-Meteo numa chamada so). */
export const passoPara = (km, max = 40, minimo = 30) => Math.max(minimo, Math.ceil(km / max));

/** Ponto dentro de anel GeoJSON ([[lon, lat], ...]), por raio. */
export function dentroAnel(lon, lat, anel) {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i], [xj, yj] = anel[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

function aneisExternos(geo) {
  if (!geo) return [];
  if (geo.type === "Polygon") return [geo.coordinates[0]];
  if (geo.type === "MultiPolygon") return geo.coordinates.map((p) => p[0]);
  if (geo.type === "Feature") return aneisExternos(geo.geometry);
  return [];
}

/** "2026-11-13 09:08" (horario de Brasilia, como o INMET publica) -> ms. */
export const horaInmet = (s) => (s ? Date.parse(`${String(s).trim().replace(" ", "T")}:00-03:00`) : NaN);

export const rotaNoBrasil = (amostras) => amostras.some((p) => p.lat >= BRASIL.latMin && p.lat <= BRASIL.latMax && p.lon >= BRASIL.lonMin && p.lon <= BRASIL.lonMax);

/** Avisos do INMET cujo poligono a rota cruza enquanto valem: [{evento, severidade, cor, kmIni, kmFim, tIni, inicio, fim}]. */
export function avisosNaRota(inmet, amostras) {
  const lista = [...((inmet && inmet.hoje) || []), ...((inmet && inmet.futuro) || [])];
  const saida = [];
  for (const a of lista) {
    let geo;
    try { geo = typeof a.poligono === "string" ? JSON.parse(a.poligono) : a.poligono; } catch { continue; }
    const aneis = aneisExternos(geo), ini = horaInmet(a.inicio), fim = horaInmet(a.fim);
    const dentro = amostras.filter((p) => (isNaN(ini) || p.t >= ini) && (isNaN(fim) || p.t <= fim)
      && aneis.some((an) => dentroAnel(p.lon, p.lat, an)));
    if (dentro.length) {
      saida.push({ evento: a.descricao || "Aviso", severidade: a.severidade || "", cor: a.aviso_cor || null,
        kmIni: dentro[0].km, kmFim: dentro[dentro.length - 1].km, tIni: dentro[0].t, inicio: ini, fim });
    }
  }
  return saida.sort((x, y) => x.kmIni - y.kmIni);
}

/** Tempo na hora em que voce passa em cada ponto (Open-Meteo multi-ponto, timeformat=unixtime) -> trechos de alerta. */
export function tempoNaRota(respostas, amostras) {
  const lista = Array.isArray(respostas) ? respostas : [respostas];
  const marcas = amostras.map((p, i) => {
    const h = lista[i] && lista[i].hourly;
    if (!h || !h.time) return null;
    const alvo = Math.floor(p.t / 1000 / 3600) * 3600;
    const k = h.time.indexOf(alvo);
    if (k < 0) return null;
    const v = (nome) => (h[nome] ? h[nome][k] : null);
    const tipos = [];
    if ((v("precipitation") ?? 0) >= LIMIAR.chuva_mmh) tipos.push(["chuva", `chuva forte (${Math.round(v("precipitation"))} mm/h)`, v("precipitation")]);
    if ((v("wind_gusts_10m") ?? 0) >= LIMIAR.rajada_kmh) tipos.push(["rajada", `rajadas de ${Math.round(v("wind_gusts_10m"))} km/h`, v("wind_gusts_10m")]);
    if (v("visibility") != null && v("visibility") < LIMIAR.visibilidade_m) tipos.push(["neblina", `neblina (visibilidade ${Math.round(v("visibility"))} m)`, -v("visibility")]);
    if (LIMIAR.trovoada.includes(v("weather_code"))) tipos.push(["trovoada", "trovoada", 1]);
    return tipos;
  });
  const trechos = [];
  for (const tipo of ["chuva", "rajada", "neblina", "trovoada"]) {
    let aberto = null;
    amostras.forEach((p, i) => {
      const m = (marcas[i] || []).find((x) => x[0] === tipo);
      if (m) {
        if (!aberto) { aberto = { tipo, texto: m[1], pior: m[2], kmIni: p.km, kmFim: p.km, tIni: p.t }; trechos.push(aberto); }
        else { aberto.kmFim = p.km; if (m[2] > aberto.pior) { aberto.pior = m[2]; aberto.texto = m[1]; } }
      } else aberto = null;
    });
  }
  const semDados = marcas.filter((m) => m === null).length;
  // valores na hora de passagem de cada amostra (perfil da viagem); null = alem do horizonte da previsao
  const serie = amostras.map((p, i) => {
    const h = lista[i]?.hourly;
    const k = h && h.time ? h.time.indexOf(Math.floor(p.t / 1000 / 3600) * 3600) : -1;
    const v = (nome) => (k >= 0 && h[nome] ? h[nome][k] : null);
    return { km: p.km, t: p.t, chuva: v("precipitation"), rajada: v("wind_gusts_10m") };
  });
  return { trechos: trechos.sort((a, b) => a.kmIni - b.kmIni).map(({ pior, ...t }) => t), semDados, serie };
}

/** Risco de cada km da rota (para pintar a linha): nivel 0-2 pelos trechos de tempo e avisos, e se ja e noite. */
export function riscoPorKm(plano) {
  const faixas = [
    ...(plano.tempo?.trechos || []).map((t) => ({ ini: t.kmIni, fim: Math.max(t.kmFim, t.kmIni + 1), nivel: t.tipo === "neblina" ? 1 : 2 })),
    ...(plano.avisos || []).map((v) => ({ ini: v.kmIni, fim: Math.max(v.kmFim, v.kmIni + 1), nivel: /grande|perigo\s*$/i.test(v.severidade || "") ? 2 : 1 })),
  ];
  // noite pela hora de passagem em cada km (linha de 1 km com t); planos sem t usam o inicio do escuro calculado
  const linha = (plano.linha || []).filter((q) => q.t != null);
  const e = plano.escuro;
  const escuroDesde = e ? (e.saidaNoEscuro ? 0 : e.km) : Infinity;
  const noite = (km) => {
    if (!linha.length) return km >= escuroDesde;
    let lo = 0, hi = linha.length - 1;                     // primeiro ponto com km >= km (busca binaria)
    while (lo < hi) { const m = (lo + hi) >> 1; if (linha[m].km < km) lo = m + 1; else hi = m; }
    const q = linha[lo];
    const l = luz(q.lat, q.lon, q.t);
    return !!l && !l.dia;
  };
  return (km) => ({
    nivel: faixas.reduce((m, f) => (km >= f.ini - 0.5 && km <= f.fim + 0.5 ? Math.max(m, f.nivel) : m), 0),
    escuro: noite(km),
  });
}

/** Onde a viagem entra no escuro (calculado no aparelho) e quanto antes sair para chegar com luz. */
export function escuroNaRota(amostras) {
  const escuro = amostras.find((p) => { const l = luz(p.lat, p.lon, p.t); return l && !l.dia; });
  if (!escuro) return null;
  const fim = amostras[amostras.length - 1], ini = amostras[0];
  const lIni = luz(ini.lat, ini.lon, ini.t);
  if (escuro === ini && lIni && !lIni.dia) return { km: 0, t: ini.t, saidaNoEscuro: true, nasceMs: lIni.nascerMs };
  // chegando no escuro: o ultimo por do sol no destino diz quanto antes sair para chegar com luz
  const lFim = luz(fim.lat, fim.lon, fim.t);
  const antecipar = lFim && !lFim.dia ? Math.ceil((fim.t - lFim.porMs) / 60000) : null;
  return { km: escuro.km, t: escuro.t, saidaNoEscuro: false, anteciparMin: antecipar > 0 ? antecipar : null };
}

/** Pontos do OSM projetados na rota: km onde ficam e distancia da estrada; so os ate PERTO_DA_ROTA_KM. */
export function projetar(pontos, linha) {
  const saida = [];
  for (const p of pontos || []) {
    let melhor = null;
    for (const q of linha) {
      const d = distanciaKm(p, q);
      if (!melhor || d < melhor.d) melhor = { d, km: q.km };
    }
    if (melhor && melhor.d <= PERTO_DA_ROTA_KM) saida.push({ ...p, km: Math.round(melhor.km), desvioKm: Math.round(melhor.d * 10) / 10 });
  }
  // o mesmo posto como ponto e como area, ou duas bombas do mesmo posto: um por nome a cada 1 km
  const unicos = [];
  for (const p of saida.sort((a, b) => a.km - b.km)) {
    if (!unicos.some((u) => u.tipo === p.tipo && u.nome && u.nome === p.nome && Math.abs(u.km - p.km) <= 1)) unicos.push(p);
  }
  return unicos;
}

/** Maior trecho da rota sem um tipo de ponto (posto, hospital): {kmIni, kmFim, km}. Trecho que encosta numa parte
 * nao conferida (consulta que falhou) nao conta: "sem posto" so e dito onde se olhou. null se nada foi conferido. */
export function maiorTrechoSem(projetados, tipo, totalKm, falhas = []) {
  const kms = [0, ...projetados.filter((p) => p.tipo === tipo).map((p) => p.km), Math.round(totalKm)].sort((a, b) => a - b);
  let maior = null;
  for (let i = 1; i < kms.length; i++) {
    const ini = kms[i - 1], fim = kms[i];
    if (falhas.some((f) => f.kmIni < fim && f.kmFim > ini)) continue;
    if (!maior || fim - ini > maior.km) maior = { kmIni: ini, kmFim: fim, km: fim - ini };
  }
  return maior && { ...maior, km: Math.round(maior.km) };
}

/** Partes da rota em que a consulta de postos falhou. */
export const naoConferido = (falhas, km) => (falhas || []).find((f) => km >= f.kmIni && km <= f.kmFim) || null;

/** Onde voce esta na rota (ponto mais perto da linha fina): {km, desvioKm, fora}. */
export function progresso(pos, linha) {
  let melhor = null;
  for (const q of linha) {
    const d = distanciaKm(pos, q);
    if (!melhor || d < melhor.d) melhor = { d, km: q.km };
  }
  return melhor ? { km: melhor.km, desvioKm: Math.round(melhor.d * 10) / 10, fora: melhor.d > 2 } : null;
}

/** Proximo ponto de um tipo a frente do km atual. */
export const proximoAFrente = (projetados, tipo, km) => projetados.find((p) => p.tipo === tipo && p.km >= km - 0.5) || null;

const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Alertas da viagem em ordem de km, cada um com texto pronto. */
export function alertas(plano) {
  const a = [];
  for (const t of plano.tempo?.trechos || []) {
    a.push({ km: t.kmIni, nivel: t.tipo === "neblina" ? 1 : 2, texto: `km ${Math.round(t.kmIni)}${t.kmFim > t.kmIni ? `–${Math.round(t.kmFim)}` : ""}: ${t.texto} por volta das ${hora(t.tIni)}`, fonte: "Open-Meteo" });
  }
  for (const v of plano.avisos || []) {
    a.push({ km: v.kmIni, nivel: /grande/i.test(v.severidade) ? 2 : /perigo$/i.test(v.severidade.trim()) ? 2 : 1,
      texto: `km ${Math.round(v.kmIni)}${v.kmFim > v.kmIni ? `–${Math.round(v.kmFim)}` : ""}: aviso de ${v.evento.toLowerCase()} (${v.severidade}) até ${hora(v.fim)}`, fonte: "INMET" });
  }
  const e = plano.escuro;
  if (e) {
    a.push({ km: e.km, nivel: 1, fonte: "cálculo no aparelho", texto: e.saidaNoEscuro ? `Saída no escuro: o sol nasce às ${hora(e.nasceMs)}`
      : `A partir do km ${Math.round(e.km)} (${hora(e.t)}) você dirige no escuro${e.anteciparMin ? `; saindo ${duracao(e.anteciparMin)} antes, chega com luz` : ""}` });
  }
  for (const f of plano.falhasPontos || []) {
    a.push({ km: f.kmIni, nivel: 1, fonte: "OpenStreetMap", texto: `km ${Math.round(f.kmIni)}–${Math.round(f.kmFim)}: postos e hospitais não conferidos (serviço fora); abasteça antes por precaução` });
  }
  const g = plano.semPosto;
  if (g && g.km >= 80) a.push({ km: g.kmIni, nivel: g.km >= 150 ? 2 : 1, fonte: "OpenStreetMap", texto: `${g.km} km sem posto entre o km ${g.kmIni} e o ${g.kmFim}: abasteça antes` });
  return a.sort((x, y) => x.km - y.km);
}

/** SMS de saida para a familia. */
export function textoSmsViagem(plano, agora = Date.now()) {
  const chegada = agora + plano.rota.segundos * 1000;
  return `Saí às ${hora(agora)} para ${plano.destino.nome}: ${Math.round(plano.rota.km)} km, chegada prevista ${hora(chegada)}. `
    + `Destino: https://maps.google.com/?q=${plano.destino.lat.toFixed(4)},${plano.destino.lon.toFixed(4)}`;
}
