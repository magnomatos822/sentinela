// Visao geral estrategica: por que o nivel (briefing + o que fazer), o que vem nas proximas 48 h, matriz de dominios
// ordenada pela atencao (com historico de 7 dias), saude das fontes e o que mudou desde a ultima visita.
import { useEffect, useRef } from "react";
import { useHistorico } from "../api";
import { distKm } from "../geo";
import { ROTULO, cls, type Estado, type HistoricoNiveis, type Nivel, type Ponto } from "../tipos";
import { acoes, dominios, eventos48h, fontes, gravarVistos, lerVistos, motivos, mudancas, type Cards, type Dominio, type Evento, type Vistos, validos } from "../visao";
import { ha } from "./PainelNoticias";

/** "SEC-06" -> "sec-06" */
export const idAba = (codigo: string) => codigo.toLowerCase();
const HIST_RAIO_KM = 25; // o historico so vale perto do ponto de coleta (.env)
const SETA = { sobe: "▲", desce: "▼", estavel: "▬" } as const;
const rot = (n: Nivel) => ROTULO[String(n)];

function Briefing({ estado, cards, ancora, anterior }: { estado: Estado; cards: Cards; ancora: (k: string) => string | null; anterior: Vistos | null }) {
  const lista = motivos(estado, cards);
  const fazer = acoes(cards);
  const mud = mudancas(anterior, estado);
  const nome = (k: string) => estado.setores.find((s) => s.chave === k)?.titulo ?? k;
  return (
    <section className={`vg-brief ${cls(estado.geral)}`} aria-label="Por que este nível">
      <h3 className="amb-tit">{`Por que ${rot(estado.geral)}`}</h3>
      {lista.length ? (
        <ul className="saude-recs">
          {lista.slice(0, 6).map((m, i) => {
            const link = ancora(m.card);
            return (
              <li key={i} className={`rec ${cls(m.nivel as Nivel)}`}>
                <i className="led" /><span>{m.texto}</span>
                <small className="fraco">{` · ${m.fonte}`}{link && <> · <a href={link}>{`ver ${nome(m.card)}`}</a></>}</small>
              </li>
            );
          })}
          {lista.length > 6 && <li className="fraco">{`+${lista.length - 6} motivo(s) nos cards`}</li>}
        </ul>
      ) : <div className="amb-txt">{`Nada fora do normal nas fontes monitoradas para a sua posição (${estado.setores.length} domínios checados).`}</div>}
      {fazer.length > 0 && (
        <div className="vg-fazer">
          <div className="rot">O que fazer agora</div>
          <ol>{fazer.map((a, i) => <li key={i}>{a.texto}{ancora(a.card) && <> <a href={ancora(a.card)!}>›</a></>}</li>)}</ol>
        </div>
      )}
      {anterior && Date.now() - anterior.ts > 10 * 60_000 && (
        <div className="vg-mudou">
          {`Desde sua última visita (${new Date(anterior.ts).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "")}): `}
          {mud.length ? mud.map((m, i) => (
            <span key={m.chave}>{i > 0 && " · "}<a href={ancora(m.chave) ?? undefined}>{m.titulo}</a>{` ${rot(m.de)} → `}<b className={cls(m.para)}>{rot(m.para)}</b></span>
          )) : "nenhum card mudou de nível."}
        </div>
      )}
    </section>
  );
}

/** Raias: cada evento na primeira raia livre (sem sobrepor rotulos). */
function raias(ev: Evento[], de: number, span: number) {
  const fimRaia: number[] = [];
  return ev.map((e) => {
    const x0 = (e.ini - de) / span;
    const x1 = Math.max(x0 + 0.16, ((e.fim ?? e.ini) - de) / span); // rotulo ocupa ~16% da largura
    let r = fimRaia.findIndex((f) => f <= x0);
    if (r === -1) { r = fimRaia.length; fimRaia.push(0); }
    fimRaia[r] = x1;
    return { e, r, x0, x1: ((e.fim ?? e.ini) - de) / span };
  });
}

function Proximas48({ cards, agora, ancora }: { cards: Cards; agora: number; ancora: (k: string) => string | null }) {
  const ev = eventos48h(cards, agora);
  const span = 48 * 3_600_000;
  const pos = raias(ev, agora, span);
  const nRaias = Math.max(1, ...pos.map((p) => p.r + 1));
  const marcas = Array.from({ length: 9 }, (_, i) => agora + i * 6 * 3_600_000);
  const hora = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dia = (t: number) => new Date(t).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return (
    <section className="vg-48" aria-label="Próximas 48 horas">
      <h3 className="amb-tit">Próximas 48 h</h3>
      {ev.length === 0 ? <div className="amb-txt">Nada relevante previsto nas próximas 48 h (chuva forte, rajadas, calor, poluição, ressaca ou avisos).</div> : (
        <div className="vg-trilha" style={{ height: `${nRaias * 26 + 26}px` }}>
          {marcas.map((t, i) => (
            <span key={t} className="vg-marca" style={{ left: `${(i / 8) * 100}%` }}>
              <small>{i === 0 ? "agora" : `${new Date(t).getHours() < 6 || i === 1 ? dia(t) + " " : ""}${hora(t).slice(0, 2)}h`}</small>
            </span>
          ))}
          {pos.map(({ e, r, x0, x1 }, i) => {
            const link = ancora(e.card);
            const largura = e.fim ? Math.max(0.6, (x1 - x0) * 100) : 0;
            return (
              <a key={i} className={`vg-ev ${cls(e.nivel as Nivel)}${e.fim ? " faixa" : ""}`} href={link ?? undefined}
                style={{ left: `${Math.min(x0 * 100, 99)}%`, top: `${r * 26}px` }} title={`${e.rotulo} · ${hora(e.ini)} · ${e.detalhe}`}>
                {e.fim ? <i className="vg-barra" style={{ width: `${largura}%` }} /> : <i className="vg-ponto" />}
                <span>{`${e.rotulo} · ${hora(e.ini)}`}</span>
              </a>
            );
          })}
        </div>
      )}
      <ul className="vg-lista-ev">
        {ev.map((e, i) => <li key={i}>{`${e.rotulo} · ${new Date(e.ini).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · ${e.detalhe}`}</li>)}
      </ul>
    </section>
  );
}

function Tira({ niveis }: { niveis: (0 | 1 | 2 | null)[] }) {
  return (
    <span className="vg-tira" aria-label={`histórico: ${niveis.filter((n) => n).length} bloco(s) de atenção em 7 dias`}>
      {niveis.map((n, i) => <i key={i} className={cls(n)} />)}
    </span>
  );
}

function Matriz({ lista, agora, ancora, hist }: { lista: Dominio[]; agora: number; ancora: (k: string) => string | null; hist: HistoricoNiveis | null }) {
  return (
    <section className="vg-matriz" aria-label="Domínios">
      <div className="vg-cab-matriz">
        <h3 className="amb-tit">Domínios · do que pede mais atenção ao que está normal</h3>
        {hist && <span className="fraco">{`7 dias em blocos de ${hist.bloco_h} h →`}</span>}
      </div>
      {lista.map((d, i) => (
        <a key={`${d.nome}-${i}`} className={`vg-dom ${cls(d.nivel)}`} href={ancora(d.chave) ?? undefined}>
          <i className="led" />
          <span className="vg-nome">{d.nome}</span>
          <span className="vg-valor">{d.valor}{d.tendencia && <small className={`vg-tend ${d.tendencia}`} title={`tendência: ${d.tendencia}`}>{SETA[d.tendencia]}</small>}</span>
          <span className="vg-det">{d.detalhe}{d.fora && <b className="vg-fora">{` · fonte fora (${d.fora})`}</b>}</span>
          <span className="vg-quando fraco">{d.atualizado ? ha(d.atualizado, agora) : ""}</span>
          {hist && <span className="vg-hist">{d.historico && hist.niveis[d.historico] ? <Tira niveis={hist.niveis[d.historico]} /> : null}</span>}
        </a>
      ))}
    </section>
  );
}

export function VisaoGeral({ estado, cards: brutos = {}, ponto = null, ancora }: {
  estado: Estado; cards?: Cards; ponto?: Ponto | null; ancora?: (chave: string) => string | null;
}) {
  const link = ancora ?? ((k: string) => {
    const s = estado.setores.find((x) => x.chave === k);
    return s ? `#${idAba(s.codigo)}` : null;
  });
  const cards = validos(brutos);
  const anterior = useRef<Vistos | null>(lerVistos());
  useEffect(() => gravarVistos(estado), [estado]);
  const { dados: brutoHist } = useHistorico();
  const hist = brutoHist?.niveis && brutoHist.ponto ? brutoHist : null;
  const perto = hist && (!ponto || distKm(ponto, hist.ponto) <= HIST_RAIO_KM) ? hist : null;
  const agora = Date.now();
  const f = fontes(cards);
  return (
    <section className="visao" aria-labelledby="tit-visao">
      <h2 id="tit-visao"><span className="sec">SEC-00</span> Visão geral</h2>
      <Briefing estado={estado} cards={cards} ancora={link} anterior={anterior.current} />
      <Proximas48 cards={cards} agora={agora} ancora={link} />
      <Matriz lista={dominios(estado, cards)} agora={agora} ancora={link} hist={perto} />
      <div className={`vg-fontes ${f.fora.length ? "n1" : "n0"}`}>
        <i className="led" />{`${f.ok} de ${f.total} fontes respondendo`}{f.fora.length ? ` · fora: ${f.fora.join(", ")}` : ""}
        {hist && !perto && <span className="fraco"> · histórico de 7 dias oculto: só existe para o ponto de coleta do servidor</span>}
      </div>
    </section>
  );
}
