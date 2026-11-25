// Bloco "Avisos oficiais que atingem voce" no topo da coluna Alertas da Visao geral.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Periodico } from "../api";
import { aviso, avisos } from "../teste/avisos";
import type { Avisos } from "../tipos";
import { AVISOS_NO_BLOCO, AvisosVisao } from "./AvisosVisao";

afterEach(cleanup);
const p = (dados: Avisos | null, erro: string | null = null): Periodico<Avisos> => ({ dados, erro, ultimaResposta: null });
const ancora = (k: string) => `#sec-${k}`;
const monta = (a?: Periodico<Avisos>) => render(<AvisosVisao avisos={a} ancora={ancora} />).container;
const texto = (c: HTMLElement) => c.querySelector(".vg-avisos")!.textContent;

describe("avisos oficiais na visão geral", () => {
  it("sempre renderiza o bloco, com o texto de cada estado", () => {
    expect(texto(monta())).toContain("Carregando alertas oficiais…");
    cleanup();
    expect(texto(monta(p(null, "HTTP 500")))).toContain("Alertas oficiais indisponíveis (HTTP 500).");
    cleanup();
    expect(texto(monta(p(avisos({ cobertura: false, ativos: [] }))))).toContain("Fonte não cobre sua região.");
    cleanup();
    expect(texto(monta(p(avisos({ ativos: [] }))))).toContain("Nenhum aviso oficial atinge você.");
    cleanup();
    expect(texto(monta(p(avisos({ ativos: [], erro: "INMET fora" }))))).toContain("Alertas oficiais indisponíveis (INMET fora).");
    cleanup();
    // aviso que nao atinge (ou area desconhecida) nao entra: so o ponto dentro do poligono conta
    expect(texto(monta(p(avisos({ ativos: [aviso({ atinge: false }), aviso({ id: "b", atinge: null })] }))))).toContain("Nenhum aviso oficial atinge você.");
  });

  it("um aviso: forma do nível, evento, severidade, validade e link oficial", () => {
    const c = monta(p(avisos({ ativos: [aviso({ evento: "Baixa Umidade", severidade: "Perigo Potencial", fim: "2026-11-26T22:00:00-03:00" })] })));
    const li = c.querySelector(".vg-aviso")!;
    expect(li.querySelector(".ic-nivel")).toBeTruthy();                                   // forma, nunca so cor
    expect(li.querySelector("strong")?.textContent).toBe("Baixa Umidade");
    expect(li.querySelector(".vg-aviso-sev")?.textContent).toBe("Perigo Potencial");
    expect(li.textContent).toMatch(/até .+ 22:00/);
    const a = li.querySelector<HTMLAnchorElement>("a")!;
    expect(a.textContent).toBe("Fonte oficial (INMET) ↗");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(c.querySelector(".vg-meta")?.textContent).toBe("1 · INMET");
    expect(c.querySelector(".vg-avisos-mais")).toBeNull();
  });

  it("link que não é http(s) não vira âncora; sem fim, sem validade", () => {
    const c = monta(p(avisos({ ativos: [aviso({ link: "javascript:alert(1)", fim: null })] })));
    expect(c.querySelector(".vg-aviso a")).toBeNull();
    expect(c.querySelector(".vg-aviso .fraco")).toBeNull();
  });

  it("ordem pela gravidade e corte em 5 com link para o card", () => {
    const sete = Array.from({ length: 7 }, (_, i) => aviso({ id: `a${i}`, evento: `Evento ${i}`, grau: i === 6 ? 3 : 1 }));
    const c = monta(p(avisos({ ativos: sete })));
    const itens = [...c.querySelectorAll(".vg-aviso")];
    expect(itens).toHaveLength(AVISOS_NO_BLOCO);
    expect(itens[0].textContent).toContain("Evento 6");                                    // Perigo antes dos de Atencao
    expect(itens[0].className).toContain("grau3");
    const mais = c.querySelector<HTMLAnchorElement>(".vg-avisos-mais")!;
    expect(mais.textContent).toBe("+2 no card Alertas oficiais");
    expect(mais.getAttribute("href")).toBe("#sec-avisos");
    expect(c.querySelector(".vg-meta")?.textContent).toBe("7 · INMET");
  });

  it("é uma seção com nome acessível", () => {
    const c = monta(p(avisos()));
    expect(c.querySelector("section.vg-avisos")?.getAttribute("aria-label")).toBe("Avisos oficiais que atingem você");
    expect(c.querySelector("h3.amb-tit")?.textContent).toBe("Avisos oficiais que atingem você");
  });
});
