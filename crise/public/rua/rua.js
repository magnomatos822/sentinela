// Modo Rua · dados: pacote cifrado da casa (estado + pontos), chave lembrada no aparelho, vigia na nuvem e pontos
// buscados perto de voce (longe da casa). A tela fica em telas.js e a navegacao em app.js.
// A posicao atual nao vai para o servidor; so o Overpass recebe a area arredondada (~1 km) quando voce esta longe ou no rural,
// e o Nominatim a mesma area para saber o pais (telefones de emergencia).
import { ErroAssinatura, abrir, abrirChaveV3, abrirChaveV4, baixar, cabecalho, conferir, derivar, eBinario } from "../cofre.js";
import { distanciaKm } from "./logica.js";

export { ErroAssinatura, abrir, abrirChaveV3, abrirChaveV4, cabecalho, derivar };

export const ARMAZEM = { casa: "rua-casa", contatos: "rua-contatos", perto: "rua-perto", pertoEm: "rua-perto-em", pais: "rua-pais", navegacao: "rua-navegacao", acesso: "rua-acesso", vigia: "rua-vigia", tema: "rua-tema", u: "rua-u", feito: "rua-feito", assinatura: "rua-assinatura" };
export const ID_PESSOAL = /^[A-Za-z0-9]{8,40}$/;   // pasta do pacote pessoal (U4) no Firebase: /u/<id>/
export const LONGE_DO_PACOTE_KM = 13;   // o pacote cobre 15 km da casa; alem disso busca perto de voce (com rede)
const CHAVE_SESSAO = "rua-chave-sessao:";
const CHAVE_LEMBRADA = "rua-chave-lembrada:";

export async function entrarConta(login, senha, fetch_ = globalThis.fetch) {
  const resp = await fetch_("/api/conta/entrar", { method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ login, senha }) });
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(corpo.detail || `HTTP ${resp.status}`);
  return corpo;
}

export async function modoRuaDaConta(fetch_ = globalThis.fetch) {
  const resp = await fetch_("/api/conta/modo-rua", { credentials: "same-origin", headers: { Accept: "application/json" } });
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok) throw Object.assign(new Error(corpo.detail || `HTTP ${resp.status}`), { status: resp.status });
  if (!corpo.id_publico) throw new Error("Modo Rua ainda não foi ativado nesta conta.");
  return corpo;
}

/** Classifica a falha ao obter o pacote pessoal, para a entrada nao confundir autenticacao com senha errada:
 * 401 = sessao expirada (o servidor local mostra o login); sem u = aparelho sem pacote; 404 = publicacao pendente
 * ou id velho; sem rede = offline; resto = servidor. `login: true` pede o formulario de conta. */
export function falhaPacote(e, u, online = globalThis.navigator ? globalThis.navigator.onLine !== false : true) {
  const s = e && e.status;
  if (s === 401) return { login: true, msg: "Sua sessão no painel expirou: entre com sua conta." };
  if (!u) return { msg: "Este aparelho ainda não tem um Modo Rua pessoal: abra o link com ?u=… que aparece na página Modo Rua do painel." };
  if (s === 404) return { msg: "O seu pacote pessoal não está publicado: confira a página Modo Rua no painel e aguarde a próxima publicação (o id pode ter mudado: abra o link novo)." };
  if (!online) return { msg: "Sem internet e nada guardado neste aparelho." };
  return { msg: "Não consegui baixar os dados do servidor." };
}

// --- armazenamento local (tudo opcional: sem ele a pagina funciona) ------------------------------------------
export const ler = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
export const gravar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

// guardar o vigia (binario, ~1 KB) no localStorage, que so aceita texto
const paraTexto = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deTexto = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

function banco() {
  return new Promise((ok, falha) => {
    const r = indexedDB.open("sentinela-rua", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("chaves");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}
export async function chaveGuardada(sal) {
  try {
    const db = await banco();
    return await new Promise((ok) => { const g = db.transaction("chaves").objectStore("chaves").get(sal); g.onsuccess = () => ok(g.result || null); g.onerror = () => ok(null); });
  } catch { return null; }
}
export function chaveEmSessao(sal) {
  try { return sessionStorage.getItem(CHAVE_SESSAO + sal) === "1"; } catch { return false; }
}
export function chaveLembrada(sal) {
  try { return localStorage.getItem(CHAVE_LEMBRADA + sal) === "1"; } catch { return false; }
}
export function marcarChaveSessao(sal) {
  try { sessionStorage.setItem(CHAVE_SESSAO + sal, "1"); } catch { /* armazenamento opcional */ }
}
export function marcarChaveLembrada(sal) {
  try { localStorage.setItem(CHAVE_LEMBRADA + sal, "1"); } catch { /* armazenamento opcional */ }
}
export async function guardarChave(sal, chave) {
  try { const db = await banco(); db.transaction("chaves", "readwrite").objectStore("chaves").put(chave, sal); } catch { /* sem IndexedDB */ }
}
export async function esquecerChaves() {
  try { const db = await banco(); db.transaction("chaves", "readwrite").objectStore("chaves").clear(); } catch { /* nada */ }
}

/** Estado (v2, muda a cada 15 min) + pontos seguros (v2, semanal) aplicados sobre ele; pontos fora nao impede abrir.
 * Com `assinatura` (pacote pessoal), confere antes de abrir que os dois vieram do servidor da pessoa: estado sem
 * assinatura valida e ErroAssinatura; pontos sem ela ficam de fora. */
export async function abrirTudo(pacotes, chave, c = globalThis.crypto, assinatura = null) {
  if (assinatura) await conferir(pacotes.estado, assinatura, pacotes.u, "estado.bin", c);
  const r = await abrir(pacotes.estado, chave, c);
  if (pacotes.pontos && r.rua) {
    try {
      if (assinatura) await conferir(pacotes.pontos, assinatura, pacotes.u, "pontos.bin", c);
      r.rua.pontos = (await abrir(pacotes.pontos, chave, c)).pontos;
    } catch { /* sem pontos: segue */ }
  }
  return r;
}

// Chave do servidor que assina o pacote pessoal, por pasta. A senha a autentica (AAD em chave.json, cofre.js); depois
// de conferida uma vez, o aparelho passa a exigi-la: chave.json sem "assinatura" ou pacote SNT3 nao abrem mais (sem
// isso bastaria servir a versao antiga, sem assinatura, para driblar a conferencia).
export const assinaturaFixada = (u) => (u && (ler(ARMAZEM.assinatura) || {})[u]) || null;
export function fixarAssinatura(u, publica) {
  if (u && publica) gravar(ARMAZEM.assinatura, { ...(ler(ARMAZEM.assinatura) || {}), [u]: publica });
}
/** A que o aparelho exige: a fixada; sem ela, a de chave.json (primeiro uso, chave lembrada sem senha) ou nenhuma
 * (conta ainda nao migrada no painel). */
export const assinaturaExigida = (u, chaveJson) =>
  assinaturaFixada(u) || (u && chaveJson && typeof chaveJson.assinatura === "string" ? chaveJson.assinatura : null);
export const MSG_ASSINATURA = "O pacote não tem a assinatura do seu Sentinela, então não abri: pode não ter vindo dele. "
  + "Se você reinstalou o servidor, entre no painel com sua conta (isso renova a assinatura) e digite a senha aqui de novo.";

/** Pacote pessoal (U4, v3: /u/<id>/ com chave.json) ou o da casa do servidor (v2 estado.bin + pontos.bin; sem eles,
 * o retrato v1). Tudo com revalidacao: 304 quando nada mudou. */
export async function pacotesRetrato(fetch_ = globalThis.fetch, u = null) {
  if (u && ID_PESSOAL.test(u)) {
    const base = `../u/${u}/`;
    const [estado, chave] = await Promise.all([baixar(base, "estado.bin", fetch_), baixar(base, "chave.json", fetch_)]);
    const pontos = await baixar(base, "pontos.bin", fetch_).catch(() => null);
    return { estado, pontos, chave, u };
  }
  if (globalThis.RETRATO) return { estado: globalThis.RETRATO, pontos: null };   // kit do pendrive (file://)
  try {
    const estado = await baixar("../", "estado.bin", fetch_);
    const pontos = await baixar("../", "pontos.bin", fetch_).catch(() => null);
    return { estado, pontos };
  } catch {
    return { estado: await baixar("../", "retrato.json", fetch_), pontos: null };
  }
}

/** Vigia na nuvem: mesmo sal e senha = mesma chave. Sem rede, a ultima copia cifrada guardada no aparelho.
 * Devolve {vigia, erro}. */
export async function carregarVigia(url, chave, fetch_ = globalThis.fetch) {
  let p = null;
  if (url && /^https:\/\/[a-z0-9-]+\.web\.app\/(?:u\/[A-Za-z0-9]{8,40}\/)?vigia\.(bin|json)$/.test(url) && globalThis.navigator?.onLine !== false) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
    try {
      const resp = await fetch_(url, { cache: "no-cache", signal: ctl.signal });
      if (resp.ok) {
        p = url.endsWith(".bin") ? await resp.arrayBuffer() : await resp.json();
        gravar(ARMAZEM.vigia, eBinario(p) ? { bin: paraTexto(p) } : p);
      }
    } catch { /* fora */ }
    clearTimeout(t);
  }
  if (!p) { const g = ler(ARMAZEM.vigia); p = g && g.bin ? deTexto(g.bin) : g; }
  if (!p) return { vigia: null, erro: null };
  try { return { vigia: await abrir(p, chave), erro: null }; }
  catch { return { vigia: null, erro: "Não consegui abrir o vigia pessoal; entre novamente com a senha da conta." }; }
}

// --- pontos perto de voce (longe da casa, com rede) ----------------------------------------------------------
const TIPOS_OSM = [["policia", '["amenity"="police"]'], ["bombeiros", '["amenity"="fire_station"]'], ["hospital", '["amenity"="hospital"]'],
  ["upa", '["amenity"="clinic"]'], ["farmacia", '["amenity"="pharmacy"]'], ["posto", '["amenity"="fuel"]'],
  ["estacao", '["public_transport"="station"]'], ["terminal", '["amenity"="bus_station"]']];

export function lerOverpass(d) {
  const out = [];
  for (const x of (d && d.elements) || []) {
    const tags = x.tags || {}, c = x.center || x;
    const tipo = (TIPOS_OSM.find(([, f]) => [...f.matchAll(/"(\w+)"="(\w+)"/g)].every(([, k, v]) => tags[k] === v)) || [])[0];
    if (!tipo || typeof c.lat !== "number" || typeof c.lon !== "number") continue;
    out.push({ tipo, lat: c.lat, lon: c.lon, nome: tags.name || tags.brand || null, h24: (tags.opening_hours || "").trim() === "24/7",
      tel: tags.phone || tags["contact:phone"] || null });
  }
  return out;
}

/** Caixa do Overpass em volta da area arredondada (~1 km): a posicao exata nao sai do aparelho. */
export function caixaDe(pos, km) {
  const la = Number(pos.lat.toFixed(2)), lo = Number(pos.lon.toFixed(2));
  const dlat = km / 111, dlon = km / (111 * Math.max(0.1, Math.cos(la * Math.PI / 180)));
  return [la - dlat, lo - dlon, la + dlat, lo + dlon].map((v) => v.toFixed(3)).join(",");
}

/** Pontos do pacote + os buscados agora, sem repetir (mesmo tipo a ~10 m). No rural perto da casa, completa o pacote. */
export function juntarPontos(a, b) {
  const vistos = new Set(), saida = [];
  for (const p of [...(a || []), ...(b || [])]) {
    const k = `${p.tipo}:${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    if (!vistos.has(k)) { vistos.add(k); saida.push(p); }
  }
  return saida;
}

/** Acesso pavimentado mais proximo (motorway/trunk/primary/secondary): o ponto da via mais perto, com o nome ou a sigla. */
export function acessoMaisPerto(resp, pos) {
  let melhor = null;
  for (const w of (resp && resp.elements) || []) {
    const tags = w.tags || {};
    for (const g of w.geometry || []) {
      const km = distanciaKm(pos, { lat: g.lat, lon: g.lon });
      if (!melhor || km < melhor.km) melhor = { nome: tags.ref || tags.name || null, via: tags.highway || null, lat: g.lat, lon: g.lon, km };
    }
  }
  return melhor && { ...melhor, km: Math.round(melhor.km * 10) / 10 };
}

async function overpass(q, fetch_, prazo) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), prazo);
  try {
    const r = await fetch_(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

/** Pais onde a pessoa esta (para os telefones de emergencia): Nominatim reverso com a posicao em 2 casas (~1 km, regra 7)
 * e zoom de pais. Mar ou falha: null. */
export async function buscarPais(pos, fetch_ = globalThis.fetch, agora = Date.now()) {
  const la = Number(pos.lat.toFixed(2)), lo = Number(pos.lon.toFixed(2));
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch_(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=3&accept-language=pt-BR&lat=${la}&lon=${lo}`,
      { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const a = ((await r.json()) || {}).address || {};
    return a.country_code ? { codigo: String(a.country_code).toUpperCase(), nome: a.country || null, lat: la, lon: lo, em: agora } : null;
  } finally { clearTimeout(t); }
}

/** Rural: estrada pavimentada mais proxima a ate `km` (para quem vem buscar). Guardada no aparelho para uso sem sinal. */
export async function buscarAcesso(pos, fetch_ = globalThis.fetch, km = 10, agora = Date.now()) {
  const q = `[out:json][timeout:25][bbox:${caixaDe(pos, km)}];way["highway"~"^(motorway|trunk|primary|secondary)$"];out tags geom qt;`;
  const a = acessoMaisPerto(await overpass(q, fetch_, 40000), pos);
  return a ? { ...a, em: agora } : { nenhum: true, raioKm: km, em: agora };
}

export async function buscarPerto(pos, fetch_ = globalThis.fetch, caixaKm = 3) {
  const caixa = caixaDe(pos, caixaKm);   // 3 km na cidade, 10 km no rural (ajustesContexto)
  const q = `[out:json][timeout:25][bbox:${caixa}];(nwr["amenity"~"^(police|fire_station|hospital|clinic|pharmacy|fuel|bus_station)$"];`
    + `nwr["public_transport"="station"];);out center tags;`;
  return lerOverpass(await overpass(q, fetch_, caixaKm > 3 ? 60000 : 40000));
}
