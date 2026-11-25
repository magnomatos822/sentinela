// Faixa de numeros no topo do card: apresentacao (forma e palavra de nivel so quando ha nivel) e posicao no Setor.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Faixa } from "../faixas";
import { ProvedorJanela } from "../janela";
import { riscosCard } from "../teste/blocos";
import { estadoTeste } from "../teste/dados";
import { FaixaNumeros } from "./FaixaNumeros";
import { Setor } from "./Setor";

afterEach(cleanup);
const faixa: Faixa = { numeros: [
  { rotulo: "Temperatura", valor: "36", unidade: "°C", detalhe: "nublado" },
  { rotulo: "Sismos em 24 h", valor: "2", nivel: 1, detalhe: "maior M4,8" },
  { rotulo: "Alertas GDACS perto", valor: "1", nivel: 3 },
  { rotulo: "Gasolina", prefixo: "R$", valor: "6,42" },
  { rotulo: "Dengue", valor: "transmissão sustentada", nivel: 0 },
] };

describe("faixa de números", () => {
  it("nada sem faixa; só a frase quando não há números", () => {
    expect(render(<FaixaNumeros faixa={null} />).container.innerHTML).toBe("");
    cleanup();
    const { container } = render(<FaixaNumeros faixa={{ numeros: [], aviso: "Fonte não cobre sua região." }} />);
    expect(container.querySelector(".faixa-numeros-aviso")?.textContent).toBe("Fonte não cobre sua região.");
    expect(container.querySelector("dl")).toBeNull();
    cleanup();
    expect(render(<FaixaNumeros faixa={{ numeros: [] }} />).container.innerHTML).toBe("");
  });

  it("rótulo, valor com prefixo e unidade, detalhe; peça sem nível fica neutra", () => {
    const { container } = render(<FaixaNumeros faixa={faixa} />);
    const pecas = [...container.querySelectorAll(".num-peca")];
    expect(pecas).toHaveLength(5);
    expect(pecas[0].querySelector(".num-rot")?.textContent).toBe("Temperatura");
    expect(pecas[0].querySelector(".num-val")?.textContent).toBe("36°C");
    expect(pecas[0].querySelector(".num-det")?.textContent).toBe("nublado");
    expect(pecas[0].className).toBe("num-peca");                                           // sem classe de nivel: sem cor
    expect(pecas[3].querySelector(".num-val")?.textContent).toBe("R$6,42");
    expect(pecas[3].querySelector(".num-det")).toBeNull();
    expect(container.querySelector("dl")?.getAttribute("aria-label")).toBe("Números do momento");
  });

  it("nível ≥ 1: forma, palavra e classe do nível; nível 0 ou ausente não ganha cor", () => {
    const { container } = render(<FaixaNumeros faixa={faixa} />);
    const [, atencao, perigo, , normal] = [...container.querySelectorAll(".num-peca")];
    expect(atencao.className).toContain("n1");
    expect(atencao.querySelector(".num-nivel .ic-nivel")).toBeTruthy();                    // forma, nunca so cor
    expect(atencao.querySelector(".num-nivel")?.textContent).toBe("Atenção");
    expect(atencao.querySelector(".num-det")?.textContent).toBe("Atenção" + "maior M4,8");
    expect(perigo.className).toContain("n3");
    expect(perigo.querySelector(".num-nivel")?.textContent).toBe("Perigo");
    expect(normal.className).not.toMatch(/n[0-3]/);
    expect(normal.querySelector(".num-nivel")).toBeNull();
  });

  it("valor textual longo ganha a classe 'longo' (não estoura a peça)", () => {
    const { container } = render(<FaixaNumeros faixa={faixa} />);
    expect([...container.querySelectorAll(".num-peca")].map((p) => p.classList.contains("longo"))).toEqual([false, false, false, false, true]);
  });
});

describe("faixa no card (Setor)", () => {
  it("vem depois do resumo e antes de 'Por que este nível' e dos blocos", () => {
    const setor = estadoTeste().setores.find((s) => s.chave === "riscos")!;
    const { container } = render(<ProvedorJanela><Setor setor={setor} riscos={{ dados: riscosCard({ niveis: { sismos: 1 } }), erro: null, ultimaResposta: null }} /></ProvedorJanela>);
    const filhos = [...container.querySelector(".card")!.children].map((e) => e.className.split(" ")[0]);
    expect(filhos.indexOf("res")).toBeLessThan(filhos.indexOf("faixa-numeros"));
    const painel = container.querySelector(".ambiente")!;
    expect(container.querySelector(".faixa-numeros")!.compareDocumentPosition(painel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector(".faixa-numeros .num-peca.n1 .num-nivel")?.textContent).toBe("Atenção");
  });

  it("card sem faixa (Notícias) não ganha o elemento", () => {
    const setor = estadoTeste().setores.find((s) => s.chave === "noticias")!;
    const { container } = render(<ProvedorJanela><Setor setor={setor} /></ProvedorJanela>);
    expect(container.querySelector(".faixa-numeros, .faixa-numeros-aviso")).toBeNull();
  });
});
