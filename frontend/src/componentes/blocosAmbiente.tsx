import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { Fragment, type ReactNode } from "react";
import { type Janela } from "../janela";
import { BarrasDia, contarPorDia } from "./BarrasDia";
import { SerieTempo } from "./SerieTempo";
import type { ArBloco, FogoBloco, MotivoBloco, Nivel, RiosBloco, SismosBloco, Uv, UvAmanha, VulcoesBloco } from "../tipos";
import { cls } from "../tipos";
import { IconeNivel } from "../icones";
import { EstadoChip } from "./Estado";
import { diaHoraNumerico, diaSemanaHora as quando, profundidade } from "../formato";

// faixas do AQI (EPA) em segmentos de mesma largura, para a escala ser legivel tambem no topo
// cores das escalas oficiais (EPA, OMS) vivem em tokens.css (--aqi-N, --uv-N)
const FAIXAS_AQI: [number, number, string][] = [[0, 50, "var(--aqi-1)"], [51, 100, "var(--aqi-2)"], [101, 150, "var(--aqi-3)"],
  [151, 200, "var(--aqi-4)"], [201, 300, "var(--aqi-5)"], [301, 500, "var(--aqi-6)"]];
const COR_UV = (uv: number) => `var(--uv-${uv < 3 ? 1 : uv < 6 ? 2 : uv < 8 ? 3 : uv < 11 ? 4 : 5})`;

/** Posicao (0..1) do AQI na escala de segmentos iguais. */
export function posicaoAqi(aqi: number): number {
  const i = FAIXAS_AQI.findIndex(([, max]) => aqi <= max);
  const k = i === -1 ? FAIXAS_AQI.length - 1 : i;
  const [min, max] = FAIXAS_AQI[k];
  return Math.min(1, (k + Math.min(1, Math.max(0, (aqi - min) / (max - min)))) / FAIXAS_AQI.length);
}

/** Bloco recolhivel de um card: aberto por padrao; com a fonte fora ou marcado `fechado` (contexto, historico) comeca
 *  recolhido e mostra so o titulo. O resumo do card e os motivos do nivel ficam sempre visiveis, fora dos blocos. */
export function Bloco({ titulo, erro, children, classe = "", fechado = false, nivel, id }: {
  titulo: string; erro?: string; children: ReactNode; classe?: string; fechado?: boolean;
  nivel?: Nivel;  // nivel do bloco pela regua do backend (`niveis`): >= 1 ganha selo no titulo e abre sozinho
  id?: string;    // alvo do link "ver" em "Por que este nivel" (idBloco)
}) {
  const anormal = (nivel ?? 0) >= 1;
  return (
    <details id={id} className={`amb-bloco ${classe}${anormal ? ` bloco-anormal ${cls(nivel!)}` : ""}`} open={!erro && (!fechado || anormal)}>
      <summary className="amb-tit">
        {titulo}{anormal && <EstadoChip nivel={nivel!} className="bloco-selo" />}
        {erro && <span className="amb-fora-tit"> · fonte indisponível</span>}
      </summary>
      {erro ? <div className="amb-fora">{`Fonte ${erro}`}</div> : children}
    </details>
  );
}

/** id do bloco de um card (alvo dos links de "Por que este nivel"). */
export const idBloco = (card: string, bloco: string) => `bloco-${card}-${bloco}`;


const TITULO_AR: Record<Janela, string> = { agora: "", "24h": "24 h atrás até 24 h à frente", "7d": "7 dias atrás até 5 à frente (limite da previsão)" };

export function BlocoAr({ ar, agora, janela }: { ar: ArBloco; agora: number; janela: Janela }) {
  const teto = Math.max(200, ...ar.poluentes.map((p) => p.pct));
  return (
    <>
      {ar.aqi !== null && (
        <div className="aqi">
          <div className="aqi-cab">
            <span className="aqi-num">{ar.aqi}</span>
            <span className="aqi-cat"><i style={{ background: ar.cor ?? undefined }} />{ar.categoria}</span>
            <span className="fraco">AQI (EUA)</span>
          </div>
          <div className="aqi-escala" aria-hidden="true">
            {FAIXAS_AQI.map(([, , cor]) => <span key={cor} style={{ background: cor }} />)}
            <b style={{ left: `${(posicaoAqi(ar.aqi) * 100).toFixed(1)}%` }} />
          </div>
          {ar.recomendacao && <p className="amb-txt">{ar.recomendacao}</p>}
        </div>
      )}
      {janela !== "agora" && ar.serie.length > 0 && (
          <SerieTempo titulo={`AQI (EUA) · ${TITULO_AR[janela]}`} agora={agora} unidade="" formato={(v) => v.toFixed(0)}
            series={[{ nome: "AQI", classe: "s-principal", pontos: ar.serie.map((p) => ({ t: Date.parse(p.t), v: p.aqi })) }]}
            marcas={ar.pico ? [{ t: Date.parse(ar.pico.t), v: ar.pico.aqi, texto: `pico ${ar.pico.aqi.toFixed(0)}` }] : []} />
      )}
      {ar.pico && <div className="amb-txt">{`Pico previsto nas próximas 48 h: AQI ${ar.pico.aqi.toFixed(0)} (${ar.pico.categoria}) · ${quando(ar.pico.t)}`}</div>}
      {ar.poluentes.length > 0 && (
        <div className="polu" role="table" aria-label="Poluentes em % da diretriz da OMS">
          {ar.poluentes.map((p) => (
            <div key={p.chave} className="polu-lin" role="row" title={`${p.nome}: ${p.valor} µg/m³ (diretriz OMS ${p.ref_oms})`}>
              <span role="cell" className="polu-nome">{p.nome}</span>
              <span role="cell" className="polu-barra">
                <i style={{ width: `${Math.min(100, (p.pct / teto) * 100).toFixed(1)}%` }} />
                <b style={{ left: `${((100 / teto) * 100).toFixed(1)}%` }} />
              </span>
              <span role="cell" className="polu-val">{`${p.valor} µg/m³ · ${p.pct}% OMS`}</span>
            </div>
          ))}
          <div className="fraco">{`Barra: valor em % da diretriz da OMS (traço = 100%). Predomina: ${ar.dominante ?? "?"}.`}</div>
        </div>
      )}
    </>
  );
}

export function BlocoUv({ uv, amanha }: { uv: Uv; amanha: UvAmanha | null }) {
  const teto = Math.max(12, uv.max);
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{uv.max.toFixed(0)}</span>
        <span className="aqi-cat"><i style={{ background: uv.cor }} />{uv.categoria}</span>
        <span className="fraco">{`máximo de hoje, às ${uv.hora_max}`}</span>
      </div>
      <div className="uv-horas" aria-label={`Índice UV hora a hora; máximo ${uv.max.toFixed(0)} às ${uv.hora_max}`}>
        {uv.horas.map((h) => (
          <span key={h.hora} title={`${h.hora}: UV ${h.uv.toFixed(1)}`}>
            <i style={{ height: `${Math.max(2, (h.uv / teto) * 100).toFixed(0)}%`, background: COR_UV(h.uv) }} />
            <small>{h.hora.slice(0, 2)}</small>
          </span>
        ))}
      </div>
      <p className="amb-txt">{uv.orientacao}</p>
      {amanha && (
        <div className="fraco"><span className="aqi-cat"><i style={{ background: amanha.cor }} /></span>{`Amanhã: máximo ${amanha.max.toFixed(0)} (${amanha.categoria})`}</div>
      )}
    </>
  );
}

/** Numero no formato pt-BR com uma casa (16,7). */
export const dec = (v: number) => v.toFixed(1).replace(".", ",");

export function BlocoRios({ rios, janela }: { rios: RiosBloco; janela: Janela }) {
  if (!rios.relevante) return <div className="amb-na">Vazão desprezível no ponto do modelo (sem rio relevante por perto).</div>;
  const t = (dia: string) => Date.parse(`${dia}T12:00:00`);
  const hoje = rios.hoje ? t(rios.hoje) : Date.now();
  const dias = janela === "7d" ? 7 : 3; // dados diarios: na janela de 24 h, +-3 dias (1 dia daria so 3 pontos)
  const serie = rios.serie.filter((p) => Math.abs(t(p.dia) - hoje) <= dias * 86_400_000);
  return (
    <>
      {janela !== "agora" && (
        <SerieTempo titulo={`Vazão (m³/s): ${dias} dias atrás até ${dias} à frente (dados diários)`} agora={hoje} unidade="m³/s"
          formato={(v) => (v >= 10 ? v.toFixed(0) : v.toFixed(1))} altura={140}
          series={[{ nome: "Vazão", classe: "s-principal", pontos: serie.map((p) => ({ t: t(p.dia), v: p.vazao })) },
            { nome: "Mediana histórica", classe: "s-secundaria", pontos: serie.map((p) => ({ t: t(p.dia), v: p.mediana })) }]} />
      )}
      <div className="amb-txt">
        {`Pico previsto ${dec(rios.pico_m3s)} m³/s em ${rios.pico_dia.slice(8, 10)}/${rios.pico_dia.slice(5, 7)}`}
        {rios.fator !== null && ` (${dec(rios.fator)}× a mediana)`}
      </div>
    </>
  );
}

/** Vulcoes do relatorio semanal (contexto: sem nivel, sem limiar). Dado de ate 7 dias: o texto diz. */
export function BlocoVulcoes({ vulcoes }: { vulcoes: VulcoesBloco }) {
  return (
    <>
      <div className="vg-meta vg-meta-forte"><span>{`${vulcoes.perto.length} a até 500 km`}</span><span className="fraco">relatório semanal (quintas), pode ter até 7 dias</span></div>
      <TableContainer component={Paper} className="saude-tabela">
        <Table aria-label="Vulcões com atividade na semana">
          <TableHead><TableRow><TableCell>Vulcão</TableCell><TableCell align="right">Distância</TableCell><TableCell>Situação</TableCell><TableCell className="col-larga">País</TableCell></TableRow></TableHead>
          <TableBody>
            {vulcoes.perto.map((v, i) => (
              <TableRow key={i}>
                <TableCell component="th" scope="row" className="tab-nome">{v.link && /^https?:\/\//i.test(v.link) ? <a href={v.link} target="_blank" rel="noopener noreferrer">{v.nome}</a> : v.nome}</TableCell>
                <TableCell align="right">{`${v.km} km`}</TableCell>
                <TableCell>{v.status || "—"}{v.periodo && <><br /><span className="fraco">{v.periodo}</span></>}</TableCell>
                <TableCell className="col-larga">{v.pais || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </>
  );
}

export function BlocoSismos({ sismos, agora, janela }: { sismos: SismosBloco; agora: number; janela: Janela }) {
  // eventos: so o passado da janela (Agora e 24 h olham as ultimas 24 h)
  const recentes = sismos.filter((s) => s.horas <= 24);
  const semana = sismos.filter((s) => s.horas <= 168);
  const lista = janela === "7d" ? semana : recentes;
  return (
    <>
      <div className="vg-meta vg-meta-forte"><span>{`${recentes.length} nas últimas 24 h`}</span><span>{`${semana.length} em 7 dias`}</span><span className="fraco">≥ M2.5, até 300 km</span></div>
      {janela === "7d" && semana.length > 0 && (
        <BarrasDia titulo="Sismos por dia: 7 dias" unidade="sismo(s)" dias={contarPorDia(semana.map((s) => s.quando), 7, agora)} />
      )}
      {lista.length > 0 ? (
        <TableContainer component={Paper} className="saude-tabela">
          <Table aria-label="Sismos recentes">
            <TableHead><TableRow><TableCell>Magnitude</TableCell><TableCell align="right">Distância</TableCell><TableCell align="right">Quando</TableCell><TableCell className="col-larga">Local</TableCell></TableRow></TableHead>
            <TableBody>
              {lista.slice(0, 6).map((s, i) => (
                <TableRow key={i} className={`sismo-lin${s.horas <= 24 ? " recente" : ""}`}>
                  <TableCell component="th" scope="row" className="tab-nome">{`M${dec(s.mag)}`}</TableCell>
                  <TableCell align="right">{`${s.km} km`}</TableCell>
                  <TableCell align="right">{`há ${s.horas < 48 ? `${s.horas.toFixed(0)} h` : `${(s.horas / 24).toFixed(0)} dias`}`}<br /><span className="fraco">{diaHoraNumerico(s.quando)}</span></TableCell>
                  <TableCell className="col-larga">{s.link && /^https?:\/\//i.test(s.link) ? <a href={s.link} target="_blank" rel="noopener noreferrer">{s.lugar || "USGS"}</a> : s.lugar}{s.prof != null && <><br /><span className="fraco">{profundidade(s.prof)}</span></>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : <div className="amb-na">{`Nenhum sismo ≥ M2.5 a até 300 km ${janela === "7d" ? "nos últimos 7 dias" : "nas últimas 24 h"}.`}</div>}
    </>
  );
}

export function BlocoFogo({ fogo, janela }: { fogo: FogoBloco | null; janela: Janela }) {
  if (!fogo || !fogo.ativo) return <div className="amb-na">Fonte não configurada nesta instalação.</div>;
  const inc = fogo.incendios ?? [];
  return (
    <>
      {inc.length ? (
        <>
          <div className="vg-meta vg-meta-forte">
            <span>{`${inc.length} incêndio(s) a até 25 km nas últimas 24 h (${fogo.focos} foco(s) de satélite)`}</span><span>{`Mais perto a ${dec(inc[0].km)} km`}</span>
          </div>
          <TableContainer component={Paper} className="saude-tabela">
            <Table aria-label="Incêndios perto de você">
              <TableHead><TableRow><TableCell>Distância</TableCell><TableCell align="right">Focos</TableCell><TableCell align="right">Potência</TableCell><TableCell>Confiança</TableCell></TableRow></TableHead>
              <TableBody>
                {inc.slice(0, 5).map((i, k) => (
                  <TableRow key={k} className={`fogo-lin${i.km <= 10 ? " recente" : ""}`}>
                    <TableCell component="th" scope="row" className="tab-nome">{`${dec(i.km)} km`}</TableCell>
                    <TableCell align="right">{i.focos}</TableCell>
                    <TableCell align="right">{i.frp !== null ? `${dec(i.frp)} MW` : "—"}</TableCell>
                    <TableCell>{i.confianca}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <div className="fraco">Incêndio = focos a até 1,5 km um do outro. Atenção só com incêndio a até 10 km ou 5 incêndios no raio.</div>
        </>
      ) : <div className="amb-na">Nenhum incêndio a até 25 km nas últimas 24 h.</div>}
      {janela === "7d" && fogo.por_dia.length > 0 && (
        <BarrasDia titulo="Focos por dia (UTC): 7 dias" unidade="foco(s)" dias={fogo.por_dia.map((d) => ({ dia: d.dia, valor: d.focos }))} />
      )}
      <div className="fraco">
        {`Satélites: ${fogo.satelites.join(", ") || "nenhum respondeu"}. `}
        {fogo.ultima_deteccao
          ? `Última detecção na região: ${new Date(fogo.ultima_deteccao).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "")}`
          : "Sem detecções na região em 24 h."}
      </div>
    </>
  );
}

export function BlocoPolen({ polen }: { polen: ArBloco["polen"] }) {
  return polen.some((p) => p.valor > 0) ? (
    <dl className="amb-dl">
      {polen.filter((p) => p.valor > 0).map((p) => <Fragment key={p.nome}><dt>{p.nome}</dt><dd>{`${p.valor} grãos/m³`}</dd></Fragment>)}
    </dl>
  ) : <div className="amb-na">Sem pólen relevante no ar agora.</div>;
}

/** Topo comum dos cards de blocos: motivos do nivel e reserva quando a API do ponto falhou. */
/** Abre e mostra o bloco sem mexer no hash (o hash escolhe o card: useHashAba). */
function irPara(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  el.scrollIntoView?.({ behavior: "smooth", block: "start" });
  el.querySelector<HTMLElement>("summary")?.focus();
}

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "Por que este nivel": um motivo por linha, com a forma do nivel e um link "ver" para o bloco que o explica (quando o
 *  card tem regua por bloco e o bloco existe na tela: `alvos`). Sem motivo, nada aparece (so o anormal ganha espaco). */
export function Atencao({ motivos, nivel, porBloco, card, alvos = [] }: {
  motivos: string[]; nivel: number | null; porBloco?: MotivoBloco[]; card?: string; alvos?: string[];
}) {
  if (!motivos.length) return null;
  const n = Math.max(1, nivel ?? 1) as Nivel;
  const itens = porBloco?.length ? porBloco : motivos.map((texto) => ({ bloco: "", nivel: null as Nivel, texto }));
  return (
    <section className={`diagnostico porque ${cls(n)}`} aria-label="Por que este nível">
      <div className="porque-cab"><EstadoChip nivel={n} /><span>{motivos.length > 1 ? "por estes motivos:" : "por este motivo:"}</span></div>
      <ul className="porque-lista">
        {itens.map((m, i) => {
          const alvo = card && m.bloco && alvos.includes(m.bloco) ? idBloco(card, m.bloco) : null;
          return (
            <li key={`${m.bloco}-${i}`} className={m.nivel != null ? cls(m.nivel) : undefined}>
              {m.nivel != null && <IconeNivel nivel={m.nivel} />}
              <span>{maiuscula(m.texto)}</span>
              {alvo && <a href={`#${alvo}`} className="porque-ver" onClick={(e) => { e.preventDefault(); irPara(alvo); }}>ver</a>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Reserva({ erro, detalhes, oque }: { erro: string | null; detalhes: { t: string; u?: string | null }[]; oque: string }) {
  return (
    <>
      <div className="sub">{erro ? `${oque} para sua localização indisponível (${erro}) · mostrando a última coleta` : `buscando ${oque} para sua localização…`}</div>
      {!erro && <div className="esq-linhas" aria-hidden="true"><i className="esqueleto" /><i className="esqueleto" /><i className="esqueleto" /></div>}
      <ul>
        {detalhes.map((d, i) => (
          <li key={i}>{d.u && /^https?:\/\//i.test(d.u) ? <a href={d.u} target="_blank" rel="noopener noreferrer">{d.t}</a> : d.t}</li>
        ))}
      </ul>
    </>
  );
}
