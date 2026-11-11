import { useMemo, useState } from "react";
import { agregar, caminho, tetoRedondo, type PontoSerie } from "../serie";
import { useJanela } from "../janela";
import { useLargura } from "../useLargura";
import type { Cinturao, Conectividade, Detalhe, InfraCard, Medida, PontoHistorico, Regional, SaudeCard } from "../tipos";
import { PainelInfra, ServicosEssenciais } from "./PainelInfra";

const ESTADO_REG: Record<string, [string, string]> = {
  normal: ["NORMAL", "n0"],
  instavel: ["INSTÁVEL", "n1"],
  queda: ["QUEDA DETECTADA", "n2"],
};
const hora = (t: number | string) =>
  new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); // fuso do navegador

export type EstadoRede = "online" | "instavel" | "offline";

export function estadoRede(m: Medida): EstadoRede {
  const ok = m.destinos.filter((d) => d.ms !== null).length;
  if (ok === 0) return "offline";
  const perda = m.destinos.reduce((s, d) => s + d.perda, 0) / m.destinos.length;
  return ok <= m.destinos.length / 2 || m.dns.ok < m.dns.total || perda >= 20 ? "instavel" : "online";
}

/** Onde esta o problema: na rede do servidor (onde o Sentinela roda) ou na regiao do usuario? */
export function diagnostico(m: Medida | null, reg: Regional[] | null, cint: Cinturao | null = null): { texto: string; classe: string } {
  const rede = m ? estadoRede(m) : null;
  const queda = reg?.filter((r) => r.estado === "queda").map((r) => r.nome) ?? [];
  const semIoda = !reg || reg.every((r) => r.estado === null);
  if (queda.length) return { texto: `Queda regional detectada pela IODA (${queda.join(", ")}): afeta a internet da sua região.`, classe: "n2" };
  if (cint?.problemas.length && rede === "online") {
    return { texto: `Cinturão Digital (ETICE) com problema: ${cint.problemas.join("; ")}. Serviços do governo podem ser afetados.`, classe: "n1" };
  }
  if (rede === "offline" || rede === "instavel") {
    return semIoda
      ? { texto: "A rede do servidor está com problema; a visão regional está indisponível para comparar.", classe: rede === "offline" ? "n2" : "n1" }
      : { texto: "Problema local: a rede do servidor ou o provedor dele (a sua região está normal).", classe: rede === "offline" ? "n2" : "n1" };
  }
  if (!rede) return { texto: "Aguardando a primeira medida.", classe: "nx" };
  return { texto: semIoda ? "A rede do servidor está normal (visão regional indisponível)." : "Tudo normal: a rede do servidor e a internet da sua região.", classe: "n0" };
}

function Blocos({ c }: { c: Conectividade }) {
  const rede = c.agora ? estadoRede(c.agora) : null;
  const ok = c.agora?.destinos.filter((d) => d.ms !== null).length ?? 0;
  const perda = c.agora ? Math.round(c.agora.destinos.reduce((s, d) => s + d.perda, 0) / c.agora.destinos.length) : 0;
  const classeRede = { online: "n0", instavel: "n1", offline: "n2" }[rede ?? "online"];
  return (
    <div className="blocos">
      <div className={`bloco ${rede ? classeRede : "nx"}`}>
        <div className="rot">Rede do servidor</div>
        <div className="val">{rede ? { online: "ONLINE", instavel: "INSTÁVEL", offline: "OFFLINE" }[rede] : "—"}</div>
        {c.agora && <div className="det">{`${ok}/${c.agora.destinos.length} destinos · perda ${perda}%`}</div>}
        {c.ip && <div className="det">{c.ip.provedor}</div>}
        {c.ip && <div className="det fraco">{`IP ${c.ip.ip}`}</div>}
      </div>
      {c.cinturao && <BlocoCinturao c={c.cinturao} etice={c.agora?.etice ?? []} />}
      {c.espaco && <BlocoEspaco e={c.espaco} />}
      {(c.regional ?? []).map((r) => {
        const [rotulo, classe] = r.estado ? ESTADO_REG[r.estado] : ["SEM DADOS", "nx"];
        return (
          <div key={r.nome} className={`bloco ${classe}`}>
            <div className="rot">{r.nome}</div>
            <div className="val">{rotulo}</div>
            {r.erro ? (
              <div className="det fraco">{r.erro}</div>
            ) : (
              <div className="det">{r.sinais.map((s) => `${s.nome} ${s.pct ?? "?"}%`).join(" · ")}</div>
            )}
            {!r.erro && <div className="det fraco">do normal (IODA)</div>}
          </div>
        );
      })}
    </div>
  );
}

function BlocoEspaco({ e }: { e: NonNullable<Conectividade["espaco"]> }) {
  const classe = ["n0", "n1", "n2"][e.nivel ?? 0];
  return (
    <div className={`bloco ${classe}`}>
      <div className="rot">Clima espacial · NOAA</div>
      <div className="val">{`R${e.r} S${e.s} G${e.g}`}</div>
      <div className="det">{`rádio HF R${e.r} · radiação S${e.s} · geomagnética G${e.g}`}</div>
      {e.kp != null && <div className="det fraco">{`índice Kp ${e.kp.toFixed(1)}`}</div>}
      <div className="det fraco">{e.impacto ?? "GPS e rádio HF sem impacto esperado"}</div>
    </div>
  );
}

function BlocoCinturao({ c, etice }: { c: Cinturao; etice: Medida["etice"] }) {
  const problema = c.problemas.length > 0;
  const [rotulo, classe] = problema ? ["COM PROBLEMA", "n1"] : c.estado ? ESTADO_REG[c.estado] : ["SEM DADOS", "nx"];
  const ms = etice.filter((d) => d.ms !== null).map((d) => d.ms as number);
  return (
    <div className={`bloco ${classe}`}>
      <div className="rot">Cinturão Digital · ETICE</div>
      <div className="val">{rotulo}</div>
      {c.visibilidade !== null && <div className="det">{`BGP visível ${c.visibilidade}% (${c.vistos}/${c.coletores})`}</div>}
      {etice.length > 0 && (
        <div className="det">{ms.length ? `servidores ETICE ${Math.min(...ms).toFixed(0)} ms` : "servidores ETICE sem resposta"}</div>
      )}
      {c.transito.length > 0 && <div className="det fraco">{`trânsito: ${c.transito.map((t) => t.nome).join(" · ")}`}</div>}
      {c.transito_perdido.length > 0 && <div className="det">{`deixou de usar: ${c.transito_perdido.join(", ")}`}</div>}
      {(c.erro || c.erro_ripe) && <div className="det fraco">{[c.erro, c.erro_ripe].filter(Boolean).join(" · ")}</div>}
      <div className="det fraco">AS28197 · borda com a internet</div>
    </div>
  );
}

const M = { esq: 44, dir: 12, topo: 18, base: 24 };

export function GraficoLatencia({ serie, desde, ate, blocoMin, titulo = "Latência mediana dos destinos · últimas 24 h" }: {
  serie: PontoSerie[]; desde: number; ate: number; blocoMin: number; titulo?: string;
}) {
  const [ref, largura] = useLargura<HTMLDivElement>(720);
  const [foco, setFoco] = useState<PontoSerie | null>(null);
  const altura = 180;
  const teto = tetoRedondo(Math.max(0, ...serie.map((p) => p.ms ?? 0)));
  const x = (t: number) => M.esq + ((t - desde) / (ate - desde)) * (largura - M.esq - M.dir);
  const y = (v: number) => M.topo + 10 + (1 - v / teto) * (altura - M.topo - 10 - M.base);
  const passo = blocoMin * 60_000;
  const d = caminho(serie.map((p) => ({ t: p.t, v: p.ms })), x, y, passo);
  const larguraBloco = Math.max(2, x(desde + passo) - x(desde) - 1);
  const marcas: number[] = [];
  for (let t = Math.ceil(desde / 21_600_000) * 21_600_000; t <= ate; t += 21_600_000) marcas.push(t); // a cada 6 h

  const mover = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = desde + ((e.clientX - r.left) / r.width) * (ate - desde);
    let melhor: PontoSerie | null = null;
    for (const p of serie) if (!melhor || Math.abs(p.t - t) < Math.abs(melhor.t - t)) melhor = p;
    setFoco(melhor && Math.abs(melhor.t - t) <= passo * 2 ? melhor : null);
  };

  return (
    <div className="grafico" ref={ref}>
      <div className="grafico-tit">{titulo}</div>
      <svg width={largura} height={altura} role="img"
        aria-label={`Latência mediana nas últimas 24 h; ${serie.filter((p) => p.falhas.length).length} blocos com falha`}>
        {[0, teto / 2, teto].map((v) => (
          <g key={v}>
            <line className="grade" x1={M.esq} x2={largura - M.dir} y1={y(v)} y2={y(v)} />
            <text className="eixo-y" x={M.esq - 6} y={y(v) + 3.5}>{`${v} ms`}</text>
          </g>
        ))}
        {marcas.map((t) => (
          <text key={t} className="eixo-x" x={x(t)} y={altura - 6}>{hora(t)}</text>
        ))}
        {serie.filter((p) => p.falhas.length).map((p) => (
          <rect key={p.t} className="falha" x={x(p.t)} y={M.topo - 8} width={larguraBloco} height={8} rx={1} />
        ))}
        <path className="linha" d={d} />
        {foco && (
          <g className="foco">
            <line x1={x(foco.t)} x2={x(foco.t)} y1={M.topo - 8} y2={altura - M.base} />
            {foco.ms !== null && <circle cx={x(foco.t)} cy={y(foco.ms)} r={4} />}
          </g>
        )}
        <rect className="alvo" x={M.esq} y={0} width={largura - M.esq - M.dir} height={altura}
          onPointerMove={mover} onPointerLeave={() => setFoco(null)} />
      </svg>
      {foco && (
        <div className="dica" role="status" style={{ left: Math.min(Math.max(x(foco.t) - 90, 0), largura - 190) }}>
          <strong>{`${hora(foco.t)}–${hora(foco.t + passo)}`}</strong>
          <div>{foco.ms !== null ? `${foco.ms.toFixed(0)} ms (mediana)` : "nenhum destino respondeu"}</div>
          {foco.falhas.length > 0 && <div className="dica-falha">{`✕ falha: ${foco.falhas.join(", ")}`}</div>}
        </div>
      )}
      <div className="legenda sub">
        <span><i className="l-vetor l-latencia" /> latência mediana</span>
        <span><i className="l-falha" /> bloco com falha (algum destino perdeu conexões)</span>
      </div>
    </div>
  );
}

function Mini({ pontos, teto, desde, ate }: { pontos: PontoHistorico[]; teto: number; desde: number; ate: number }) {
  const L = 120;
  const A = 26;
  const x = (t: number) => ((t - desde) / (ate - desde)) * L;
  const y = (v: number) => 3 + (1 - v / teto) * (A - 8);
  const serie = pontos.map((p) => ({ t: Date.parse(p.t), v: p.ms }));
  return (
    <svg className="mini-graf" width={L} height={A} aria-hidden="true">
      {pontos.filter((p) => p.perda > 0).map((p) => (
        <rect key={p.t} className="falha" x={x(Date.parse(p.t))} y={A - 3} width={2} height={3} />
      ))}
      <path className="linha" d={caminho(serie, x, y, 5 * 60_000)} />
    </svg>
  );
}

function Tabela({ c, desde, ate }: { c: Conectividade; desde: number; ate: number }) {
  const hist = c.historico.destinos;
  const teto = tetoRedondo(Math.max(0, ...Object.entries(hist).filter(([n]) => n !== "DNS").flatMap(([, v]) => v.map((p) => p.ms ?? 0))));
  const linhas = [
    ...(c.agora?.destinos ?? []).map((d) => ({ nome: d.nome, ms: d.ms, perda: d.perda, erro: d.erro })),
    ...(c.agora ? [{ nome: "DNS", ms: c.agora.dns.ms, perda: Math.round((100 * (c.agora.dns.total - c.agora.dns.ok)) / c.agora.dns.total),
      erro: c.agora.dns.falhas.length ? `falhou: ${c.agora.dns.falhas.join(", ")}` : null }] : []),
  ];
  const etice = c.agora?.etice ?? [];
  return (
    <table className="tab-conect">
      <thead>
        <tr><th>Destino</th><th>Agora</th><th>Perda</th><th>24 h</th></tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <tr key={l.nome} className={l.ms === null ? "n2" : l.perda > 0 ? "n1" : undefined}>
            <td>{l.nome === "DNS" ? "DNS (resolução de nomes)" : l.nome}</td>
            <td>{l.ms !== null ? `${l.ms.toFixed(0)} ms` : l.erro ?? "falhou"}</td>
            <td>{`${l.perda}%`}</td>
            <td>{hist[l.nome]?.length ? <Mini pontos={hist[l.nome]} teto={l.nome === "DNS" ? tetoRedondo(Math.max(0, ...hist.DNS.map((p) => p.ms ?? 0))) : teto} desde={desde} ate={ate} /> : "—"}</td>
          </tr>
        ))}
        {etice.length > 0 && (
          <tr className="grupo"><td colSpan={4}>Rede da ETICE (Cinturão Digital · AS28197)</td></tr>
        )}
        {etice.map((l) => (
          <tr key={l.nome} className={l.ms === null ? "n2" : l.perda > 0 ? "n1" : undefined}>
            <td>{l.nome}</td>
            <td>{l.ms !== null ? `${l.ms.toFixed(0)} ms` : l.erro ?? "falhou"}</td>
            <td>{`${l.perda}%`}</td>
            <td>{hist[l.nome]?.length ? <Mini pontos={hist[l.nome]} teto={teto} desde={desde} ate={ate} /> : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PainelConectividade({ dados, erro, detalhes, infra = null, erroInfra = null, saude = null, ancora }: {
  dados: Conectividade | null; erro: string | null; detalhes: Detalhe[];
  infra?: InfraCard | null; erroInfra?: string | null; saude?: SaudeCard | null; ancora?: (chave: string) => string | null;
}) {
  return (
    <>
      <ServicosEssenciais infra={infra} conect={dados} saude={saude} ancora={ancora} />
      <PainelInfra dados={infra} erro={erroInfra} />
      <h3 className="amb-tit conect-tit">Internet</h3>
      <Rede dados={dados} erro={erro} detalhes={detalhes} />
    </>
  );
}

function Rede({ dados, erro, detalhes }: { dados: Conectividade | null; erro: string | null; detalhes: Detalhe[] }) {
  const { janela } = useJanela();
  const serie = useMemo(
    () => (dados ? agregar(dados.historico.destinos, ["DNS", ...(dados.agora?.etice ?? []).map((d) => d.nome)]) : []),
    [dados],
  );

  if (!dados) {
    return (
      <>
        <div className="sub">{erro ? `detalhe ao vivo indisponível (${erro}) · mostrando a última coleta` : "carregando medidas…"}</div>
        <ul>{detalhes.map((d, i) => <li key={i}>{d.t}</li>)}</ul>
      </>
    );
  }
  const desde = Date.parse(dados.historico.desde);
  const ate = dados.agora ? Math.max(Date.parse(dados.agora.ts), desde + 60_000) : Date.now();
  const diag = diagnostico(dados.agora, dados.regional, dados.cinturao);
  return (
    <div className="conect">
      <Blocos c={dados} />
      <div className={`diagnostico ${diag.classe}`}><i className="led" />{diag.texto}</div>
      {janela !== "agora" && (
        <GraficoLatencia serie={serie} desde={desde} ate={ate} blocoMin={dados.historico.bloco_min}
          titulo={`Latência mediana dos destinos · ${janela === "7d" ? "últimos 7 dias (blocos de 30 min)" : "últimas 24 h"}`} />
      )}
      <Tabela c={dados} desde={desde} ate={ate} />
      {dados.regiao && !dados.regiao_ioda && (
        <div className="sub">{`A IODA não tem dados por estado/província para ${dados.regiao.nome}; a visão regional mostra o país.`}</div>
      )}
      <div className="sub">
        {"A rede do servidor é medida de onde o Sentinela está instalado; a visão regional (IODA) é a da sua posição"
          + `${dados.regiao ? ` (${dados.regiao.nome}${dados.pais ? `, ${dados.pais.nome}` : ""})` : dados.pais ? ` (${dados.pais.nome})` : ""}.`}
      </div>
      <div className="sub">
        {`Medida a cada 60 s (3 conexões por destino)${dados.agora ? ` · última ${hora(dados.agora.ts)}` : ""}` +
          (dados.regional_em ? ` · visão regional atualizada às ${hora(dados.regional_em)}` : "") +
          (erro ? ` · atualização falhou (${erro})` : "")}
      </div>
    </div>
  );
}
