// Fase da operacao (faixa mestre) e lista unica de acoes.
import { describe, expect, it } from "vitest";
import type { TarefaAdiante } from "./adiante";
import type { Entrada } from "./ciencia";
import { COLUNAS, FOCO, faseOperacao } from "./fase";
import { saudeCard } from "./teste/blocos";
import { planoDeAcao, type Cards } from "./visao";

const AGORA = Date.parse("2026-11-10T15:00:00Z");
const H = 3_600_000;
const caiu = (horas: number, de: 0 | 1 | 2 | 3, para: 0 | 1 | 2 | 3): Entrada => ({ t: AGORA - horas * H, chave: "saude", titulo: "Saúde", de, para });

describe("fase da operação", () => {
  const base = { geral: 0 as const, modo: "normal" as const, preparar: false, diario: [] as Entrada[], agora: AGORA };
  it("normal, preparação, resposta", () => {
    expect(faseOperacao(base)).toBe("normal");
    expect(faseOperacao({ ...base, preparar: true })).toBe("preparacao");
    expect(faseOperacao({ ...base, geral: 1, modo: "atencao", preparar: true })).toBe("resposta");   // medido vence previsto
    expect(faseOperacao({ ...base, modo: "crise" })).toBe("resposta");                                  // cadeia correlacionada
    expect(faseOperacao({ ...base, geral: 2, modo: "atencao" })).toBe("resposta");
  });
  it("recuperação: caiu de Alerta ou Perigo nas últimas 24 h; Alerta medido de novo volta a ser resposta", () => {
    expect(faseOperacao({ ...base, diario: [caiu(3, 3, 0)] })).toBe("recuperacao");
    expect(faseOperacao({ ...base, geral: 1, modo: "atencao", diario: [caiu(3, 2, 1)] })).toBe("recuperacao");
    expect(faseOperacao({ ...base, diario: [caiu(30, 3, 0)] })).toBe("normal");          // mais de 24 h
    expect(faseOperacao({ ...base, diario: [caiu(3, 1, 0)] })).toBe("normal");           // so Atencao nao conta
    expect(faseOperacao({ ...base, diario: [caiu(3, 0, 2)] })).toBe("normal");           // subiu, nao caiu
    expect(faseOperacao({ ...base, geral: 2, modo: "atencao", diario: [caiu(3, 3, 2)] })).toBe("resposta");
  });
  it("colunas fixas e foco só como ênfase", () => {
    expect(COLUNAS.map((c) => c.chave)).toEqual(["alertas", "agora", "vem"]);
    expect(FOCO).toEqual({ normal: null, preparacao: "vem", resposta: "alertas", recuperacao: "alertas" });
  });
});

describe("lista única de ações", () => {
  const tarefa = (id: string, texto: string): TarefaAdiante => ({ id, texto, de: "Prepare-se", horizonte: "horas", ate: null, card: "clima" });
  const recs = [{ texto: "Beba água e procure sombra.", nivel: 2, card: "saude", fonte: "x" }];
  const c = { saude: { dados: saudeCard({ recomendacoes: recs } as never), erro: null, ultimaResposta: null } } as unknown as Cards;
  it("agir agora primeiro, depois o Prepare-se, sem repetir o mesmo texto e com limite", () => {
    const plano = planoDeAcao(c, [tarefa("a", "beba água  e procure sombra."), tarefa("b", "Recolha objetos soltos")]);
    expect(plano.map((t) => t.texto)).toEqual(["Beba água e procure sombra.", "Recolha objetos soltos"]);
    expect(plano[0].de).toBe("Agir agora · Alerta");
    expect(planoDeAcao(c, Array.from({ length: 9 }, (_, i) => tarefa(`t${i}`, `tarefa ${i}`)), 4)).toHaveLength(4);
    expect(planoDeAcao({}, [])).toEqual([]);
  });
});
