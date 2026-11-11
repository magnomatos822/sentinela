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

const ancora = (chave: string) => ({ clima: "#sec-02", riscos: "#sec-04" })[chave] ?? null;

describe("PainelSaude", () => {
  it("recomendações por grupo com link para o card de origem, e blocos integrados", () => {
    const { container } = render(<PainelSaude dados={saudeCard()} erro={null} detalhes={[]} ancora={ancora} />);
    expect(container.querySelector(".diagnostico")?.textContent).toBe("Atenção: surto recente no seu país (OMS): Dengue - Brazil.");
    const grupos = [...container.querySelectorAll(".saude-grupos > div")];
    expect(grupos.map((g) => g.querySelector(".rot")?.textContent)).toEqual(
      ["Todos", "Grupos sensíveis (crianças, idosos, gestantes, doença respiratória ou cardíaca)"]);
    const recs = [...grupos[0].querySelectorAll("li.rec")];
    expect(recs[0].className).toBe("rec n1");
    expect(recs[1].textContent).toBe("Calor moderado: beba água ao longo do dia e evite sol e esforço das 10h às 16h. · Open-Meteo · ver Tempo");
    expect(recs[1].querySelector("a")?.getAttribute("href")).toBe("#sec-02");
    expect(recs[0].querySelector("a")).toBeNull();                                   // recomendacao do proprio card: sem link
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      ["Hoje para sua saúde", "Qualidade do ar", "Calor e frio", "Doenças por mosquito", "Vírus respiratórios", "Surtos de doenças (OMS)"]);
    expect(screen.getByText("Sensação máxima 35 °C (10/11)")).toBeTruthy();
    expect(screen.getByText("Noite mais quente: mínima de 25 °C (11/11)")).toBeTruthy();
    expect(screen.getByText("detalhes em Tempo").getAttribute("href")).toBe("#sec-02");
    expect(screen.getByText("Fortaleza · semana epidemiológica 44/2026 (dados semanais, InfoDengue)")).toBeTruthy();
    const linhas = [...container.querySelectorAll(".tab-lin")].map((l) => l.textContent);
    expect(linhas).toEqual(["Dengue" + "baixo" + "91 casos est." + "3.5/100 mil" + "Rt 0.89",
      "Chikungunya" + "atenção" + "7 casos est." + "0.3/100 mil" + "Rt 1.10"]);
    expect(container.querySelector(".saude-nivel.id-2")?.textContent).toBe("atenção");
    expect(screen.getByText("Zika: sem dados do InfoDengue para o município.")).toBeTruthy();
    expect(screen.getByText("Influenza em 2.3% dos testes (semana 43/2026) · estável · VSR 107 caso(s)")).toBeTruthy();
    expect([...container.querySelectorAll(".grafico-tit")].map((t) => t.textContent)).toEqual([
      "AQI (EUA) · 24 h atrás até 24 h à frente", "Dengue · casos estimados por semana · últimas 12 semanas",
      "Influenza · % de testes positivos · Brasil"]);
    expect(screen.getByText(/pólen: o modelo só cobre a Europa\. Orientação geral de saúde pública/)).toBeTruthy();
  });

  it("fora do Brasil, sem recomendações, fumaça e janela Agora sem gráficos", () => {
    localStorage.setItem("sentinela.janela", "agora");
    const dados = saudeCard({ recomendacoes: [], motivos: [], nivel: 0,
      mosquitos: { cobertura: false, municipio: null, doencas: [], sem_dados: [] },
      respiratorios: { cobertura: false, pais: "Portugal", semanas: [], tendencia: null, ultima: null },
      fumaca: { provavel: true, incendio_km: 6.1, pm25: 48 } });
    const { container } = render(<ProvedorJanela><PainelSaude dados={dados} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.getByText("Sem alertas de saúde para hoje.")).toBeTruthy();
    expect(screen.getByText("Fonte (InfoDengue) não cobre sua região: só municípios do Brasil.")).toBeTruthy();
    expect(screen.getByText("A FluNet (OMS) não tem dados recentes para Portugal.")).toBeTruthy();
    expect(screen.getByText("Fumaça provável: incêndio a 6 km e PM2.5 48 µg/m³.")).toBeTruthy();
    expect(container.querySelector(".serie")).toBeNull();
    expect(screen.queryByText("detalhes em Tempo")).toBeNull();                       // sem ancora (fora do App): sem link
  });

  it("pólen, fonte fora e reserva quando a API falha", () => {
    const base = saudeCard();
    render(<PainelSaude dados={saudeCard({ ar: { ...base.ar!, polen: [{ nome: "Bétula", valor: 12 }] }, surtos: null,
      erros: { surtos: "indisponível (HTTPError)" } })} erro={null} detalhes={[]} />);
    expect(screen.getByText("12 grãos/m³")).toBeTruthy();
    expect(screen.getByText("Fonte indisponível (HTTPError)")).toBeTruthy();
    expect(screen.queryByText(/pólen: o modelo só cobre a Europa/)).toBeNull();
    cleanup();
    render(<PainelSaude dados={null} erro="HTTP 502" detalhes={[{ t: "PM2.5 10 µg/m³", u: null }]} />);
    expect(screen.getByText("saúde para sua localização indisponível (HTTP 502) · mostrando a última coleta")).toBeTruthy();
  });

  it("posição do AQI na escala de segmentos iguais", () => {
    expect(posicaoAqi(0)).toBe(0);
    expect(posicaoAqi(50)).toBeCloseTo(1 / 6, 5);
    expect(posicaoAqi(125)).toBeCloseTo((2 + 24 / 49) / 6, 5);
    expect(posicaoAqi(900)).toBe(1);
  });
});
