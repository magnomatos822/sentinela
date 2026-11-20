// Modo Rua com a escala de 4 niveis e dado velho marcado no lugar (telas.js, logica.js: frescorPacote).
import { describe, expect, it } from "vitest";
import { frescorPacote } from "../../crise/public/rua/logica.js";
import { renderAgora } from "../../crise/public/rua/telas.js";

const AGORA = Date.parse("2026-11-13T15:00:00Z");   // 12:00 em Fortaleza: longe do escuro
const CASA = { lat: -3.7171, lon: -38.5359 };
const MIN = 60_000;
const diag = (extra = {}) => ({ situacao: "normal", frase: "Nenhuma falha regional detectada.", itens: [], guias: [], fontes_fora: [], condicoes: [], ...extra });
const estado = (gerado, d = diag(), extra = {}) => ({
  r: { rua: { casa: CASA, gerado, diagnostico: d, pontos: { lista: [] } } }, vigia: null, pos: CASA, online: true, agora: AGORA,
  contatos: [], feito: {}, ...extra });

describe("dado velho no Modo Rua", () => {
  it("pacote a cada 15 min: > 45 min atrasado, > 2 h velho; vigia a cada 30 min", () => {
    const g = (min) => new Date(AGORA - min * MIN).toISOString();
    expect(frescorPacote(g(20), AGORA)).toEqual({ estado: "vivo", idade: 20 });
    expect(frescorPacote(g(50), AGORA).estado).toBe("atrasado");
    expect(frescorPacote(g(130), AGORA).estado).toBe("velho");
    expect(frescorPacote(g(50), AGORA, 30).estado).toBe("vivo");
    expect(frescorPacote(null, AGORA)).toEqual({ estado: "sem", idade: null });
  });

  it("faixa ganha o selo hachurado só quando atrasado ou velho; indicador de internet acompanha", () => {
    const raiz = document.createElement("div");
    renderAgora(estado(new Date(AGORA - 10 * MIN).toISOString()), raiz);
    expect(raiz.querySelector(".faixa .selo-frescor")).toBeNull();
    renderAgora(estado(new Date(AGORA - 150 * MIN).toISOString()), raiz);
    const selo = raiz.querySelector(".faixa .selo-frescor");
    expect(selo.className).toBe("selo-frescor velho");
    expect(selo.textContent).toBe("Dados velhos: de 09:30, há 2 h 30");
    const net = [...raiz.querySelectorAll(".tile")].find((t) => t.querySelector(".tile-rot").textContent === "Internet");
    expect(net.className).toContain("n1");
  });
});

describe("escala de 4 níveis nos cartões", () => {
  it("cartão de condição leva o selo com forma e palavra do nível", () => {
    const d = diag({ situacao: "chuva", frase: "Chuva forte.", condicoes: [{ tipo: "chuva", nivel: 2 }],
      itens: [{ tipo: "chuva", nivel: 2, texto: "Chuva forte prevista", fonte: "Open-Meteo" }] });
    const raiz = document.createElement("div");
    renderAgora(estado(new Date(AGORA - 5 * MIN).toISOString(), d), raiz);
    const selo = raiz.querySelector(".cond .selo-nivel");
    expect(selo.className).toBe("selo-nivel n2");
    expect(selo.textContent).toBe("Alerta");
    expect(raiz.querySelector(".faixa").className).toContain("n2");
    expect(raiz.querySelector(".faixa-palavra").textContent).toBe("ALERTA");
  });
});
