// Resumo no topo da Visao geral: nivel (forma e palavra), por que (ate 3 motivos, novo antes de ciente) e proximo (evento
// que nao repete a manchete, e acao). O caso real de Juazeiro do Norte (25/11/2026) e o fixture central.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alarmes, darCiencia } from "../ciencia";
import { estadoTeste } from "../teste/dados";
import type { TarefaAdiante } from "../adiante";
import type { Evento, Motivo } from "../visao";
import { Resumo, motivoPrincipal } from "./Resumo";

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });
const AGORA = Date.UTC(2026, 10, 25, 15, 38);
const H = 3_600_000;
const ancora = (k: string) => `#sec-${k}`;
const mot = (nivel: number, texto: string, card = "clima"): Motivo => ({ nivel, texto, card, fonte: "Open-Meteo" });
const ev = (rotulo: string, em: number, nivel = 1, card = "clima"): Evento => ({ ini: AGORA + em, fim: null, nivel, rotulo, detalhe: "", card });
const tarefa: TarefaAdiante = { id: "t1", texto: "Calor alto: beba água ao longo do dia", de: "Agir agora · Atenção", horizonte: "agora", ate: null, card: "saude" };

// os motivos da tela de Juazeiro do Norte, na ordem das fontes (avisos primeiro): todos em Atencao
const BAIXA = mot(1, "Baixa Umidade (Perigo Potencial) na sua localização", "avisos");
const CALOR = mot(1, "Calor alto para a saúde: sensação de até 40 °C", "saude");
const FOGO = mot(1, "Incêndio a 5 km (1 foco(s), 24 h)", "riscos");
const VIAS = mot(1, "4 vias interditadas nas últimas 6 h a até 10 km (TomTom)", "conectividade");
const ARROZ = mot(1, "Quebra de safra: arroz -11% frente ao ano passado (IBGE)", "economia");
const TRIGO = mot(1, "Quebra de safra: trigo -32% frente ao ano passado (IBGE)", "economia");
const JUAZEIRO = [BAIXA, CALOR, FOGO, VIAS, ARROZ, TRIGO];

const monta = (p: Partial<Parameters<typeof Resumo>[0]> = {}) => render(
  <Resumo estado={{ ...estadoTeste(), geral: 1 }} motivos={JUAZEIRO} eventos={[]} acao={tarefa} nAcoes={3} agora={AGORA} ancora={ancora} {...p} />).container;
const cienteDe = (lista: Motivo[]) => darCiencia(alarmes(lista, "minha", AGORA), "minha", AGORA);

describe("resumo da visão geral", () => {
  it("motivo principal: o mais grave; no mesmo nível, o novo antes do que já teve ciência", () => {
    expect(motivoPrincipal([mot(1, "a"), mot(3, "b"), mot(3, "c")])?.texto).toBe("b");
    expect(motivoPrincipal([])).toBeNull();
    cienteDe([BAIXA]);
    expect(motivoPrincipal(JUAZEIRO)?.texto).toBe(CALOR.texto);                    // a Baixa Umidade ja teve ciencia: sai da manchete
  });

  it("Juazeiro: com a Baixa Umidade já ciente, a manchete é um alerta novo e os dois seguintes aparecem; o resto vira link", () => {
    cienteDe([BAIXA, ARROZ, TRIGO]);
    const sec = monta().querySelector(".vg-resumo")!;
    expect(sec.querySelector(".vg-res-manchete")?.textContent).toBe(`novo${CALOR.texto}`);
    expect([...sec.querySelectorAll(".vg-res-outro")].map((e) => e.textContent?.replace(/^novo/, "").replace(/Abrir .*$/, ""))).toEqual([FOGO.texto, VIAS.texto]);
    expect(sec.querySelector(".vg-res-mais")?.textContent).toBe("+3 motivo(s): ver todos");
    expect(sec.querySelectorAll(".vg-res-outros .ic-nivel")).toHaveLength(2);        // forma de nivel em cada um
  });

  it("até 3 motivos: sem 'ver todos'; sem nada, o texto de normal", () => {
    expect(monta({ motivos: [CALOR, FOGO] }).querySelector(".vg-res-mais")).toBeNull();
    cleanup();
    expect(monta({ motivos: [CALOR, FOGO, VIAS] }).querySelector(".vg-res-mais")).toBeNull();
    cleanup();
    const sec = monta({ estado: { ...estadoTeste(), geral: 0 }, motivos: [], acao: null, nAcoes: 0 }).querySelector(".vg-resumo")!;
    expect(sec.className).toContain("n0");
    expect(sec.querySelector(".vg-res-palavra")?.textContent).toBe("Normal");
    expect(sec.querySelector(".vg-res-manchete")?.textContent).toMatch(/^Nada fora do normal nos \d+ domínios monitorados\.$/);
    expect([...sec.querySelectorAll(".vg-res-vazio")].map((e) => e.textContent)).toEqual(["Nada mais previsto nas próximas 48 h.", "Nenhuma ação pedida agora."]);
  });

  it("'ver todos' rola até o Briefing e leva o foco para ele", () => {
    const briefing = document.createElement("section");
    briefing.id = "vg-briefing"; briefing.tabIndex = -1;
    document.body.appendChild(briefing);
    const rolar = vi.fn();
    briefing.scrollIntoView = rolar;
    const c = monta();
    fireEvent.click(c.querySelector(".vg-res-mais")!);
    expect(rolar).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(briefing);
    briefing.remove();
  });

  it("dar ciência no Briefing troca a manchete do resumo na hora", () => {
    const c = monta({ motivos: [CALOR, FOGO] });
    expect(c.querySelector(".vg-res-manchete")?.textContent).toContain(CALOR.texto);
    act(() => cienteDe([CALOR]));
    expect(c.querySelector(".vg-res-manchete")?.textContent).toContain(FOGO.texto);   // o novo sobe
    expect(c.querySelector(".vg-res-outro")?.textContent).toContain(CALOR.texto);     // o ciente desce
  });

  it("próximo: pula o evento que é o mesmo alerta de um motivo já mostrado (Baixa Umidade aparece uma vez no resumo)", () => {
    const eventos = [ev("Aviso de Baixa Umidade", 0, 1, "avisos"), ev("Aviso de Baixa Umidade", 19 * H, 1, "avisos"), ev("Rajadas de vento", 24 * H)];
    // Baixa Umidade e a manchete (nova, primeira da lista): seus dois eventos saem, o proximo e outro
    const a = monta({ motivos: [BAIXA, CALOR, FOGO], eventos });
    expect(a.querySelector(".vg-res-proximo .vg-res-item")?.textContent).toMatch(/^Rajadas de vento, .+ \(em 24 h 00\)$/);
    expect(a.querySelector(".vg-resumo")?.textContent?.match(/Baixa Umidade/g)).toHaveLength(1);
    cleanup();
    // com ciencia e fora dos tres primeiros, ela volta a ser o proximo (uma vez so)
    cienteDe([BAIXA]);
    const b = monta({ motivos: [BAIXA, CALOR, FOGO, VIAS], eventos });
    expect(b.querySelector(".vg-res-proximo .vg-res-item")?.textContent).toMatch(/^Aviso de Baixa Umidade, .+ \(agora\)$/);
    expect(b.querySelector(".vg-resumo")?.textContent?.match(/Baixa Umidade/g)).toHaveLength(1);
  });

  it("próximo e ação: evento com '(em …)', ação com fonte, link e quantas mais", () => {
    const c = monta({ motivos: [CALOR], eventos: [ev("Chuva forte", 9 * H)] });
    expect(c.querySelector(".vg-res-proximo .vg-res-item")?.textContent).toMatch(/^Chuva forte, .+ \(em 9 h 00\)$/);
    expect(c.querySelector(".vg-res-acao")?.textContent).toContain("Calor alto: beba água ao longo do dia");
    expect(c.querySelector(".vg-res-acao")?.textContent).toContain("+2 ação(ões)");
    expect(c.querySelector<HTMLAnchorElement>(".vg-res-acao a")?.getAttribute("href")).toBe("#sec-saude");
  });

  it("forma e palavra do nível; sem dados diz Sem dados", () => {
    const c = monta({ estado: { ...estadoTeste(), geral: null }, motivos: [] });
    expect(c.querySelector(".vg-res-nivel .ic-nivel")).toBeTruthy();
    expect(c.querySelector(".vg-res-palavra")?.textContent).toBe("Sem dados");
    expect(c.querySelector(".vg-resumo")?.getAttribute("aria-label")).toBe("Resumo da situação");
  });
});
