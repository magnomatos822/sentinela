import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { saudeCard } from "../teste/blocos";
import { posicaoAqi } from "./blocosAmbiente";
import { PainelSaude } from "./PainelSaude";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("PainelSaude", () => {
  it("ar, surtos (seu país em destaque), UV e janela de 24 h", () => {
    const { container } = render(<PainelSaude dados={saudeCard()} erro={null} detalhes={[]} />);
    expect(container.querySelector(".diagnostico")?.textContent).toBe("Atenção: surto recente no seu país (OMS): Dengue - Brazil.");
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      ["Qualidade do ar", "Surtos de doenças (OMS)", "Radiação UV"]);
    expect(screen.getByText("Moderado")).toBeTruthy();                        // categoria sempre em texto
    expect(screen.getByText("250 µg/m³ · 250% OMS")).toBeTruthy();
    expect(screen.getByText("1 boletim(ns) recente(s) sobre Brasil")).toBeTruthy();
    const itens = [...container.querySelectorAll(".amb-lista li")];
    expect(itens[0].className).toBe("recente");
    expect(itens[0].textContent).toContain("Dengue - Brazil · seu país");
    expect(screen.getByText("Dengue - Brazil").getAttribute("href")).toBe("https://www.who.int/d/1");
    expect(screen.getByText("AQI (EUA) · 24 h atrás até 24 h à frente")).toBeTruthy();
    expect(screen.getByText("Amanhã: máximo 9 (Muito alto)")).toBeTruthy();
  });

  it("pólen, fonte fora, API fora e Agora sem gráfico", () => {
    const base = saudeCard();
    render(<PainelSaude dados={saudeCard({ ar: { ...base.ar!, polen: [{ nome: "Bétula", valor: 12 }] }, erros: { surtos: "indisponível (HTTPError)" } })}
      erro={null} detalhes={[]} />);
    expect(screen.getByText("12 grãos/m³")).toBeTruthy();
    expect(screen.getByText("Fonte indisponível (HTTPError)")).toBeTruthy();
    cleanup();
    render(<PainelSaude dados={null} erro="HTTP 502" detalhes={[{ t: "PM2.5 10 µg/m³", u: null }]} />);
    expect(screen.getByText("saúde para sua localização indisponível (HTTP 502) · mostrando a última coleta")).toBeTruthy();
    cleanup();
    localStorage.setItem("sentinela.janela", "agora");
    const { container } = render(<ProvedorJanela><PainelSaude dados={saudeCard()} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(container.querySelector(".serie")).toBeNull();
    expect(screen.getByText(/Pico previsto nas próximas 48 h/)).toBeTruthy();
  });

  it("posição do AQI na escala de segmentos iguais", () => {
    expect(posicaoAqi(0)).toBe(0);
    expect(posicaoAqi(50)).toBeCloseTo(1 / 6, 5);
    expect(posicaoAqi(125)).toBeCloseTo((2 + 24 / 49) / 6, 5);
    expect(posicaoAqi(900)).toBe(1);
  });
});
