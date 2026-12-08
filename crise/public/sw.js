// Offline e economia de dados (fase T). Arquivos do app: guardados no aparelho e atualizados um a um pelo hash do
// manifesto.json (gerado pelo crise/publicar.sh): mudar guias.js baixa so guias.js, nao o site inteiro. Dados
// (estado.bin, pontos.bin, retrato.json): rede primeiro com revalidacao pelo ETag (304 sem corpo quando nada mudou)
// e, sem rede, a ultima copia guardada. Sem manifesto (servidor local), os arquivos vem da rede e a copia e reserva.
const ARQUIVOS = "sentinela-arquivos";
const DADOS = "sentinela-dados";
const CHAVE_MANIFESTO = "__manifesto__";
const CHAVE_MUDOU = "__mudou_em__";   // quando a ultima sincronizacao trouxe arquivos novos (a pagina compara com a hora em que abriu)
const E_DADO = /\/(estado\.bin|pontos\.bin|retrato\.json|chave\.json)$/;   // inclui /u/<id>/ (pacote pessoal)

const url = (caminho) => new URL(caminho, self.registration.scope).href;

// Mapa offline do Modo Rua (rua/mapa-offline.js): pecas, fontes e sprites da OpenFreeMap guardados a pedido do usuario.
// Peca guardada vem do aparelho (nao gasta dados nem a cota da OpenFreeMap); estilo e TileJSON tentam a rede primeiro.
const CACHE_MAPA = "sentinela-mapa";
const OFM = "https://tiles.openfreemap.org";
/** Mesma regra de rua/mapa-offline.js (chavePeca): a versao semanal sai da chave das pecas. */
const chavePeca = (u) => {
  const m = String(u).match(/^(https:\/\/tiles\.openfreemap\.org\/[^/]+)\/[^/]+\/(\d+)\/(\d+)\/(\d+)\.pbf/);
  return m ? `${m[1]}/_/${m[2]}/${m[3]}/${m[4]}.pbf` : String(u);
};
async function mapa(req) {
  const cache = await caches.open(CACHE_MAPA);
  const caminho = new URL(req.url).pathname;
  const redePrimeiro = caminho.startsWith("/styles/") || !/\.[a-z0-9]+$/i.test(caminho);   // estilo e TileJSON
  if (!redePrimeiro) {
    const guardado = await cache.match(chavePeca(req.url));
    if (guardado) return guardado;
    return fetch(req);
  }
  try {
    return await fetch(req);
  } catch {
    return (await cache.match(req.url)) || Response.error();
  }
}

async function manifestoGuardado(cache) {
  const r = await cache.match(CHAVE_MANIFESTO);
  return r ? r.json() : { arquivos: {} };
}

/** Baixa so o que mudou desde o ultimo manifesto; apaga o que saiu. Devolve quantos arquivos trafegaram. */
async function sincronizar() {
  const r = await fetch(url("manifesto.json"), { cache: "no-cache" });
  if (!r.ok) return -1;
  const novo = await r.json();
  const cache = await caches.open(ARQUIVOS);
  const velho = await manifestoGuardado(cache);
  let baixados = 0;
  for (const [caminho, hash] of Object.entries(novo.arquivos || {})) {
    if (velho.arquivos[caminho] === hash && (await cache.match(url(caminho)))) continue;
    const resp = await fetch(url(caminho), { cache: "no-cache" });
    if (resp.ok) { await cache.put(url(caminho), resp); baixados += 1; }
  }
  for (const caminho of Object.keys(velho.arquivos)) {
    if (!(caminho in (novo.arquivos || {}))) await cache.delete(url(caminho));
  }
  await cache.put(CHAVE_MANIFESTO, new Response(JSON.stringify(novo), { headers: { "Content-Type": "application/json" } }));
  if (baixados > 0 && Object.keys(velho.arquivos).length) {          // havia versao anterior: atualizacao, nao 1a instalacao
    await cache.put(CHAVE_MUDOU, new Response(String(Date.now())));
    atualizouVersao = true;
  }
  // pasta "/" e o index.html sao a mesma pagina
  if (novo.arquivos && novo.arquivos["index.html"]) {
    const idx = await cache.match(url("index.html"));
    if (idx) await cache.put(url("./"), idx.clone());
  }
  if (novo.arquivos && novo.arquivos["rua/index.html"]) {
    const idx = await cache.match(url("rua/index.html"));
    if (idx) await cache.put(url("rua/"), idx.clone());
  }
  return baixados;
}

// uma sincronizacao por vez (abertura da pagina e pedido da pagina chegam juntos)
let emCurso = null, atualizouVersao = false;
const sincronizarUmaVez = () => (emCurso ??= sincronizar().catch(() => -1).finally(() => { emCurso = null; }));
async function mudouEm() {
  const r = await (await caches.open(ARQUIVOS)).match(CHAVE_MUDOU);
  return r ? Number(await r.text()) || 0 : 0;
}

self.addEventListener("install", (e) => e.waitUntil(sincronizarUmaVez().then(() => self.skipWaiting())));
// versao nova instalada: as paginas abertas ainda rodam o codigo antigo (no iPhone, o app da tela inicial so volta da
// suspensao, sem recarregar). Recarrega cada uma, menos a aba Viagem (pode estar dirigindo): essa recarrega sozinha
// quando parar, pelo atualizar.js.
// Apaga so caches antigos DESTA pagina (crise-v1, crise-v2). O Cache Storage e da origem, nao do escopo: no servidor
// proprio o painel (frontend/public/sw.js) divide a origem e tem os caches dele; e o mapa offline (sentinela-mapa) foi
// baixado a pedido da pessoa (ate 50 MB) e nao volta sozinho — apaga-lo deixaria o Modo Rua dizendo "mapa guardado".
const antigo = (k) => /^crise-v\d+$/.test(k);
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter(antigo).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
    .then(async () => {
      if (!atualizouVersao) return;
      atualizouVersao = false;
      for (const c of await self.clients.matchAll({ type: "window" })) {
        if (!new URL(c.url).hash.startsWith("#viagem") && "navigate" in c) c.navigate(c.url).catch(() => {});
      }
    })));

// a pagina pergunta (ao abrir e ao voltar para a frente): confere o manifesto e diz quando os arquivos mudaram
self.addEventListener("message", (e) => {
  if (!e.data || e.data.tipo !== "sincronizar" || !e.ports[0]) return;
  const porta = e.ports[0];
  e.waitUntil(sincronizarUmaVez().then(async (baixados) => porta.postMessage({ baixados, mudouEm: await mudouEm() })));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method === "GET" && new URL(req.url).origin === OFM) { e.respondWith(mapa(req)); return; }   // mapa (offline se guardado)
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;   // outros terceiros: direto
  const caminho = new URL(req.url).pathname;
  if (caminho.endsWith("/manifesto.json") || caminho.endsWith("/sw.js")) return;
  if (E_DADO.test(caminho)) {
    e.respondWith(fetch(req, { cache: "no-cache" }).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(DADOS).then((c) => c.put(req, copia)); }
      return r;
    }).catch(() => caches.open(DADOS).then((c) => c.match(req)).then((r) => r || Response.error())));
    return;
  }
  if (req.mode === "navigate") e.waitUntil(sincronizarUmaVez());   // confere atualizacoes (304 se nada mudou), ja no evento
  e.respondWith((async () => {
    const cache = await caches.open(ARQUIVOS);
    const temManifesto = await cache.match(CHAVE_MANIFESTO);
    const guardado = await cache.match(req, { ignoreSearch: true });
    if (temManifesto && guardado) return guardado;
    try {
      const r = await fetch(req, { cache: "no-cache" });
      if (r.ok && !temManifesto) cache.put(req, r.clone());
      return r;
    } catch {
      return guardado || Response.error();
    }
  })());
});
