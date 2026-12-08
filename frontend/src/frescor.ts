// Dado velho marcado no lugar (ISA-101): o nivel continua, mas fica claro que nao e de agora. Usa o horario que o
// servidor gravou (`atualizado`), a memoria de crise (`velho_de`), a ultima tentativa do navegador (`erro`) e a copia do
// aparelho (`copia`: o servidor nao respondeu e o service worker devolveu a ultima resposta guardada).
// Folga larga: o cache do servidor soma ao intervalo do navegador (um card de 10 min pode ter ate ~20 min normal).
import type { Periodico } from "./api";
import { INTERVALO_AMBIENTE_MS, INTERVALO_AVISOS_MS, INTERVALO_CONECTIVIDADE_MS, INTERVALO_MAR_MS, INTERVALO_NOTICIAS_MS } from "./api";

export type EstadoFrescor = "vivo" | "atrasado" | "velho" | "sem";
export interface Frescor { estado: EstadoFrescor; desde: number | null; texto: string }

export const ATRASADO_X = 3;   // intervalos sem dado novo -> atrasado
export const VELHO_X = 8;      // -> velho

/** Intervalo esperado de cada card (os mesmos do api.ts). */
export const INTERVALO_CARD: Record<string, number> = {
  avisos: INTERVALO_AVISOS_MS, clima: INTERVALO_AMBIENTE_MS, saude: INTERVALO_AMBIENTE_MS, riscos: INTERVALO_AMBIENTE_MS,
  mar: INTERVALO_MAR_MS, conectividade: INTERVALO_CONECTIVIDADE_MS, economia: INTERVALO_AMBIENTE_MS, noticias: INTERVALO_NOTICIAS_MS,
};

const hm = (ms: number, agora: number) => {
  const d = new Date(ms);
  const mesmoDia = new Date(agora).toDateString() === d.toDateString();
  return d.toLocaleString("pt-BR", mesmoDia ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

export function frescor<T extends { atualizado?: string | null; velho_de?: string | null }>(
  p: Periodico<T> | null | undefined, intervaloMs: number, agora = Date.now(),
): Frescor {
  const d = p?.dados;
  if (!d) return { estado: "sem", desde: null, texto: p?.erro ? `sem dados (${p.erro})` : "sem dados" };
  const velho = d.velho_de ? Date.parse(d.velho_de) : NaN;
  if (Number.isFinite(velho)) return { estado: "velho", desde: velho, texto: `dados de ${hm(velho, agora)} (fontes fora)` };
  const copia = p?.copia ? Date.parse(p.copia) : NaN;
  const t = d.atualizado ? Date.parse(d.atualizado) : Number.isFinite(copia) ? copia
    : !p?.copia && p?.ultimaResposta ? p.ultimaResposta.getTime() : NaN;
  if (p?.copia) {   // copia do aparelho: nunca "vivo" (ultimaResposta e a hora em que o service worker a devolveu)
    if (!Number.isFinite(t)) return { estado: "atrasado", desde: null, texto: "cópia do aparelho" };
    return { estado: agora - t > VELHO_X * intervaloMs ? "velho" : "atrasado", desde: t, texto: `dados de ${hm(t, agora)} (cópia do aparelho)` };
  }
  if (!Number.isFinite(t)) return { estado: "vivo", desde: null, texto: "" };
  const idade = agora - t;
  if (idade > VELHO_X * intervaloMs) return { estado: "velho", desde: t, texto: `dados de ${hm(t, agora)}` };
  if (idade > ATRASADO_X * intervaloMs || p?.erro) return { estado: "atrasado", desde: t, texto: `dados de ${hm(t, agora)}` };
  return { estado: "vivo", desde: t, texto: `dados de ${hm(t, agora)}` };
}
