// Fase da operacao (faixa mestre) e posicao fixa das secoes da Visao geral, no modelo de cabine de avioes grandes:
// a fase muda o que se enfatiza, nunca onde cada coisa fica (FAA AC 25.1322-1: alertas em lugar fixo; ISA-101: memoria
// espacial). Puro e sem rede: o painel e os testes usam o mesmo calculo.
import type { Modo } from "./cascata";
import type { Entrada } from "./ciencia";
import type { Nivel } from "./tipos";

/** Normal; Preparacao (algo previsto); Resposta (Atencao ou mais medido, ou falha em cadeia); Recuperacao (o nivel
 *  caiu de Alerta/Perigo nas ultimas 24 h: ainda ha efeitos e checagens, como comida, agua e energia que voltou). */
export type Fase = "normal" | "preparacao" | "resposta" | "recuperacao";
export const ROTULO_FASE: Record<Fase, string> = { normal: "Normal", preparacao: "Preparação", resposta: "Resposta", recuperacao: "Recuperação" };
export const RECUPERACAO_H = 24;

export function faseOperacao({ geral, modo, preparar, diario, agora, terminou = false }: {
  geral: Nivel; modo: Modo; preparar: boolean; diario: Entrada[]; agora: number;
  terminou?: boolean; // uma crise com procedimento terminou nas ultimas 24 h (memoria de planos.ts)
}): Fase {
  const g = geral ?? 0;
  if (modo === "crise" || g >= 2) return "resposta";
  const caiu = diario.some((e) => agora - e.t < RECUPERACAO_H * 3_600_000 && (e.de ?? 0) >= 2 && (e.para ?? 0) < (e.de ?? 0));
  if (caiu || terminou) return "recuperacao";
  if (modo === "atencao") return "resposta";
  return preparar ? "preparacao" : "normal";
}

/** Colunas fixas: Alertas e acoes (o que pede acao), Agora (percepcao), O que vem (projecao; Endsley 1995). A ordem no
 *  DOM e a do celular (Alertas e acoes primeiro); no computador, Agora fica a esquerda pela grade (tema.css). */
export const COLUNAS = [
  { chave: "alertas", titulo: "Alertas e ações" },
  { chave: "agora", titulo: "Agora" },
  { chave: "vem", titulo: "O que vem" },
] as const;
export type Coluna = (typeof COLUNAS)[number]["chave"];

/** Coluna em foco por fase: so muda a enfase (titulo marcado), nunca a posicao. */
export const FOCO: Record<Fase, Coluna | null> = { normal: null, preparacao: "vem", resposta: "alertas", recuperacao: "alertas" };
