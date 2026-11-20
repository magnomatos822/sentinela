// Modo Rua · mapa offline (R4b): o mapa de ruas da area da casa guardado no aparelho para o MapLibre abrir sem rede.
// Fonte: OpenFreeMap, que permite download offline de ate 3.000 pecas ou 50 MB, no maximo 4 pedidos por vez
// (termos de 10/2026). Regras do usuario: nunca baixar sozinho; perguntar e avisar em dados moveis ou economia de dados;
// sugerir atualizar depois de 3 meses. O service worker (crise/public/sw.js) serve as pecas guardadas sem rede.

export const ORIGEM = "https://tiles.openfreemap.org";
export const ESTILO = `${ORIGEM}/styles/liberty`;
export const CACHE_MAPA = "sentinela-mapa";
export const CHAVE_META = "rua-mapa";
export const RAIO_KM = 15;            // o mesmo alcance dos pontos seguros do pacote (RUA_PONTOS_RAIO_M)
export const ZOOM_MAX = 14;           // a OpenFreeMap gera pecas ate 14; o MapLibre amplia dai para cima
export const LIMITE_PECAS = 3000;     // termos da OpenFreeMap
export const LIMITE_BYTES = 50 * 1024 * 1024;
export const PARALELO = 4;
export const KB_POR_PECA = 35;        // estimativa para avisar antes (pecas urbanas em z12-14)
export const VELHO_DIAS = 90;
export const FAIXAS_FONTE = ["0-255"];   // basico latino + Latin-1 (acentos do portugues)

const RAD = Math.PI / 180;
const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => Math.floor(((1 - Math.log(Math.tan(lat * RAD) + 1 / Math.cos(lat * RAD)) / Math.PI) / 2) * 2 ** z);

/** Pecas {z, x, y} que cobrem o quadrado de `raioKm` em volta do centro, do zoom 0 ao `zMax`. */
export function pecasDaArea(centro, raioKm = RAIO_KM, zMax = ZOOM_MAX) {
  const dLat = raioKm / 111.32, dLon = raioKm / (111.32 * Math.cos(centro.lat * RAD));
  const o = centro.lon - dLon, l = centro.lon + dLon, n = Math.min(85, centro.lat + dLat), s = Math.max(-85, centro.lat - dLat);
  const pecas = [];
  for (let z = 0; z <= zMax; z++) {
    for (let x = tileX(o, z); x <= tileX(l, z); x++) for (let y = tileY(n, z); y <= tileY(s, z); y++) pecas.push({ z, x, y });
  }
  return pecas;
}

/** Plano que respeita o limite: reduz o zoom maximo (e, no fim, o raio) ate caber em LIMITE_PECAS. */
export function planoDaArea(centro, raioKm = RAIO_KM) {
  for (let r = raioKm; r >= 3; r -= 3) {
    for (let z = ZOOM_MAX; z >= 12; z--) {
      const pecas = pecasDaArea(centro, r, z);
      if (pecas.length <= LIMITE_PECAS) return { raioKm: r, zMax: z, pecas, estimativaMB: Math.round((pecas.length * KB_POR_PECA) / 1024) };
    }
  }
  const pecas = pecasDaArea(centro, 3, 12);
  return { raioKm: 3, zMax: 12, pecas, estimativaMB: Math.round((pecas.length * KB_POR_PECA) / 1024) };
}

/** A OpenFreeMap muda a versao do caminho toda semana (/planet/<versao>/z/x/y.pbf): a chave guardada tira a versao,
 *  para a peca baixada continuar servindo depois de uma atualizacao. O sw.js usa a mesma regra. */
export function chavePeca(url) {
  const m = String(url).match(/^(https:\/\/tiles\.openfreemap\.org\/[^/]+)\/[^/]+\/(\d+)\/(\d+)\/(\d+)\.pbf/);
  return m ? `${m[1]}/_/${m[2]}/${m[3]}/${m[4]}.pbf` : String(url);
}

/** Recursos que o estilo pede alem das pecas: TileJSON das fontes vetoriais, sprites (1x e 2x) e glifos das fontes usadas. */
export function recursosDoEstilo(estilo) {
  const urls = new Set();
  for (const f of Object.values(estilo.sources || {})) if (f && f.type === "vector" && typeof f.url === "string") urls.add(f.url);
  const sprites = Array.isArray(estilo.sprite) ? estilo.sprite.map((s) => s.url) : estilo.sprite ? [estilo.sprite] : [];
  for (const s of sprites) for (const suf of ["", "@2x"]) { urls.add(`${s}${suf}.json`); urls.add(`${s}${suf}.png`); }
  const fontes = new Set();
  for (const camada of estilo.layers || []) {
    const tf = camada.layout && camada.layout["text-font"];
    if (Array.isArray(tf) && tf.every((x) => typeof x === "string")) fontes.add(tf.join(","));
  }
  if (estilo.glyphs) for (const f of fontes) for (const faixa of FAIXAS_FONTE) {
    urls.add(estilo.glyphs.replace("{fontstack}", encodeURIComponent(f)).replace("{range}", faixa));
  }
  return [...urls];
}

/** Modelo de URL das pecas a partir do TileJSON ({z}/{x}/{y}). */
export const modeloPecas = (tilejson) => (tilejson && Array.isArray(tilejson.tiles) && tilejson.tiles[0]) || null;
export const urlPeca = (modelo, p) => modelo.replace("{z}", p.z).replace("{x}", p.x).replace("{y}", p.y);

/** Por que perguntar antes: dados moveis ou economia de dados ligada (navigator.connection, quando existe). */
export function avisoRede(conexao = globalThis.navigator?.connection) {
  if (!conexao) return null;
  if (conexao.saveData) return "A economia de dados está ligada neste aparelho.";
  if (conexao.type === "cellular" || /^(slow-)?2g|3g$/.test(conexao.effectiveType || "")) return "Parece que você está nos dados móveis.";
  return null;
}

export const lerMeta = (ls = globalThis.localStorage) => { try { return JSON.parse(ls.getItem(CHAVE_META) || "null"); } catch { return null; } };
export const gravarMeta = (m, ls = globalThis.localStorage) => { try { m ? ls.setItem(CHAVE_META, JSON.stringify(m)) : ls.removeItem(CHAVE_META); } catch { /* sem armazenamento */ } };
export const mapaVelho = (meta, agora = Date.now()) => !!meta && agora - meta.em > VELHO_DIAS * 86400000;

/**
 * Baixa o mapa da area (pedido do usuario). progresso({feitas, total, bytes}); sinal (AbortSignal) cancela.
 * Para no limite de 50 MB. Devolve a meta gravada {centro, raioKm, zMax, pecas, bytes, falhas, em}.
 */
export async function baixarMapa(centro, { fetch_ = globalThis.fetch, caches_ = globalThis.caches, progresso = () => {}, sinal = null, agora = Date.now() } = {}) {
  const cache = await caches_.open(CACHE_MAPA);
  const pegar = async (url, chave = url) => {
    const r = await fetch_(url, { signal: sinal, mode: "cors" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const corpo = await r.clone().arrayBuffer();
    await cache.put(chave, r);
    return corpo.byteLength;
  };
  let bytes = 0;
  const estiloResp = await fetch_(ESTILO, { signal: sinal });
  if (!estiloResp.ok) throw new Error(`estilo: HTTP ${estiloResp.status}`);
  const estilo = await estiloResp.clone().json();
  await cache.put(ESTILO, estiloResp);
  for (const u of recursosDoEstilo(estilo)) bytes += await pegar(u);
  // o TileJSON (url das fontes vetoriais) diz o modelo das pecas, com a versao da semana
  let modelo = null;
  for (const f of Object.values(estilo.sources || {})) {
    if (modelo || !f || f.type !== "vector" || typeof f.url !== "string") continue;
    const r = await cache.match(f.url);
    modelo = modeloPecas(r ? await r.json().catch(() => null) : null);
  }
  if (!modelo) throw new Error("estilo sem pecas vetoriais");
  const plano = planoDaArea(centro);
  const fila = [...plano.pecas];
  let feitas = 0, falhas = 0;
  progresso({ feitas, total: plano.pecas.length, bytes });
  const trabalhador = async () => {
    while (fila.length && bytes < LIMITE_BYTES) {
      if (sinal && sinal.aborted) throw new DOMException("cancelado", "AbortError");
      const p = fila.shift();
      const url = urlPeca(modelo, p);
      try { bytes += await pegar(url, chavePeca(url)); } catch (e) { if (e.name === "AbortError") throw e; falhas++; }
      feitas++;
      progresso({ feitas, total: plano.pecas.length, bytes });
    }
  };
  await Promise.all(Array.from({ length: PARALELO }, trabalhador));
  const meta = { centro: { lat: Math.round(centro.lat * 100) / 100, lon: Math.round(centro.lon * 100) / 100 }, raioKm: plano.raioKm,
    zMax: plano.zMax, pecas: feitas - falhas, bytes, falhas, em: agora };
  gravarMeta(meta);
  return meta;
}

export async function apagarMapa(caches_ = globalThis.caches) {
  await caches_.delete(CACHE_MAPA);
  gravarMeta(null);
}
