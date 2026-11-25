// Resumo no topo da Visao geral: nivel (forma e palavra), por que (motivo mais grave) e proximo (evento e acao).
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { estadoTeste } from "../teste/dados";
import type { TarefaAdiante } from "../adiante";
import type { Evento, Motivo } from "../visao";
import { Resumo, motivoPrincipal } from "./Resumo";

afterEach(cleanup);
const AGORA = Date.UTC(2026, 10, 23, 15, 0);
const ancora = (k: string) => `#sec-${k}`;
const mot = (nivel: number, texto: string, card = "clima"): Motivo => ({ nivel, texto, card, fonte: "Open-Meteo" });
const ev: Evento = { ini: AGORA + 9 * 3_600_000, fim: null, nivel: 1, rotulo: "Chuva forte", detalhe: "15 mm/h", card: "clima" };
const tarefa: TarefaAdiante = { id: "t1", texto: "Guarde o carro fora da rua baixa", de: "Prepare-se · Chuva forte", horizonte: "horas", ate: null, card: "clima" };
const monta = (p: Partial<Parameters<typeof Resumo>[0]> = {}) => render(
  <Resumo estado={{ ...estadoTeste(), geral: 2 }} motivos={[mot(1, "Calor"), mot(2, "Chuva forte agora"), mot(2, "Outro")]} evento={ev} acao={tarefa}
    nAcoes={3} agora={AGORA} ancora={ancora} {...p} />).container;

describe("resumo da visão geral", () => {
  it("motivo principal: o mais grave; no empate, o primeiro", () => {
    expect(motivoPrincipal([mot(1, "a"), mot(3, "b"), mot(3, "c")])?.texto).toBe("b");
    expect(motivoPrincipal([])).toBeNull();
  });

  it("anormal: forma e palavra do nível, manchete com fonte, link e quantos mais; próximo com evento e ação", () => {
    const c = monta();
    const sec = c.querySelector(".vg-resumo")!;
    expect(sec.getAttribute("aria-label")).toBe("Resumo da situação");
    expect(sec.className).toContain("n2");
    expect(sec.querySelector(".vg-res-nivel .ic-nivel")).toBeTruthy();                       // forma, nunca so cor
    expect(sec.querySelector(".vg-res-palavra")?.textContent).toBe("Alerta");
    expect(sec.querySelector(".vg-res-manchete")?.textContent).toBe("Chuva forte agora");
    expect(sec.querySelector(".vg-res-porque .vg-meta")?.textContent).toContain("Fonte: Open-Meteo");
    expect(sec.querySelector(".vg-res-porque .vg-meta")?.textContent).toContain("+2 motivo(s)");
    expect(sec.querySelector<HTMLAnchorElement>(".vg-res-porque a")?.getAttribute("href")).toBe("#sec-clima");
    expect(sec.querySelector(".vg-res-proximo .vg-res-item")?.textContent).toMatch(/^Chuva forte, .+ \(em 9 h 00\)$/);
    expect(sec.querySelector(".vg-res-acao")?.textContent).toContain("Guarde o carro fora da rua baixa");
    expect(sec.querySelector(".vg-res-acao")?.textContent).toContain("+2 ação(ões)");
  });

  it("normal: neutro, sem motivo, sem evento e sem ação (textos próprios, mesma posição)", () => {
    const c = monta({ estado: { ...estadoTeste(), geral: 0 }, motivos: [], evento: null, acao: null, nAcoes: 0 });
    const sec = c.querySelector(".vg-resumo")!;
    expect(sec.className).toContain("n0");
    expect(sec.querySelector(".vg-res-palavra")?.textContent).toBe("Normal");
    expect(sec.querySelector(".vg-res-manchete")?.textContent).toMatch(/^Nada fora do normal nos \d+ domínios monitorados\.$/);
    expect([...sec.querySelectorAll(".vg-res-vazio")].map((e) => e.textContent)).toEqual(["Nada relevante previsto nas próximas 48 h.", "Nenhuma ação pedida agora."]);
    expect(sec.querySelectorAll("h3.vg-res-rot")).toHaveLength(2);
  });

  it("evento que já começou diz (agora); sem dados o palavra é Sem dados", () => {
    const c = monta({ estado: { ...estadoTeste(), geral: null }, evento: { ...ev, ini: AGORA - 60_000 } });
    expect(c.querySelector(".vg-res-palavra")?.textContent).toBe("Sem dados");
    expect(c.querySelector(".vg-res-proximo .vg-res-item")?.textContent).toMatch(/\(agora\)$/);
  });
});
