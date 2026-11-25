// Anatomia comum dos cards: posicao fixa dos blocos (o anormal so ganha selo), "Por que este nivel" com link para o
// bloco e "Fontes e metodo" por ultimo em todos os cards.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import css from "../tema.css?raw";
import { ProvedorLocalizacao } from "../localizacao";
import { avisos } from "../teste/avisos";
import { infraCard, riscosCard, saudeCard } from "../teste/blocos";
import { marCosta } from "../teste/mar";
import { tempoCard } from "../teste/tempo";
import { PainelAvisos } from "./PainelAvisos";
import { PainelInfra } from "./PainelInfra";
import { PainelMar } from "./PainelMar";
import { PainelRiscos } from "./PainelRiscos";
import { PainelSaude } from "./PainelSaude";
import { PainelTempo } from "./PainelTempo";

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });
const titulos = (c: HTMLElement) => [...c.querySelectorAll(".amb-bloco > summary")].map((t) => t.firstChild?.textContent);

describe("posição fixa: um bloco em Alerta não muda a ordem", () => {
  it("Riscos", () => {
    const ordem = titulos(render(<PainelRiscos dados={riscosCard()} erro={null} detalhes={[]} />).container);
    cleanup();
    const dados = riscosCard({ niveis: { rios: 2, desastres: 0 }, motivos_bloco: [{ bloco: "rios", nivel: 2, texto: "rio 3,2x a mediana" }],
      motivos: ["rio 3,2x a mediana"], nivel: 2 });
    const { container } = render(<PainelRiscos dados={dados} erro={null} detalhes={[]} />);
    expect(titulos(container)).toEqual(ordem);
    expect(container.querySelector("#bloco-riscos-rios summary .bloco-selo")?.textContent).toBe("Alerta");
    expect(container.querySelector("#bloco-riscos-desastres .bloco-selo")).toBeNull();
    expect(container.querySelector(".porque-lista a")?.getAttribute("href")).toBe("#bloco-riscos-rios");
  });

  it("Infraestrutura (sem limiar próprio: o nível vem de `niveis`)", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const ordem = titulos(render(<PainelInfra dados={infraCard()} erro={null} />).container);
    cleanup();
    const { container } = render(<PainelInfra dados={infraCard({ niveis: { energia: 0, agua: 1 } })} erro={null} />);
    expect(titulos(container)).toEqual(ordem);
    expect(container.querySelector("#bloco-infra-agua summary .bloco-selo")?.textContent).toBe("Atenção");
    expect(container.querySelector("#bloco-infra-energia .bloco-selo")).toBeNull();   // normal pela regua do backend
  });
});

describe("rodapé padrão", () => {
  it("todos os cards terminam com 'Fontes e método' fechado", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const cards = [
      <PainelTempo key="t" dados={tempoCard()} erro={null} detalhes={[]} />,
      <PainelMar key="m" dados={marCosta()} erro={null} detalhes={[]} />,
      <PainelRiscos key="r" dados={riscosCard()} erro={null} detalhes={[]} />,
      <PainelSaude key="s" dados={saudeCard()} erro={null} detalhes={[]} />,
      <PainelInfra key="i" dados={infraCard()} erro={null} />,
      <ProvedorLocalizacao key="a"><PainelAvisos dados={avisos({ ativos: [] })} erro={null} detalhes={[]} /></ProvedorLocalizacao>,
    ];
    for (const card of cards) {
      const { container } = render(card);
      const blocos = [...container.querySelectorAll<HTMLDetailsElement>("details.amb-bloco")];
      const ultimo = blocos.at(-1)!;
      expect(ultimo.querySelector("summary")?.textContent).toBe("Fontes e método");
      expect(ultimo.open).toBe(false);
      expect(ultimo.classList.contains("largo")).toBe(true);   // "Fontes e metodo" sempre em linha inteira
      cleanup();
    }
  });
});

// Grade de 2 colunas dentro do card: o que tem mapa, tabela, serie ou texto longo ocupa a linha inteira (classe `largo`)
describe("grade de blocos: linha inteira", () => {
  const largos = (c: HTMLElement) => Object.fromEntries([...c.querySelectorAll<HTMLElement>(".amb-grade > details.amb-bloco, .amb-grade > section.amb-bloco")]
    .map((b) => [b.querySelector("summary")?.firstChild?.textContent ?? b.getAttribute("aria-label") ?? "", b.classList.contains("largo")]));

  it("Riscos: mapa, tabelas e série em linha inteira (nenhum bloco de tabela fica na meia coluna)", () => {
    const { container } = render(<PainelRiscos dados={riscosCard()} erro={null} detalhes={[]} />);
    const l = largos(container);
    for (const nome of ["Desastres perto de você (GDACS)", "Sismos", "Rios e cheias", "Fontes e método"]) expect([nome, l[nome]]).toEqual([nome, true]);
    expect(container.querySelector(".amb-grade > section.amb-bloco.largo")).toBeTruthy();       // o mapa
  });

  it("Saúde e Infraestrutura: séries e tabelas em linha inteira; blocos curtos ficam na meia coluna", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const s = largos(render(<PainelSaude dados={saudeCard()} erro={null} detalhes={[]} />).container);
    expect(s["Qualidade do ar"]).toBe(true);
    expect(s["Calor e frio"]).toBe(false);                                                         // numeros curtos: meia coluna
    cleanup();
    const i = largos(render(<PainelInfra dados={infraCard()} erro={null} />).container);
    for (const nome of ["Energia elétrica (ONS)", "Água: reservatórios (ANA)", "Combustível (ANP)"]) expect([nome, i[nome]]).toEqual([nome, true]);
  });
});

describe("casca do card e grade no CSS", () => {
  it("card elevado e container para a grade por largura do card (a lateral muda o espaço útil)", () => {
    expect(css).toMatch(/\.card\{[^}]*container-type:inline-size[^}]*background:var\(--sup-3\)[^}]*box-shadow:var\(--sombra-card\)/);
    expect(css).toMatch(/\.amb-grade\{display:grid;grid-template-columns:minmax\(0,1fr\);gap:var\(--e-4\);align-items:start\}/);
    expect(css).toMatch(/@container \(min-width:760px\)\{\.amb-grade\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
    expect(css).toMatch(/\.amb-bloco\.largo\{grid-column:1\/-1\}/);
  });
  it("bloco anormal só ganha borda e barra do nível (cor só para estado); alto contraste tira a sombra", () => {
    expect(css).toMatch(/\.amb-bloco\.bloco-anormal\{border:1px solid var\(--c\);box-shadow:inset 3px 0 0 var\(--c\)\}/);
    expect(css).toMatch(/@media \(forced-colors:active\)\{\.card\{box-shadow:none\}\}/);
  });
});
