import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { useMemo, useState, type ReactNode } from "react";
import { agregar, caminho, tetoRedondo, type PontoSerie } from "../serie";
import { useJanela } from "../janela";
import { useLargura } from "../useLargura";
import type { Cinturao, Conectividade, Detalhe, EspacoClima, InfraCard, Medida, Nivel, PontoHistorico, Regional, SaudeCard } from "../tipos";
import { Bloco, idBloco } from "./blocosAmbiente";
import { EstadoChip } from "./Estado";
import { PainelInfra, ServicosEssenciais } from "./PainelInfra";

const ESTADO_REG: Record<string, [string, string]> = {
  normal: ["Normal", "n0"],
  instavel: ["Instável", "n1"],
  queda: ["Queda detectada", "n3"],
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
  if (queda.length) return { texto: `Queda regional detectada pela IODA (${queda.join(", ")}): afeta a internet da sua região.`, classe: "n3" };
  if (cint?.problemas.length && rede === "online") {
    return { texto: `Cinturão Digital (ETICE) com problema: ${cint.problemas.join("; ")}. Serviços do governo podem ser afetados.`, classe: "n1" };
  }
  if (rede === "offline" || rede === "instavel") {
    return semIoda
      ? { texto: "A rede do servidor está com problema; a visão regional está indisponível para comparar.", classe: rede === "offline" ? "n3" : "n1" }
      : { texto: "Problema local: a rede do servidor ou o provedor dele (a sua região está normal).", classe: rede === "offline" ? "n3" : "n1" };
  }
  if (!rede) return { texto: "Aguardando a primeira medida.", classe: "nx" };
  return { texto: semIoda ? "A rede do servidor está normal (visão regional indisponível)." : "Tudo normal: a rede do servidor e a internet da sua região.", classe: "n0" };
}

const NIVEL_CLASSE: Record<string, Nivel> = { n0: 0, n1: 1, n2: 2, n3: 3, nx: null };

const G_NOME: Record<number, string> = { 1: "menor", 2: "moderada", 3: "forte", 4: "severa", 5: "extrema" };

/** Selo da linha de clima espacial: tempestade em curso por extenso, mesmo quando nao tem efeito no ponto. */
export function rotuloEspaco(e: EspacoClima): string {
  if (e.g >= 1) return e.efeito_g ? `Tempestade G${e.g}` : `Tempestade G${e.g}, sem efeito aqui`;
  return e.r || e.s ? `R${e.r} S${e.s} G${e.g}` : "Calmo";
}

/** Previsao da NOAA para os dias com tempestade (so contexto: nao muda o nivel). */
export function previsaoG(e: EspacoClima): string | null {
  const dias = (e.previsao_g ?? []).filter((p) => p.g >= 1);
  if (!dias.length) return null;
  const dia = (d: string) => { const [, m, x] = d.split("-"); return `${x}/${m}`; };
  return `Previsão da NOAA: ${dias.map((p) => `G${p.g} em ${dia(p.data)}`).join(", ")}.`;
}

/** Uma linha por fonte (rede do servidor, Cinturao, clima espacial, IODA): estado com a palavra e o detalhe. */
function FontesInternet({ c }: { c: Conectividade }) {
  const rede = c.agora ? estadoRede(c.agora) : null;
  const ok = c.agora?.destinos.filter((d) => d.ms !== null).length ?? 0;
  const perda = c.agora ? Math.round(c.agora.destinos.reduce((s, d) => s + d.perda, 0) / c.agora.destinos.length) : 0;
  const linhas: { fonte: string; nivel: Nivel; rotulo: string; detalhe: ReactNode }[] = [];
  linhas.push({ fonte: "Rede do servidor", nivel: rede ? { online: 0, instavel: 1, offline: 3 }[rede] as Nivel : null,
    rotulo: rede ? { online: "Online", instavel: "Instável", offline: "Offline" }[rede] : "Sem dados",
    detalhe: <span className="vg-meta">{c.agora && <span>{`${ok} de ${c.agora.destinos.length} destinos, perda ${perda}%`}</span>}
      {c.ip && <span>{c.ip.provedor}</span>}{c.ip && <span>{`IP ${c.ip.ip}`}</span>}</span> });
  if (c.cinturao) {
    const ci = c.cinturao;
    const etice = c.agora?.etice ?? [];
    const ms = etice.filter((d) => d.ms !== null).map((d) => d.ms as number);
    const [rotulo, classe] = ci.problemas.length ? ["Com problema", "n1"] : ci.estado ? ESTADO_REG[ci.estado] : ["Sem dados", "nx"];
    linhas.push({ fonte: "Cinturão Digital (ETICE)", nivel: NIVEL_CLASSE[classe], rotulo, detalhe: (
      <>
        <span className="vg-meta">
          {ci.visibilidade !== null && <span>{`BGP visível ${ci.visibilidade}% (${ci.vistos} de ${ci.coletores})`}</span>}
          {etice.length > 0 && <span>{ms.length ? `Servidores ETICE ${Math.min(...ms).toFixed(0)} ms` : "Servidores ETICE sem resposta"}</span>}
          <span>AS28197, borda com a internet</span>
        </span>
        {ci.transito_perdido.length > 0 && <div className="vg-fora">{`Deixou de usar: ${ci.transito_perdido.join(", ")}.`}</div>}
        {(ci.erro || ci.erro_ripe) && <div className="fraco">{[ci.erro, ci.erro_ripe].filter(Boolean).join("; ")}</div>}
        {ci.transito.length > 0 && (
          <details className="amb-mais"><summary className="fraco">{`Operadoras de trânsito (${ci.transito.length})`}</summary>
            <div className="fraco">{ci.transito.map((t) => t.nome).join("; ")}</div></details>
        )}
      </>
    ) });
  }
  if (c.espaco) {
    const e = c.espaco;
    linhas.push({ fonte: "Clima espacial (NOAA)", nivel: ((e.nivel ?? 0) as Nivel), rotulo: rotuloEspaco(e), detalhe: (
      <>
        <span className="vg-meta"><span>{`Rádio HF R${e.r}, radiação S${e.s}, geomagnética G${e.g}${e.g ? ` (${G_NOME[Math.min(e.g, 5)]})` : ""}`}</span>
          {e.kp != null && <span>{`Índice Kp ${e.kp.toFixed(1).replace(".", ",")}`}</span>}
          {e.lat_mag != null && <span>{`Sua latitude geomagnética ${e.lat_mag}°`}</span>}</span>
        <div>{e.impacto ?? "GPS e rádio HF sem impacto esperado."}</div>
        {previsaoG(e) && <div className="fraco">{previsaoG(e)}</div>}
      </>
    ) });
  }
  for (const r of c.regional ?? []) {
    const [rotulo, classe] = r.estado ? ESTADO_REG[r.estado] : ["Sem dados", "nx"];
    linhas.push({ fonte: `${r.nome} (IODA)`, nivel: NIVEL_CLASSE[classe], rotulo, detalhe: r.erro
      ? <span className="fraco">{r.erro}</span>
      : <span className="vg-meta">{r.sinais.map((s) => <span key={s.chave}>{`${s.nome} ${s.pct ?? "?"}% do normal`}</span>)}</span> });
  }
  return (
    <TableContainer component={Paper} className="saude-tabela conect-fontes">
      <Table aria-label="Fontes da internet">
        <TableHead><TableRow><TableCell>Fonte</TableCell><TableCell>Estado</TableCell><TableCell>Detalhe</TableCell></TableRow></TableHead>
        <TableBody>
          {linhas.map((l) => (
            <TableRow key={l.fonte} className="bloco-fonte">
              <TableCell component="th" scope="row" className="tab-nome">{l.fonte}</TableCell>
              <TableCell><EstadoChip nivel={l.nivel} rotulo={l.rotulo} /></TableCell>
              <TableCell className="fonte-det">{l.detalhe}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

const M = { esq: 58, dir: 12, topo: 18, base: 24 };

export function GraficoLatencia({ serie, desde, ate, blocoMin, titulo = "Latência mediana dos destinos: últimas 24 h" }: {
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
  const linha = (l: { nome: string; ms: number | null; perda: number; erro: string | null }, tetoL: number) => (
    <TableRow key={l.nome} className={l.ms === null ? "n3" : l.perda > 0 ? "n1" : undefined}>
      <TableCell component="th" scope="row">{l.nome === "DNS" ? "DNS (resolução de nomes)" : l.nome}</TableCell>
      <TableCell align="right">{l.ms !== null ? `${l.ms.toFixed(0)} ms` : l.erro ?? "falhou"}</TableCell>
      <TableCell align="right">{`${l.perda}%`}</TableCell>
      <TableCell className="col-larga">{hist[l.nome]?.length ? <Mini pontos={hist[l.nome]} teto={tetoL} desde={desde} ate={ate} /> : "—"}</TableCell>
    </TableRow>
  );
  return (
    <TableContainer component={Paper} className="saude-tabela tab-conect">
      <Table aria-label="Destinos medidos">
        <TableHead><TableRow><TableCell>Destino</TableCell><TableCell align="right">Agora</TableCell><TableCell align="right">Perda</TableCell><TableCell className="col-larga">24 h</TableCell></TableRow></TableHead>
        <TableBody>
          {linhas.map((l) => linha(l, l.nome === "DNS" ? tetoRedondo(Math.max(0, ...(hist.DNS ?? []).map((p) => p.ms ?? 0))) : teto))}
          {etice.length > 0 && <TableRow className="grupo"><TableCell colSpan={4}>Rede da ETICE (Cinturão Digital, AS28197)</TableCell></TableRow>}
          {etice.map((l) => linha(l, teto))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function PainelConectividade({ dados, erro, detalhes, infra = null, erroInfra = null, saude = null, ancora }: {
  dados: Conectividade | null; erro: string | null; detalhes: Detalhe[];
  infra?: InfraCard | null; erroInfra?: string | null; saude?: SaudeCard | null; ancora?: (chave: string) => string | null;
}) {
  // o selo do bloco usa o nivel do backend para o ponto (rede do servidor + regiao + clima espacial)
  const internet = { chave: "internet", el: (
    <Bloco key="internet" titulo="Internet" classe="largo" nivel={dados?.nivel ?? undefined} id={idBloco("infra", "internet")}>
      <Rede dados={dados} erro={erro} detalhes={detalhes} />
    </Bloco>
  ) };
  return (
    <>
      <ServicosEssenciais infra={infra} conect={dados} saude={saude} ancora={ancora} />
      <PainelInfra dados={infra} erro={erroInfra} internet={internet} />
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
        <div className="sub">{erro ? `Detalhe ao vivo indisponível (${erro}): mostrando a última coleta.` : "carregando medidas…"}</div>
        <ul>{detalhes.map((d, i) => <li key={i}>{d.t}</li>)}</ul>
      </>
    );
  }
  const desde = Date.parse(dados.historico.desde);
  const ate = dados.agora ? Math.max(Date.parse(dados.agora.ts), desde + 60_000) : Date.now();
  const diag = diagnostico(dados.agora, dados.regional, dados.cinturao);
  return (
    <div className="conect">
      <div className={`diagnostico ${diag.classe}`}><i className="led" />{diag.texto}</div>
      <FontesInternet c={dados} />
      {janela !== "agora" && (
        <GraficoLatencia serie={serie} desde={desde} ate={ate} blocoMin={dados.historico.bloco_min}
          titulo={`Latência mediana dos destinos: ${janela === "7d" ? "últimos 7 dias (blocos de 30 min)" : "últimas 24 h"}`} />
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
        {`Medida a cada 60 s (3 conexões por destino).${dados.agora ? ` Última: ${hora(dados.agora.ts)}.` : ""}` +
          (dados.regional_em ? ` Visão regional atualizada às ${hora(dados.regional_em)}.` : "") +
          (erro ? ` Atualização falhou (${erro}).` : "")}
      </div>
    </div>
  );
}
