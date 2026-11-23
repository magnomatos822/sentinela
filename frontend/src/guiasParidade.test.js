// Paridade: os procedimentos do painel (frontend/src/guias.ts) sao copia dos guias do Modo Rua (crise/public/rua/guias.js),
// porque o build do frontend nao enxerga crise/. Tem de ser iguais; no painel so somem os passos da tela do celular.
import { describe, expect, it } from "vitest";
import { GUIAS as GUIAS_RUA } from "../../crise/public/rua/guias.js";
import { GUIAS, GUIAS_PAINEL, SO_NO_CELULAR, passosPainel } from "./guias";

describe("guias: mesma cópia do Modo Rua", () => {
  it("guias.ts igual a guias.js, e só os passos da tela do celular somem no painel", () => {
    expect(GUIAS).toEqual(GUIAS_RUA);
    const todos = Object.values(GUIAS_RUA).flatMap((g) => g.passos);
    for (const t of SO_NO_CELULAR) expect(todos).toContain(t);          // a lista explicita continua batendo com o texto
    expect(SO_NO_CELULAR.size).toBe(3);
    expect(passosPainel("transporte")).toHaveLength(GUIAS.transporte.passos.length - 1);
    expect(passosPainel("sem_sinal")).toHaveLength(GUIAS.sem_sinal.passos.length - 2);
    expect(passosPainel("apagao")).toEqual(GUIAS.apagao.passos);
    for (const k of GUIAS_PAINEL) expect(passosPainel(k).some((t) => /abaixo|\(acima\)|da lista|Esta página/.test(t))).toBe(false);
    expect(GUIAS_PAINEL).not.toContain("anoitecer");                     // de quem esta na rua
  });
});
