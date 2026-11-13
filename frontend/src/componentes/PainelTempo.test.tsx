import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { tempoCard } from "../teste/tempo";
import { diaSemana, PainelTempo } from "./PainelTempo";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("PainelTempo", () => {
  it("agora, motivos, graficos da janela, 7 dias e UV", () => {
    const { container } = render(<PainelTempo dados={tempoCard()} erro={null} detalhes={[]} />);
    expect(container.querySelector(".diagnostico")?.textContent).toBe("Atenção: chuva de até 60 mm prevista (amanhã).");
    expect(container.querySelector(".tempo-temp")?.textContent).toBe("29 °C");
    expect(screen.getByText("Parcialmente nublado", { selector: ".tempo-cond" })).toBeTruthy();
    expect(screen.getByText("sensação 33 °C")).toBeTruthy();
    expect(screen.getByText("rajada 32 · de L (100°)")).toBeTruthy();       // vento informado de onde vem
    expect([...container.querySelectorAll(".grafico-tit")].map((t) => t.textContent)).toEqual(
      ["Temperatura (°C) · 24 h atrás até 24 h à frente", "Chance de chuva (%)", "Chuva (mm por hora)", "Vento (km/h)"]);
    const dias = [...container.querySelectorAll(".tempo-dia")];
    expect(dias).toHaveLength(7);
    expect(dias[0].querySelector(".rot")?.textContent).toBe("Hoje");
    expect(dias[1].textContent).toContain("chuva 18 mm · 80%");
    expect(dias[1].getAttribute("title")).toBe("Chuva moderada");
    expect(screen.getByText("Amanhã: máximo 9 (Muito alto)")).toBeTruthy();  // UV veio do card Saude
    expect(screen.queryByText(/posição aproximada/)).toBeNull();                  // com ponto escolhido, sem a ressalva
  });

  it("Agora sem graficos, sem chuva medida, posicao padrao e reserva", () => {
    localStorage.setItem("sentinela.janela", "agora");
    const seco = tempoCard({ motivos: [], nivel: 0, serie: tempoCard().serie.map((p) => ({ ...p, chuva: 0 })) });
    const { container } = render(<ProvedorJanela><PainelTempo dados={seco} erro={null} detalhes={[]} padrao /></ProvedorJanela>);
    expect(container.querySelector(".serie")).toBeNull();
    expect(container.querySelector(".diagnostico")).toBeNull();
    expect(screen.getByText(/posição aproximada: permita a localização/)).toBeTruthy();
    cleanup();
    localStorage.setItem("sentinela.janela", "7d");
    const r = render(<ProvedorJanela><PainelTempo dados={seco} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect([...r.container.querySelectorAll(".grafico-tit")].map((t) => t.textContent)).toEqual(
      ["Temperatura (°C) · 7 dias atrás até 7 à frente", "Chance de chuva (%)", "Vento (km/h)"]);   // sem chuva: sem grafico de mm
    cleanup();
    render(<PainelTempo dados={null} erro="HTTP 502" detalhes={[{ t: "Agora: 29 °C", u: null }]} />);
    expect(screen.getByText("tempo para sua localização indisponível (HTTP 502) · mostrando a última coleta")).toBeTruthy();
  });

  it("dia da semana pela data do local", () => {
    expect(diaSemana("2026-11-10", 0)).toBe("Hoje");
    expect(diaSemana("2026-11-11", 1)).toBe("Amanhã");
    expect(diaSemana("2026-11-12", 2)).toBe("qui, 12");
  });
});
