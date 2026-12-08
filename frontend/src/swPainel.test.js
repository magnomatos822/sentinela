// Service worker do painel (public/sw.js): arquivos do build atual guardados pelo manifesto do Vite, os antigos apagados.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const BASE_URL = "https://painel.exemplo";

function ambiente(arquivosNoServidor) {
  const lojas = new Map();
  const loja = (nome) => {
    if (!lojas.has(nome)) lojas.set(nome, new Map());
    const m = lojas.get(nome);
    const chave = (r) => new URL(typeof r === "string" ? r : r.url, BASE_URL).pathname;
    return {
      match: async (r) => m.get(chave(r)),
      put: async (r, resp) => { m.set(chave(r), resp); },
      delete: async (r) => m.delete(chave(r)),
      keys: async () => [...m.keys()].map((p) => ({ url: `${BASE_URL}${p}` })),
      addAll: async (lista) => { for (const p of lista) m.set(p, new Response("base")); },
    };
  };
  const caches = { open: async (n) => loja(n), keys: async () => [...lojas.keys()], delete: async (n) => lojas.delete(n),
    match: async () => undefined };
  const pedidos = [];
  const fetch_ = async (u) => {
    const p = new URL(typeof u === "string" ? u : u.url, BASE_URL).pathname;
    pedidos.push(p);
    return p in arquivosNoServidor ? new Response(arquivosNoServidor[p]) : new Response("", { status: 404 });
  };
  const ouvintes = {};
  const self = { addEventListener: (t, f) => { ouvintes[t] = f; }, location: { origin: BASE_URL }, skipWaiting: async () => {},
    clients: { claim: async () => {} } };
  const sw = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");   // vitest roda em frontend/
  new Function("self", "caches", "fetch", sw)(self, caches, fetch_);
  const disparar = async (tipo, extra = {}) => {
    const esperas = [];
    ouvintes[tipo]({ waitUntil: (p) => esperas.push(p), respondWith: (p) => esperas.push(p), ...extra });
    await Promise.all(esperas);
  };
  return { lojas, pedidos, disparar };
}

const manifesto = JSON.stringify({
  "index.html": { file: "assets/index-novo.js", isEntry: true, imports: ["_base-x.js"], css: ["assets/index-novo.css"],
    assets: ["assets/inter-latin.woff2", "assets/inter-cyrillic.woff2"] },
  "_base-x.js": { file: "assets/base-x.js" },
});

describe("service worker do painel", () => {
  it("guarda os .js/.css do build atual e apaga os de builds antigos; fontes só quando a página pede", async () => {
    const amb = ambiente({ "/": "<html>", "/manifesto-app.json": manifesto, "/assets/index-novo.js": "1", "/assets/index-novo.css": "2",
      "/assets/base-x.js": "3" });
    const app = await (async () => { await amb.disparar("install"); return amb.lojas.get("sentinela-app-v1"); })();
    expect([...app.keys()].filter((p) => p.startsWith("/assets/")).sort()).toEqual(
      ["/assets/base-x.js", "/assets/index-novo.css", "/assets/index-novo.js"]);
    expect(amb.pedidos).not.toContain("/assets/inter-cyrillic.woff2");

    app.set("/assets/index-velho.js", new Response("velho"));                  // sobra de um deploy anterior
    app.set("/assets/inter-latin.woff2", new Response("fonte"));               // fonte que a página usou: fica
    await amb.disparar("fetch", { request: { method: "GET", mode: "navigate", url: `${BASE_URL}/` } });
    expect(app.has("/assets/index-velho.js")).toBe(false);
    expect(app.has("/assets/inter-latin.woff2")).toBe(true);
    expect(app.has("/assets/base-x.js")).toBe(true);
  });

  it("sem manifesto (ou manifesto estranho) não apaga nada", async () => {
    const amb = ambiente({ "/": "<html>", "/manifesto-app.json": "{}" });
    await amb.disparar("install");
    const app = amb.lojas.get("sentinela-app-v1");
    app.set("/assets/index-velho.js", new Response("velho"));
    await amb.disparar("fetch", { request: { method: "GET", mode: "navigate", url: `${BASE_URL}/` } });
    expect(app.has("/assets/index-velho.js")).toBe(true);
  });
});
