// Tema comum (tokens.css) no painel web: copia identica a do Modo Rua e mapa claro/escuro como a pagina.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { criarMapa, temaEscuro } from "./mapaBase";

const ler = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const media = (escuro) => vi.fn((q) => ({ matches: escuro && q.includes("dark"), media: q }));

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.tema;
  document.body.textContent = "";
});

describe("tema comum", () => {
  it("frontend/src/tokens.css é cópia idêntica de crise/public/tokens.css", () => {
    // o Docker do frontend só enxerga frontend/: a cópia existe por isso e não pode divergir
    expect(ler("./tokens.css")).toBe(ler("../../crise/public/tokens.css"));
  });

  it("segue o sistema; data-tema na raiz fixa claro ou escuro", () => {
    vi.stubGlobal("matchMedia", media(false));
    expect(temaEscuro()).toBe(false);
    vi.stubGlobal("matchMedia", media(true));
    expect(temaEscuro()).toBe(true);
    document.documentElement.dataset.tema = "claro";
    expect(temaEscuro()).toBe(false);
    vi.stubGlobal("matchMedia", media(false));
    document.documentElement.dataset.tema = "escuro";
    expect(temaEscuro()).toBe(true);
  });

  it("mapa usa o cinza claro da Esri no tema claro", () => {
    vi.stubGlobal("matchMedia", media(false));
    const div = document.createElement("div");
    document.body.appendChild(div);
    const m = criarMapa(div);
    m.setView([-3.72, -38.54], 10);
    const tiles = [...div.querySelectorAll("img.leaflet-tile")].map((t) => t.getAttribute("src") ?? "");
    expect(tiles.some((s) => s.includes("/World_Light_Gray_Base/MapServer/tile/"))).toBe(true);
    expect(tiles.some((s) => s.includes("/World_Light_Gray_Reference/MapServer/tile/"))).toBe(true);
    expect(tiles.some((s) => s.includes("Dark_Gray"))).toBe(false);
    m.remove();
  });
});
