import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { infraCard, saudeCard } from "../teste/blocos";
import { PainelConectividade } from "./PainelConectividade";
import { PainelInfra } from "./PainelInfra";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("PainelInfra", () => {
  it("energia com gráfico e energia armazenada; água com agregado e medição antiga marcada", () => {
    const { container } = render(<ProvedorJanela><PainelInfra dados={infraCard()} erro={null} /></ProvedorJanela>);
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(["Energia elétrica (ONS)", "Água: reservatórios (ANA)"]);
    expect(screen.getByText("97%")).toBeTruthy();
    expect(screen.getByText(/^Ceará: 3\.823 MW verificados · 3\.931 MW programados/)).toBeTruthy();
    expect(screen.getByText(/^Carga \(MW\) · 24 h atrás/)).toBeTruthy();
    expect(container.querySelector(".amb-txt b")?.textContent).toBe("60%");
    expect(screen.getByText(/−?-5,9 p\.p\. em 30 dias/)).toBeTruthy();
    expect(screen.getByText("57%")).toBeTruthy();
    const linhas = [...container.querySelectorAll(".tab-estoque")].map((l) => l.textContent);
    expect(linhas[0]).toBe("Pacoti61%30 km · 380 hm³10/11/2026");
    expect(container.querySelectorAll(".tab-estoque")[1].querySelector(".var-queda")?.textContent).toBe("15%");
    expect(linhas[2]).toContain("medição antiga: 01/03/2025");
    expect(screen.getByText(/1 com medição antiga ficam fora/)).toBeTruthy();
  });

  it("queda, subsistema, ONS parado, cópia da ANA e fora do Brasil", () => {
    const b = infraCard();
    const d = infraCard({ nivel: 2, motivos: ["carga de energia (Nordeste) em 64% da programada, queda repentina: possível apagão regional (ONS)"],
      energia: { ...b.energia!, area: "NE", area_nome: "Nordeste", uf: "PE", por_subsistema: true, queda: 2, razao_pct: 64, parado: true, atraso_h: 3 },
      agua: { ...b.agua!, copia_de: "2026-11-10T12:00:00+00:00" } });
    const { container } = render(<ProvedorJanela><PainelInfra dados={d} erro={null} /></ProvedorJanela>);
    expect(container.querySelector(".diagnostico")?.className).toContain("n2");
    expect(container.querySelector(".saude-nivel")?.textContent).toBe("queda repentina");
    expect(screen.getByText("O ONS não publica série da sua UF (PE): mostra o subsistema Nordeste.")).toBeTruthy();
    expect(screen.getByText("ONS sem atualizar há 3 h.")).toBeTruthy();
    expect(screen.getByText(/^A ANA está sem dados agora: mostrando a última cópia/)).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><PainelInfra dados={infraCard({ energia: { cobertura: false }, agua: { cobertura: false } })} erro={null} /></ProvedorJanela>);
    expect(screen.getAllByText("Fonte não cobre sua região: ONS e ANA cobrem só o Brasil.").length).toBe(2);
    cleanup();
    render(<ProvedorJanela><PainelInfra dados={infraCard({ energia: null, erros: { energia: "indisponível (TimeoutError)" } })} erro={null} /></ProvedorJanela>);
    expect(screen.getByText("Fonte indisponível (TimeoutError)")).toBeTruthy();
  });

  it("card de conectividade abre com os serviços essenciais e link para o card de origem", () => {
    const { container } = render(<ProvedorJanela>
      <PainelConectividade dados={null} erro={null} detalhes={[]} infra={infraCard()} saude={saudeCard()} ancora={(k) => (k === "saude" ? "#sec-05" : null)} />
    </ProvedorJanela>);
    const itens = [...container.querySelectorAll(".saude-hoje li")];
    expect(itens.map((l) => l.querySelector("b")?.textContent)).toEqual(["Energia elétrica", "Água (reservatórios)", "Internet na sua região", "Farmácia municipal (SUS)"]);
    expect(itens[3].querySelector("a")?.getAttribute("href")).toBe("#sec-05");
    expect(itens[2].className).toContain("nx");                      // sem medida de conectividade ainda
    expect(screen.getByText("Internet")).toBeTruthy();
  });
});
