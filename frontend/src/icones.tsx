// Icones do painel: o mesmo traco do Modo Rua (24x24, cor do texto). Os desenhos em comum com crise/public/rua/icones.js
// tem de ser identicos (conferido em icones.test.ts): a mesma forma quer dizer a mesma coisa nos dois lados.
import type { Nivel } from "./tipos";

export const D = {
  ok: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 12l3 3 5-6",
  atencao: "M12 3l10 18H2zM12 10v5M12 18h.01",
  alerta: "M12 2l10 10-10 10L2 12zM12 8v5M12 16h.01",
  perigo: "M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 8v5M12 16h.01",
  info: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5M12 8h.01",
  relogio: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2",
  hospital: "M4 4h16v16H4zM12 8v8M8 12h8",
  sinal: "M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01",
  raio: "M13 2L4 14h7l-1 8 9-12h-7z",
  chuva: "M7 15a5 5 0 1 1 1-9.9A6 6 0 0 1 19 9a4 4 0 0 1-1 7.9M8 19l-1 2M12 19l-1 2M16 19l-1 2",
  onibus: "M6 17V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v11M6 12h12M8 20v-3M16 20v-3M5 17h14",
  escudo: "M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  local: "M12 21s-7-6.5-7-11a7 7 0 0 1 14 0c0 4.5-7 11-7 11zM12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
  megafone: "M3 10v4h3l7 4V6l-7 4zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12",
  nuvem: "M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 12a3 3 0 0 1-1 6z",
  ondas: "M2 9c2 0 2-2 4-2s2 2 4 2s2-2 4-2s2 2 4 2s2-2 4-2M2 15c2 0 2-2 4-2s2 2 4 2s2-2 4-2s2 2 4 2s2-2 4-2",
  montanha: "M3 20l6-10 4 6 3-4 5 8z",
  aviao: "M21 15l-8-4V5a1 1 0 0 0-2 0v6l-8 4v2l8-2v4l-2 1.5V22l3-1 3 1v-1.5L13 19v-4l8 2z",
  dinheiro: "M3 6h18v12H3zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M6 9v.01M18 15v.01",
  jornal: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5M8 17h3",
  casa: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
  posto: "M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h12M7 8h6M15 10l3 2v6a1.5 1.5 0 0 0 3 0V9l-3-3",
} as const;
/** Desenhos que so o painel usa (navegacao e busca); o teste de paridade com o Modo Rua olha so `D`. */
const SO_PAINEL = {
  busca: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4",
  menu: "M4 7h16M4 12h16M4 17h16",
  seta: "M5 12h14M13 6l6 6-6 6",
  alvo: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 1v3M12 20v3M1 12h3M20 12h3",
} as const;
export type NomeIcone = keyof typeof D | keyof typeof SO_PAINEL;

/** Forma por nivel (WCAG 1.4.1: nunca so cor): circulo, triangulo, losango, octogono; sem dados = "i". */
export const FORMA_NIVEL: Record<string, keyof typeof D> = { "0": "ok", "1": "atencao", "2": "alerta", "3": "perigo", null: "info" };

/** Icone de cada contexto (chave do setor). */
export const ICONE_DOMINIO: Record<string, NomeIcone> = {
  avisos: "megafone", clima: "nuvem", mar: "ondas", riscos: "montanha", saude: "hospital", conectividade: "sinal",
  voos: "aviao", economia: "dinheiro", noticias: "jornal",
};

export function Icone({ nome, className = "ic", titulo }: { nome: NomeIcone; className?: string; titulo?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden={titulo ? undefined : true} role={titulo ? "img" : undefined}>
      {titulo && <title>{titulo}</title>}
      <path d={nome in D ? D[nome as keyof typeof D] : SO_PAINEL[nome as keyof typeof SO_PAINEL]} />
    </svg>
  );
}

/** O MUI (Chip) clona o icone passando a propria classe: a base "ic ic-nivel" e sempre somada. */
export const IconeNivel = ({ nivel, className }: { nivel: Nivel; className?: string }) =>
  <Icone nome={FORMA_NIVEL[String(nivel)]} className={`ic ic-nivel${className ? ` ${className}` : ""}`} />;
