import { createTheme } from "@mui/material/styles";

export const materialTheme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#3ee6ff" },
    success: { main: "#33f29a" },
    warning: { main: "#ffc23d" },
    error: { main: "#ff4d5e" },
    background: { default: "#04070b", paper: "#08121a" },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    h1: { fontWeight: 700, letterSpacing: "-0.02em" },
    h2: { fontWeight: 700, letterSpacing: "-0.01em" },
    button: { fontWeight: 700, textTransform: "none" },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { minHeight: 44, borderRadius: 10, paddingInline: 18 } },
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: "none", border: "1px solid rgba(148, 190, 204, .14)" },
      },
    },
    MuiTextField: { defaultProps: { variant: "outlined", size: "small" } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 10 } } },
  },
});
