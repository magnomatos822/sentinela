// Paleta de simbolos de risco dos mapas (Riscos e Mapa de situacao): o desenho diz O QUE e (incendio, sismo, ciclone...),
// a forma do nivel (FORMA_NIVEL) diz QUAO GRAVE. Traco 24x24 igual ao de icones.tsx, em tinta neutra (cor so para estado:
// o unico colorido no marcador e o selo do nivel). Sem emoji: cada sistema desenha diferente e nao segue o tema.
// Referencia de pictogramas: icones humanitarios da ONU (OCHA) e os do GDACS. So no painel (o Modo Rua nao usa estes
// mapas); a chama e a mesma do Modo Rua (`bombeiros`), conferida em teste.

export const SIMBOLO = {
  fogo: "M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5c0 2 1 3 2 3c0-3-1-5 1-8.5z",
  sismo: "M2 12h4l2-5 3 11 3-15 3 13 2-4h3",
  ciclone: "M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M14 9.8C15.5 6 19 5 21 6.5M10 14.2C8.5 18 5 19 3 17.5M9.8 10C6 8.5 5 5 6.5 3M14.2 14c3.8 1.5 4.8 5 3.3 7",
  inundacao: "M4 11l8-6 8 6M6.5 9.5V14h11V9.5M2 18c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5M2 21.5c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5",
  vulcao: "M3 21l6.5-10h5L21 21zM9.5 11l2.5 3 2.5-3M10.5 7.5c0-2 2-2.5 1.5-5M14 8c.5-2 2.5-2 2.5-4.5",
  seca: "M12 3v2M6 5.5l1.2 1.4M18 5.5l-1.2 1.4M3.5 11h2M18.5 11h2M8 13a4 4 0 0 1 8 0M3 16h18M7.5 16l1.5 2.5-1 2.5M15.5 16l-1.2 2 1.4 3M12 16v3",
  tsunami: "M2 19c3 0 4.5-2 5.5-5.5C9 8.5 12.5 5 17.5 5c-2 1.5-3 3.5-2.5 6 .4 2 2.6 3 4.5 2.4M2 22h20",
  generico: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5M12 8h.01",
} as const;
export type NomeSimbolo = keyof typeof SIMBOLO;

/** Codigo do GDACS -> simbolo. Codigo desconhecido cai no generico ("i"). */
export const SIMBOLO_GDACS: Record<string, NomeSimbolo> = {
  EQ: "sismo", TC: "ciclone", FL: "inundacao", VO: "vulcao", DR: "seca", WF: "fogo", TS: "tsunami",
};
export const simboloGdacs = (codigo?: string | null): NomeSimbolo => (codigo && SIMBOLO_GDACS[codigo]) || "generico";

/** Nome do tipo na legenda. */
export const NOME_SIMBOLO: Record<NomeSimbolo, string> = {
  fogo: "incêndio", sismo: "sismo", ciclone: "ciclone", inundacao: "inundação", vulcao: "vulcão", seca: "seca",
  tsunami: "tsunami", generico: "outro evento",
};
