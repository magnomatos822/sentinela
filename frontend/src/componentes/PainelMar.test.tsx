import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { marCosta } from "../teste/mar";
import { ProvedorJanela } from "../janela";
import { PainelMar, cardeal } from "./PainelMar";
import { dividir, dominioY, marcasRotuladas, passoRedondo } from "./SerieTempo";

afterEach(cleanup);

describe("PainelMar", () => {
  it("agora, marés, lua e três gráficos com a linha agora", () => {
    const { container } = render(<PainelMar dados={marCosta()} erro={null} detalhes={[]} />);
    expect([...container.querySelectorAll(".mar-med .rot")].map((e) => e.textContent)).toEqual(["Ondas", "Swell", "Vento", "Água", "Corrente", "Sol"]);
    expect(screen.getByText("período 6 s · de L (70°)")).toBeTruthy();         // onda: "de onde vem"
    expect(screen.getByText("para NO (310°)")).toBeTruthy();                    // corrente: "para onde vai"
    const setaOnda = container.querySelector(".mar-med .seta path")!;
    expect(setaOnda.getAttribute("transform")).toBe("rotate(250)");             // vem de 70°: aponta para 250°
    expect(screen.getByText("Lua nova")).toBeTruthy();
    expect(screen.getByText("Maré de sizígia (mais forte)")).toBeTruthy();
    expect(screen.getByText("2.36 m")).toBeTruthy();
    expect(container.querySelectorAll(".mare-lin")).toHaveLength(2);
    expect(container.querySelectorAll(".serie")).toHaveLength(3);
    expect(container.querySelectorAll(".serie .agora")).toHaveLength(3);
    expect(container.querySelectorAll(".serie .marca")).toHaveLength(2);        // preamar e baixa-mar rotuladas
    expect(container.querySelectorAll(".serie path.passado:not(.area)")).toHaveLength(5);  // 1 (maré) + 2 (ondas) + 2 (vento)
    expect(container.querySelectorAll(".serie path.area.passado")).toHaveLength(3);        // area so na primeira serie de cada grafico
    expect(screen.getByText(/tábua oficial/)).toBeTruthy();
  });

  it("motivos, interior e API fora", () => {
    render(<PainelMar dados={marCosta({ nivel: 2, motivos: ["ondas de até 4.2 m nas próximas 24 h"] })} erro={null} detalhes={[]} />);
    // "por que este nivel": selo do nivel e um motivo por linha
    expect(document.querySelector(".porque-cab .vg-estado")?.textContent).toBe("Alerta");
    expect(screen.getByText("Ondas de até 4.2 m nas próximas 24 h")).toBeTruthy();
    cleanup();
    render(<PainelMar dados={marCosta({ litoral: false })} erro={null} detalhes={[]} />);
    expect(screen.getByText("Longe do mar: este card não se aplica à sua localização.")).toBeTruthy();
    cleanup();
    render(<PainelMar dados={null} erro="HTTP 502" detalhes={[{ t: "Preamar 10/11 13:54", u: null }]} />);
    expect(screen.getByText("Preamar 10/11 13:54")).toBeTruthy();
  });

  it("tooltip do gráfico diz se é previsão", () => {
    const { container } = render(<PainelMar dados={marCosta()} erro={null} detalhes={[]} />);
    const alvo = container.querySelector(".serie rect.alvo")!;
    alvo.getBoundingClientRect = () => ({ left: 0, width: 600, top: 0, height: 180, right: 600, bottom: 180, x: 0, y: 0, toJSON() {} });
    fireEvent.pointerMove(alvo, { clientX: 590 });
    expect(screen.getByRole("status").textContent).toMatch(/Maré: -?\d\.\d m.*previsão/);
  });
});

describe("série temporal e direção", () => {
  it("cardeal", () => {
    expect([0, 44, 46, 90, 180, 225, 270, 359].map(cardeal)).toEqual(["N", "NE", "NE", "L", "S", "SO", "O", "N"]);
  });
  it("eixo y: zero quando não há negativo; abraça a maré negativa", () => {
    expect(dominioY([0.4, 1.9])).toEqual([0, 2, 1]);
    expect(dominioY([0, 100], 100)).toEqual([0, 100, 50]);   // porcentagem nao passa de 100 (sem teto iria a 150)
    expect(dominioY([0, 100])[1]).toBe(150);
    const [y0, y1] = dominioY([-1.04, 1.43]);
    expect(y0).toBeLessThanOrEqual(-1.04);
    expect(y1).toBeGreaterThanOrEqual(1.43);
    expect(passoRedondo(10)).toBe(2.5);
  });
  it("rótulos de marcas não se sobrepõem", () => {
    expect(marcasRotuladas([0, 30, 70, 100, 200], 64)).toEqual([true, false, true, false, true]);
    expect(marcasRotuladas([0, 90, 200], 64, ["10:00 +1.1", "16:00 -0.8", ""])).toEqual([true, true, false]); // texto vazio: so o ponto
    expect(marcasRotuladas([0, 70], 64, ["um rótulo bem comprido", "x"])).toEqual([true, false]);      // largura do texto conta
  });
  it("baía sem ondas mostra aviso em vez de gráfico vazio", () => {
    const base = marCosta();
    const { container } = render(<PainelMar dados={marCosta({ serie: base.serie.map((p) => ({ ...p, onda: null, swell: null })) })} erro={null} detalhes={[]} />);
    expect(screen.getByText(/Sem ondas no modelo para este ponto/)).toBeTruthy();
    expect(container.querySelectorAll(".serie svg")).toHaveLength(2);  // maré e vento continuam
  });
  it("passado e previsão compartilham o ponto de agora", () => {
    const pts = [0, 1, 2, 3].map((t) => ({ t, v: t }));
    const { passado, previsao } = dividir(pts, 1.5);
    expect(passado.map((p) => p.t)).toEqual([0, 1]);
    expect(previsao.map((p) => p.t)).toEqual([1, 2, 3]);
  });
});

describe("mar com janela", () => {
  afterEach(() => localStorage.clear());
  it("Agora: sem gráficos, com as próximas marés; 7 dias: título com o limite", () => {
    localStorage.setItem("sentinela.janela", "agora");
    const { container } = render(<ProvedorJanela><PainelMar dados={marCosta()} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(container.querySelector(".serie")).toBeNull();
    expect(container.querySelectorAll(".mare-lin")).toHaveLength(2);
    cleanup();
    localStorage.setItem("sentinela.janela", "7d");
    render(<ProvedorJanela><PainelMar dados={marCosta()} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.getByText("Maré · nível do mar (m) · 7 dias atrás até 7 à frente (limite da previsão)")).toBeTruthy();
  });
});
