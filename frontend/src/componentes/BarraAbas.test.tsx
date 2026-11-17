import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { estadoTeste } from "../teste/dados";
import { BarraAbas, maisAtencao } from "./BarraAbas";

afterEach(cleanup);

describe("barra de abas do celular", () => {
  it("visão geral, o contexto que mais pede atenção, contextos e Modo Rua", () => {
    const { container } = render(<BarraAbas estado={estadoTeste()} aba="sec-00" modoRua="#modo-rua" />);
    const abas = [...container.querySelectorAll(".aba")];
    // no exemplo, Notícias está em perigo (2) e ganha de Alertas oficiais (atenção, 1)
    expect(abas.map((a) => a.textContent)).toEqual(["Visão geral", "Notícias", "☰Contextos", "➜Modo Rua"]);
    expect(abas[0].getAttribute("aria-current")).toBe("page");
    expect(abas[1].getAttribute("href")).toBe("#sec-09");
    expect(abas[1].className).toContain("n2");
    expect(abas[3].getAttribute("href")).toBe("#modo-rua");
  });

  it("perigo ganha de atenção; tudo normal vira um rótulo sem link", () => {
    const e = estadoTeste();
    e.setores = e.setores.map((s) => (s.chave === "riscos" ? { ...s, nivel: 2 } : s));
    expect(maisAtencao(e)?.chave).toBe("riscos");
    const calmo = { ...e, setores: e.setores.map((s) => ({ ...s, nivel: s.nivel === null ? null : 0 })) } as typeof e;
    expect(maisAtencao(calmo)).toBeNull();
    const { container } = render(<BarraAbas estado={calmo} aba="sec-00" modoRua="/crise/rua/" />);
    expect(container.querySelector(".aba-calma")?.textContent).toBe("Tudo normal");
    expect(container.querySelector(".aba-calma")?.tagName).toBe("SPAN");
  });

  it("Contextos abre a lista completa com o nível de cada um e fecha ao trocar de aba", () => {
    const e = estadoTeste();
    const { container, rerender } = render(<BarraAbas estado={e} aba="sec-00" modoRua="#modo-rua" />);
    const bt = screen.getByRole("button", { name: /Contextos/ });
    expect(bt.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(bt);
    expect(bt.getAttribute("aria-expanded")).toBe("true");
    const itens = [...container.querySelectorAll(".abas-item")];
    expect(itens).toHaveLength(e.setores.length);
    expect(itens[0].textContent).toBe("Alertas oficiaisAtenção");
    expect(itens[4].textContent).toBe("SaúdeSem dados");
    rerender(<BarraAbas estado={e} aba="sec-02" modoRua="#modo-rua" />);
    expect(container.querySelector(".abas-lista")).toBeNull();
  });
});
