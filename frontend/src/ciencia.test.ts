// Gestao de alarmes e diario (frontend/src/ciencia.ts).
import { afterEach, describe, expect, it } from "vitest";
import { agrupar, alarmes, assinatura, darCiencia, lerDiario, novos, registrarDiario } from "./ciencia";
import { estadoTeste } from "./teste/dados";

const AGORA = Date.parse("2026-11-20T15:00:00Z");
const H = 3_600_000;
const m = (texto: string, nivel = 1, card = "clima") => ({ texto, nivel, card, fonte: "x" });
afterEach(() => localStorage.clear());

describe("ciência de alarmes", () => {
  it("assinatura ignora números e acentos: 62 mm e 70 mm são o mesmo alarme", () => {
    expect(assinatura(m("Chuva de até 62 mm prevista (amanhã)"))).toBe(assinatura(m("chuva de ate 70 mm prevista (amanha)")));
    expect(assinatura(m("x", 1, "clima"))).not.toBe(assinatura(m("x", 1, "mar")));
  });

  it("novo até dar ciência; subir de nível reabre; por lugar", () => {
    const lista = [m("chuva de até 62 mm"), m("ondas de 3 m", 2, "mar")];
    expect(novos(lista, "minha", AGORA)).toBe(2);
    darCiencia(alarmes(lista, "minha", AGORA), "minha", AGORA);
    expect(alarmes([m("chuva de até 70 mm")], "minha", AGORA)[0].estado).toBe("ciente");
    expect(alarmes([m("chuva de até 70 mm", 2)], "minha", AGORA)[0].estado).toBe("novo");   // subiu: reabre
    expect(novos(lista, "Lisboa", AGORA)).toBe(2);                                          // outro lugar, outra lista
  });

  it("o que normalizou some depois de 24 h", () => {
    darCiencia(alarmes([m("chuva forte")], "minha", AGORA), "minha", AGORA);
    alarmes([], "minha", AGORA + 25 * H);                                   // saiu da lista ha mais de 24 h
    expect(alarmes([m("chuva forte")], "minha", AGORA + 26 * H)[0].estado).toBe("novo");
  });

  it("3 ou mais do mesmo card viram grupo; ordem do primeiro de cada card", () => {
    const g = agrupar([m("a", 1, "riscos"), m("b", 1, "clima"), m("c", 1, "riscos"), m("d", 1, "riscos")]);
    expect(g.map((x) => [x.card, x.itens.length])).toEqual([["riscos", 3], ["clima", 1]]);
    expect(agrupar([m("a"), m("b")]).map((x) => x.itens.length)).toEqual([1, 1]);
  });
});

describe("diário de mudanças", () => {
  it("primeira leitura só fixa a base; depois guarda cada mudança com a hora, 7 dias", () => {
    const e = estadoTeste();
    expect(registrarDiario(e, "minha", AGORA)).toEqual([]);
    const subiu = { ...e, setores: e.setores.map((s) => (s.chave === "clima" ? { ...s, nivel: 2 as const } : s)) };
    const r = registrarDiario(subiu, "minha", AGORA + H);
    const clima = e.setores.find((s) => s.chave === "clima")!;
    expect(r).toEqual([{ t: AGORA + H, chave: "clima", titulo: clima.titulo, de: clima.nivel, para: 2 }]);
    expect(lerDiario("minha", AGORA + 8 * 24 * H)).toEqual([]);   // passou de 7 dias
  });
});
