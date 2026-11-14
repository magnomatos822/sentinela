// Offline e economia de dados (fase T). Arquivos do app: guardados no aparelho e atualizados um a um pelo hash do
// manifesto.json (gerado pelo crise/publicar.sh): mudar guias.js baixa so guias.js, nao o site inteiro. Dados
// (estado.bin, pontos.bin, retrato.json): rede primeiro com revalidacao pelo ETag (304 sem corpo quando nada mudou)
// e, sem rede, a ultima copia guardada. Sem manifesto (servidor local), os arquivos vem da rede e a copia e reserva.
const ARQUIVOS = "sentinela-arquivos";
const DADOS = "sentinela-dados";
const CHAVE_MANIFESTO = "__manifesto__";
const E_DADO = /\/(estado\.bin|pontos\.bin|retrato\.json|chave\.json)$/;   // inclui /u/<id>/ (pacote pessoal)

const url = (caminho) => new URL(caminho, self.registration.scope).href;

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

self.addEventListener("install", (e) => e.waitUntil(sincronizar().catch(() => -1).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== ARQUIVOS && k !== DADOS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;   // terceiros: direto
  const caminho = new URL(req.url).pathname;
  if (caminho.endsWith("/manifesto.json") || caminho.endsWith("/sw.js")) return;
  if (E_DADO.test(caminho)) {
    e.respondWith(fetch(req, { cache: "no-cache" }).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(DADOS).then((c) => c.put(req, copia)); }
      return r;
    }).catch(() => caches.open(DADOS).then((c) => c.match(req)).then((r) => r || Response.error())));
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(ARQUIVOS);
    const temManifesto = await cache.match(CHAVE_MANIFESTO);
    if (req.mode === "navigate") e.waitUntil(sincronizar().catch(() => -1));   // confere atualizacoes (304 se nada mudou)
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
