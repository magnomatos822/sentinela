import { createTheme } from "@mui/material/styles";

// Mesmas cores de tokens.css (claro de alto contraste / grafite), seguindo o sistema pelo media query.
export const materialTheme = createTheme({
  cssVariables: { colorSchemeSelector: "media" },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: "#1a56db" },
        success: { main: "#15803d" },
        warning: { main: "#a35a00" },
        error: { main: "#c81e1e" },
        background: { default: "#f2f4f7", paper: "#ffffff" },
        text: { primary: "#0f141a", secondary: "#5b6573" },
      },
    },
    dark: {
      palette: {
        primary: { main: "#7aa7ff" },
        success: { main: "#4ccb7f" },
        warning: { main: "#f0b33f" },
        error: { main: "#ff6b6b" },
        background: { default: "#0d1015", paper: "#161a21" },
        text: { primary: "#eef1f5", secondary: "#98a2b0" },
      },
    },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: 'var(--fonte), system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    h1: { fontWeight: 700, letterSpacing: "-0.02em" },
    h2: { fontWeight: 700, letterSpacing: "-0.01em" },
    button: { fontWeight: 650, textTransform: "none" },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 44, borderRadius: 10, paddingInline: 18 } },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: "none", border: "1px solid var(--linha)" },
      },
    },
    MuiTextField: { defaultProps: { variant: "outlined", size: "small" } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 10 } } },
  },
});
