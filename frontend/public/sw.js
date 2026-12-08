// Service worker do painel: o app abre sem servidor e as ultimas respostas da API ficam guardadas no aparelho.
// - pagina e arquivos do app: guardados (os de /assets/ tem hash no nome e nunca mudam);
// - GET /api/*: tenta a rede; sem resposta em 10 s ou com falha, devolve a ultima copia guardada com o cabecalho
//   X-Sentinela-Offline (o painel marca o card com a hora). Copias guardam X-Sentinela-Guardado (hora da copia). A
//   resposta que chega depois dos 10 s nao se perde: e guardada quando chega (antes era descartada e um card lento
//   ficava para sempre na mesma copia velha).
// - pecas do mapa (Esri) NAO sao guardadas: os termos de uso nao permitem cache offline sem licenca.
const APP = "sentinela-app-v1";
const API = "sentinela-api-v1";
const BASE = ["/", "/index.html", "/manifest.webmanifest", "/icone.svg"];

self.addEventListener("install", (e) => e.waitUntil(caches.open(APP).then((c) => c.addAll(BASE)).then(() => arrumarUmaVez())
  .then(() => self.skipWaiting())));
// Apaga so versoes antigas DOS CACHES DO PAINEL: o Cache Storage e da origem, e no servidor proprio a pagina de crise e o
// Modo Rua (/crise/, crise/public/sw.js) dividem a origem com caches deles, inclusive o mapa offline baixado a pedido.
const antigo = (k) => /^sentinela-(app|api)-v\d+$/.test(k) && k !== APP && k !== API;
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter(antigo).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

// Arquivos com hash: cada deploy gera nomes novos e os antigos nao servem mais. O manifesto do Vite
// (manifesto-app.json, vite.config.ts) diz quais valem: guarda ja os .js/.css do build atual (o app abre offline por
// inteiro, mesmo uma parte que ainda nao foi aberta) e apaga os de builds antigos (sem isso o cache so cresce).
// Fontes ficam de fora da carga antecipada: o navegador so baixa os alfabetos que a pagina usa.
async function arrumarAssets() {
  const r = await fetch("/manifesto-app.json", { cache: "no-cache" });
  if (!r.ok) return;
  const validos = new Set();
  for (const e of Object.values(await r.json())) {
    for (const f of [e.file, ...(e.css || []), ...(e.assets || [])]) if (f) validos.add(`/${f}`);
  }
  if (![...validos].some((p) => p.endsWith(".js"))) return;   // manifesto estranho: nao apaga nada
  const cache = await caches.open(APP);
  for (const req of await cache.keys()) {
    const p = new URL(req.url).pathname;
    if (p.startsWith("/assets/") && !validos.has(p)) await cache.delete(req);
  }
  await Promise.all([...validos].filter((p) => /\.(js|css)$/.test(p)).map(async (p) => {
    if (await cache.match(p)) return;
    const x = await fetch(p).catch(() => null);
    if (x && x.ok) await cache.put(p, x);
  }));
}
let arrumando = null;   // uma por vez (varias abas abrindo juntas)
const arrumarUmaVez = () => (arrumando ??= arrumarAssets().catch(() => {}).finally(() => { arrumando = null; }));

function comPrazo(promessa, ms) {
  return new Promise((ok, falha) => {
    const t = setTimeout(() => falha(new Error("tempo esgotado")), ms);
    promessa.then((r) => { clearTimeout(t); ok(r); }, (e) => { clearTimeout(t); falha(e); });
  });
}

// Rede e copia: devolve a resposta e guarda as boas, mesmo se chegarem depois do prazo de quem pediu.
async function daRede(req) {
  const r = await fetch(req);
  if (r.ok) {
    const corpo = await r.clone().arrayBuffer();
    const h = new Headers(r.headers);
    h.set("X-Sentinela-Guardado", new Date().toISOString());
    await (await caches.open(API)).put(req, new Response(corpo, { status: 200, headers: h }));
  }
  return r;
}

async function api(req, rede) {
  try {
    return await comPrazo(rede, 10000);
  } catch (e) {
    const guardada = await (await caches.open(API)).match(req);
    if (!guardada) throw e;
    const h = new Headers(guardada.headers);
    h.set("X-Sentinela-Offline", "1");
    return new Response(await guardada.arrayBuffer(), { status: 200, headers: h });
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;   // mapa e terceiros: direto na rede
  if (url.pathname.startsWith("/api/conta/")) return;   // conta e sessao: sempre na rede, nunca copia
  if (url.pathname.startsWith("/api/")) {
    const rede = daRede(e.request);
    e.waitUntil(rede.catch(() => {}));   // ainda dentro do evento: o navegador mantem o worker ate a resposta chegar
    e.respondWith(api(e.request, rede));
    return;
  }
  if (e.request.mode === "navigate") {
    const pagina = fetch(e.request);
    e.respondWith(pagina.then((r) => { caches.open(APP).then((c) => c.put("/index.html", r.clone())); return r; })
      .catch(() => caches.match("/index.html")));
    e.waitUntil(pagina.then((r) => r.ok && arrumarUmaVez(), () => {}));   // com rede: arquivos do build atual
    return;
  }
  e.respondWith(caches.match(e.request).then((g) => g || fetch(e.request).then((r) => {
    if (r.ok && (url.pathname.startsWith("/assets/") || BASE.includes(url.pathname))) {
      const copia = r.clone();
      caches.open(APP).then((c) => c.put(e.request, copia));
    }
    return r;
  })));
});
