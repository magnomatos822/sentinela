import { describe, expect, it } from "vitest";
import { servicosEmCrise } from "./servicos";
import { infraCard, saudeCard } from "./teste/blocos";
import type { Conectividade } from "./tipos";

const conect = (estado: "normal" | "instavel" | "queda" | null) =>
  ({ regional: [{ nome: "Ceará", estado, erro: null, sinais: [] }] }) as unknown as Conectividade;

describe("serviços essenciais", () => {
  it("junta energia, água, internet da região e farmácia municipal com estado e fonte", () => {
    const l = servicosEmCrise(infraCard(), conect("normal"), saudeCard());
    expect(l.map((x) => [x.servico, x.estado, x.texto, x.fonte])).toEqual([
      ["Energia elétrica", "n0", "normal · 97% da carga programada (Ceará)", "ONS"],
      ["Água (reservatórios)", "n0", "57% do volume a até 100 km", "ANA"],
      ["Internet na sua região", "n0", "normal (Ceará)", "IODA"],
      ["Farmácia municipal (SUS)", "n0", "420 produtos em estoque (-16% desde 18/10)", "BNAFAR"],
    ]);
    expect(l[3].card).toBe("saude");
  });

  it("sinais de crise e falta de dados", () => {
    const base = infraCard();
    const crise = infraCard({ energia: { ...base.energia!, queda: 2, razao_pct: 64, parado: true, atraso_h: 3 }, agua: { ...base.agua!, agregado_pct: 17 } });
    const med = saudeCard().medicamentos!;
    const l = servicosEmCrise(crise, conect("queda"), saudeCard({ medicamentos: { ...med, variacao_pct: -30 } }));
    expect(l.map((x) => [x.estado, x.texto])).toEqual([
      ["n2", "carga em 64% da programada (Ceará): possível apagão regional · ONS sem atualizar há 3 h"],
      ["n1", "17% do volume a até 100 km: risco de racionamento"],
      ["n2", "queda detectada (Ceará)"],
      ["n1", "30% menos produtos que em 18/10"],
    ]);
    const ear = servicosEmCrise(infraCard({ energia: { ...base.energia!, ear: { subsistema: "Norte", pct: 22.4, data: "2026-11-10", variacao_30d: null } } }), null, null);
    expect(ear[0]).toMatchObject({ estado: "n1", texto: "energia armazenada no Norte em 22%: risco de racionamento" });
    expect(ear.slice(2).map((x) => x.texto)).toEqual(["visão regional indisponível", "aguardando o card Saúde"]);
    const fora = servicosEmCrise(infraCard({ energia: { cobertura: false }, agua: { cobertura: false } }), null,
      saudeCard({ medicamentos: { ...med, cobertura: false } }));
    expect(fora.filter((x) => x.texto.startsWith("fonte não cobre sua região")).length).toBe(3);
    const vazio = servicosEmCrise(infraCard({ energia: null, agua: { ...base.agua!, total: 0, agregado_pct: null, reservatorios: [] },
      erros: { energia: "indisponível (TimeoutError)" } }), null, null);
    expect(vazio.slice(0, 2).map((x) => [x.estado, x.texto])).toEqual([
      ["nx", "fonte indisponível (TimeoutError)"], ["nx", "nenhum reservatório monitorado a até 100 km"]]);
  });
});
