// Esqueleto do painel (carregamento inicial e Reserva dos cards) e o movimento do CSS.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import css from "../tema.css?raw";
import { Reserva } from "./blocosAmbiente";
import { Esqueleto } from "./Esqueleto";

afterEach(cleanup);

describe("esqueleto do painel", () => {
  it("um só status com o texto; o resto é enfeite escondido e no molde da tela real", () => {
    const { container } = render(<Esqueleto erro={null} />);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe("INICIANDO VARREDURA");
    expect(container.querySelector(".app")?.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelectorAll(".vg-cabine .vg-col")).toHaveLength(3);               // as mesmas classes de grade do painel
    expect(container.querySelector(".vg-resumo")).toBeTruthy();
    for (const e of container.querySelectorAll(".esqueleto")) expect(e.getAttribute("aria-hidden")).toBe("true");
    expect([...container.querySelectorAll("[aria-hidden=true]")].every((e) => e.textContent === "")).toBe(true);
  });

  it("sem backend, o texto diz o erro", () => {
    render(<Esqueleto erro="primeira coleta em andamento" />);
    expect(screen.getByRole("status").textContent).toBe("AGUARDANDO BACKEND · primeira coleta em andamento");
  });

  it("Reserva: barras só enquanto busca; com erro, só o texto", () => {
    const busca = render(<Reserva erro={null} detalhes={[]} oque="riscos naturais" />).container;
    expect(busca.querySelectorAll(".esq-linhas .esqueleto")).toHaveLength(3);
    expect(busca.textContent).toContain("buscando riscos naturais para sua localização…");
    cleanup();
    const erro = render(<Reserva erro="HTTP 500" detalhes={[]} oque="riscos naturais" />).container;
    expect(erro.querySelector(".esq-linhas")).toBeNull();
    expect(erro.textContent).toContain("indisponível (HTTP 500)");
  });
});

describe("movimento no CSS", () => {
  it("prefers-reduced-motion desliga animação e transição", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation:none!important;transition:none!important\}\}/);
  });
  it("alarme novo pulsa 3 vezes e para (nada infinito além do brilho do esqueleto)", () => {
    expect(css).toMatch(/\.vg-motivo\.novo \.vg-novo,\.bs-novos\{animation:alarme 1\.2s ease-out 3\}/);
    const infinitos = [...css.matchAll(/animation:\s*(\w+)[^;}]*infinite/g)].map((m) => m[1]).sort();
    expect(infinitos).toEqual(["brilho", "pulsa"]);   // esqueleto (acaba com o dado) e o marcador "voce" do mapa
  });
  it("entrada só na classe .entrada e curta (≤ 200 ms)", () => {
    expect(css).toMatch(/\.visao\.entrada \.vg-resumo,\.visao\.entrada \.vg-col\{animation:entra \.18s ease-out both\}/);
  });
});
