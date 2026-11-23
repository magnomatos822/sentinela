// O tema MUI le os valores de tokens.css (fonte unica, compartilhada com a pagina de crise e o Modo Rua).
import { describe, expect, it } from "vitest";
import { CLARO, ESCURO, lerTokens, materialTheme } from "./material";
import css from "./tema.css?raw";
import tokens from "./tokens.css?raw";

describe("tema MUI a partir de tokens.css", () => {
  // WCAG 2.2: cor de nivel sobre as superficies, nos dois temas, >= 4,5:1; no grafite, amarelo > laranja > vermelho em
  // luminancia (quem nao distingue matiz ainda separa os tres). No claro a forma por nivel (icones.tsx) faz esse papel.
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  it("cores de nível legíveis (≥ 4,5:1) e separadas no grafite", () => {
    for (const t of [CLARO, ESCURO]) for (const n of ["n0", "n1", "n2", "n3"]) for (const fundo of ["sup", "fundo"]) {
      expect([n, fundo, contraste(t[n], t[fundo]) >= 4.5]).toEqual([n, fundo, true]);
    }
    expect(lum(ESCURO.n1) - lum(ESCURO.n2)).toBeGreaterThan(0.1);
    expect(lum(ESCURO.n2) - lum(ESCURO.n3)).toBeGreaterThan(0.1);
    expect(new Set(["n1", "n2", "n3"].map((n) => CLARO[n])).size).toBe(3);
  });

  // Daltonismo: selos preenchidos de Atencao, Alerta e Perigo separados sob protanopia, deuteranopia e tritanopia
  // (Machado, Oliveira & Fernandes 2009, severidade 1,0; distancia OKLab x100, alvo >= 8) e em visao normal (>= 15);
  // claridade descendo amarelo > laranja > vermelho (le-se mesmo sem cor nenhuma); tinta sobre o selo >= 4,5:1.
  const MACHADO: Record<string, number[][]> = {
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
    tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
  };
  const linear = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const oklab = ([r, g, b]: number[]) => {
    const [l, m, s] = [
      0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
      0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
      0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
    ].map(Math.cbrt);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const simular = (hex: string, tipo?: string) => {
    const c = linear(hex);
    return oklab(tipo ? MACHADO[tipo].map((linha) => Math.min(1, Math.max(0, linha.reduce((s, k, i) => s + k * c[i], 0)))) : c);
  };
  const dE = (a: string, b: string, tipo?: string) => { const [x, y] = [simular(a, tipo), simular(b, tipo)]; return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
  it("selos de nível distinguíveis com daltonismo e sem cor (claro e grafite)", () => {
    for (const t of [CLARO, ESCURO]) {
      for (const [a, b] of [["n1-f", "n2-f"], ["n2-f", "n3-f"], ["n1-f", "n3-f"]]) {
        for (const tipo of ["protan", "deutan", "tritan"]) expect([a, b, tipo, dE(t[a], t[b], tipo) >= 8]).toEqual([a, b, tipo, true]);
        expect([a, b, dE(t[a], t[b]) >= 15]).toEqual([a, b, true]);
      }
      const L = ["n1-f", "n2-f", "n3-f"].map((n) => simular(t[n])[0]);
      expect(L[0] - L[1]).toBeGreaterThan(0.06);
      expect(L[1] - L[2]).toBeGreaterThan(0.06);
      for (const n of ["n1", "n2", "n3"]) expect([n, contraste(t[`${n}-f`], t[`${n}-t`]) >= 4.5]).toEqual([n, true]);
      expect(contraste(t.n1, t.sup)).toBeGreaterThanOrEqual(3); // borda do selo amarelo contra a superficie (1.4.11)
    }
  });

  it("marcas pequenas levam forma por nível e há modo de alto contraste", () => {
    for (const n of ["n0", "n1", "n2", "n3", "nx"]) expect(css).toMatch(new RegExp(`\\.${n}\\{--forma:`));
    expect(css).toMatch(/\.led,\.dot\{clip-path:var\(--forma/);
    expect(css).toMatch(/\.vg-tira i\.n3\{height:100%\}/);
    expect(css).toMatch(/@media \(prefers-contrast:more\)/);
    expect(css).toMatch(/@media \(forced-colors:active\)/);
  });

  it("lê os blocos claro e grafite", () => {
    expect(lerTokens(tokens, ":root {")).toMatchObject({ acento: "#1a56db", n0: "#15803d", "fs-2": "14px", "raio-p": "6px" });
    expect(ESCURO).toMatchObject({ acento: "#7aa7ff", fundo: "#0d1015", "fs-2": "14px" }); // escuro herda escala do claro
    expect(() => lerTokens(tokens, ":root[data-tema=\"x\"]")).toThrow(/bloco ausente/);
  });

  it("paleta, escala e raio vêm dos tokens", () => {
    type Esquema = { palette: Record<string, { main?: string; default?: string }> };
    const esquemas = (materialTheme as unknown as { colorSchemes: Record<string, Esquema> }).colorSchemes;
    expect(esquemas.light.palette.primary.main).toBe(CLARO.acento);
    expect(esquemas.light.palette.warning.main).toBe(CLARO.n1);
    expect(esquemas.dark.palette.error.main).toBe(ESCURO.n3);       // Perigo
    expect(esquemas.light.palette.alerta.main).toBe(CLARO.n2);      // Alerta (laranja)
    expect(esquemas.dark.palette.background.default).toBe(ESCURO.fundo);
    expect(materialTheme.shape.borderRadius).toBe(6);
    expect(materialTheme.typography.fontFamily).toBe(CLARO.fonte);
    const tamanhos = (["h1", "h2", "h3", "h4", "h6", "body1", "body2", "button"] as const)
      .map((k) => (materialTheme.typography[k] as { fontSize: number | string }).fontSize);
    for (const t of tamanhos) expect([12, 14, 16, 20, 28]).toContain(t);
  });

  it("tema.css usa só a escala de tipos e os tokens (sem apelidos de cor)", () => {
    const px = [...css.matchAll(/\bfont(?:-size)?:[^;}]*?(?<![\d.])(\d+(?:\.\d+)?)px/g)].map((m) => m[1]);
    expect(px).toEqual([]);
    expect(css).not.toMatch(/var\(--(painel|painel-2|bg|cy|tx|mu|v0|v1|v2|vx)\)/);
    expect(css).not.toMatch(/border-left:3px/);
  });
});
