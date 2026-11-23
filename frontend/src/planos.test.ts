// Planos por tipo de crise e memoria das crises que terminaram.
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Planos } from "./componentes/Planos";
import { faseOperacao } from "./fase";
import { GUIAS_PAINEL, passosPainel } from "./guias";
import { MEMORIA_H, ORIENTACAO_GERAL, PLANOS, agir, etapasAbertas, registrarCrises, terminadas, tipoDoGuia } from "./planos";

const H = 3_600_000;
const AGORA = Date.parse("2026-11-10T15:00:00Z");
afterEach(() => { cleanup(); localStorage.clear(); });

describe("catálogo", () => {
  it("todo item tem fonte; Agir é o guia do mesmo tipo; ids únicos; sem cidade", () => {
    const ids = PLANOS.flatMap((p) => [...p.preparar, ...p.recuperar].map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PLANOS) {
      expect(p.preparar.length).toBeGreaterThan(0);
      expect(p.recuperar.length).toBeGreaterThan(0);
      for (const i of [...p.preparar, ...p.recuperar]) expect(i.fonte.trim().length).toBeGreaterThan(0);
      expect(agir(p).map((g) => g.passos)).toEqual(p.guias.map((g) => passosPainel(g)));
      for (const g of p.guias) expect(GUIAS_PAINEL).toContain(g);
    }
    expect(agir(PLANOS.find((p) => p.tipo === "desordem")!).map((g) => g.guia)).toEqual(["desordem", "protesto"]);
    // so desordem e transporte ficam com "orientacao geral" em todos os itens de Preparar
    const soGeral = PLANOS.filter((p) => p.preparar.every((i) => i.fonte === ORIENTACAO_GERAL)).map((p) => p.tipo);
    expect(soGeral).toEqual(["transporte"]);
    expect(JSON.stringify(PLANOS)).not.toMatch(/Fortaleza|Ceará|São Paulo|Rio de Janeiro/);
  });
  it("guia -> plano", () => {
    expect(tipoDoGuia("protesto")).toBe("desordem");
    expect(tipoDoGuia("chuva")).toBe("chuva");
    expect(tipoDoGuia("anoitecer")).toBeNull();
    expect(tipoDoGuia(undefined)).toBeNull();
  });
});

describe("memória das crises", () => {
  it("anota o fim do que sumiu, expira em 72 h e liga a Recuperação", () => {
    expect(registrarCrises(["apagao", "chuva"], "minha", AGORA)).toEqual({});
    expect(registrarCrises(["chuva"], "minha", AGORA + H)).toEqual({ apagao: AGORA + H });
    expect(terminadas("minha", AGORA + 3 * H)).toEqual([{ tipo: "apagao", fim: AGORA + H }]);
    expect(terminadas("outro", AGORA + 3 * H)).toEqual([]);                                  // por lugar
    expect(terminadas("minha", AGORA + (MEMORIA_H + 2) * H)).toEqual([]);
    // voltou a acontecer: deixa de estar em recuperacao
    registrarCrises(["chuva", "apagao"], "minha", AGORA + 2 * H);
    expect(terminadas("minha", AGORA + 3 * H)).toEqual([]);
    const base = { geral: 0 as const, modo: "normal" as const, preparar: false, diario: [], agora: AGORA };
    expect(faseOperacao({ ...base, terminou: true })).toBe("recuperacao");
    localStorage.setItem("sentinela:crises:minha", "{quebrado");
    expect(terminadas("minha", AGORA)).toEqual([]);
  });
  it("etapa que abre sozinha", () => {
    expect(etapasAbertas({ ativos: [], terminados: [], previsto: null })).toEqual({});
    expect(etapasAbertas({ ativos: ["apagao"], terminados: ["chuva"], previsto: "calor" })).toEqual({ apagao: "agir", chuva: "recuperar", calor: "preparar" });
    expect(etapasAbertas({ ativos: ["chuva"], terminados: ["chuva"], previsto: "chuva" })).toEqual({ chuva: "agir" });   // acontecendo vence
  });
});

describe("tela dos planos", () => {
  it("recuperação abre primeiro, com o tempo desde o fim; marcar grava por crise", () => {
    const { container } = render(createElement(Planos, { abertas: { apagao: "recuperar" }, fins: { apagao: AGORA - 3 * H }, agora: AGORA }));
    const det = container.querySelector<HTMLDetailsElement>(".vg-planos")!;
    expect(det.open).toBe(true);
    const primeiro = container.querySelector(".vg-planos-lista > .vg-plano")!;
    expect(primeiro.classList.contains("plano-apagao")).toBe(true);
    expect(primeiro.querySelector(".vg-plano-agora")?.textContent).toBe("terminou há 3 h");
    expect(primeiro.querySelector(".vg-plano-etapas .ativa")?.textContent).toBe("Recuperar");
    fireEvent.click(screen.getByRole("checkbox", { name: PLANOS[0].recuperar[0].texto }));
    expect(Object.keys(JSON.parse(localStorage.getItem("sentinela:plano-feito")!))).toEqual([`${AGORA - 3 * H}|ap-r1`]);
    // trocar de etapa mostra a fonte; orientacao geral aparece como tal
    fireEvent.click(primeiro.querySelector<HTMLButtonElement>(".vg-plano-etapas button")!);
    expect(primeiro.querySelector(".vg-plano-fonte")?.textContent).toBe("Fonte: Ready.gov (falta de energia)");
  });
  it("normal: biblioteca fechada, na ordem do catálogo", () => {
    const { container } = render(createElement(Planos, { abertas: {}, fins: {}, agora: AGORA }));
    expect(container.querySelector<HTMLDetailsElement>(".vg-planos")?.open).toBe(false);
    expect([...container.querySelectorAll(".vg-plano-tit")].map((x) => x.textContent)).toEqual(PLANOS.map((p) => p.titulo));
  });
});
