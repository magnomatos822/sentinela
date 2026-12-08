// Dado velho marcado no lugar (frontend/src/frescor.ts).
import { describe, expect, it } from "vitest";
import { INTERVALO_AMBIENTE_MS } from "./api";
import { ATRASADO_X, INTERVALO_CARD, VELHO_X, frescor } from "./frescor";

const AGORA = Date.parse("2026-11-20T15:00:00Z");
const MIN = 60_000, INT = 10 * MIN;
const p = (dados: object | null, erro: string | null = null) => ({ dados, erro, ultimaResposta: null });
const aos = (min: number) => new Date(AGORA - min * MIN).toISOString();

describe("frescor", () => {
  it("vivo, atrasado, velho e sem dados", () => {
    expect(frescor(p({ atualizado: aos(5) }), INT, AGORA).estado).toBe("vivo");
    expect(frescor(p({ atualizado: aos(ATRASADO_X * 10 + 1) }), INT, AGORA)).toMatchObject({ estado: "atrasado", texto: "dados de 11:29" });
    expect(frescor(p({ atualizado: aos(VELHO_X * 10 + 1) }), INT, AGORA).estado).toBe("velho");
    expect(frescor(p(null, "HTTP 502"), INT, AGORA)).toEqual({ estado: "sem", desde: null, texto: "sem dados (HTTP 502)" });
    expect(frescor(undefined, INT, AGORA).estado).toBe("sem");
  });
  it("memória de crise é velho na hora; última tentativa com erro deixa atrasado", () => {
    expect(frescor(p({ atualizado: aos(1), velho_de: aos(300) }), INT, AGORA)).toMatchObject({ estado: "velho", texto: "dados de 07:00 (fontes fora)" });
    expect(frescor(p({ atualizado: aos(2) }, "HTTP 500"), INT, AGORA).estado).toBe("atrasado");
  });
});

describe("frescor com a cópia do aparelho", () => {
  const c = (dados: object, copia: string) => ({ dados, erro: null, ultimaResposta: new Date(AGORA), copia });
  it("nunca é vivo: usa o atualizado do card ou, sem ele, a hora da cópia", () => {
    expect(frescor(c({ atualizado: aos(5) }, aos(5)), INT, AGORA)).toMatchObject({ estado: "atrasado", texto: "dados de 11:55 (cópia do aparelho)" });
    expect(frescor(c({}, aos(20)), INT, AGORA)).toMatchObject({ estado: "atrasado", texto: "dados de 11:40 (cópia do aparelho)" });
    expect(frescor(c({ atualizado: aos(VELHO_X * 10 + 1) }, aos(1)), INT, AGORA).estado).toBe("velho");
    expect(frescor(c({}, "?"), INT, AGORA)).toEqual({ estado: "atrasado", desde: null, texto: "cópia do aparelho" });
  });
  it("economia é pedida a cada 10 min: a régua do selo é a mesma", () => {
    expect(INTERVALO_CARD.economia).toBe(INTERVALO_AMBIENTE_MS);
  });
});
