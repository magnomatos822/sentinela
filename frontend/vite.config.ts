/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// no desenvolvimento (npm run dev) o Vite repassa /api para o backend local;
// no container quem faz isso e o nginx (nginx.conf)
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8000" } },
  test: {
    environment: "jsdom", env: { TZ: "America/Sao_Paulo" }, // horarios previsiveis nos testes
    css: { include: [/tokens\.css/, /tema\.css/] },        // o tema MUI le tokens.css (?raw); sem isto o Vitest entrega vazio
  },
});
