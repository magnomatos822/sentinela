// Barra de status fixa (BarraStatus.tsx) e cards por contexto no topo da Visao geral.
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodico } from "./api";
import { BarraStatus } from "./componentes/BarraStatus";
import { VisaoGeral } from "./componentes/VisaoGeral";
import { avisos } from "./teste/avisos";
import { infraCard, riscosCard, saudeCard } from "./teste/blocos";
import { estadoTeste } from "./teste/dados";
import { marCosta } from "./teste/mar";
import { tempoCard } from "./teste/tempo";
import type { Cards } from "./visao";

const AGORA = Date.parse("2026-11-10T15:00:00Z");
const p = <T,>(dados: T | null): Periodico<T> => ({ dados, erro: null, ultimaResposta: null });
const cards = (extra: Partial<Cards> = {}): Cards => ({ avisos: p(avisos({ ativos: [] })), tempo: p(tempoCard()), saude: p(saudeCard()),
  riscos: p(riscosCard()), mar: p(marCosta()), infra: p(infraCard()), ...extra });

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("barra de status", () => {
  it("nível com forma, fora do normal, lugar e hora, fontes e conexão", () => {
    const { container } = render(<BarraStatus estado={estadoTeste()} cards={cards()} lugar="sua posição (Brasil)" offline agora={AGORA} />);
    const barra = container.querySelector(".geral.barra-status")!;
    expect(barra.getAttribute("role")).toBe("status");
    expect(barra.querySelector(".vg-estado .ic-nivel")).toBeTruthy();
    expect(barra.querySelector(".geral-resumo")?.textContent).toMatch(/fora do normal: /);
    expect(barra.querySelector(".bs-lugar")?.textContent).toBe("sua posição (Brasil) · 12:00");
    expect(barra.querySelector(".bs-fontes")?.textContent).toMatch(/^\d+\/\d+ fontes$/);
    expect(barra.querySelector(".bs-offline")?.textContent).toBe("sem conexão");
  });

  it("segmentos: fase em 4 pontos (só o atual cheio), lugar e fontes sempre presentes; avisos só numa 2ª linha quando existem", () => {
    const sem = render(<BarraStatus estado={{ ...estadoTeste(), geral: 0 }} cards={cards()} lugar="x" agora={AGORA} />).container;
    expect(sem.querySelectorAll(".bs-passos i")).toHaveLength(4);
    expect(sem.querySelectorAll(".bs-passos i.atual")).toHaveLength(1);
    expect(sem.querySelector(".bs-passos")?.getAttribute("aria-hidden")).toBe("true");   // a palavra "Fase: X" diz o mesmo
    expect(sem.querySelector(".bs-principal .bs-lugar")).toBeTruthy();
    expect(sem.querySelector(".bs-principal .bs-fontes")).toBeTruthy();
    expect(sem.querySelector(".bs-avisos")).toBeNull();                                 // nada a avisar: sem segunda linha
    cleanup();
    const com = render(<BarraStatus estado={{ ...estadoTeste(), geral: 0 }} cards={cards()} lugar="x" offline novos={2} agora={AGORA} />).container;
    expect(com.querySelector(".bs-avisos .bs-novos")?.textContent).toBe("2 novo(s)");
    expect(com.querySelector(".bs-avisos .bs-offline")?.textContent).toBe("sem conexão");
    expect(com.querySelector(".bs-principal .bs-offline")).toBeNull();
  });

  it("faixa mestre: fase da operação em palavra, ao lado do nível", () => {
    const um = render(<BarraStatus estado={estadoTeste()} cards={cards()} lugar="x" agora={AGORA} />);
    expect(um.container.querySelector(".bs-fase")?.textContent).toBe("Fase: Resposta");   // Atencao medido
    cleanup();
    const dois = render(<BarraStatus estado={{ ...estadoTeste(), geral: 0 }} cards={cards()} lugar="x" agora={AGORA} />);
    expect(dois.container.querySelector(".bs-fase")?.textContent).toBe("Fase: Normal");
    cleanup();
    // o nivel caiu de Perigo ha 2 h (diario deste lugar): recuperacao
    localStorage.setItem("sentinela:diario:minha", JSON.stringify({ niveis: {}, entradas: [{ t: AGORA - 2 * 3_600_000, chave: "saude", titulo: "Saúde", de: 3, para: 0 }] }));
    const tres = render(<BarraStatus estado={{ ...estadoTeste(), geral: 0 }} cards={cards()} lugar="x" agora={AGORA} />);
    expect(tres.container.querySelector(".bs-fase")?.textContent).toBe("Fase: Recuperação");
    cleanup();
    localStorage.clear();
    // um apagao terminou ha 5 h (memoria das crises, planos.ts): tambem e recuperacao
    localStorage.setItem("sentinela:crises:minha", JSON.stringify({ ativas: [], fins: { apagao: AGORA - 5 * 3_600_000 } }));
    const quatro = render(<BarraStatus estado={{ ...estadoTeste(), geral: 0 }} cards={cards()} lugar="x" agora={AGORA} />);
    expect(quatro.container.querySelector(".bs-fase")?.textContent).toBe("Fase: Recuperação");
  });

  it("prepare-se com o tempo que falta para agir", () => {
    const t = tempoCard();
    t.serie = t.serie.map((h, i) => (i === 33 ? { ...h, chuva: 15 } : h));   // chuva forte daqui a 9 h
    const { container } = render(<BarraStatus estado={{ ...estadoTeste(), geral: 0 }} cards={cards({ tempo: p(t) })} lugar="x"
      pos={{ lat: -3.75, lon: -38.54 }} casa={{ lat: -3.7171, lon: -38.5359 }} agora={AGORA} />);
    expect(container.querySelector(".bs-prep")?.textContent).toMatch(/^Chuva forte às 21:00 · \d h \d\d para agir$/);
  });
});

describe("cards por contexto na Visão geral", () => {
  it("um card por contexto, na ordem dos contextos, com nível, resumo e link", () => {
    const e = estadoTeste();
    const { container } = render(<VisaoGeral estado={e} cards={cards()} ponto={null} />);
    const minis = [...container.querySelectorAll(".vg-cards a.mini")];
    expect(minis.map((m) => m.querySelector(".tit")?.textContent)).toEqual(e.setores.map((s) => s.titulo));
    expect(minis[0].getAttribute("href")).toMatch(/^#sec-\d\d$/);
    expect(minis[0].querySelector(".vg-estado .ic-nivel")).toBeTruthy();
    expect(minis[0].querySelector(".res")?.textContent).toBe(e.setores[0].resumo);
  });
});
