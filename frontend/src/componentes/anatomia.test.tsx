// Anatomia comum dos cards: posicao fixa dos blocos (o anormal so ganha selo), "Por que este nivel" com link para o
// bloco e "Fontes e metodo" por ultimo em todos os cards.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
      cleanup();
    }
  });
});
