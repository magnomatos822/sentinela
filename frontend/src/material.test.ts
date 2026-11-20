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
