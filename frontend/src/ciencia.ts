// Gestao de alarmes (ISA-18.2 / EEMUA 191): cada motivo do nivel e "novo" ate a pessoa dar ciencia; ciente fica compacto;
// subir de nivel reabre como novo; o que saiu (normalizou) some depois de 24 h. Guardado so no navegador, por lugar.
// Diario: cada mudanca de nivel de um contexto com a hora, 7 dias (evolucao do "desde sua ultima visita").
import { useSyncExternalStore } from "react";
import type { Estado, Nivel } from "./tipos";
import type { Motivo } from "./visao";

const H = 3_600_000;
export const NORMALIZADO_H = 24;
export const DIARIO_DIAS = 7;
const CHAVE_CIENCIA = (lugar: string) => `sentinela:ciencia:${lugar}`;
const CHAVE_DIARIO = (lugar: string) => `sentinela:diario:${lugar}`;

type Ciencias = Record<string, { nivel: number; em: number; visto: number }>;

/** Assinatura estavel: card + texto sem numeros (62 mm -> 70 mm nao e outro alarme). O nivel vai a parte. */
export function assinatura(m: Pick<Motivo, "card" | "texto">): string {
  const texto = m.texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[\d.,]+/g, "#").replace(/\s+/g, " ").trim();
  return `${m.card}|${texto}`;
}

const ler = <T,>(k: string, padrao: T): T => {
  try { return JSON.parse(localStorage.getItem(k) || "null") ?? padrao; } catch { return padrao; }
};
const gravar = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

// store minimo: quem da ciencia avisa quem conta (barra de status e Visao geral se atualizam juntas)
const ouvintes = new Set<() => void>();
let versao = 0;
const avisar = () => { versao++; ouvintes.forEach((f) => f()); };
export function useVersaoCiencia() {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => versao);
}

export type EstadoAlarme = "novo" | "ciente";
export interface Alarme extends Motivo { id: string; estado: EstadoAlarme }

/** Motivos com o estado de cada um; limpa as ciencias de quem normalizou ha mais de 24 h (marca `visto` dos ativos). */
export function alarmes(motivos: Motivo[], lugar = "minha", agora = Date.now()): Alarme[] {
  const c = ler<Ciencias>(CHAVE_CIENCIA(lugar), {});
  const ativos = new Set<string>();
  const saida = motivos.map((m) => {
    const id = assinatura(m);
    ativos.add(id);
    const ciente = c[id] && m.nivel <= c[id].nivel;
    return { ...m, id, estado: (ciente ? "ciente" : "novo") as EstadoAlarme };
  });
  let mudou = false;
  for (const [id, v] of Object.entries(c)) {
    if (ativos.has(id)) { if (agora - v.visto > H) { v.visto = agora; mudou = true; } }
    else if (agora - v.visto > NORMALIZADO_H * H) { delete c[id]; mudou = true; }
  }
  if (mudou) gravar(CHAVE_CIENCIA(lugar), c);
  return saida;
}

export const novos = (motivos: Motivo[], lugar = "minha", agora = Date.now()) =>
  alarmes(motivos, lugar, agora).filter((a) => a.estado === "novo").length;

export function darCiencia(lista: Pick<Alarme, "id" | "nivel">[], lugar = "minha", agora = Date.now()) {
  const c = ler<Ciencias>(CHAVE_CIENCIA(lugar), {});
  for (const a of lista) c[a.id] = { nivel: Math.max(a.nivel, c[a.id]?.nivel ?? 0), em: agora, visto: agora };
  gravar(CHAVE_CIENCIA(lugar), c);
  avisar();
}

/** 3+ motivos do mesmo card viram um grupo (evita avalanche); a ordem segue a do primeiro de cada card. */
export function agrupar<T extends { card: string }>(lista: T[], minimo = 3): { card: string; itens: T[] }[] {
  const grupos: { card: string; itens: T[] }[] = [];
  for (const m of lista) {
    const g = grupos.find((x) => x.card === m.card);
    if (g) g.itens.push(m); else grupos.push({ card: m.card, itens: [m] });
  }
  return grupos.flatMap((g) => (g.itens.length >= minimo ? [g] : g.itens.map((m) => ({ card: g.card, itens: [m] }))));
}

// --- diario ---------------------------------------------------------------------------------------------------------
export interface Entrada { t: number; chave: string; titulo: string; de: Nivel; para: Nivel }
interface Diario { niveis: Record<string, Nivel>; entradas: Entrada[] }

/** Registra quem mudou de nivel desde a ultima leitura; guarda 7 dias. A primeira leitura so fixa a base. */
export function registrarDiario(estado: Estado, lugar = "minha", agora = Date.now()): Entrada[] {
  const d = ler<Diario | null>(CHAVE_DIARIO(lugar), null);
  const niveis: Record<string, Nivel> = Object.fromEntries(estado.setores.map((s) => [s.chave, s.nivel]));
  const entradas = (d?.entradas ?? []).filter((e) => agora - e.t < DIARIO_DIAS * 24 * H);
  if (d) {
    for (const s of estado.setores) {
      if (s.chave in d.niveis && d.niveis[s.chave] !== s.nivel) entradas.push({ t: agora, chave: s.chave, titulo: s.titulo, de: d.niveis[s.chave], para: s.nivel });
    }
  }
  gravar(CHAVE_DIARIO(lugar), { niveis, entradas });
  return entradas;
}

export const lerDiario = (lugar = "minha", agora = Date.now()): Entrada[] =>
  (ler<Diario | null>(CHAVE_DIARIO(lugar), null)?.entradas ?? []).filter((e) => agora - e.t < DIARIO_DIAS * 24 * H);
