// Modo Rua · Viagem de carro: contas puras sobre a rota (testadas em frontend/src/viagem.test.js). As consultas as
// fontes (OSRM/Valhalla, Open-Meteo, INMET, Overpass, Nominatim) ficam em viagem-ui.js; aqui nada usa rede.
import { distanciaKm, duracao, luz, tempestadeDoPacote } from "./logica.js";

// sensacao_c: os mesmos limites do card Tempo (backend config.LIMIAR); conforto_c so aconselha (agua, sombra) a pe.
// Os que vem do config.py sao conferidos em frontend/src/limiaresParidade.test.js.
export const LIMIAR = { chuva_mmh: 10, rajada_kmh: 60, visibilidade_m: 1000, trovoada: [95, 96, 99], sensacao_c: [41, 46], conforto_c: 32, uv_alto: 8 };
export const PERTO_DA_ROTA_KM = 3;
export const PERTO_A_PE_KM = 0.3;      // apoio de pedestre: no maximo uns 4 min de desvio
export const FORA_A_PE_KM = 0.15;      // a pe, mais de 150 m da linha ja e outro caminho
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
    const rota = { coords: r.geometry.coordinates, km: r.distance / 1000, segundos: r.duration, fonte: "OSRM" };
    const passos = passosDoOsrm(r);
    if (passos.length) rota.passos = passos;
    return rota;
  }
  if (resp && resp.trip && resp.trip.legs) {
    const formas = resp.trip.legs.map((l) => decodificar(l.shape, 6));
    const coords = formas.flat();
    const km = resp.trip.summary.length * (resp.trip.units === "miles" ? 1.609344 : 1);
    const rota = { coords, km, segundos: resp.trip.summary.time, fonte: "Valhalla" };
    // manobras (instrucao ja no idioma pedido) com o km onde acontecem, pelo indice no desenho da rota
    const acum = kmAcumulado(coords, km);
    let base = 0;
    const passos = [];
    resp.trip.legs.forEach((l, i) => {
      for (const m of l.maneuvers || []) {
        passos.push({ texto: m.instruction || "Siga em frente", tipo: m.type ?? null, rua: (m.street_names || [])[0] || null,
          via: (m.street_names || [])[0] || null, graus: grausManobra(m.type), leve: [7, 8, 22].includes(m.type),
          km: Math.round((acum[Math.min(acum.length - 1, base + (m.begin_shape_index || 0))] || 0) * 1000) / 1000 });
      }
      base += formas[i].length;
    });
    if (passos.length) rota.passos = passos;
    return rota;
  }
  throw new Error("rota fora do formato");
}

const LADO = { left: "à esquerda", right: "à direita", "slight left": "levemente à esquerda", "slight right": "levemente à direita",
  "sharp left": "acentuadamente à esquerda", "sharp right": "acentuadamente à direita", straight: "em frente", uturn: "fazendo o retorno" };
const distTexto = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1).replace(".", ",")} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);

/** Passo do OSRM (tipo + modificador em ingles) em instrucao curta em portugues, com a via quando houver. */
export function textoManobra(s, curto = false) {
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
  return !curto && s.distance > 0 && m.type !== "arrive" ? `${t} e continue por ${distTexto(s.distance)}` : t;
}

const GRAUS_OSRM = { left: -90, right: 90, "slight left": -45, "slight right": 45, "sharp left": -135, "sharp right": 135, uturn: 180, straight: 0 };

/** Etapas do OSRM (pedidas com steps=true) -> passos do plano: km onde comecam (soma das distancias, normalizada pela
 * distancia da rota), texto curto em portugues, via em formato de placa e direcao da seta. `leve`: so troca de nome
 * da via ou "siga em frente" — informa, mas nao e a proxima manobra do cartao. */
export function passosDoOsrm(r) {
  const steps = (r.legs || []).flatMap((l) => l.steps || []);
  const soma = steps.reduce((t, s) => t + (s.distance || 0), 0) || 1;
  const escala = (r.distance || soma) / soma;
  let acum = 0;
  return steps.map((s) => {
    const m = s.maneuver || {};
    const passo = { km: Math.round((acum * escala) / 1000 * 1000) / 1000, texto: textoManobra(s, true), via: s.ref || s.name || null,
      graus: ["arrive", "depart", "roundabout", "rotary", "exit roundabout", "exit rotary"].includes(m.type) ? 0 : GRAUS_OSRM[m.modifier] ?? 0, tipo: m.type || null,
      leve: ["new name", "continue", "notification"].includes(m.type) && (!m.modifier || m.modifier === "straight") };
    acum += s.distance || 0;
    return passo;
  });
}

/** km acumulado em cada vertice da rota, normalizado para a distancia informada pelo servico. */
export function kmAcumulado(coords, kmTotal) {
  const acum = [0];
  for (let i = 1; i < coords.length; i++) {
    acum.push(acum[i - 1] + distanciaKm({ lat: coords[i - 1][1], lon: coords[i - 1][0] }, { lat: coords[i][1], lon: coords[i][0] }));
  }
  const fim = acum[acum.length - 1] || 1, escala = kmTotal ? kmTotal / fim : 1;
  return acum.map((k) => k * escala);
}

/** Direcao da manobra do Valhalla (tipo numerico) em graus para a seta: 0 em frente, 90 direita, -90 esquerda. */
export function grausManobra(tipo) {
  // tipos do Valhalla: 2/3 inicio a dir./esq., 5/6 destino a dir./esq., 9-11 direita (leve, normal, fechada), 12/13 retorno,
  // 14-16 esquerda (fechada, normal, leve), 18-21 acessos e saidas, 23/24 mantenha-se a dir./esq.
  return ({ 2: 90, 3: -90, 5: 90, 6: -90, 9: 45, 10: 90, 11: 135, 12: 180, 13: 180, 14: -135, 15: -90, 16: -45,
    18: 30, 19: -30, 20: 30, 21: -30, 23: 20, 24: -20 })[tipo] ?? 0;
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
    if ((v("apparent_temperature") ?? -99) >= LIMIAR.sensacao_c[0]) tipos.push(["calor", `calor extremo (sensação de ${Math.round(v("apparent_temperature"))} °C)`, v("apparent_temperature")]);
    return tipos;
  });
  const trechos = [];
  for (const tipo of ["chuva", "rajada", "neblina", "trovoada", "calor"]) {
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
    return { km: p.km, t: p.t, chuva: v("precipitation"), rajada: v("wind_gusts_10m"), sensacao: v("apparent_temperature"), uv: v("uv_index") };
  });
  const nivelDe = (t) => (t.tipo === "neblina" ? 1 : t.tipo === "calor" ? (t.pior >= LIMIAR.sensacao_c[1] ? 2 : 1) : 2);
  return { trechos: trechos.sort((a, b) => a.kmIni - b.kmIni).map(({ pior, ...t }) => ({ ...t, nivel: nivelDe({ ...t, pior }) })), semDados, serie };
}

/** Risco de cada km da rota (para pintar a linha): nivel 0-2 pelos trechos de tempo e avisos, e se ja e noite. */
export function riscoPorKm(plano) {
  // folga em volta de cada trecho: 1 km na estrada; a pe (rotas curtas, amostras proximas) proporcional a rota
  const folga = Math.min(1, (plano.rota?.km || 10) / 10);
  const faixas = [
    ...(plano.tempo?.trechos || []).map((t) => ({ ini: t.kmIni, fim: Math.max(t.kmFim, t.kmIni + folga), nivel: nivelTrecho(t) })),
    ...(plano.avisos || []).map((v) => ({ ini: v.kmIni, fim: Math.max(v.kmFim, v.kmIni + folga), nivel: nivelAvisoRota(v.severidade) })),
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
    nivel: faixas.reduce((m, f) => (km >= f.ini - folga / 2 && km <= f.fim + folga / 2 ? Math.max(m, f.nivel) : m), 0),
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

/** Nivel de um trecho de tempo (planos antigos nao gravavam o nivel: neblina amarela, o resto vermelho). */
/** Aviso oficial na rota pela severidade do INMET: Grande Perigo -> Perigo (3), Perigo -> Alerta (2), resto -> Atencao. */
export const nivelAvisoRota = (sev) => (/grande\s+perigo/i.test(sev || "") ? 3 : /perigo\s*$/i.test(sev || "") && !/potencial/i.test(sev || "") ? 2 : 1);
export const nivelTrecho = (t) => t.nivel ?? (t.tipo === "neblina" ? 1 : 2);

/** Pontos do OSM projetados na rota: km onde ficam e distancia da estrada; so os ate `limiteKm`. A pe (limite curto)
 * o km guarda metros; na estrada, km inteiro. */
export function projetar(pontos, linha, limiteKm = PERTO_DA_ROTA_KM) {
  const saida = [];
  const fino = limiteKm < 1;
  for (const p of pontos || []) {
    let melhor = null;
    for (const q of linha) {
      const d = distanciaKm(p, q);
      if (!melhor || d < melhor.d) melhor = { d, km: q.km };
    }
    if (melhor && melhor.d <= limiteKm) {
      saida.push({ ...p, km: fino ? Math.round(melhor.km * 1000) / 1000 : Math.round(melhor.km),
        desvioKm: fino ? Math.round(melhor.d * 1000) / 1000 : Math.round(melhor.d * 10) / 10 });
    }
  }
  // o mesmo posto como ponto e como area, ou duas bombas do mesmo posto: um por nome a cada 1 km
  const unicos = [];
  for (const p of saida.sort((a, b) => a.km - b.km)) {
    if (!unicos.some((u) => u.tipo === p.tipo && u.nome && u.nome === p.nome && Math.abs(u.km - p.km) <= (fino ? 0.1 : 1))) unicos.push(p);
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

/** Onde voce esta na rota (ponto mais perto da linha fina): {km, desvioKm, fora}. `foraKm`: 2 km na estrada; a pe,
 * FORA_A_PE_KM. O desvio a pe vem em metros (3 casas). */
export function progresso(pos, linha, foraKm = 2) {
  if (!linha || !linha.length) return null;
  // projecao sobre cada segmento (plano local em km): o km anda continuo entre os pontos da linha, sem saltos
  const kx = 111.32 * Math.cos(pos.lat * Math.PI / 180), ky = 110.57;
  let melhor = { d: distanciaKm(pos, linha[0]), km: linha[0].km };
  for (let i = 1; i < linha.length; i++) {
    const a = linha[i - 1], b = linha[i];
    const ax = (a.lon - pos.lon) * kx, ay = (a.lat - pos.lat) * ky, bx = (b.lon - pos.lon) * kx, by = (b.lat - pos.lat) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px, py);
    if (d < melhor.d) melhor = { d, km: a.km + t * (b.km - a.km) };
  }
  const km = Math.round(melhor.km * 1000) / 1000;
  return { km, desvioKm: foraKm < 1 ? Math.round(melhor.d * 1000) / 1000 : Math.round(melhor.d * 10) / 10, fora: melhor.d > foraKm };
}

/** "Fora da rota" de carro: 300 m (rua paralela ja e outro caminho; o GPS do celular erra ~10-30 m). */
export const FORA_CARRO_KM = 0.3;

/** Proximo ponto de um tipo (ou de uma lista de tipos) a frente do km atual. */
export const proximoAFrente = (projetados, tipo, km, folga = 0.5) => {
  const tipos = Array.isArray(tipo) ? tipo : [tipo];
  return projetados.find((p) => tipos.includes(p.tipo) && p.km >= km - folga) || null;
};

const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const metros = (km) => (km < 1 ? `${Math.round(km * 1000 / 50) * 50} m` : `${km.toFixed(1).replace(".", ",")} km`);

/** Onde na rota: "km 12–20" na estrada; a pe, "no início" ou "a 800 m do início". */
function onde(plano, ini, fim) {
  if (plano.modo !== "a_pe") return `km ${Math.round(ini)}${fim > ini ? `–${Math.round(fim)}` : ""}`;
  return ini < 0.05 ? "no início" : `a ${metros(ini)} do início`;
}

/** Alertas da viagem em ordem de km, cada um com texto pronto (`desc` = sem o lugar, para "Em 300 m: ..."). */
export function alertas(plano) {
  const a = [];
  const aPe = plano.modo === "a_pe";
  const com = (km, nivel, fonte, local, desc) => a.push({ km, nivel, fonte, desc, texto: `${local}: ${desc}` });
  for (const t of plano.tempo?.trechos || []) {
    com(t.kmIni, nivelTrecho(t), "Open-Meteo", onde(plano, t.kmIni, t.kmFim), `${t.texto} por volta das ${hora(t.tIni)}`);
  }
  for (const v of plano.avisos || []) {
    com(v.kmIni, nivelAvisoRota(v.severidade), "INMET", onde(plano, v.kmIni, v.kmFim),
      `aviso de ${v.evento.toLowerCase()} (${v.severidade}) até ${hora(v.fim)}`);
  }
  const e = plano.escuro;
  if (e) {
    const desc = e.saidaNoEscuro ? `o sol nasce às ${hora(e.nasceMs)}`
      : `escurece às ${hora(e.t)}${e.anteciparMin ? `; saindo ${duracao(e.anteciparMin)} antes, chega com luz` : ""}`;
    a.push({ km: e.km, nivel: 1, fonte: "cálculo no aparelho", desc, texto: e.saidaNoEscuro ? `Saída no escuro: o sol nasce às ${hora(e.nasceMs)}`
      : aPe ? `Escurece quando você estiver a ${metros(e.km)} do início (${hora(e.t)})${e.anteciparMin ? `; saindo ${duracao(e.anteciparMin)} antes, chega com luz` : ""}`
        : `A partir do km ${Math.round(e.km)} (${hora(e.t)}) você dirige no escuro${e.anteciparMin ? `; saindo ${duracao(e.anteciparMin)} antes, chega com luz` : ""}` });
  }
  for (const f of plano.falhasPontos || []) {
    const desc = aPe ? "hospitais e polícia não conferidos (serviço fora)" : "postos e hospitais não conferidos (serviço fora); abasteça antes por precaução";
    a.push({ km: f.kmIni, nivel: 1, fonte: "OpenStreetMap", desc, texto: aPe ? `${desc[0].toUpperCase()}${desc.slice(1)}` : `km ${Math.round(f.kmIni)}–${Math.round(f.kmFim)}: ${desc}` });
  }
  for (const p of plano.alagou || []) {
    const vezes = p.vezes ? `, alagou em ${p.vezes} dia${p.vezes === 1 ? "" : "s"}` : p.oficial ? ", levantamento oficial" : "";
    com(p.km, plano.chuva ? 2 : 1, "histórico de alagamentos", onde(plano, p.km, p.km), `trecho que já alagou (${p.rua || "sem nome"}${vezes})`);
  }
  const g = plano.semPosto;
  if (!aPe && g && g.km >= 80) {
    const desc = `${g.km} km sem posto entre o km ${g.kmIni} e o ${g.kmFim}: abasteça antes`;
    a.push({ km: g.kmIni, nivel: g.km >= 150 ? 2 : 1, fonte: "OpenStreetMap", desc, texto: desc });
  }
  return a.sort((x, y) => x.km - y.km);
}

// --- chuva forte e pontos que ja alagaram (historico do servidor, rua.pontos.alagou no pontos.bin) ---------------
export const ALAGOU = { ladoM: 60, max: 40, corredorKm: 2, corredorFrac: 0.15, naRotaKm: 0.05, chuvaMmH: 10, horasPrevisao: 3 };

/** Chuva forte agora ou nas proximas 3 h pelo pacote: diagnostico de chuva/tempestade, celula com raios, ou previsao
 * de >= 10 mm/h. E quando vale desviar dos pontos que ja alagaram. */
export function chuvaForte(r, agora = Date.now()) {
  const rua = (r && r.rua) || {};
  const d = rua.diagnostico || {};
  if (d.situacao === "chuva" || (d.condicoes || []).some((c) => (c.tipo === "chuva" || c.tipo === "tempestade") && (c.nivel ?? 1) >= 1)) return true;
  if (tempestadeDoPacote(r)) return true;
  const ate = agora + ALAGOU.horasPrevisao * 3600_000;
  return (rua.previsao || []).some((h) => { const t = Date.parse(h.t); return t >= agora - 3600_000 && t <= ate && (h.chuva || 0) >= ALAGOU.chuvaMmH; });
}

export const alagouDoPacote = (r) => (r && r.rua && r.rua.pontos && r.rua.pontos.alagou && r.rua.pontos.alagou.pontos) || [];

/** Distancia (km) do ponto ao segmento o-d (plano local, bom para alguns km). */
function aoSegmento(p, o, d) {
  const kx = 111.32 * Math.cos((o.lat * Math.PI) / 180), ky = 110.57;
  const ax = (d.lon - o.lon) * kx, ay = (d.lat - o.lat) * ky, px = (p.lon - o.lon) * kx, py = (p.lat - o.lat) * ky;
  const t = ax || ay ? Math.max(0, Math.min(1, (px * ax + py * ay) / (ax * ax + ay * ay))) : 0;
  return Math.hypot(px - t * ax, py - t * ay);
}

/** Quadrados de ~60 m em volta dos pontos que ja alagaram no corredor entre origem e destino (os mais frequentes
 * primeiro), no formato do Valhalla (exclude_polygons: aneis de [lon, lat]). */
export function areasEvitar(alagou, o, d, opt = ALAGOU) {
  const corredor = Math.max(opt.corredorKm, distanciaKm(o, d) * opt.corredorFrac);
  const meio = opt.ladoM / 2 / 1000;
  const longe = (p) => distanciaKm(p, o) > 0.15 && distanciaKm(p, d) > 0.15;   // nao bloqueia a saida nem a chegada
  return (alagou || []).filter((p) => longe(p) && aoSegmento(p, o, d) <= corredor)
    .sort((a, b) => (b.vezes || 1) - (a.vezes || 1))
    .slice(0, opt.max)
    .map((p) => {
      const dy = meio / 110.57, dx = meio / (111.32 * Math.cos((p.lat * Math.PI) / 180));
      const r5 = (v) => Math.round(v * 1e5) / 1e5;
      return [[r5(p.lon - dx), r5(p.lat - dy)], [r5(p.lon + dx), r5(p.lat - dy)], [r5(p.lon + dx), r5(p.lat + dy)],
        [r5(p.lon - dx), r5(p.lat + dy)], [r5(p.lon - dx), r5(p.lat - dy)]];
    });
}

/** Pontos que ja alagaram a ate 50 m da rota, com o km onde ficam. */
export function alagouNaRota(alagou, linha, limiteKm = ALAGOU.naRotaKm) {
  return projetar((alagou || []).map((p) => ({ ...p, tipo: "alagou", nome: p.rua || null })), linha, limiteKm);
}

/** Check-in com a familia: chegou (a ate 50 m do destino), atrasado (passou da chegada prevista + 10 min ou 30 % do
 *  tempo do trajeto, o que for maior) ou a caminho. A pagina so oferece o SMS: web nao envia sozinha. */
// A conta parte de quando a pessoa SAIU (`partiu`: andou 100 m na rota), nao da saida planejada: plano feito as 14 h
// com saida as 15 h, ou o de ontem guardado no aparelho, perguntavam "Esta tudo bem?" sem motivo. Recalculo poe `saida`
// na hora da rota nova (duracao = o que falta), por isso vale a mais nova das duas. Plano esquecido (12 h depois da
// chegada prevista) nao pergunta nada.
export const CHECKIN = { chegou_km: 0.05, margem_min: 10, margem_frac: 0.3, partiu_km: 0.1, esquecido_h: 12 };
export function checkin(plano, pos, agora = Date.now()) {
  if (!plano || !plano.destino || !plano.rota) return null;
  const duracaoMs = plano.rota.segundos * 1000;
  const prevista = Math.max(plano.saida, plano.partiu ?? 0) + duracaoMs;
  if (pos && distanciaKm(pos, plano.destino) <= CHECKIN.chegou_km) return { estado: "chegou", prevista };
  if (plano.partiu == null) return { estado: "a_caminho", prevista };   // ainda nao saiu: "Avisar que saí", nunca atrasado
  if (agora - prevista > CHECKIN.esquecido_h * 3_600_000) return null;
  const margem = Math.max(CHECKIN.margem_min * 60000, duracaoMs * CHECKIN.margem_frac);
  return { estado: agora > prevista + margem ? "atrasado" : "a_caminho", prevista };
}

// --- privacidade da casa (AGENTS.md, regra 7) -------------------------------------------------------------------------
// A excecao aprovada cobre so a ORIGEM com 3 casas. Rota da posicao ate a casa exata entrega o endereco ao servico de
// rotas: destino que e a casa (tipo "casa" ou a ate 200 m dela) vai com 3 casas (~100 m); a ultima quadra a pessoa
// conhece. A chegada (check-in, painel) continua contra o destino exato, que fica so no aparelho.
export const CASA_PRIVADA_KM = 0.2;
export function marcarPrivado(destino, casa = null) {
  if (!destino || destino.privado) return destino;
  const eCasa = destino.tipo === "casa" || (casa && distanciaKm(destino, casa) <= CASA_PRIVADA_KM);
  return eCasa ? { ...destino, privado: true } : destino;
}
export const destinoParaServico = (d) => (d && d.privado ? { ...d, lat: Number(d.lat.toFixed(3)), lon: Number(d.lon.toFixed(3)) } : d);

/** Marca a partida na primeira leitura a >= 100 m do inicio, sobre a rota (devolve o mesmo plano se nada muda). */
export function marcarPartida(plano, pos, agora = Date.now()) {
  if (!plano || plano.partiu != null || !pos || !plano.linha || !plano.linha.length) return plano;
  const p = progresso(pos, plano.linha, plano.modo === "a_pe" ? FORA_A_PE_KM : FORA_CARRO_KM);
  return p && !p.fora && p.km >= CHECKIN.partiu_km ? { ...plano, partiu: agora } : plano;
}

/** SMS de chegada para a familia. */
export const textoSmsChegada = (plano, agora = Date.now()) => `Cheguei bem em ${plano.destino.nome.split(",")[0]} às ${hora(agora)}.`;

/** SMS de saida para a familia. */
export function textoSmsViagem(plano, agora = Date.now()) {
  const chegada = agora + plano.rota.segundos * 1000;
  return `Saí às ${hora(agora)} para ${plano.destino.nome}: ${Math.round(plano.rota.km)} km, chegada prevista ${hora(chegada)}. `
    + `Destino: https://maps.google.com/?q=${plano.destino.lat.toFixed(4)},${plano.destino.lon.toFixed(4)}`;
}

// --- modo dirigindo -------------------------------------------------------------------------------------------------
// Entra acima de 15 km/h; sai so depois de 20 s abaixo de 5 km/h (semaforo e transito lento nao fazem a tela piscar).
export const DIRIGINDO = { entra_kmh: 15, sai_kmh: 5, parado_s: 20 };

/** Proximo estado do modo dirigindo a partir da velocidade (km/h; null = sem leitura, mantem). */
export function modoDirigindo(ant, velKmh, agora) {
  const a = ant || { ativo: false, paradoDesde: null };
  if (velKmh == null) return a;
  if (velKmh >= DIRIGINDO.entra_kmh) return { ativo: true, paradoDesde: null };
  if (!a.ativo) return a;
  if (velKmh < DIRIGINDO.sai_kmh) {
    const desde = a.paradoDesde ?? agora;
    return agora - desde >= DIRIGINDO.parado_s * 1000 ? { ativo: false, paradoDesde: null } : { ativo: true, paradoDesde: desde };
  }
  return { ativo: true, paradoDesde: null };
}

/** km visiveis a frente no mapa: pela velocidade (30 km/h ~1,5 km; 100 km/h ~5 km) e mais perto da manobra. */
export function alcanceDirigindo(velKmh, ateManobraKm, restaKm) {
  let a = velKmh == null ? 4 : Math.min(8, Math.max(0.8, velKmh / 20));
  if (ateManobraKm != null && ateManobraKm < a / 1.5) a = Math.max(0.4, ateManobraKm * 1.8);
  return Math.min(a, Math.max(0.4, restaKm + 0.2));
}

/** Manobra a frente (ignora as "leves": troca de nome, siga em frente), a seguinte se vier logo depois, e a via atual. */
export function manobraAFrente(passos, km) {
  const reais = (passos || []).filter((m) => !m.leve);
  const i = reais.findIndex((m) => m.km > km + 0.02);
  const atual = [...(passos || [])].reverse().find((m) => m.km <= km + 0.02);
  if (i < 0) return { proxima: null, depois: null, via: atual?.via || null };
  const proxima = reais[i], seguinte = reais[i + 1];
  return { proxima, depois: seguinte && seguinte.km - proxima.km <= 1 ? seguinte : null, via: atual?.via || null };
}

/** Instrucao sem o nome da via (a via vai na placa; falada, so alonga a frase). */
export const semVia = (t) => String(t || "").replace(/ (na|no) [^,]+$/, "");

// --- voz no modo dirigindo (etapa 3) -------------------------------------------------------------------------------
// Cada manobra e anunciada duas vezes: ~25 s antes (distancia pela velocidade, 150-500 m) e ~6 s antes (40-100 m).
// Passos "leves" (troca de nome, siga em frente) e a saida nao sao falados; a chegada, sim. Ouvir nao deve exigir
// olhar a tela (diretriz NHTSA): a frase e a do cartao, com um numero so (a distancia).
export const VOZ = { antes_s: 25, repete_s: 6, longe_m: [150, 500], perto_m: [40, 100] };

/** Proxima fala do modo dirigindo: {fala, estado}. `estado` ({alvo, etapa}) fica com quem chama, entre leituras do
 * GPS; se o km da manobra muda mais de 50 m (recalculo), o anuncio recomeca para a manobra nova. */
export function anuncioVoz(passos, km, velKmh, ant) {
  const reais = (passos || []).filter((m) => !m.leve && m.tipo !== "depart");
  const prox = reais.find((m) => m.km > km + 0.02);
  if (!prox) return { fala: null, estado: { alvo: null, etapa: 0 } };
  const estado = ant && ant.alvo != null && Math.abs(ant.alvo - prox.km) <= 0.05
    ? { alvo: ant.alvo, etapa: ant.etapa } : { alvo: prox.km, etapa: 0 };
  const d = (prox.km - km) * 1000;
  const v = velKmh == null ? 50 : Math.min(120, Math.max(20, velKmh));
  const longe = Math.min(VOZ.longe_m[1], Math.max(VOZ.longe_m[0], (v / 3.6) * VOZ.antes_s));
  const perto = Math.min(VOZ.perto_m[1], Math.max(VOZ.perto_m[0], (v / 3.6) * VOZ.repete_s));
  const curta = semVia(prox.texto);
  let fala = null;
  if (estado.etapa === 0 && d <= perto) { fala = curta; estado.etapa = 2; }
  else if (estado.etapa === 0 && d <= longe) {
    fala = `Em ${distTexto(d)}, ${prox.texto.charAt(0).toLowerCase()}${prox.texto.slice(1)}`;
    estado.etapa = 1;
  } else if (estado.etapa === 1 && d <= perto) { fala = curta; estado.etapa = 2; }
  return { fala, estado };
}

// --- pedágios na rota (ANTT via ONTL/INFRASA) -----------------------------------------------------------------------
// Dataset embutido (dados/pedagios.json, gerado da API publica do ONTL): pracas ativas de rodovias concedidas.
// Sem tarifa na base: a referencia e a posicao (km da rota, rodovia, sentido).
/** Praças a ate `raioKm` da linha amostrada (1 km), em ordem de km: {km, nome, rodovia, uf, sentido, concessionaria}. */
export function pedagiosNaRota(grossa, pedagios, raioKm = 2) {
  if (!grossa || !grossa.length || !pedagios || !pedagios.length) return [];
  let laMin = 90, laMax = -90, loMin = 180, loMax = -180;
  for (const v of grossa) {
    if (v.lat < laMin) laMin = v.lat;
    if (v.lat > laMax) laMax = v.lat;
    if (v.lon < loMin) loMin = v.lon;
    if (v.lon > loMax) loMax = v.lon;
  }
  const folga = raioKm / 111 + 0.01;
  const candidatos = pedagios.filter((p) => p.la >= laMin - folga && p.la <= laMax + folga && p.lo >= loMin - folga * 2 && p.lo <= loMax + folga * 2);
  const saida = [];
  for (const p of candidatos) {
    let melhor = null;
    for (const v of grossa) {
      const d = distanciaKm({ lat: p.la, lon: p.lo }, v);
      if (d <= raioKm && (!melhor || d < melhor.d)) melhor = { d, km: v.km };
    }
    if (melhor) saida.push({ km: Math.round(melhor.km * 10) / 10, nome: p.n, rodovia: p.r, uf: p.uf, sentido: p.s, concessionaria: p.c });
  }
  return saida.sort((a, b) => a.km - b.km);
}

// --- recalculo (saiu da rota) ----------------------------------------------------------------------------------------
/** Ponto da linha no km (busca binaria; linha ordenada por km). */
function pontoNoKm(linha, km) {
  let lo = 0, hi = linha.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (linha[m].km < km) lo = m + 1; else hi = m; }
  return linha[lo];
}

/** Plano com outra rota a partir de onde a pessoa esta (`novo` = {rota, linha, grossa}, saida agora). O que o plano ja
 * sabia (tempo, avisos, escuro, pontos) vai para o km da rota nova pelo lugar onde ficava na antiga; o que ficou longe
 * da rota nova (> `longeKm`) sai. Funciona sem rede: so a rota nova precisou dela. */
export function reancorar(plano, novo, agoraMs, longeKm = 5) {
  const velha = plano.linha || [];
  const aPe = plano.modo === "a_pe";
  const mapa = (km) => {
    if (!velha.length) return null;
    const p = progresso(pontoNoKm(velha, km), novo.grossa || novo.linha);
    return p && p.desvioKm <= longeKm ? Math.round(p.km * 1000) / 1000 : null;
  };
  const faixa = (x) => {
    const ini = mapa(x.kmIni), fim = mapa(x.kmFim);
    return ini == null && fim == null ? null : { ...x, kmIni: ini ?? fim, kmFim: Math.max(ini ?? fim, fim ?? ini) };
  };
  const tempo = plano.tempo && {
    ...plano.tempo,
    trechos: (plano.tempo.trechos || []).map(faixa).filter(Boolean),
    serie: plano.tempo.serie && plano.tempo.serie.map((s) => ({ ...s, km: mapa(s.km) })).filter((s) => s.km != null).sort((a, b) => a.km - b.km),
  };
  const kmTotal = novo.rota.km;
  const pontos = projetar(plano.pontos || [], novo.grossa || novo.linha, aPe ? 1 : PERTO_DA_ROTA_KM);
  const falhas = (plano.falhasPontos || []).map(faixa).filter(Boolean);
  const escuroKm = plano.escuro ? mapa(plano.escuro.km) : null;
  return {
    ...plano,
    rota: { km: kmTotal, segundos: novo.rota.segundos, fonte: novo.rota.fonte },
    linha: novo.linha, passos: novo.rota.passos || null, saida: agoraMs, recalculado: agoraMs,
    tempo, avisos: (plano.avisos || []).map(faixa).filter(Boolean),
    escuro: plano.escuro && escuroKm != null ? { ...plano.escuro, km: escuroKm } : null,
    pontos, falhasPontos: falhas,
    alagou: plano.alagou ? alagouNaRota(plano.alagou, novo.linha) : plano.alagou,
    desvio: plano.desvio ? { ...plano.desvio, ok: !novo.rota.desvioFalhou } : plano.desvio,
    semPosto: aPe ? null : maiorTrechoSem(pontos, "posto", kmTotal, falhas),
    semHospital: maiorTrechoSem(pontos, "hospital", kmTotal, falhas),
  };
}

/** Forma do icone da manobra: reto, direita, esquerda, leve-*, fechada-*, retorno, rotatoria, chegada (OSRM: tipo em
 * texto; Valhalla: numero). */
export function formaManobra(m) {
  if (!m) return "reto";
  const t = m.tipo;
  if (t === "arrive" || [4, 5, 6].includes(t)) return "chegada";
  if (["roundabout", "rotary", "roundabout turn", "exit roundabout", "exit rotary"].includes(t) || [26, 27].includes(t)) return "rotatoria";
  const g = m.graus ?? (typeof t === "number" ? grausManobra(t) : 0);
  if (Math.abs(g) >= 170) return "retorno";
  if (g >= 120) return "fechada-direita";
  if (g <= -120) return "fechada-esquerda";
  if (g >= 60) return "direita";
  if (g <= -60) return "esquerda";
  if (g >= 15) return "leve-direita";
  if (g <= -15) return "leve-esquerda";
  return "reto";
}

// --- linha da rota que segue as ruas ------------------------------------------------------------------------------
/** Douglas-Peucker em km (plano local): indices dos vertices que ficam. Iterativo (rotas com dezenas de milhares de pontos). */
function simplificar(pts, tolKm) {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  const lat0 = pts[0][1] * Math.PI / 180, kx = 111.32 * Math.cos(lat0), ky = 110.57;
  const fica = new Uint8Array(n);
  fica[0] = 1; fica[n - 1] = 1;
  const pilha = [[0, n - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop();
    const ax = pts[a][0] * kx, ay = pts[a][1] * ky, bx = pts[b][0] * kx, by = pts[b][1] * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let maior = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] * kx - ax, py = pts[i][1] * ky - ay;
      const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > maior) { maior = d; idx = i; }
    }
    if (maior > tolKm) { fica[idx] = 1; pilha.push([a, idx], [idx, b]); }
  }
  const saida = [];
  for (let i = 0; i < n; i++) if (fica[i]) saida.push(i);
  return saida;
}

/** Linha da rota para guardar no plano: o tracado real do servico (esquinas incluidas), simplificado a `tolKm` e com
 * pontos extras so em retas maiores que `maxPassoKm`; cada ponto com km (normalizado pela distancia da rota) e hora de
 * passagem. Antes a linha era reamostrada a cada 100 m e cortava as esquinas na diagonal. */
export function linhaDaRota(rota, saidaMs, { tolKm = 0.003, maxPassoKm = 0.5, maxPontos = 8000 } = {}) {
  const coords = rota.coords || [];
  if (!coords.length) return [];
  const acum = kmAcumulado(coords, rota.km);
  let tol = tolKm, idx = simplificar(coords, tol);
  while (idx.length > maxPontos && tol < 0.05) { tol *= 2; idx = simplificar(coords, tol); }
  const total = rota.km || acum[acum.length - 1] || 1;
  const ponto = (lon, lat, km) => ({ lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, km: Math.round(km * 1000) / 1000,
    t: saidaMs + (rota.segundos * 1000 * km) / total });
  const linha = [];
  idx.forEach((i, j) => {
    if (j > 0) {
      const a = idx[j - 1], extra = Math.floor((acum[i] - acum[a]) / maxPassoKm);
      for (let k = 1; k <= extra; k++) {
        const f = k / (extra + 1);
        linha.push(ponto(coords[a][0] + f * (coords[i][0] - coords[a][0]), coords[a][1] + f * (coords[i][1] - coords[a][1]), acum[a] + f * (acum[i] - acum[a])));
      }
    }
    linha.push(ponto(coords[i][0], coords[i][1], acum[i]));
  });
  return linha;
}

/** Um ponto por km (o primeiro de cada km e o ultimo): para as consultas pesadas (avisos, escuro, pontos ao longo). */
export function linhaGrossa(linha, passoKm = 1) {
  const saida = [];
  let proximo = 0;
  linha.forEach((q, i) => { if (q.km >= proximo || i === linha.length - 1) { saida.push(q); proximo = q.km + passoKm; } });
  return saida;
}

/** Ponto da linha no km exato, interpolado entre os vertices (a linha nao tem espacamento fixo). */
export function pontoNaLinha(linha, km) {
  if (!linha || !linha.length) return null;
  let lo = 0, hi = linha.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (linha[m].km < km) lo = m + 1; else hi = m; }
  const b = linha[lo], a = linha[Math.max(0, lo - 1)];
  if (lo === 0 || b.km === a.km) return b;
  const f = (km - a.km) / (b.km - a.km);
  return { lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon), km };
}
