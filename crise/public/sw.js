// Offline: a pagina fica guardada no aparelho; o retrato tenta a rede e, sem ela, usa a ultima copia guardada.
const VERSAO = "crise-v2";
const BASE = ["./", "index.html", "inicio.js", "crise.js", "estilo.css", "manifest.webmanifest", "icone.svg",
  "rua/", "rua/index.html", "rua/inicio.js", "rua/rua.js", "rua/logica.js", "rua/guias.js", "rua/rua.css", "rua/manifest.webmanifest"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.endsWith("retrato.json")) {
    e.respondWith(fetch(e.request).then((r) => { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put("retrato.json", copia)); return r; })
      .catch(() => caches.match("retrato.json")));
  } else {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
  }
});
