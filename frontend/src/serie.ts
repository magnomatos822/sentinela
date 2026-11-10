// Series do grafico de conectividade: agregacao entre destinos, escala e caminho SVG com buracos.
import type { PontoHistorico } from "./tipos";

export interface PontoSerie {
  t: number; // epoch ms do inicio do bloco
  ms: number | null; // mediana da latencia entre os destinos que responderam
  falhas: string[]; // destinos com perda > 0 no bloco
}

const mediana = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Junta os seus destinos num ponto por bloco de tempo (DNS e servidores da ETICE ficam de fora). */
export function agregar(destinos: Record<string, PontoHistorico[]>, excluir: readonly string[] = ["DNS"]): PontoSerie[] {
  const blocos = new Map<number, { ms: number[]; falhas: string[] }>();
  for (const [nome, pontos] of Object.entries(destinos)) {
    if (excluir.includes(nome)) continue;
    for (const p of pontos) {
      const t = Date.parse(p.t);
      const b = blocos.get(t) ?? { ms: [], falhas: [] };
      if (p.ms !== null) b.ms.push(p.ms);
      if (p.perda > 0) b.falhas.push(nome);
      blocos.set(t, b);
    }
  }
  return [...blocos.entries()]
    .sort(([a], [b]) => a - b)
    .map(([t, b]) => ({ t, ms: b.ms.length ? mediana(b.ms) : null, falhas: b.falhas }));
}

/** Teto "redondo" do eixo y: 1, 2 ou 5 x 10^n acima do maximo (com folga). */
export function tetoRedondo(max: number): number {
  if (!(max > 0)) return 10;
  const alvo = max * 1.1;
  const p = 10 ** Math.floor(Math.log10(alvo));
  return ([1, 2, 5, 10].find((m) => m * p >= alvo) ?? 10) * p;
}

/** Path SVG da linha; pontos sem dado (null) ou blocos faltando quebram a linha em vez de ligar por cima. */
export function caminho(
  pontos: { t: number; v: number | null }[],
  x: (t: number) => number,
  y: (v: number) => number,
  passoMs: number,
): string {
  let d = "";
  let anterior: number | null = null;
  for (const p of pontos) {
    if (p.v === null) {
      anterior = null;
      continue;
    }
    const continua = anterior !== null && p.t - anterior <= passoMs * 1.5;
    d += `${continua ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
    anterior = p.t;
  }
  return d;
}
