import { describe, expect, it } from "vitest";
import { corSegura, janela, resumoAvisos } from "./avisos";
import { aviso, avisos } from "./teste/avisos";

describe("resumo", () => {
  it("sem cobertura", () => {
    expect(resumoAvisos(avisos({ cobertura: false }))).toBe("Nenhuma fonte de avisos cobre sua região");
  });
});

describe("janela e cor", () => {
  const agora = Date.parse("2026-11-10T15:00:00Z"); // 12:00 em Brasilia
  it("texto e fracao", () => {
    expect(janela(aviso(), agora)).toEqual({ texto: "termina em 12 h", fracao: expect.closeTo(0.5, 1) });
    expect(janela(aviso({ inicio: "2026-11-10T18:00:00Z" }), agora).texto).toBe("começa em 3 h");
    expect(janela(aviso({ fim: null }), agora)).toEqual({ texto: "sem fim informado", fracao: null });
    expect(janela(aviso({ fim: "2026-11-10T15:20:00Z" }), agora).texto).toBe("termina em 20 min");
    expect(janela(aviso({ fim: "2026-11-14T15:00:00Z" }), agora).texto).toBe("termina em 4 dias");
    expect(janela(aviso({ fim: "2026-11-10T14:00:00Z" }), agora).texto).toBe("encerrado");
  });
  it("cor da fonte so se for hexadecimal", () => {
    expect(corSegura(aviso())).toBe("#FFFE00");
    expect(corSegura(aviso({ cor: "red;background:url(x)", grau: 3 }))).toBe("#ff3b3b");
  });
});
