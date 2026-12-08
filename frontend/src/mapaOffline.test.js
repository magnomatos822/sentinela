// Modo Rua · mapa offline (crise/public/rua/mapa-offline.js e o roteamento no crise/public/sw.js).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CACHE_MAPA, ESTILO, LIMITE_PECAS, ZOOM_MAX, avisoRede, baixarMapa, chavePeca, lerMeta, mapaVelho, pecasDaArea, planoDaArea,
  recursosDoEstilo } from "../../crise/public/rua/mapa-offline.js";
import { renderMapaOffline } from "../../crise/public/rua/telas.js";

const CASA = { lat: -3.7171, lon: -38.5359 };
const AGORA = Date.parse("2026-11-20T15:00:00Z");
const ESTILO_FALSO = {
  sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  sprite: "https://tiles.openfreemap.org/sprites/ofm_f384/ofm",
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  layers: [{ id: "a", layout: { "text-font": ["Noto Sans Regular"] } }, { id: "b", layout: { "text-font": ["Noto Sans Bold"] } },
    { id: "c", layout: { "text-font": ["Noto Sans Regular"] } }, { id: "d", layout: {} }],
};
const TILEJSON = { tiles: ["https://tiles.openfreemap.org/planet/20261115_001001_pt/{z}/{x}/{y}.pbf"] };

afterEach(() => localStorage.clear());

describe("área e limites da OpenFreeMap", () => {
  it("peças do zoom 0 ao 14 cobrindo ~15 km da casa, bem abaixo de 3.000", () => {
    const p = pecasDaArea(CASA);
    expect(p[0]).toEqual({ z: 0, x: 0, y: 0 });
    expect(Math.max(...p.map((x) => x.z))).toBe(ZOOM_MAX);
    expect(p.length).toBeGreaterThan(100);
    expect(p.length).toBeLessThan(LIMITE_PECAS);
    const plano = planoDaArea(CASA);
    expect(plano).toMatchObject({ raioKm: 15, zMax: 14 });
    expect(plano.estimativaMB).toBeGreaterThan(0);
  });

  it("perto dos polos (peças pequenas) o plano reduz o zoom até caber", () => {
    const plano = planoDaArea({ lat: 70, lon: 25 }, 60);
    expect(plano.pecas.length).toBeLessThanOrEqual(LIMITE_PECAS);
  });

  it("chave da peça tira a versão semanal; o service worker usa a mesma regra", () => {
    const u = "https://tiles.openfreemap.org/planet/20261115_001001_pt/14/6154/8364.pbf";
    expect(chavePeca(u)).toBe("https://tiles.openfreemap.org/planet/_/14/6154/8364.pbf");
    expect(chavePeca("https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf")).toBe("https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf");
    const sw = readFileSync(resolve(process.cwd(), "../crise/public/sw.js"), "utf8");   // vitest roda em frontend/
    const fonte = sw.match(/const chavePeca = \(u\) => \{[\s\S]*?\n\};/)[0];
    const doSw = new Function(`${fonte}; return chavePeca;`)();
    expect(doSw(u)).toBe(chavePeca(u));
  });

  it("versão nova de um service worker não apaga o mapa offline nem os caches do outro (mesma origem)", async () => {
    // no servidor proprio, painel (/) e crise/Modo Rua (/crise/) dividem a origem e, portanto, o Cache Storage
    const atuais = ["sentinela-app-v1", "sentinela-api-v1", "sentinela-arquivos", "sentinela-dados", CACHE_MAPA, "outro-site-qualquer"];
    const ativar = async (arquivo, guardados) => {
      const sw = readFileSync(resolve(process.cwd(), arquivo), "utf8");   // vitest roda em frontend/
      const ouvintes = {};
      const caches = { keys: async () => [...guardados], delete: async (k) => guardados.delete(k), open: async () => ({ match: async () => undefined }) };
      const self = { addEventListener: (t, f) => { ouvintes[t] = f; }, registration: { scope: "https://x/" }, location: { origin: "https://x" },
        clients: { claim: async () => {}, matchAll: async () => [] } };
      new Function("self", "caches", "fetch", sw)(self, caches, () => Promise.reject(new Error("sem rede")));
      let espera;
      ouvintes.activate({ waitUntil: (p) => { espera = p; } });
      await espera;
      return [...guardados].sort();
    };
    expect(await ativar("../crise/public/sw.js", new Set([...atuais, "crise-v1", "crise-v2"]))).toEqual([...atuais].sort());
    expect(await ativar("public/sw.js", new Set([...atuais, "sentinela-app-v0"]))).toEqual([...atuais].sort());
  });

  it("recursos do estilo: TileJSON, sprites 1x/2x e a faixa latina de cada fonte usada", () => {
    expect(recursosDoEstilo(ESTILO_FALSO)).toEqual([
      "https://tiles.openfreemap.org/planet",
      "https://tiles.openfreemap.org/sprites/ofm_f384/ofm.json", "https://tiles.openfreemap.org/sprites/ofm_f384/ofm.png",
      "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.json", "https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.png",
      "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf", "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf"]);
  });

  it("aviso de dados móveis ou economia de dados", () => {
    expect(avisoRede({ saveData: true })).toMatch(/economia de dados/);
    expect(avisoRede({ type: "cellular" })).toMatch(/dados móveis/);
    expect(avisoRede({ type: "wifi", effectiveType: "4g" })).toBeNull();
    expect(avisoRede(undefined)).toBeNull();
  });
});

/** caches e fetch falsos: guarda o que foi pedido, conta pedidos simultaneos. */
function ambiente({ falharPeca = () => false } = {}) {
  const guardado = new Map();
  let simultaneos = 0, pico = 0;
  const pedidos = [];
  const caches_ = {
    open: async () => ({ put: async (k, r) => guardado.set(String(k), r), match: async (k) => guardado.get(String(k)) }),
    delete: async () => guardado.clear(),
  };
  const fetch_ = async (url, opts = {}) => {
    pedidos.push(url);
    if (opts.signal?.aborted) throw new DOMException("cancelado", "AbortError");
    simultaneos++; pico = Math.max(pico, simultaneos);
    await new Promise((r) => setTimeout(r, 1));
    simultaneos--;
    if (url === ESTILO) return new Response(JSON.stringify(ESTILO_FALSO));
    if (url.endsWith("/planet")) return new Response(JSON.stringify(TILEJSON));
    if (/\/\d+\/\d+\/\d+\.pbf$/.test(url) && falharPeca(url)) return new Response("", { status: 503 });
    return new Response(new Uint8Array(1000));
  };
  return { guardado, pedidos, caches_, fetch_, pico: () => pico };
}

describe("baixar o mapa", () => {
  it("baixa estilo, recursos e peças (no máximo 4 por vez), guarda sem versão e grava a meta", async () => {
    const a = ambiente();
    const progresso = [];
    const meta = await baixarMapa(CASA, { fetch_: a.fetch_, caches_: a.caches_, progresso: (p) => progresso.push(p), agora: AGORA });
    const total = planoDaArea(CASA).pecas.length;
    expect(meta).toMatchObject({ raioKm: 15, zMax: 14, pecas: total, falhas: 0, em: AGORA, centro: { lat: -3.72, lon: -38.54 } });
    expect(a.pico()).toBeLessThanOrEqual(4);
    expect(a.guardado.has(ESTILO)).toBe(true);
    expect([...a.guardado.keys()].some((k) => k.startsWith("https://tiles.openfreemap.org/planet/_/14/"))).toBe(true);
    expect([...a.guardado.keys()].some((k) => k.includes("20261115"))).toBe(false);
    expect(progresso.at(-1)).toMatchObject({ feitas: total, total });
    expect(lerMeta()).toEqual(meta);
    expect(CACHE_MAPA).toBe("sentinela-mapa");
  });

  it("peça que falha é contada (atualizar tenta de novo); cancelar interrompe sem gravar meta", async () => {
    const a = ambiente({ falharPeca: (u) => u.includes("/14/") });
    const meta = await baixarMapa(CASA, { fetch_: a.fetch_, caches_: a.caches_, agora: AGORA });
    expect(meta.falhas).toBeGreaterThan(0);
    localStorage.clear();
    const ctl = new AbortController();
    const b = ambiente();
    const promessa = baixarMapa(CASA, { fetch_: b.fetch_, caches_: b.caches_, sinal: ctl.signal,
      progresso: (p) => { if (p.feitas >= 10) ctl.abort(); } });
    await expect(promessa).rejects.toMatchObject({ name: "AbortError" });
    expect(lerMeta()).toBeNull();
  });
});

describe("tela do mapa offline (Ajustes)", () => {
  const raizDe = (mapa, extra = {}) => {
    const g = document.createElement("section");
    renderMapaOffline({ r: { rua: { casa: CASA } }, agora: AGORA, online: true, mapa, ...extra }, g);
    return g;
  };
  it("sem mapa: estimativa e botão de baixar; offline o botão fica desligado", () => {
    const g = raizDe({ meta: null });
    expect(g.textContent).toMatch(/Sem mapa guardado/);
    expect(g.textContent).toMatch(/~15 km em volta da casa, \d+ peças \(estimativa de \d+ MB\)\. Fonte: OpenFreeMap\./);
    expect(g.querySelector('[data-acao="mapa-baixar"]').textContent).toBe("Baixar mapa da casa");
    expect(raizDe({ meta: null }, { online: false }).querySelector('[data-acao="mapa-baixar"]').disabled).toBe(true);
  });
  it("baixando: progresso e cancelar; guardado velho sugere atualizar", () => {
    const g = raizDe({ baixando: { feitas: 40, total: 300, bytes: 2 * 1048576 } });
    expect(g.querySelector(".mapa-progresso").textContent).toBe("Baixando: 40 de 300 peças (2,0 MB)");
    expect(g.querySelector('[data-acao="mapa-cancelar"]')).toBeTruthy();
    const meta = { pecas: 280, bytes: 9 * 1048576, raioKm: 15, em: AGORA - 100 * 86400000, falhas: 0 };
    expect(mapaVelho(meta, AGORA)).toBe(true);
    const h = raizDe({ meta });
    expect(h.textContent).toMatch(/Tem mais de 3 meses/);
    expect([...h.querySelectorAll(".bt")].map((b) => b.textContent)).toEqual(["Atualizar mapa", "Apagar mapa"]);
  });
});
