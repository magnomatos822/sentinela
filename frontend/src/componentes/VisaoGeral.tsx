// Visao geral estrategica: por que o nivel (briefing + o que fazer), o que vem nas proximas 48 h, matriz de dominios
// ordenada pela atencao (com historico de 7 dias), saude das fontes e o que mudou desde a ultima visita.
import { useEffect, useRef } from "react";
import { useBackup, useHistorico } from "../api";
import { distKm } from "../geo";
import { ROTULO, cls, type Backup, type Estado, type HistoricoNiveis, type Nivel, type Ponto } from "../tipos";
import { acoes, dominios, eventos48h, fontes, gravarVistos, lerVistos, motivos, mudancas, type Cards, type Dominio, type Evento, type Vistos, validos } from "../visao";
import { ha } from "./PainelNoticias";
import { TendenciasVisao } from "./Tendencias";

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
      <h3 className="amb-tit">{`Nível ${rot(estado.geral)}: por quê`}</h3>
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

const CLASSE_HD: Record<string, string> = { ok: "n0", local: "n1", atrasado: "n1", vazio: "n1", sem_hd: "n2" };
const CLASSE_DRIVE: Record<string, string> = { ok: "n0", atrasado: "n1", nao_configurado: "n1", sem_hd: "n1", erro: "n2" };
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

/** Uma linha com o estado das copias de seguranca: a memoria de crise so vale se estiver fora deste computador. */
const kb = (b: number) => `${(b / 1024).toFixed(b < 10240 ? 1 : 0).replace(".", ",")} KB`;

/** Quanto o celular baixa (fase T): abertura sem mudanca ~0,3 KB por arquivo (304); com estado novo, so o estado. */
export function custoPagina(t: { estado: number; pontos: number; codigo: number; arquivos: number }) {
  return {
    resumo: `Abrir o Modo Rua: ${kb(t.estado)} se houver novidade (sem novidade ~1 KB)`,
    detalhe: `estado ${kb(t.estado)} a cada 15 min · pontos ${kb(t.pontos)} quando mudam · código ${kb(t.codigo)} só na 1ª vez e no que mudar (${t.arquivos} arquivos)`,
  };
}

export function Copias({ b }: { b: Backup }) {
  const hd = b.hd.estado === "ok" ? `HD externo ${hm(b.hd.ultima_copia)}` : `HD externo: ${b.hd.mensagem}`;
  const dr = b.drive.estado === "ok" ? `Google Drive ${hm(b.drive.ultimo_ok)}`
    : b.drive.estado === "nao_configurado" ? "Google Drive não configurado (sh backup/configurar-drive.sh)"
      : `Google Drive: ${b.drive.mensagem || b.drive.estado}${b.drive.ultimo_ok ? ` · último envio ${hm(b.drive.ultimo_ok)}` : ""}`;
  return (
    <div className="vg-copias" aria-label="Cópias de segurança">
      <span className="fraco">Cópias de segurança:</span>
      <span className={CLASSE_HD[b.hd.estado] ?? "nx"}><i className="led" />{hd}</span>
      <span className={CLASSE_DRIVE[b.drive.estado] ?? "nx"}><i className="led" />{dr}</span>
      {b.pagina && (
        <span className={CLASSE_DRIVE[b.pagina.estado] ?? "nx"}><i className="led" />
          {b.pagina.estado === "ok" ? <>{"Página de crise "}{b.pagina.endereco ? <a href={b.pagina.endereco} target="_blank" rel="noopener noreferrer">{hm(b.pagina.ultimo_ok)}</a> : hm(b.pagina.ultimo_ok)}</>
            : b.pagina.estado === "nao_configurado" ? "Página de crise não configurada (FIREBASE_PROJETO e CRISE_SENHA)"
              : `Página de crise: ${b.pagina.mensagem || b.pagina.estado}`}
        </span>
      )}
      {b.pagina?.tamanhos && <span className="nx" title={custoPagina(b.pagina.tamanhos).detalhe}>{custoPagina(b.pagina.tamanhos).resumo}</span>}
    </div>
  );
}

export function VisaoGeral({ estado, cards: brutos = {}, ponto = null, ancora, lugar = "minha" }: {
  estado: Estado; cards?: Cards; ponto?: Ponto | null; ancora?: (chave: string) => string | null;
  lugar?: string; // "minha" ou o nome do lugar escolhido: "desde sua ultima visita" e guardado por lugar
}) {
  const link = ancora ?? ((k: string) => {
    const s = estado.setores.find((x) => x.chave === k);
    return s ? `#${idAba(s.codigo)}` : null;
  });
  const cards = validos(brutos);
  const anterior = useRef<{ lugar: string; v: Vistos | null }>({ lugar, v: lerVistos(lugar) });
  if (anterior.current.lugar !== lugar) anterior.current = { lugar, v: lerVistos(lugar) };
  useEffect(() => gravarVistos(estado, Date.now(), lugar), [estado, lugar]);
  const { dados: brutoHist } = useHistorico();
  const { dados: copias } = useBackup();
  const hist = brutoHist?.niveis && brutoHist.ponto ? brutoHist : null;
  const perto = hist && (!ponto || distKm(ponto, hist.ponto) <= HIST_RAIO_KM) ? hist : null;
  const agora = Date.now();
  const f = fontes(cards);
  return (
    <section className="visao" aria-labelledby="tit-visao">
      <h2 id="tit-visao"><span className="sec">SEC-00</span> Visão geral</h2>
      <Briefing estado={estado} cards={cards} ancora={link} anterior={anterior.current.v} />
      <Matriz lista={dominios(estado, cards)} agora={agora} ancora={link} hist={perto} />
      <Proximas48 cards={cards} agora={agora} ancora={link} />
      <div className={`vg-fontes ${f.fora.length ? "n1" : "n0"}`}>
        <i className="led" />{`${f.ok} de ${f.total} fontes respondendo`}{f.fora.length ? ` · fora: ${f.fora.join(", ")}` : ""}
        {hist && !perto && <span className="fraco"> · histórico de 7 dias oculto: só existe para o ponto de coleta do servidor</span>}
      </div>
      {(cards.tendencias?.dados || (copias?.hd && copias.drive)) && (
        <details className="vg-mais">
          <summary>Ver mais: tendências de 2 anos e cópias de segurança</summary>
          {cards.tendencias?.dados && <TendenciasVisao t={cards.tendencias.dados} ancora={link} />}
          {copias?.hd && copias.drive && <Copias b={copias} />}
        </details>
      )}
    </section>
  );
}
