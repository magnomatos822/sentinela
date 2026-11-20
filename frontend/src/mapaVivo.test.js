// Mapa ao vivo do Modo Rua (crise/public/rua/mapa-vivo.js): a pe embutido no painel, dirigindo em tela cheia.
import { afterEach, describe, expect, it } from "vitest";
import { MapaVivo, zoomPara } from "../../crise/public/rua/mapa-vivo.js";

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); });

describe("mapa ao vivo: a pé e dirigindo", () => {
  it("encaixar move o mesmo elemento para o painel; soltar devolve para a tela cheia", () => {
    const v = new MapaVivo(document);
    const caixa = document.createElement("div");
    document.body.appendChild(caixa);
    v.encaixar(caixa);
    expect(v.el.parentNode).toBe(caixa);
    expect(v.el.className).toBe("mapa-vivo embutido");
    const mesmo = v.el;
    const outra = document.createElement("div");
    document.body.appendChild(outra);
    v.encaixar(outra);                     // painel redesenhado: o mapa muda de caixa, nao e recriado
    expect(v.el).toBe(mesmo);
    expect(v.el.parentNode).toBe(outra);
    v.soltar();
    expect(v.el.parentNode).toBe(document.body);
    expect(v.el.classList.contains("embutido")).toBe(false);
  });

  it("sem internet e sem mapa offline não liga; a pé o zoom é de quadra, sem inclinação", () => {
    const v = new MapaVivo(document);
    const antes = navigator.onLine;
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    expect(v.ligar("claro")).toBe(false);
    Object.defineProperty(navigator, "onLine", { value: antes, configurable: true });
    expect(zoomPara(0.35, -3.72, 380, 0)).toBeLessThan(zoomPara(0.35, -3.72, 380, 45));   // inclinado mostra mais longe
    expect(zoomPara(0.35, -3.72, 380, 0)).toBeGreaterThan(15.5);                         // a pe: zoom de quadra
  });
});
