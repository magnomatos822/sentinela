// Icones do Modo Rua: traco simples (24x24, cor do texto), montados pelo DOM (nada vira HTML). Sem biblioteca externa.
const NS = "http://www.w3.org/2000/svg";
export const D = {
  casa: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
  sol: "M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8",
  lua: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  hospital: "M4 4h16v16H4zM12 8v8M8 12h8",
  policia: "M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6z",
  farmacia: "M8.5 15.5l7-7a3.5 3.5 0 0 0-5-5l-7 7a3.5 3.5 0 0 0 5 5zM7 9l5 5",
  posto: "M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h12M7 8h6M15 10l3 2v6a1.5 1.5 0 0 0 3 0V9l-3-3",
  onibus: "M6 17V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v11M6 12h12M8 20v-3M16 20v-3M5 17h14",
  bombeiros: "M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5c0 2 1 3 2 3c0-3-1-5 1-8.5z",
  sinal: "M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01",
  semSinal: "M3 3l18 18M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 5-3.2M22 9a15 15 0 0 0-9.5-4M12 19.5h.01",
  ajustes: "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M19 12l2-1-1-3-2 .3-1.4-1.4L17 4l-3-1-1 2h-2L10 3 7 4l.4 2.9L6 8.3 4 8l-1 3 2 1v1L3 14l1 3 2-.3 1.4 1.4L7 20l3 1 1-2h2l1 2 3-1-.4-2.9 1.4-1.4 2 .3 1-3-2-1z",
  atencao: "M12 3l10 18H2zM12 10v5M12 18h.01",
  ok: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 12l3 3 5-6",
  perigo: "M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 8v5M12 16h.01",
  seta: "M12 20V4M6 10l6-6 6 6",
  telefone: "M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z",
  mensagem: "M4 5h16v11H8l-4 4z",
  guias: "M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z",
  carro: "M5 16l1.5-5a2 2 0 0 1 2-1.5h7a2 2 0 0 1 2 1.5L19 16M4 16h16v3H4zM7 19v2M17 19v2",
  local: "M12 21s-7-6.5-7-11a7 7 0 0 1 14 0c0 4.5-7 11-7 11zM12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
  relogio: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2",
  raio: "M13 2L4 14h7l-1 8 9-12h-7z",
  chuva: "M7 15a5 5 0 1 1 1-9.9A6 6 0 0 1 19 9a4 4 0 0 1-1 7.9M8 19l-1 2M12 19l-1 2M16 19l-1 2",
  calor: "M12 14V4a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0M14 9V7",
  bussola: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M15.5 8.5l-2 5-5 2 2-5z",
  sos: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v6M12 16h.01",
  voltar: "M15 6l-6 6 6 6",
  avancar: "M9 6l6 6-6 6",
  escudo: "M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  copiar: "M9 9h11v11H9zM5 15V4h11",
  info: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5M12 8h.01",
  // forma por nivel (nunca so cor): circulo Normal, triangulo Atencao, losango Alerta, octogono Perigo
  // (os mesmos desenhos em frontend/src/icones.tsx, conferidos em teste)
  alerta: "M12 2l10 10-10 10L2 12zM12 8v5M12 16h.01",
  // dominios do painel (mesmos desenhos no painel)
  megafone: "M3 10v4h3l7 4V6l-7 4zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12",
  nuvem: "M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 12a3 3 0 0 1-1 6z",
  ondas: "M2 9c2 0 2-2 4-2s2 2 4 2s2-2 4-2s2 2 4 2s2-2 4-2M2 15c2 0 2-2 4-2s2 2 4 2s2-2 4-2s2 2 4 2s2-2 4-2",
  montanha: "M3 20l6-10 4 6 3-4 5 8z",
  aviao: "M21 15l-8-4V5a1 1 0 0 0-2 0v6l-8 4v2l8-2v4l-2 1.5V22l3-1 3 1v-1.5L13 19v-4l8 2z",
  dinheiro: "M3 6h18v12H3zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M6 9v.01M18 15v.01",
  jornal: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5M8 17h3",
  // manobras (setas de navegacao); o retorno e desenhado pela esquerda (mao de direcao a direita, como no Brasil)
  "m-reto": "M12 21V4M5 11l7-7 7 7",
  "m-direita": "M7 21v-8a4 4 0 0 1 4-4h9M15 4l5 5-5 5",
  "m-esquerda": "M17 21v-8a4 4 0 0 0-4-4H4M9 4L4 9l5 5",
  "m-leve-direita": "M9 21v-7l8-8M11 5h7v7",
  "m-leve-esquerda": "M15 21v-7L7 6M13 5H6v7",
  "m-fechada-direita": "M7 21V9a4 4 0 0 1 8 0v0l4 8M13 16l6 1 1-6",
  "m-fechada-esquerda": "M17 21V9a4 4 0 0 0-8 0v0l-4 8M11 16l-6 1-1-6",
  "m-retorno": "M17 21V9a5 5 0 0 0-10 0v7M3 12l4 4 4-4",
  "m-rotatoria": "M12 22v-5.5M12 16.5a4.5 4.5 0 1 1 0-9a4.5 4.5 0 0 1 0 9zM12 7.5V2M8.5 5.5L12 2l3.5 3.5",
  "m-chegada": "M6 21V4M6 4h11l-2.5 4L17 12H6",
};

/** <svg> do icone `nome` (decorativo: aria-hidden). */
export function icone(nome, classe = "ic") {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", classe);
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", D[nome] || D.local);
  svg.appendChild(p);
  return svg;
}

export const ICONE_TIPO = { hospital: "hospital", upa: "hospital", policia: "policia", farmacia: "farmacia", posto: "posto",
  estacao: "onibus", terminal: "onibus", bombeiros: "bombeiros" };
