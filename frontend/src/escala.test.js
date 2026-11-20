// Escala de 4 niveis no aparelho (crise/public/escala.js): pacote antigo (sem "escala", 2 = vermelho) vira 3 na leitura.
import { describe, expect, it } from "vitest";
import { CLASSE, NIVEL, normalizarEscala } from "../../crise/public/escala.js";

describe("escala de 4 níveis no aparelho", () => {
  it("pacote antigo: todo nível 2 vira 3, em qualquer profundidade; o resto fica", () => {
    const antigo = { geral: 2, setores: [{ nivel: 2 }, { nivel: 1 }], rua: { diagnostico: { itens: [{ nivel: 2, grau: 2 }], condicoes: [{ nivel: 0 }] } } };
    normalizarEscala(antigo);
    expect(antigo).toEqual({ geral: 3, setores: [{ nivel: 3 }, { nivel: 1 }], rua: { diagnostico: { itens: [{ nivel: 3, grau: 2 }], condicoes: [{ nivel: 0 }] } } });
  });

  it("pacote novo (escala 4) volta como está: 2 é Alerta", () => {
    const novo = { escala: 4, geral: 2, setores: [{ nivel: 2 }] };
    expect(normalizarEscala(novo)).toEqual({ escala: 4, geral: 2, setores: [{ nivel: 2 }] });
    expect(normalizarEscala(null)).toBeNull();
    expect([NIVEL[2], CLASSE[3]]).toEqual(["Alerta", "n3"]);
  });
});
