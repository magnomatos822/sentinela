// Adiante no painel (frontend/src/adiante.ts): adaptador dos cards e a Visao geral por modo. Paridade com o Modo Rua
// em adianteParidade.test.js (JS, porque importa os modulos sem tipos do Modo Rua).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodico } from "./api";
import { adiante, entradaDosCards, idaParaCasa, luzDosCards, tarefasPreparo } from "./adiante";
import { ativasDaCadeia, VisaoGeral } from "./componentes/VisaoGeral";
import { avisos, aviso } from "./teste/avisos";
import { infraCard, riscosCard, saudeCard } from "./teste/blocos";
import { estadoTeste } from "./teste/dados";
import { marCosta } from "./teste/mar";
import { tempoCard } from "./teste/tempo";
import { posicoes } from "./teste/cabine";
import type { Cards } from "./visao";

const H = 3_600_000;
const CASA = { lat: -3.7171, lon: -38.5359 };
const POS = { lat: -3.75, lon: -38.54 };

// --- cards do painel --------------------------------------------------------------------------------------------------
const AGORA = Date.parse("2026-11-10T15:00:00Z");   // 12:00 em Fortaleza
const p = <T,>(dados: T | null): Periodico<T> => ({ dados, erro: null, ultimaResposta: null });
const comChuva = (k: number, mm: number) => {
  const t = tempoCard();
  t.serie = t.serie.map((h, i) => (i === k ? { ...h, chuva: mm } : h));
  return t;
};
function cards(extra: Partial<Cards> = {}): Cards {
  return { avisos: p(avisos({ ativos: [] })), tempo: p(tempoCard()), saude: p(saudeCard()), riscos: p(riscosCard()), mar: p(marCosta()),
    infra: p(infraCard()), ...extra };
}

describe("adiante · cards do painel", () => {
  it("entrada: série do Tempo, avisos futuros que atingem o ponto, energia, água e dengue", () => {
    const futuro = aviso({ evento: "Chuvas Intensas", inicio: "2026-11-11T12:00:00Z", fim: "2026-11-12T12:00:00Z", atinge: true });
    const longe = aviso({ evento: "Vendaval", inicio: "2026-11-11T12:00:00Z", atinge: false });
    const e = entradaDosCards(cards({ avisos: p(avisos({ ativos: [], proximos: [futuro, longe] })) }));
    expect(e.previsao).toHaveLength(49);
    expect(e.dias).toHaveLength(7);
    expect(e.avisos.proximos.map((a) => a.evento)).toEqual(["Chuvas Intensas"]);
    expect(e.mar?.mares.length).toBeGreaterThan(0);
    expect(entradaDosCards({})).toMatchObject({ previsao: [], dias: [], mar: null, ear: null, agua: null, combustivel: null, dengue: null });
  });

  it("luz pelo card Tempo: pôr do sol de hoje e o próximo nascer", () => {
    expect(luzDosCards(cards(), AGORA)).toEqual({ dia: true, porMs: Date.parse("2026-11-10T17:40:00-03:00"),
      nascerMs: Date.parse("2026-11-11T05:30:00-03:00") });
    expect(luzDosCards({}, AGORA)).toBeNull();
  });

  it("chuva forte daqui a 3 h com a pessoa a 3,7 km de casa: prazo para sair", () => {
    const ad = adiante({ entrada: entradaDosCards(cards({ tempo: p(comChuva(27, 15)) })), agora: AGORA, luz: luzDosCards(cards(), AGORA),
      ida: idaParaCasa(POS, CASA) });
    expect(ad.modo).toBe("preparar");
    expect(ad.janela).toMatchObject({ id: "chuva", titulo: "Chuva forte às 15:00", destinoCasa: true, card: "clima" });
    expect(ad.janela!.acao).toMatch(/^Para chegar em casa antes da chuva \(1 h 0\d a pé\), saia até 13:\d\d\.$/);
    expect(tarefasPreparo(ad, AGORA).every((t) => t.ate == null || t.ate - AGORA <= 48 * H)).toBe(true);
  });

  it("condições ativas da cadeia no vocabulário do motor", () => {
    const raiz = (tipo: string) => ({ tipo, texto: "", fonte: "", card: "", inicio: null, sinais: 1 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = (tipos: string[]) => ({ raizes: tipos.map(raiz), efeitos: [], correlacoes: [] }) as any;
    expect([...ativasDaCadeia(c(["energia", "internet"]))]).toEqual(["energia", "internet", "apagao_regional"]);
    expect([...ativasDaCadeia(c(["energia"]))]).toEqual(["energia", "queda_energia"]);
  });
});
// --- Visao geral montada pelo momento (posicao fixa: teste/cabine.ts) -------------------------------------------------------

describe("Visão geral · adiante", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AGORA);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

  it("prepare-se: janela primeiro, com prazo, 48 h e os 7 dias (sem tarefa, a lista nem aparece)", () => {
    // chuva daqui a 9 h: fora das 6 h que a cadeia (cascata.ts) ja trata como origem medida
    const sem = cards({ tempo: p(comChuva(33, 15)), saude: p(saudeCard({ mosquitos: null })) });
    const { container } = render(<VisaoGeral estado={{ ...estadoTeste(), geral: 0 }} cards={sem} ponto={POS} pos={POS} casa={CASA} />);
    expect(container.querySelector(".visao")?.getAttribute("data-modo")).toBe("preparar");
    expect(posicoes(container)).toMatchObject({ vem: ["vg-prep", "vg-48", "vg-semana"], foco: "vg-col-vem" });   // Prepare-se no topo de O que vem
    expect(container.querySelector(".visao")?.getAttribute("data-fase")).toBe("preparacao");
    expect(container.querySelector(".vg-prep-tit")?.textContent).toBe("Chuva forte às 21:00");
    expect(container.querySelector(".vg-prep-prazo")?.textContent).toMatch(/^Você tem \d h \d\d, até 19:\d\d\.$/);
    expect(container.querySelector(".vg-prep .vg-porque summary")?.textContent).toBe("Por quê? 2 fontes cruzadas");   // vai chover no escuro
    // a 3,7 km de casa nao ha "recolher" (isso e para quem esta em casa)
    expect(screen.queryByRole("checkbox", { name: "Recolha roupa, objetos soltos e o que pode molhar do lado de fora" })).toBeNull();
  });

  it("prepare-se em casa: 'recolher' na lista, marcar guarda no navegador e vai para o fim", () => {
    const sem = cards({ tempo: p(comChuva(33, 15)), saude: p(saudeCard({ mosquitos: null })),
      infra: p(infraCard({ agua: { ...infraCard().agua!, agregado_pct: 12 } })) });
    const { container } = render(<VisaoGeral estado={{ ...estadoTeste(), geral: 0 }} cards={sem} ponto={CASA} pos={CASA} casa={CASA} />);
    expect(container.querySelector(".vg-prep-acao")?.textContent).toBe("Você está em casa: recolha o que está do lado de fora e evite sair a partir das 21:00.");
    const textos = () => [...container.querySelectorAll(".vg-preparo .vg-tarefa-o-que")].map((x) => x.textContent);
    // lista unica: o que a condicao medida pede agora vem antes das tarefas do Prepare-se
    // servico fora do ar (agua a 12%) e estado, nao acao: vai para o Status, nao para "O que fazer"
    expect(textos().slice(0, 2)).toEqual(["Surto recente no seu país: Dengue - Brazil. Veja o boletim da OMS.",
      "Recolha roupa, objetos soltos e o que pode molhar do lado de fora"]);
    expect(container.querySelector(".vg-status-fora")?.textContent).toContain("Água (reservatórios): 12% do volume");
    fireEvent.click(screen.getByRole("checkbox", { name: "Recolha roupa, objetos soltos e o que pode molhar do lado de fora" }));
    expect(textos().at(-1)).toBe("Recolha roupa, objetos soltos e o que pode molhar do lado de fora");
    expect(Object.keys(JSON.parse(localStorage.getItem("sentinela:feito")!))).toEqual(["recolher-2026-11-10"]);
  });

  it("chuva forte em 3 h já é origem na cadeia: atenção, com o Prepare-se logo abaixo dos motivos", () => {
    const sem = cards({ tempo: p(comChuva(27, 15)), saude: p(saudeCard({ mosquitos: null })) });
    const { container } = render(<VisaoGeral estado={{ ...estadoTeste(), geral: 0 }} cards={sem} ponto={POS} pos={POS} casa={CASA} />);
    expect(container.querySelector(".visao")?.getAttribute("data-modo")).toBe("atencao");
    expect(posicoes(container)).toMatchObject({ alertas: ["vg-avisos", "vg-brief", "vg-preparo", "vg-proc", "vg-cadeia", "vg-status"], vem: ["vg-prep", "vg-48", "vg-semana"], foco: "vg-col-alertas" });
    expect(container.querySelector(".vg-prep-tit")?.textContent).toBe("Chuva forte às 15:00");
  });

  it("normal com tendências: briefing e 'Vantagem de hoje' logo abaixo", () => {
    const sem = cards({ infra: p(infraCard({ agua: { ...infraCard().agua!, agregado_pct: 12 } })), saude: p(saudeCard({ mosquitos: null })) });
    const { container } = render(<VisaoGeral estado={{ ...estadoTeste(), geral: 0 }} cards={sem} ponto={null} />);
    expect(container.querySelector(".visao")?.getAttribute("data-modo")).toBe("normal");
    expect(posicoes(container)).toMatchObject({ vem: ["vg-48", "vg-semana", "vg-vantagem"], foco: null });
    expect(container.querySelector(".vantagem .amb-tit")?.textContent).toBe("Vantagem de hoje");
    expect(screen.getByText("Guarde água potável para 3 dias (cerca de 4 L por pessoa por dia)")).toBeTruthy();
  });
});
