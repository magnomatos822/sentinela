import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodico } from "./api";
import type { Conectividade } from "./tipos";
import { Copias, VisaoGeral } from "./componentes/VisaoGeral";
import { avisos, aviso } from "./teste/avisos";
import { infraCard, riscosCard, saudeCard } from "./teste/blocos";
import { estadoTeste } from "./teste/dados";
import { marCosta } from "./teste/mar";
import { tempoCard } from "./teste/tempo";
import { acoes, dominios, eventos48h, fontes, gravarVistos, lerVistos, motivos, mudancas, validos, type Cards } from "./visao";

const AGORA = Date.parse("2026-11-10T15:00:00Z");
const p = <T,>(dados: T | null, erro: string | null = null): Periodico<T> => ({ dados, erro, ultimaResposta: null });
const hist = (ponto = { lat: -3.7171, lon: -38.5359 }) => ({ inicio: "2026-11-03T12:00:00-03:00", bloco_h: 3, blocos: 4, ponto,
  niveis: { saude: [0, 1, 1, null], clima: [0, 0, 0, 0] } });

function cards(extra: Partial<Cards> = {}): Cards {
  return { avisos: p(avisos()), tempo: p(tempoCard()), saude: p(saudeCard()), riscos: p(riscosCard()), mar: p(marCosta()),
    infra: p(infraCard()), ...extra };
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(hist()), { status: 200 }))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("visão geral: lógica", () => {
  it("motivos de todos os cards, do mais grave; ações do dia", () => {
    const m = motivos(estadoTeste(), cards());
    expect(m[0]).toMatchObject({ nivel: 2, card: "riscos" });
    expect(m.map((x) => x.card)).toEqual(expect.arrayContaining(["avisos", "clima", "saude", "riscos"]));
    expect(m.find((x) => x.card === "avisos")?.texto).toBe("Acumulado de Chuva (Perigo Potencial) na sua localização");
    expect(motivos({ ...estadoTeste(), setores: [] }, {})).toEqual([]);
    const crise = infraCard({ agua: { ...infraCard().agua!, agregado_pct: 17 } });
    const a = acoes(cards({ infra: p(crise) }));
    expect(a[0].texto).toBe("Água (reservatórios): 17% do volume a até 100 km: risco de racionamento");
    expect(a.length).toBeLessThanOrEqual(3);
  });

  it("próximas 48 h: rajadas, calor, ressaca, aviso com fim e maior preamar", () => {
    const t = tempoCard();
    t.serie = t.serie.map((h, k) => (k === 30 || k === 31 ? { ...h, rajada: 95 } : h));
    const s = saudeCard();
    const ev = eventos48h(cards({ tempo: p(t), saude: p({ ...s, calor: { ...s.calor!, risco: 2, categoria: "alto", dia_sensacao: "2026-11-11" } }),
      avisos: p(avisos({ ativos: [aviso({ fim: "2026-11-11T09:00:00-03:00" })] })) }), AGORA);
    const rot = ev.map((e) => e.rotulo);
    expect(rot).toEqual(expect.arrayContaining(["Aviso: Acumulado de Chuva", "Rajadas", "Calor alto"]));
    const raj = ev.find((e) => e.rotulo === "Rajadas")!;
    expect(raj).toMatchObject({ nivel: 2, detalhe: "até 95 km/h", card: "clima" });
    expect(raj.fim! - raj.ini).toBe(3_600_000);                                    // duas horas seguidas = um evento
    expect(ev.find((e) => e.rotulo.startsWith("Aviso"))?.fim).toBe(Date.parse("2026-11-11T09:00:00-03:00"));
    expect(ev.map((e) => e.ini)).toEqual([...ev.map((e) => e.ini)].sort((a, b) => a - b));
    expect(eventos48h({}, AGORA)).toEqual([]);
  });

  it("matriz ordenada pela atenção, com energia amarela por reservatório baixo", () => {
    const e = infraCard().energia!;
    const d = dominios(estadoTeste(), cards({ infra: p(infraCard({ energia: { ...e, ear: { ...e.ear!, pct: 22 } } })) }));
    const niveis = d.map((x) => (x.nivel === null ? -1 : x.nivel));
    expect(niveis).toEqual([...niveis].sort((a, b) => b - a));
    const en = d.find((x) => x.nome === "Energia elétrica")!;
    expect(en).toMatchObject({ nivel: 1, valor: "97%" });
    expect(en.detalhe).toBe("da carga programada (Ceará) · reservatórios 22% (▼5,9 p.p. em 30 dias)");
    const sa = d.find((x) => x.nome === "Saúde")!;
    expect([sa.valor, sa.detalhe]).toEqual(["dengue baixo", "Rt 0,89 · calor moderado"]);
    expect(d.find((x) => x.nome === "Qualidade do ar")?.valor).toBe("53");
  });

  it("saúde das fontes e resposta malformada", () => {
    const s = saudeCard({ erros: { mosquitos: "indisponível (TimeoutError)" } });
    const f = fontes(cards({ saude: p(s), conectividade: p<Conectividade>(null, "HTTP 502") }));
    expect(f.fora).toEqual(["conectividade", "InfoDengue"]);
    expect(f.ok).toBe(f.total - 2);
    const v = validos({ saude: p({} as never), tempo: p(tempoCard()) });
    expect(v.saude?.dados).toBeNull() ;
    expect(v.tempo?.dados).not.toBeNull();
  });

  it("desde a última visita", () => {
    const e = estadoTeste();
    gravarVistos({ ...e, setores: e.setores.map((s) => (s.chave === "saude" ? { ...s, nivel: 0 } : s)) }, AGORA - 3_600_000);
    const ant = lerVistos()!;
    expect(ant.ts).toBe(AGORA - 3_600_000);
    const m = mudancas(ant, { ...e, setores: e.setores.map((s) => (s.chave === "saude" ? { ...s, nivel: 1 } : s)) });
    expect(m).toEqual([{ chave: "saude", titulo: e.setores.find((s) => s.chave === "saude")!.titulo, de: 0, para: 1 }]);
    expect(mudancas(null, e)).toEqual([]);
  });
});

describe("visão geral: tela", () => {
  it("briefing, matriz com histórico perto do ponto de coleta e fontes", async () => {
    const e = estadoTeste();
    gravarVistos({ ...e, setores: e.setores.map((s) => ({ ...s, nivel: 0 })) }, Date.now() - 2 * 3_600_000);
    const { container } = render(<VisaoGeral estado={e} cards={cards()} ponto={null} />);
    expect(container.querySelector(".vg-brief .amb-tit")?.textContent).toBe(`Nível ${e.geral === 1 ? "Atenção" : e.geral === 2 ? "Perigo" : "Normal"}: por quê`);
    expect(container.querySelector(".vg-brief a")?.getAttribute("href")).toMatch(/^#sec-\d\d$/);
    expect(screen.getByText(/^Desde sua última visita/)).toBeTruthy();
    expect(container.querySelector(".vg-fontes")?.textContent).toMatch(/fontes respondendo/);
    await waitFor(() => expect(container.querySelectorAll(".vg-tira").length).toBe(2));
    expect(container.querySelector(".vg-dom")?.getAttribute("href")).toMatch(/^#sec-\d\d$/);
    // ordem: por que o nivel e o que fazer, dominios, proximas 48 h, fontes; tendencias e copias so em "ver mais" (recolhido)
    const ordem = [...container.querySelectorAll(".visao > section, .visao > div, .visao > details")].map((n) => n.className.split(" ")[0]);
    expect(ordem.slice(0, 4)).toEqual(["vg-brief", "vg-matriz", "vg-48", "vg-fontes"]);
    const mais = container.querySelector<HTMLDetailsElement>(".vg-mais");
    if (mais) {
      expect(mais.open).toBe(false);
      expect(ordem.at(-1)).toBe("vg-mais");
    }
  });

  it("longe do ponto de coleta o histórico some com aviso", async () => {
    const { container } = render(<VisaoGeral estado={estadoTeste()} cards={cards()} ponto={{ lat: 38.72, lon: -9.14 }} />);
    await waitFor(() => expect(screen.getByText(/histórico de 7 dias oculto/)).toBeTruthy());
    expect(container.querySelector(".vg-tira")).toBeNull();
  });
});

describe("cópias de segurança", () => {
  it("HD em dia, Drive não configurado e HD desconectado", () => {
    const hd = { estado: "ok", mensagem: "", externo: true, marca: true, ultima_copia: "2026-11-12T15:00:00Z", bancos: {} };
    const { container } = render(<Copias b={{ hd, drive: { estado: "nao_configurado", mensagem: "", ultimo_ok: null, ultima_tentativa: null } }} />);
    const itens = [...container.querySelectorAll(".vg-copias > span:not(.fraco)")];
    expect(itens[0].className).toBe("n0");
    expect(itens[0].textContent).toMatch(/^HD externo \d\d\/\d\d/);
    expect(itens[1].textContent).toBe("Google Drive não configurado (sh backup/configurar-drive.sh)");
    cleanup();
    render(<Copias b={{ hd: { ...hd, estado: "sem_hd", mensagem: "HD externo desconectado ou sem a marca SENTINELA_REPLICA" },
      drive: { estado: "sem_hd", mensagem: "marca ausente", ultimo_ok: "2026-11-12T14:00:00Z", ultima_tentativa: null } }} />);
    expect(screen.getByText("HD externo: HD externo desconectado ou sem a marca SENTINELA_REPLICA").className).toBe("n2");
    expect(screen.getByText(/^Google Drive: marca ausente · último envio/)).toBeTruthy();
  });
});
