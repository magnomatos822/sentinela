// Avisos meteorologicos: resumo, janela de tempo e cor dos cartoes.
import type { Aviso, Avisos } from "./tipos";

export function resumoAvisos(av: Avisos): string {
  if (!av.cobertura) return "Nenhuma fonte de avisos cobre sua região";
  const meus = av.ativos.filter((a) => a.atinge).length;
  const base = meus ? `${meus} aviso(s) ativo(s) na sua localização` : "Nenhum aviso ativo na sua localização";
  return `${base} · fonte ${av.fonte}`;
}

const H = 3_600_000;

function duracao(ms: number): string {
  if (ms < H) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  if (ms < 48 * H) return `${Math.round(ms / H)} h`;
  return `${Math.round(ms / (24 * H))} dias`;
}

/** Texto e fracao decorrida da janela do aviso (para a barra de tempo). */
export function janela(a: Pick<Aviso, "inicio" | "fim">, agora = Date.now()): { texto: string; fracao: number | null } {
  const ini = a.inicio ? Date.parse(a.inicio) : null;
  const fim = a.fim ? Date.parse(a.fim) : null;
  if (ini !== null && ini > agora) return { texto: `começa em ${duracao(ini - agora)}`, fracao: 0 };
  if (fim === null) return { texto: "sem fim informado", fracao: null };
  if (fim <= agora) return { texto: "encerrado", fracao: 1 };
  const fracao = ini !== null && fim > ini ? (agora - ini) / (fim - ini) : null;
  return { texto: `termina em ${duracao(fim - agora)}`, fracao };
}

/** Cor da fonte so se for hexadecimal; senao a cor da escala comum. */
export function corSegura(a: Pick<Aviso, "cor" | "grau">): string {
  if (/^#[0-9a-f]{3,8}$/i.test(a.cor)) return a.cor;
  return ["#8a9ba8", "#ffd60a", "#ff8c1a", "#ff3b3b"][Math.min(3, Math.max(0, a.grau))];
}
