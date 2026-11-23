// Mapas (M1): marcador com a forma do nivel, legenda padrao e fundo que acompanha o tema do sistema.
import { act, cleanup, render } from "@testing-library/react";
import L from "leaflet";
import { afterEach, describe, expect, it, vi } from "vitest";
import { desenharAvisos, desenharDesastres, iconeNivel } from "./camadas";
import { LEGENDA, LegendaMapa } from "./componentes/LegendaMapa";
import { criarMapa } from "./mapaBase";
import { avisos, aviso } from "./teste/avisos";
import { riscosCard } from "./teste/blocos";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const mapa = () => {
  const div = document.createElement("div");
  document.body.appendChild(div);
  const m = criarMapa(div);
  m.setView([-3.72, -38.54], 8);
  return { m, div, g: L.layerGroup().addTo(m) };
};

describe("marcadores com a forma do nível", () => {
  it("ícone leva a classe do nível e o desenho da forma (losango para Alerta)", () => {
    const i = iconeNivel(2).options;
    expect(i.className).toBe("icone-nivel n2");
    expect((i.html as HTMLElement).querySelector("path")?.getAttribute("d")).toMatch(/^M12 2l10 10/);
  });

  it("GDACS vermelho: símbolo do tipo com o octógono de Perigo no canto; aviso que atinge ganha a forma no centro", () => {
    const { m, div, g } = mapa();
    desenharDesastres(g, riscosCard().desastres!.perto, L.latLngBounds([[-3.72, -38.54]]));
    expect(div.querySelector(".icone-risco.risco-seca .selo-nivel.n3")).toBeTruthy();   // fixture: seca (DR) vermelha
    desenharAvisos(g, avisos({ ativos: [aviso({ grau: 2 })], proximos: [] }), L.latLngBounds([[-3.72, -38.54]]));
    expect(div.querySelectorAll(".icone-nivel.n2").length).toBe(1);
    m.remove();
  });
});

describe("legenda padrão e tema", () => {
  it("legenda com formas de nível e símbolos", () => {
    const { container } = render(<LegendaMapa itens={[...LEGENDA.niveis, LEGENDA.voce]} nota="anel" />);
    expect([...container.querySelectorAll(".leg-item")].map((x) => x.textContent)).toEqual(["Atenção", "Alerta", "Perigo", "você"]);
    expect(container.querySelector(".leg-nivel.n3 .ic-nivel")).toBeTruthy();
  });

  it("o fundo troca de claro para escuro junto com o sistema", async () => {
    let escuro = false;
    const ouvintes: (() => void)[] = [];
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: escuro && q.includes("dark"), media: q,
      addEventListener: (_: string, f: () => void) => ouvintes.push(f), removeEventListener: () => {} }));
    const { m, div } = mapa();
    await act(async () => {});
    const urls = () => [...div.querySelectorAll("img.leaflet-tile")].map((t) => t.getAttribute("src") ?? "");
    expect(urls().some((u) => u.includes("World_Light_Gray_Base"))).toBe(true);
    escuro = true;
    ouvintes.forEach((f) => f());
    await act(async () => {});
    expect(urls().some((u) => u.includes("World_Dark_Gray_Base"))).toBe(true);
    m.remove();
  });
});
