// Formatos de hora e data do painel (pt-BR, fuso do navegador), num lugar so. Cada funcao devolve exatamente o texto
// que os cards ja mostravam com a copia local que ela substitui.

/** "14:51" */
export const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** "seg, 23" (dia da semana curto e dia do mes) */
export const diaSemanaDia = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" }).replace(".", "");

/** "seg, 14:51" (dia da semana curto e hora) */
export const diaSemanaHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "");

/** "22 de nov, 23:49" */
export const diaMesHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "");

/** "22/11 23:49" */
export const diaHoraNumerico = (iso: string | Date) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** "22/11/2026" */
export const dataCompleta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** "22/11"; sem data, "?" */
export const dataCurta = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "?");

/** Profundidade do sismo com a classe da sismologia (USGS/IRIS): raso < 70 km, intermediario ate 300, profundo acima.
 *  Informacao, nao limiar de nivel. Sem dado (cache antigo, fonte sem profundidade), "". */
export const profundidade = (km: number | null | undefined) =>
  km == null ? "" : `prof. ${Math.round(km)} km (${km < 70 ? "raso" : km <= 300 ? "intermediário" : "profundo"})`;
