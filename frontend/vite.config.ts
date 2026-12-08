/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// no desenvolvimento (npm run dev) o Vite repassa /api para o backend local;
// no container quem faz isso e o nginx (nginx.conf)
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8000" } },
  build: {
    // o service worker (public/sw.js) le este manifesto: guarda os arquivos do build atual e apaga os de builds antigos
    manifest: "manifesto-app.json",
    // bibliotecas em pedacos proprios: mudam raramente, entao um deploy so do painel nao obriga o celular a baixar de
    // novo React, MUI e Leaflet (o nome com hash so muda quando a biblioteca muda)
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "mapa", test: /[\\/]node_modules[\\/]leaflet[\\/]/ },
            { name: "base", test: /[\\/]node_modules[\\/](?!leaflet[\\/]|@fontsource)/ },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom", env: { TZ: "America/Sao_Paulo" }, // horarios previsiveis nos testes
    css: { include: [/tokens\.css/, /tema\.css/] },        // o tema MUI le tokens.css (?raw); sem isto o Vitest entrega vazio
  },
});
