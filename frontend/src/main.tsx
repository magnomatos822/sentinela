import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CssBaseline, ThemeProvider } from "@mui/material";
import App from "./App";
import "@fontsource-variable/inter"; // Inter hospedada no proprio app: offline (service worker guarda /assets/) e sem chamar terceiros
import "./tokens.css";
import "./tema.css";
import { materialTheme } from "./material";

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <ThemeProvider theme={materialTheme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </StrictMode>,
);

// Instalavel e offline (public/sw.js). O navegador so permite service worker em https ou localhost.
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
