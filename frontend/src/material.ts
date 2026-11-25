import { createTheme } from "@mui/material/styles";
import tokensCss from "./tokens.css?raw";

// cor "alerta" (laranja, nivel 2) no tema e nos componentes que aceitam `color`
declare module "@mui/material/styles" {
  interface Palette { alerta: Palette["primary"] }
  interface PaletteOptions { alerta?: PaletteOptions["primary"] }
}
declare module "@mui/material/Chip" {
  interface ChipPropsColorOverrides { alerta: true }
}

// Tema MUI lido de tokens.css (fonte unica, compartilhada com a pagina de crise e o Modo Rua, que nao usam MUI):
// claro de alto contraste ou grafite, seguindo o sistema pelo media query. Superficies planas, cor so para estado.

/** Pares --nome: valor de um bloco de tokens.css. */
export function lerTokens(css: string, inicioBloco: string): Record<string, string> {
  const i = css.indexOf(inicioBloco);
  if (i < 0) throw new Error(`bloco ausente em tokens.css: ${inicioBloco}`);
  const corpo = css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  const saida: Record<string, string> = {};
  for (const m of corpo.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) saida[m[1]] = m[2].trim();
  return saida;
}

export const CLARO = lerTokens(tokensCss, ":root {");
export const ESCURO = { ...CLARO, ...lerTokens(tokensCss, ':root[data-tema="escuro"]') };
const px = (v: string) => parseFloat(v);

const paleta = (t: Record<string, string>) => ({
  primary: { main: t.acento },
  success: { main: t.n0 },
  warning: { main: t.n1 },   // Atencao (amarelo)
  alerta: { main: t.n2 },    // Alerta (laranja): cor propria da escala de 4 niveis
  error: { main: t.n3 },     // Perigo (vermelho)
  background: { default: t.fundo, paper: t.sup },
  text: { primary: t.texto, secondary: t.fraco },
  divider: t.linha,
});

const tipo = (tamanho: string, peso = CLARO["peso-forte"]) => ({ fontSize: px(tamanho), fontWeight: Number(peso), lineHeight: 1.35 });

export const materialTheme = createTheme({
  cssVariables: { colorSchemeSelector: "media" },
  colorSchemes: { light: { palette: paleta(CLARO) }, dark: { palette: paleta(ESCURO) } },
  shape: { borderRadius: px(CLARO["raio-p"]) },
  typography: {
    fontFamily: CLARO.fonte,
    fontSize: px(CLARO["fs-2"]),
    fontWeightRegular: Number(CLARO.peso),
    fontWeightMedium: Number(CLARO["peso-forte"]),
    fontWeightBold: Number(CLARO["peso-forte"]),
    h1: tipo(CLARO["fs-5"]),
    h2: tipo(CLARO["fs-4"]),
    h3: tipo(CLARO["fs-3"]),
    h4: tipo(CLARO["fs-2"]),
    h5: tipo(CLARO["fs-2"]),
    h6: tipo(CLARO["fs-1"]),
    subtitle1: tipo(CLARO["fs-2"]),
    subtitle2: tipo(CLARO["fs-1"]),
    body1: tipo(CLARO["fs-2"], CLARO.peso),
    body2: tipo(CLARO["fs-1"], CLARO.peso),
    caption: tipo(CLARO["fs-1"], CLARO.peso),
    overline: { ...tipo(CLARO["fs-1"]), letterSpacing: "0.04em" },
    button: { ...tipo(CLARO["fs-2"]), textTransform: "none" },
  },
  components: {
    MuiPaper: {
      defaultProps: { elevation: 0 },
      // superficie e borda pelos tokens (claro/grafite e data-tema), nunca pela paleta: MUI e CSS sempre concordam
      styleOverrides: { root: { backgroundImage: "none", backgroundColor: "var(--sup)", color: "var(--texto)", border: "1px solid var(--linha)" } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 44, paddingInline: 16 } },
    },
    MuiTextField: { defaultProps: { variant: "outlined", size: "small" } },
    MuiChip: {
      defaultProps: { size: "small", variant: "outlined" },
      styleOverrides: { root: { borderRadius: px(CLARO["raio-p"]), fontWeight: Number(CLARO["peso-forte"]), fontSize: px(CLARO["fs-1"]) } },
    },
    MuiTableCell: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: { borderColor: "var(--linha)", color: "var(--texto)", fontVariantNumeric: "tabular-nums" },
        head: { color: "var(--fraco)", fontWeight: Number(CLARO["peso-forte"]), fontSize: px(CLARO["fs-1"]), textTransform: "uppercase", letterSpacing: "0.04em" },
      },
    },
    MuiAlert: { defaultProps: { variant: "outlined" } },
    MuiCssBaseline: { styleOverrides: { body: { backgroundColor: "var(--fundo)", color: "var(--texto)" } } },
    MuiAccordion: { defaultProps: { disableGutters: true, elevation: 0 } },
    MuiTooltip: { defaultProps: { arrow: false } },
  },
});
