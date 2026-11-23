// A mesma forma quer dizer a mesma coisa no painel e no Modo Rua: os desenhos em comum tem de ser identicos.
import { describe, expect, it } from "vitest";
import { D as RUA } from "../../crise/public/rua/icones.js";
import { D as PAINEL, FORMA_NIVEL, ICONE_DOMINIO } from "./icones";
import { SIMBOLO } from "./simbolos";

describe("ícones do painel × Modo Rua", () => {
  it("todo desenho do painel existe igual no Modo Rua", () => {
    for (const [nome, d] of Object.entries(PAINEL)) expect([nome, RUA[nome]]).toEqual([nome, d]);
  });
  it("uma forma por nível e um ícone por contexto", () => {
    expect(Object.values(FORMA_NIVEL)).toEqual(["ok", "atencao", "alerta", "perigo", "info"]);
    expect(new Set(Object.values(FORMA_NIVEL)).size).toBe(5);
    expect(Object.keys(ICONE_DOMINIO)).toEqual(["avisos", "clima", "mar", "riscos", "saude", "conectividade", "voos", "economia", "noticias"]);
  });
  it("a chama dos mapas de risco é a mesma do Modo Rua (bombeiros)", () => {
    expect(SIMBOLO.fogo).toBe(RUA.bombeiros);
  });
});
