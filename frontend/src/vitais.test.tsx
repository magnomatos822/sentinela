// Linhas vitais (vitais.ts, LinhasVitais.tsx) e barra de status fixa (BarraStatus.tsx).
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Periodico } from "./api";
import { BarraStatus } from "./componentes/BarraStatus";
import { LinhasVitais } from "./componentes/LinhasVitais";
import { avisos } from "./teste/avisos";
import { infraCard, riscosCard, saudeCard } from "./teste/blocos";
import { estadoTeste } from "./teste/dados";
import { marCosta } from "./teste/mar";
import { tempoCard } from "./teste/tempo";
import type { Cards } from "./visao";
import { LINHAS, linhasVitais } from "./vitais";

const AGORA = Date.parse("2026-11-10T15:00:00Z");
const p = <T,>(dados: T | null, erro: string | null = null): Periodico<T> => ({ dados, erro, ultimaResposta: null });
const cards = (extra: Partial<Cards> = {}): Cards => ({ avisos: p(avisos({ ativos: [] })), tempo: p(tempoCard()), saude: p(saudeCard()),
  riscos: p(riscosCard()), mar: p(marCosta()), infra: p(infraCard()), ...extra });
const ancora = (k: string) => `#${k}`;

afterEach(cleanup);

describe("linhas vitais", () => {
  it("oito linhas sempre na mesma ordem; produtos perigosos dizem que não há fonte", () => {
    const l = linhasVitais(estadoTeste(), cards(), AGORA);
    expect(l.map((x) => x.chave)).toEqual(LINHAS.map((x) => x.chave));
    expect(l.map((x) => x.titulo)).toEqual(["Segurança", "Alimento e abrigo", "Saúde", "Energia", "Comunicações", "Transporte", "Água", "Produtos perigosos"]);
    expect(l[7]).toMatchObject({ nivel: null, semFonte: true, card: null });
    expect(linhasVitais(estadoTeste(), {}, AGORA).map((x) => x.chave)).toEqual(LINHAS.map((x) => x.chave));   // sem dados: mesma grade
  });

  it("cada linha leva o pior sinal das suas fontes, com o card de detalhe", () => {
    const seco = infraCard({ agua: { ...infraCard().agua!, agregado_pct: 14 } });
    const l = linhasVitais(estadoTeste(), cards({ infra: p(seco) }), AGORA);
    const agua = l.find((x) => x.chave === "agua")!;
    expect(agua).toMatchObject({ nivel: 1, card: "conectividade", fontes: ["ANA"] });
    expect(agua.frase).toMatch(/^Água \(reservatórios\): 14%/);
    const seg = l.find((x) => x.chave === "seguranca")!;
    const nivelDe = (k: string) => estadoTeste().setores.find((s) => s.chave === k)!.nivel ?? 0;
    expect(seg.nivel).toBe(Math.max(nivelDe("avisos"), nivelDe("riscos")));   // o pior entre avisos e riscos
    expect(seg.fontes).toEqual(["avisos oficiais", "riscos naturais"]);
  });

  it("grade na tela: quadro leva ao card; sem fonte vira quadro tracejado sem link", () => {
    const { container } = render(<LinhasVitais linhas={linhasVitais(estadoTeste(), cards(), AGORA)} ancora={ancora} />);
    const quadros = [...container.querySelectorAll(".vg-vital")];
    expect(quadros).toHaveLength(8);
    expect(quadros[0].getAttribute("href")).toMatch(/^#(avisos|riscos)$/);
    expect(quadros[7].tagName).toBe("DIV");
    expect(quadros[7].className).toContain("sem-fonte");
    expect(quadros[7].querySelector(".vg-estado")?.textContent).toBe("Sem fonte");
  });
});

describe("barra de status", () => {
  it("nível com forma, fora do normal, lugar e hora, fontes e conexão", () => {
    const e = estadoTeste();
    const { container } = render(<BarraStatus estado={e} cards={cards()} lugar="sua posição (Brasil)" offline agora={AGORA} />);
    const barra = container.querySelector(".geral.barra-status")!;
    expect(barra.getAttribute("role")).toBe("status");
    expect(barra.querySelector(".vg-estado .ic-nivel")).toBeTruthy();
    expect(barra.querySelector(".geral-resumo")?.textContent).toMatch(/fora do normal: /);
    expect(barra.querySelector(".bs-lugar")?.textContent).toBe("sua posição (Brasil) · 12:00");
    expect(barra.querySelector(".bs-fontes")?.textContent).toMatch(/^\d+\/\d+ fontes$/);
    expect(barra.querySelector(".bs-offline")?.textContent).toBe("sem conexão");
  });

  it("prepare-se com o tempo que falta para agir", () => {
    const t = tempoCard();
    t.serie = t.serie.map((h, i) => (i === 33 ? { ...h, chuva: 15 } : h));   // chuva forte daqui a 9 h
    const casa = { lat: -3.7171, lon: -38.5359 }, pos = { lat: -3.75, lon: -38.54 };
    const { container } = render(<BarraStatus estado={{ ...estadoTeste(), geral: 0 }} cards={cards({ tempo: p(t) })} lugar="x"
      pos={pos} casa={casa} agora={AGORA} />);
    expect(container.querySelector(".bs-prep")?.textContent).toMatch(/^Chuva forte às 21:00 · \d h \d\d para agir$/);
  });
});
