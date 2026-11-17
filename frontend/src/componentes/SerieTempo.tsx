// Serie temporal comum do painel: passado (apagado) | linha "agora" | previsao (viva), no fuso do navegador.
import { useState } from "react";
import { useLargura } from "../useLargura";

export interface Serie {
  nome: string;
  classe: string; // cor via CSS (s-principal, s-secundaria)
  pontos: { t: number; v: number | null }[];
}

export interface Marca {
  t: number;
  v: number;
  texto: string;
}

const M = { esq: 46, dir: 14, topo: 16, base: 26 };

/** Passo "redondo" (1, 2, 2.5 ou 5 x 10^n) para ~4 divisoes do intervalo. */
export function passoRedondo(intervalo: number): number {
  if (!(intervalo > 0)) return 1;
  const bruto = intervalo / 4;
  const p = 10 ** Math.floor(Math.log10(bruto));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= bruto) ?? 10) * p;
}

/** Dominio do eixo y: comeca em zero se nao ha negativos; senao abraca min..max (ex.: mare). `teto`: limite
 * natural da grandeza (ex.: 100 para %), que o eixo nao ultrapassa. */
export function dominioY(valores: number[], teto?: number): [number, number, number] {
  if (!valores.length) return [0, 1, 0.25];
  const min = Math.min(...valores), max = Math.max(...valores);
  const baixo = min >= 0 ? 0 : min;
  const passo = passoRedondo((max - baixo) * 1.1 || 1);
  const alto = Math.ceil((max * 1.05) / passo) * passo || passo;
  return [Math.floor(baixo / passo) * passo, teto !== undefined && max <= teto ? Math.min(alto, teto) : alto, passo];
}

/** Separa a linha em passado e previsao, com o ponto mais perto de "agora" nas duas (sem buraco no meio). */
export function dividir(pontos: Serie["pontos"], agora: number) {
  const passado = pontos.filter((p) => p.t <= agora);
  const previsao = pontos.filter((p) => p.t >= agora);
  if (passado.length && previsao.length && passado[passado.length - 1].t !== previsao[0].t) previsao.unshift(passado[passado.length - 1]);
  return { passado, previsao };
}

function linha(pontos: Serie["pontos"], x: (t: number) => number, y: (v: number) => number): string {
  let d = "", aberto = false;
  for (const p of pontos) {
    if (p.v === null) { aberto = false; continue; }
    d += `${aberto ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
    aberto = true;
  }
  return d;
}

const rotuloHora = (t: number) => {
  const d = new Date(t);
  const h = d.getHours();
  return h === 0 ? d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" }).replace(".", "") : `${String(h).padStart(2, "0")}h`;
};

/** Rotulos de marcas que nao se sobrepoem: pula o texto quando cairia a menos de `minPx` (ou da largura do
 * proprio texto, ~6.5 px por caractere) do ultimo rotulado. Marca com texto vazio fica so com o ponto. */
export function marcasRotuladas(xs: number[], minPx = 64, textos?: string[]): boolean[] {
  const largura = (t?: string) => (t?.length ?? 0) * 6.5;
  let ultimo = -Infinity, larguraUltimo = 0;
  return xs.map((x, i) => {
    const t = textos?.[i];
    // rotulos centrados: cada um ocupa metade da largura para cada lado
    if (t === "" || x - ultimo < Math.max(minPx, (larguraUltimo + largura(t)) / 2 + 12)) return false;
    ultimo = x;
    larguraUltimo = largura(t);
    return true;
  });
}

/** Rotulo do eixo y: as casas decimais que o passo entre marcas pede (0,05 -> 2; 0,25 -> 2; 5 -> 0), virgula decimal.
 *  O formato do valor (`formato`) fica para a dica; usa-lo no eixo repetia rotulos ("0.1 · 0.1 · 0.1") com chuva fraca. */
export function rotuloEixo(v: number, passo: number): string {
  let casas = 0;
  while (casas < 4 && Math.abs(Math.round(passo * 10 ** casas) - passo * 10 ** casas) > 1e-6) casas++;
  return v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas, useGrouping: false });
}

export function SerieTempo({ titulo, series, agora, unidade, formato = (v) => v.toFixed(1), marcas = [], altura = 160, semDados, teto }: {
  titulo: string; series: Serie[]; agora: number; unidade: string; formato?: (v: number) => string; marcas?: Marca[]; altura?: number;
  teto?: number; // limite natural do eixo y (ex.: 100 para %)
  semDados?: string; // texto quando nenhuma serie tem valor (ex.: baia abrigada sem ondas no modelo)
}) {
  const [ref, largura] = useLargura<HTMLDivElement>(720);
  const [foco, setFoco] = useState<number | null>(null);
  const todos = series.flatMap((s) => s.pontos);
  const ts = todos.map((p) => p.t);
  if (!ts.length) return null;
  if (!todos.some((p) => p.v !== null)) {
    return (
      <div className="serie" ref={ref}>
        <div className="grafico-tit">{titulo}</div>
        <div className="amb-na">{semDados ?? "Sem dados para este ponto."}</div>
      </div>
    );
  }
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  const [y0, y1, passo] = dominioY(todos.map((p) => p.v).filter((v): v is number => v !== null), teto);
  const x = (t: number) => M.esq + ((t - t0) / (t1 - t0 || 1)) * (largura - M.esq - M.dir);
  const y = (v: number) => M.topo + (1 - (v - y0) / (y1 - y0 || 1)) * (altura - M.topo - M.base);
  const ticksY: number[] = [];
  for (let v = y0; v <= y1 + passo / 2; v += passo) ticksY.push(Math.round(v * 1000) / 1000);
  const passoX = (t1 - t0) > 4 * 86_400_000 ? 24 : (t1 - t0) > 36 * 3_600_000 ? 12 : 6;
  const ticksX: number[] = [];
  const inicio = new Date(t0); inicio.setMinutes(0, 0, 0);
  for (let t = inicio.getTime(); t <= t1; t += 3_600_000) {
    if (t < t0 || new Date(t).getHours() % passoX !== 0) continue;
    if (ticksX.length && x(t) - x(ticksX[ticksX.length - 1]) < 48) continue; // rotulos sem se atropelar (celular)
    ticksX.push(t);
  }

  const mover = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - r.left) / (r.width || 1)) * (t1 - t0);
    setFoco(ts.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), ts[0]));
  };
  const valorEm = (s: Serie, t: number) => s.pontos.find((p) => p.t === t)?.v ?? null;

  return (
    <div className="serie" ref={ref}>
      <div className="grafico-tit">{titulo}</div>
      <svg width={largura} height={altura} role="img" aria-label={`${titulo}: passado à esquerda da linha "agora", previsão à direita`}>
        {ticksY.map((v) => (
          <g key={v}>
            <line className="grade" x1={M.esq} x2={largura - M.dir} y1={y(v)} y2={y(v)} />
            <text className="eixo-y" x={M.esq - 6} y={y(v) + 3.5}>{rotuloEixo(v, passo)}</text>
          </g>
        ))}
        {ticksX.map((t) => <text key={t} className="eixo-x" x={x(t)} y={altura - 8}>{rotuloHora(t)}</text>)}
        {agora >= t0 && agora <= t1 && (
          <g className="agora">
            <line x1={x(agora)} x2={x(agora)} y1={M.topo - 6} y2={altura - M.base} />
            <text x={x(agora) + 4} y={M.topo - 2}>agora</text>
          </g>
        )}
        {series.map((s) => {
          const { passado, previsao } = dividir(s.pontos, agora);
          return (
            <g key={s.nome} className={s.classe}>
              <path className="passado" d={linha(passado, x, y)} />
              <path className="previsao" d={linha(previsao, x, y)} />
            </g>
          );
        })}
        {(() => {
          // altas e baixas rotuladas em grupos separados: so se sobrepoem com vizinhas do mesmo lado
          const acima = marcas.map((m) => m.v >= (y0 + y1) / 2);
          const lado = (cima: boolean) => marcas.filter((_, i) => acima[i] === cima);
          const okAcima = marcasRotuladas(lado(true).map((m) => x(m.t)), 64, lado(true).map((m) => m.texto));
          const okAbaixo = marcasRotuladas(lado(false).map((m) => x(m.t)), 64, lado(false).map((m) => m.texto));
          let ia = 0, ib = 0;
          return marcas.map((m, i) => {
            const mostrar = acima[i] ? okAcima[ia++] : okAbaixo[ib++];
            return (
              <g key={m.t} className="marca">
                <circle cx={x(m.t)} cy={y(m.v)} r={4} />
                {mostrar && (
                  <text x={x(m.t)} y={acima[i] ? y(m.v) - 8 : y(m.v) + 15}
                    textAnchor={x(m.t) > largura - M.dir - 40 ? "end" : x(m.t) < M.esq + 40 ? "start" : "middle"}>{m.texto}</text>
                )}
              </g>
            );
          });
        })()}
        {foco !== null && <line className="foco" x1={x(foco)} x2={x(foco)} y1={M.topo} y2={altura - M.base} />}
        <rect className="alvo" x={M.esq} y={0} width={Math.max(0, largura - M.esq - M.dir)} height={altura}
          onPointerMove={mover} onPointerLeave={() => setFoco(null)} />
      </svg>
      {foco !== null && (
        <div className="dica" role="status" style={{ left: Math.min(Math.max(x(foco) - 90, 0), largura - 190) }}>
          <strong>{new Date(foco).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</strong>
          {series.map((s) => {
            const v = valorEm(s, foco);
            return <div key={s.nome}>{`${s.nome}: ${v === null ? "—" : `${formato(v)} ${unidade}`}`}</div>;
          })}
          <div className="fraco">{foco > agora ? "previsão" : "observado/modelo"}</div>
        </div>
      )}
      {series.length > 1 && (
        <div className="legenda sub">
          {series.map((s) => <span key={s.nome}><i className={`l-serie ${s.classe}`} />{s.nome}</span>)}
          <span><i className="l-passado" />passado</span>
        </div>
      )}
    </div>
  );
}
