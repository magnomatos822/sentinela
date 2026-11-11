import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { riscosCard } from "../teste/blocos";
import { contarPorDia } from "./BarrasDia";
import { PainelRiscos } from "./PainelRiscos";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("PainelRiscos", () => {
  it("desastres perto e no mundo, sismos, focos e rios", () => {
    const { container } = render(<PainelRiscos dados={riscosCard()} erro={null} detalhes={[]} />);
    expect(container.querySelector(".diagnostico")?.className).toContain("n2");
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      ["Desastres perto de você (GDACS)", "Sismos", "Focos de incêndio", "Rios e cheias"]);
    const perto = container.querySelector("li.risco-vermelho")!;
    expect(perto.textContent).toBe("VERMELHO · Seca · você está na área · Brazil · GDACS");
    expect(screen.getByText("No mundo: 1 alerta(s) laranja/vermelho")).toBeTruthy();
    const links = [...container.querySelectorAll(".amb-lista a")].map((a) => a.getAttribute("href"));
    expect(links).not.toContain("javascript:alert(1)");                       // link perigoso vira texto
    expect(screen.getByText("1 nas últimas 24 h · 1 em 7 dias (≥ M2.5, até 300 km)")).toBeTruthy();
    expect(screen.getByText(/Inativo: defina FIRMS_MAP_KEY/)).toBeTruthy();
    expect(screen.getByText(/Pico previsto 420\.0 m³\/s em 12\/11 · 3\.2× a mediana/)).toBeTruthy();
  });

  it("nada perto, rio fora do modelo, focos ativos e 7 dias", () => {
    const base = riscosCard();
    localStorage.setItem("sentinela.janela", "7d");
    render(<ProvedorJanela><PainelRiscos dados={riscosCard({ rios: null, sismos: [],
      desastres: { ...base.desastres!, perto: [], mundo: [], mundo_total: 0 },
      fogo: { ativo: true, focos: 3, mais_perto_km: 4.2, lista: [], satelites: ["VIIRS NOAA-21", "VIIRS NOAA-20"],
        ultima_deteccao: "2026-11-10T17:20:00+00:00", por_dia: [{ dia: "2026-11-09", focos: 2 }, { dia: "2026-11-10", focos: 3 }] },
      motivos: [], nivel: 0 })} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.getByText("Nenhum evento do GDACS na sua área nem a até 500 km.")).toBeTruthy();
    expect(screen.getByText("Fora da rede de rios do modelo.")).toBeTruthy();
    expect(screen.getByText("3 foco(s) a até 25 km nas últimas 24 h · mais perto a 4.2 km")).toBeTruthy();
    expect(screen.getByText("Focos por dia (UTC) · 7 dias")).toBeTruthy();
  });
});

describe("contagem por dia", () => {
  it("conta pela data local, terminando hoje, com zeros", () => {
    const agora = Date.parse("2026-11-10T15:00:00Z"); // 12:00 em UTC-3
    const dias = contarPorDia(["2026-11-10T02:00:00Z", "2026-11-09T12:00:00Z", "2026-11-09T13:00:00Z", "2026-10-01T00:00:00Z"], 3, agora);
    expect(dias).toEqual([{ dia: "2026-11-08", valor: 0 }, { dia: "2026-11-09", valor: 3 }, { dia: "2026-11-10", valor: 0 }]);
  });
});
