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
    for (const t of [CLARO, ESCURO]) for (const n of ["n0", "n1", "n2", "n3"]) for (const fundo of ["sup", "sup2", "sup-3", "fundo"]) {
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

  // Camadas: pagina < superficie < painel elevado, separadas o bastante para a sombra nao ser a unica pista (a borda faz o resto).
  it("camadas, escala de destaque, espaçamento e alto contraste (tokens aditivos)", () => {
    for (const t of [CLARO, ESCURO]) {
      expect(contraste(t.sup, t.fundo)).toBeGreaterThanOrEqual(1.1);
      expect(contraste(t["sup-3"], t.fundo)).toBeGreaterThanOrEqual(1.1);
      expect(t["sombra-card"]).not.toBe("none");
      expect(t["raio-g"]).toBe("14px");
    }
    expect(["fs-6", "fs-7"].map((k) => CLARO[k])).toEqual(["40px", "56px"]);     // so destaque; o MUI segue em 12..28
    expect(["e-1", "e-2", "e-3", "e-4", "e-5", "e-6"].map((k) => CLARO[k])).toEqual(["4px", "8px", "12px", "16px", "24px", "32px"]);
    expect(Object.keys(CLARO).filter((k) => /^(aqi|uv)-/.test(k))).toHaveLength(11);   // escalas oficiais, iguais nos dois temas
    expect(ESCURO["aqi-1"]).toBe(CLARO["aqi-1"]);
    expect(tokens).toMatch(/@media \(prefers-contrast: more\) \{ :root:root \{ --sombra-card: none; \} \}/);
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
    expect(ESCURO).toMatchObject({ acento: "#7aa7ff", fundo: "#0a0d12", "fs-2": "14px" }); // escuro herda escala do claro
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

  // Tabelas (C3): cabecalho no estilo dos rotulos da faixa de numeros, sem moldura propria dentro de bloco, texto que quebra e
  // so numero e hora sem quebra, hover neutro (cor so para estado).
  it("tabelas: cabeçalho em caixa alta pelo tema MUI; tema.css sem moldura própria no bloco e sem nowrap geral", () => {
    const cel = (materialTheme.components as { MuiTableCell: { styleOverrides: { head: Record<string, unknown> } } }).MuiTableCell.styleOverrides.head;
    expect(cel).toMatchObject({ textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--fraco)" });
    expect(css).toMatch(/\.MuiTable-root \.MuiTableCell-root\{padding:var\(--e-2\) var\(--e-3\)\}/);                 // escala de espacamento
    expect(css).toMatch(/\.amb-bloco \.MuiTableContainer-root\{background:transparent;border:0;border-radius:0\}/);   // o painel do bloco e a caixa
    expect(css).toMatch(/\.amb-bloco \.MuiTable-root \.MuiTableCell-root:first-child\{padding-left:0\}/);
    expect(css).toMatch(/\.amb-bloco \.MuiTableHead-root \.MuiTableCell-root\{border-bottom:1px solid var\(--linha-forte\)\}/);
    expect(css).not.toMatch(/\.saude-tabela \.MuiTableCell-root\{white-space:nowrap\}/);                              // o nowrap geral saiu
    expect(css).toMatch(/\.saude-tabela \.MuiTableCell-alignRight\{white-space:nowrap\}/);                          // so numero e hora
    const hover = css.match(/\.amb-bloco \.MuiTableBody-root \.MuiTableRow-root:hover\{([^}]*)\}/)![1];
    expect(hover).toBe("background:var(--sup)");                                                                       // neutro, sem acento
  });

  // Mar e Tempo no padrao dos outros cards, so estilo (C4b): sem mudar a estrutura dos paineis
  it("Mar e Tempo: medidas e dias como a faixa de números, 'agora' no degrau de destaque, tabela de marés sem moldura própria", () => {
    expect(css).toMatch(/\.mar-med\{border-radius:var\(--raio\);padding:var\(--e-3\) var\(--e-4\);background:var\(--sup2\);border:1px solid var\(--linha\)\}/);
    expect(css).toMatch(/\.mar-med \.rot,\.mar-mares \.rot,\.tempo-dia \.rot\{[^}]*text-transform:uppercase;letter-spacing:\.04em\}/);
    expect(css).toMatch(/\.tempo-dia\{[^}]*padding:var\(--e-3\) var\(--e-4\);background:var\(--sup2\);/);
    expect(css).toMatch(/\.tempo-agora\{[^}]*background:var\(--sup2\);border:1px solid var\(--linha\);border-radius:var\(--raio\)\}/);
    expect(css).toMatch(/\.tempo-temp\{font:600 var\(--fs-6\)\/1\.1 var\(--fonte\)/);
    expect(css).toMatch(/\.mar-mares \.MuiTableContainer-root\{background:transparent;border:0;border-radius:0\}/);
    expect(css).toMatch(/\.mar-mares \.MuiTableBody-root \.MuiTableRow-root:hover\{background:var\(--sup\)\}/);   // hover neutro
    expect(css).not.toMatch(/\.(mar|tempo)\{[^}]*gap:1[0-9]px/);                                                    // espacamento pela escala --e-*
  });

  it("tema.css usa só a escala de tipos e os tokens (sem apelidos de cor)", () => {
    const px = [...css.matchAll(/\bfont(?:-size)?:[^;}]*?(?<![\d.])(\d+(?:\.\d+)?)px/g)].map((m) => m[1]);
    expect(px).toEqual([]);
    expect(css).not.toMatch(/var\(--(painel|painel-2|bg|cy|tx|mu|v0|v1|v2|vx)\)/);
    expect(css).not.toMatch(/border-left:3px/);
  });
});
