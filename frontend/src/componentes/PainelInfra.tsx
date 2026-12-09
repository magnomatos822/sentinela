// Infraestrutura no ponto do usuario (GET /api/infraestrutura): energia (ONS), agua (ANA) e o quadro de servicos
// essenciais, que junta sinais de outros blocos e cards. Fica dentro do card Conectividade e infraestrutura.
import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import type { ReactNode } from "react";
import { useServicosPerto } from "../api";
import { useJanela } from "../janela";
import { servicosEmCrise } from "../servicos";
import type { Agua, Alimentos, CabosSubmarinos, Combustivel, Conectividade, Energia, GpsInterferencia, InfraCard, Ponto, QuedaEnergia, QuedasEnergia, RadarTrafego, SaudeCard, Vias } from "../tipos";
import { MapaVias, classeVia } from "./MapaVias";
import { Atencao, Bloco, idBloco } from "./blocosAmbiente";
import { nomeProprio } from "./PainelSaude";
import { SerieTempo } from "./SerieTempo";
import { SeloFonte } from "./Estado";
import { hora } from "../formato";

const NOME_CARD: Record<string, string> = { saude: "Saúde" };
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const dataCurta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const classePct = (p: number | null) => (p === null ? "fraco" : p < 20 ? "var-queda" : p < 40 ? "var-baixa" : undefined);
const FORA = "Fonte não cobre sua região: ONS e ANA cobrem só o Brasil.";

export function ServicosEssenciais({ infra, conect, saude, ancora }: {
  infra: InfraCard | null; conect: Conectividade | null; saude: SaudeCard | null; ancora?: (chave: string) => string | null;
}) {
  const linhas = servicosEmCrise(infra, conect, saude);
  return (
    <section className="saude-hoje" aria-label="Serviços essenciais">
      <h3 className="amb-tit">Serviços essenciais na sua região</h3>
      <ul className="saude-recs vg-motivos">
        {linhas.map((l) => {
          const link = l.card ? ancora?.(l.card) : null;
          return (
            <li key={l.servico} className={`rec vg-motivo ${l.estado}`}>
              <span><b>{l.servico}</b>{`: ${l.texto}`}</span>
              <span className="vg-meta"><span>{`Fonte: ${l.fonte}`}</span>{link && <a href={link}>{`Abrir ${NOME_CARD[l.card!] ?? l.card}`}</a>}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function BlocoEnergia({ e, agora }: { e: Energia; agora: number }) {
  const { janela } = useJanela();
  if (!e.cobertura) return <div className="amb-na">{FORA}</div>;
  const serie = e.serie ?? [];
  const titulo = janela === "7d" ? "7 dias atrás até a programação publicada" : "24 h atrás até a programação publicada";
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{e.razao_pct != null ? `${e.razao_pct}%` : "—"}</span>
        <SeloFonte classe={e.queda ? "id-4" : "id-1"} texto={e.queda ? "queda repentina" : "normal"} />
        <span className="fraco">da carga programada</span>
      </div>
      {e.agora_mw != null && (
        <div className="vg-meta vg-meta-forte"><span>{`${e.area_nome}: ${num(e.agora_mw)} MW verificados`}</span>
          {e.programada_mw != null && <span>{`${num(e.programada_mw)} MW programados`}</span>}{e.ultimo && <span>{`Às ${hora(e.ultimo)}`}</span>}</div>
      )}
      {e.por_subsistema && <div className="fraco">{`O ONS não publica série da sua UF (${e.uf}): mostra o subsistema ${e.subsistema}.`}</div>}
      {e.parado && <div className="amb-fora">{e.atraso_h != null ? `ONS sem atualizar há ${e.atraso_h.toFixed(0)} h.` : "ONS sem dado verificado recente."}</div>}
      {janela !== "agora" && serie.length > 0 && (
        <SerieTempo titulo={`Carga (MW): ${titulo}`} agora={agora} unidade="MW" formato={num} altura={150}
          series={[{ nome: "Verificada", classe: "s-principal", pontos: serie.map((p) => ({ t: Date.parse(p.t), v: p.verificada })) },
            { nome: "Programada", classe: "s-secundaria", pontos: serie.map((p) => ({ t: Date.parse(p.t), v: p.programada })) }]} />
      )}
      {e.ear ? (
        <div className="amb-txt">
          {`Energia armazenada (${e.ear.subsistema}): `}<b className={e.ear.pct < 25 ? "var-queda" : undefined}>{`${e.ear.pct.toFixed(0)}%`}</b>
          {` em ${dataCurta(e.ear.data)}`}
          {e.ear.variacao_30d != null && ` (${e.ear.variacao_30d > 0 ? "+" : ""}${e.ear.variacao_30d.toFixed(1).replace(".", ",")} p.p. em 30 dias)`}
        </div>
      ) : e.erro_ear && <div className="amb-fora">{`Energia armazenada: ${e.erro_ear}`}</div>}
      <div className="fraco">Sinal regional: queda da carga frente à programada indica apagão amplo; falta de luz na sua rua não aparece aqui.</div>
    </>
  );
}

// --- quedas registradas pelo ONS (interrupcao de carga) ---
/** "2026-11-26T16:35" (horario de Brasilia, sem fuso) -> "26/11/2026 16:35" sem passar por Date (nao converte fuso). */
export const dataHoraOns = (s: string) => `${dataCurta(s.slice(0, 10))} ${s.slice(11, 16)}`;
export const duracao = (min: number) => (min < 1 ? "< 1 min" : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, "0")}` : ""}`);
const mw = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })} MW`;

/** Uma tabela de perturbacoes; `uf` = estado do usuario (mostra a parte dele e os outros estados atingidos). */
function TabelaQuedas({ lista, uf, rotulo }: { lista: QuedaEnergia[]; uf: string; rotulo: string }) {
  return (
    <TableContainer component={Paper} className="saude-tabela">
      <Table aria-label={rotulo}>
        <TableHead><TableRow><TableCell>Quando</TableCell><TableCell>Estados</TableCell><TableCell align="right">Carga</TableCell>
          <TableCell align="right">Recompor</TableCell><TableCell className="col-larga">Distribuidora</TableCell></TableRow></TableHead>
        <TableBody>
          {lista.map((q) => {
            const outros = q.ufs.filter((u) => u !== uf);
            return (
              <TableRow key={q.cod} className="tab-lin tab-queda" title={`Perturbação ${q.cod} (ONS)${q.rede_basica ? ", envolveu a Rede Básica" : ""}`}>
                <TableCell component="th" scope="row" className="tab-nome">{dataHoraOns(q.inicio)}</TableCell>
                <TableCell>{q.ufs.length > 6 ? `${q.ufs.length} estados` : q.ufs.join(", ")}</TableCell>
                <TableCell align="right">{q.mw_uf != null && outros.length ? `${mw(q.mw_uf)} de ${mw(q.mw)}` : mw(q.mw)}</TableCell>
                <TableCell align="right">{duracao(q.minutos)}</TableCell>
                <TableCell className="col-larga fraco">{q.agentes.slice(0, 2).map(nomeProprio).join(", ") + (q.agentes.length > 2 ? ` e mais ${q.agentes.length - 2}` : "")}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

const mais = (total: number | undefined, n: number) => (total && total > n ? ` (as ${n} mais recentes de ${total})` : "");

export function BlocoQuedas({ q }: { q: QuedasEnergia }) {
  if (!q.cobertura) return <div className="amb-na">Fonte não cobre sua região: o ONS registra só o sistema elétrico do Brasil.</div>;
  const uf = q.uf ?? "";
  const dias = q.dias ?? { estado: 365, regiao: 90, pais: 365 };
  const estado = q.estado ?? [], regiao = q.regiao ?? [], pais = q.pais ?? [], maiores = q.maiores ?? [];
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{q.n_12m ?? 0}</span>
        <span className="fraco">{`queda(s) registrada(s) em ${q.uf_nome} nos últimos 12 meses`
          + (q.media_anterior != null ? `; média de ${q.media_anterior.toLocaleString("pt-BR")} por ano em ${q.anos_media === 1 ? "1 ano" : `${q.anos_media} anos`} antes` : "")}</span>
      </div>
      {q.ultimo_registro && <div className="fraco">{`Registro do ONS até ${dataHoraOns(q.ultimo_registro)} (horário de Brasília); sai no dia seguinte.`}</div>}
      {q.copia_de && <div className="amb-fora">{`O ONS está fora do ar: mostrando a cópia de ${new Date(q.copia_de).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`}</div>}
      {estado.length
        ? <TabelaQuedas lista={estado} uf={uf} rotulo={`Quedas em ${q.uf_nome}${mais(q.estado_total, estado.length)}`} />
        : <div className="amb-na">{`Nenhuma queda registrada em ${q.uf_nome} nos últimos 12 meses.`}</div>}
      {mais(q.estado_total, estado.length) && <div className="fraco">{`Mostrando${mais(q.estado_total, estado.length)}.`}</div>}
      {maiores.length > 0 && (
        <details className="vg-mais">
          <summary>{`Maiores quedas em ${q.uf_nome} nos últimos 5 anos`}</summary>
          <TabelaQuedas lista={maiores} uf={uf} rotulo={`Maiores quedas em ${q.uf_nome}`} />
        </details>
      )}
      <details className="vg-mais">
        <summary>{`Na região ${q.subsistema} (${dias.regiao} dias, sem atingir ${q.uf_nome}): ${q.regiao_total ?? 0}`}</summary>
        {regiao.length ? <TabelaQuedas lista={regiao} uf={uf} rotulo={`Quedas na região ${q.subsistema}${mais(q.regiao_total, regiao.length)}`} />
          : <div className="amb-na">Nenhuma.</div>}
      </details>
      <details className="vg-mais">
        <summary>{`Falhas que atingiram vários estados no Brasil (12 meses, fora ${q.uf_nome}): ${q.pais_total ?? 0}`}</summary>
        {pais.length ? <TabelaQuedas lista={pais} uf={uf} rotulo={`Falhas em vários estados${mais(q.pais_total, pais.length)}`} />
          : <div className="amb-na">Nenhuma.</div>}
      </details>
      <div className="fraco">{`Histórico oficial: só entra corte grande (rede de transmissão, ou da distribuidora acima de 100 MW por 10 min). Falta de luz no bairro não aparece; a queda acontecendo agora aparece em Energia elétrica. Queda em ${q.uf_nome} deixa o card em Atenção por 24 h depois de publicada (início nas últimas ${q.atencao_h ?? 48} h); região e país são contexto.`}</div>
    </>
  );
}

const RESERVATORIOS_VISIVEIS = 8;
/** Variacao em pontos percentuais, com sinal: "-3,2 p.p.". */
export const pp = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")} p.p.`;

export function BlocoAgua({ a }: { a: Agua }) {
  if (!a.cobertura) return <div className="amb-na">{FORA}</div>;
  const lista = a.reservatorios ?? [];
  const dias = a.tendencia_dias ?? 30;
  // a ANA so tem fonte aberta funcionando para o Nordeste e semiarido (11/2026): fora dela, dizer isso (AGENTS.md regra 3)
  if (!lista.length) return <div className="amb-na">{`Nenhum reservatório do monitoramento da ANA (${a.sistema ?? "Nordeste e semiárido"}) a até ${a.raio_km} km. `
    + "Usinas do SIN e Sistema Cantareira estão sem fonte aberta da ANA funcionando desde novembro de 2026."}</div>;
  const serie = a.serie ?? [];
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${classePct(a.agregado_pct ?? null) ?? ""}`}>{a.agregado_pct != null ? `${a.agregado_pct.toFixed(0)}%` : "—"}</span>
        <span className="fraco">{`do volume, ${a.total} reservatório(s) a até ${a.raio_km} km`
          + (a.variacao_30d != null ? ` · ${pp(a.variacao_30d)} em ${dias} dias` : "")}</span>
      </div>
      <div className="fraco">{"Média ponderada pela capacidade, só com medição dos últimos 15 dias"
        + (a.desatualizados ? ` (${a.desatualizados} com medição antiga ficam fora).` : ".")}</div>
      {a.copia_de && <div className="amb-fora">{`A ANA não respondeu agora: mostrando a última série guardada, de ${new Date(a.copia_de).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`}</div>}
      {!!a.falhas && <div className="amb-fora">{`${a.falhas} reservatório(s) sem resposta da ANA agora e sem cópia guardada.`}</div>}
      {serie.length > 1 && (
        <SerieTempo titulo={`Volume dos reservatórios perto (%): últimos ${dias} dias`} agora={Date.now()} unidade="%" teto={100}
          formato={(v) => v.toFixed(0)} altura={130}
          series={[{ nome: "Volume", classe: "s-principal", pontos: serie.map((p) => ({ t: Date.parse(`${p.dia}T12:00:00`), v: p.pct })) }]} />
      )}
      <TableContainer component={Paper} className="saude-tabela">
        <Table aria-label="Reservatórios perto de você">
          <TableHead><TableRow><TableCell>Reservatório</TableCell><TableCell align="right">Volume</TableCell>
            <TableCell align="right">{`${dias} dias (p.p.)`}</TableCell>
            <TableCell align="right" className="col-larga">Distância</TableCell><TableCell align="right" className="col-larga">Capacidade</TableCell><TableCell align="right">Medição</TableCell></TableRow></TableHead>
          <TableBody>
            {lista.slice(0, RESERVATORIOS_VISIVEIS).map((r) => (
              <TableRow key={`${r.sistema}-${r.nome}`} className="tab-lin tab-estoque" title={`${r.sistema}${r.classe ? `, ${r.classe}` : ""}`}>
                <TableCell component="th" scope="row" className="tab-nome">{nomeProprio(r.nome)}</TableCell>
                <TableCell align="right" className={classePct(r.pct)}>{r.pct != null ? `${r.pct.toFixed(0)}%` : "—"}</TableCell>
                <TableCell align="right" className="fraco">{r.variacao_30d != null ? pp(r.variacao_30d).replace(" p.p.", "") : "—"}</TableCell>
                <TableCell align="right" className="col-larga fraco">{`${r.km} km`}</TableCell>
                <TableCell align="right" className="col-larga fraco">{r.capacidade_hm3 != null ? `${num(r.capacidade_hm3)} hm³` : "—"}</TableCell>
                <TableCell align="right" className={r.atual ? "fraco" : "amb-fora"}>{r.data ? `${r.atual ? "" : "antiga: "}${dataCurta(r.data)}` : "sem data"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </>
  );
}

const reais = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;
const pct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1).replace(".", ",")}%`;

export function BlocoCombustivel({ c }: { c: Combustivel }) {
  if (!c.cobertura) return <div className="amb-na">Fonte não cobre sua região: a ANP pesquisa só o Brasil.</div>;
  const lista = c.produtos ?? [];
  if (!lista.length) return <div className="amb-na">A ANP não publicou preços para {c.lugar} na última semana.</div>;
  return (
    <>
      <div className="vg-meta"><span>{c.escala === "municipio" ? c.lugar : `${c.lugar} (seu município não é pesquisado: média do estado)`}</span>
        <span>{`Semana até ${c.semana ? `${c.semana.slice(8, 10)}/${c.semana.slice(5, 7)}` : "?"}`}</span></div>
      <TableContainer component={Paper} className="saude-tabela">
        <Table aria-label="Preços de combustível">
          <TableHead><TableRow><TableCell>Produto</TableCell><TableCell align="right">Preço</TableCell>
            <TableCell align="right">{`${lista[0].semanas ?? "?"} sem.`}</TableCell><TableCell align="right" className="col-larga">Postos</TableCell></TableRow></TableHead>
          <TableBody>
            {lista.map((x) => (
              <TableRow key={x.nome} className="tab-comb">
                <TableCell component="th" scope="row" className="tab-nome">{x.nome}</TableCell>
                <TableCell align="right">{reais(x.preco)}</TableCell>
                <TableCell align="right" className={x.variacao_pct === null ? "fraco" : x.alerta && x.variacao_pct >= 10 ? "var-queda" : x.variacao_pct >= 3 ? "var-baixa" : "fraco"}>
                  {x.variacao_pct === null ? "—" : `${pct(x.variacao_pct)}`}</TableCell>
                <TableCell align="right" className="col-larga fraco">{x.postos}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <div className="fraco">Alta de 10% ou mais em gasolina, diesel ou gás antecipa pressão no abastecimento (limiar do painel).</div>
    </>
  );
}

export function BlocoAlimentos({ a }: { a: Alimentos }) {
  if (!a.cobertura) return <div className="amb-na">Fonte não cobre sua região: o IPCA é só do Brasil.</div>;
  const meses = a.meses ?? [];
  const teto = Math.max(0.5, ...meses.map((m) => Math.abs(m.variacao)));
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${(a.ultimo?.variacao ?? 0) >= 1 ? "var-baixa" : ""}`}>{a.ultimo ? pct(a.ultimo.variacao) : "—"}</span>
        <span className="fraco">{`alimentação no domicílio, ${a.ultimo?.nome ?? ""}${a.acumulado_12m != null ? ` (${pct(a.acumulado_12m)} em 12 meses)` : ""}`}</span>
      </div>
      <div className="ipca-barras" role="img" aria-label={`Variação mensal do preço dos alimentos: ${meses.map((m) => `${m.nome} ${m.variacao}%`).join(", ")}`}>
        {meses.map((m) => (
          <span key={m.mes} title={`${m.nome}: ${pct(m.variacao)}`}>
            <i className={m.variacao < 0 ? "neg" : undefined} style={{ height: `${Math.max(4, (Math.abs(m.variacao) / teto) * 100)}%` }} />
            <small>{m.nome.slice(0, 3)}</small>
          </span>
        ))}
      </div>
      <div className="fraco">{`${a.propria ? a.area : `Brasil (seu estado não tem área medida pelo IPCA)`}. IBGE, mensal: mostra tendência, não alerta.`}</div>
    </>
  );
}

const NOMES_SERV: Record<string, string> = { supermercado: "Supermercados", farmacia: "Farmácias", posto: "Postos", hospital: "Hospitais" };

export function BlocoServicos({ centro }: { centro: Ponto }) {
  const { dados, erro } = useServicosPerto(centro);
  if (!dados) return <div className="amb-na">{erro ? `Indisponível (${erro}).` : "buscando no OpenStreetMap (pode levar até 1 min)…"}</div>;
  if (dados.pendente) return <div className="amb-na">Consultando o OpenStreetMap (o servidor público pode levar até 1 min)…</div>;
  if (dados.erro) return <div className="amb-fora">{`${dados.erro}. O servidor público do OpenStreetMap está lento; nova tentativa em 10 min.`}</div>;
  return (
    <>
      <div className="serv-cont">
        {Object.entries(NOMES_SERV).map(([k, nome]) => (
          <div key={k} className="mar-med"><div className="rot">{nome}</div><div className="mar-val">{dados.contagem[k] ?? 0}</div></div>
        ))}
      </div>
      <TableContainer component={Paper} className="saude-tabela">
        <Table aria-label="Mais próximos">
          <TableHead><TableRow><TableCell>Local</TableCell><TableCell className="col-larga">Tipo</TableCell>
            <TableCell className="col-larga">Horário</TableCell><TableCell align="right">Distância</TableCell></TableRow></TableHead>
          <TableBody>
            {Object.entries(NOMES_SERV).flatMap(([k, nome]) => (dados.proximos[k] ?? []).slice(0, 2).map((l, i) => (
              <TableRow key={`${k}-${i}`} className="tab-lin tab-estoque">
                <TableCell component="th" scope="row" className="tab-nome">{l.nome ?? `${nome.slice(0, -1)} sem nome`}</TableCell>
                <TableCell className="col-larga fraco">{nome.slice(0, -1).toLowerCase()}</TableCell>
                <TableCell className="col-larga fraco">{l.horario ?? "horário não cadastrado"}</TableCell>
                <TableCell align="right">{`${l.km.toFixed(1).replace(".", ",")} km`}</TableCell>
              </TableRow>
            )))}
          </TableBody>
        </Table>
      </TableContainer>
      <div className="fraco">{`A até ${dados.raio_km} km, pelo OpenStreetMap (cadastro colaborativo): mostra onde ficam, não se estão abertos ou abastecidos agora.`}</div>
    </>
  );
}

export function BlocoVias({ v, centro }: { v: Vias; centro: Ponto }) {
  if (!v.ativo) return <div className="amb-na">Fonte não configurada nesta instalação.</div>;
  const lista = v.lista ?? [];
  const destaque = lista.filter((o) => o.categoria !== 6).slice(0, 8);
  const tipos = Object.entries(v.por_tipo ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${(v.alagamentos ?? 0) > 0 || (v.interdicoes_novas ?? 0) >= 3 ? "var-baixa" : ""}`}>{v.interdicoes_novas ?? 0}</span>
        <span className="fraco">{`interdição(ões) nova(s) nas últimas 6 h; ${v.total ?? 0} ocorrência(s) a até ${v.raio_km} km`}</span>
      </div>
      {tipos.length > 0 && <div className="legenda sub emb-legenda">{tipos.map(([t, n]) => <span key={t}>{`${t} ${n}`}</span>)}</div>}
      {lista.length > 0 && <MapaVias centro={centro} lista={lista} raioKm={v.raio_km ?? 10} />}
      <div className="legenda sub emb-legenda">
        <span><i className="l-via via-alag" />alagamento</span><span><i className="l-via via-nova" />interdição nova</span>
        <span><i className="l-via via-antiga" />interdição antiga (obra)</span><span><i className="l-via via-acid" />acidente</span>
        <span><i className="l-via via-cong" />congestionamento</span>
      </div>
      {destaque.length > 0 ? (
        <TableContainer component={Paper} className="saude-tabela">
          <Table aria-label="Ocorrências que pesam">
            <TableHead><TableRow><TableCell>Ocorrência</TableCell><TableCell>Trecho</TableCell>
              <TableCell className="col-larga">Quando</TableCell><TableCell align="right">Distância</TableCell></TableRow></TableHead>
            <TableBody>
              {destaque.map((o, i) => (
                <TableRow key={i} className={`tab-lin tab-emb ${classeVia(o)}`}>
                  <TableCell component="th" scope="row" className="tab-nome">{`${o.tipo}${o.nova ? " (nova)" : ""}`}</TableCell>
                  <TableCell>{[o.de, o.para].filter(Boolean).join(" → ") || "—"}</TableCell>
                  <TableCell className="col-larga fraco">{[o.dois_sentidos ? "dois sentidos" : "", o.horas == null ? "" : o.horas < 48 ? `há ${o.horas.toFixed(0)} h` : `há ${(o.horas / 24).toFixed(0)} dias`].filter(Boolean).join(", ")}</TableCell>
                  <TableCell align="right">{`${o.km.toFixed(1).replace(".", ",")} km`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : <div className="amb-na">Nenhuma interdição, alagamento ou acidente a até {v.raio_km} km.</div>}
      <div className="fraco">TomTom (atualiza a cada ~5 min). Atenção com alagamento ou 3+ interdições novas; interdições antigas (obras) são contexto.</div>
    </>
  );
}

const pctRazao = (r: number | null | undefined) => (r == null ? "—" : `${Math.round(r * 100)}%`);
const CAUSA: Record<string, string> = { POWER_OUTAGE: "corte de energia", CABLE_CUT: "cabo rompido", GOVERNMENT_DIRECTED: "desligamento ordenado",
  TECHNICAL_PROBLEM: "problema técnico", WEATHER: "clima", MILITARY_ACTION: "ação militar" };

/** Trafego de internet do estado e das principais operadoras vs o normal (mesmo dia da semana e hora). */
export function BlocoRadar({ r, agora }: { r: RadarTrafego; agora: number }) {
  if (!r.ativo) return <div className="amb-na">Inativo: este servidor não tem o token do Cloudflare Radar.</div>;
  if (!r.cobertura) return <div className="amb-na">Fonte não cobre sua região (estado não identificado no Cloudflare Radar).</div>;
  const e = r.estado_trafego;
  const limiar = Math.round((r.limiar ?? 0.7) * 100);
  const g = e?.grafico ?? [];
  const classe = (x?: Partial<{ queda: boolean; razao: number | null }>) => (x?.queda ? "var-queda" : x?.razao != null && x.razao < 0.85 ? "var-baixa" : "");
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${classe(e ?? undefined)}`}>{pctRazao(e?.razao)}</span>
        <span className="fraco">{`do tráfego normal em ${r.estado} na última hora${e?.ultima_hora ? ` (${new Date(e.ultima_hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })})` : ""}`}</span>
      </div>
      {e?.queda && <div className="diagnostico n1"><i className="led" />{`Queda há ${e.horas_abaixo} h: pode ser apagão, falha de rede ou feriado. Confira energia e notícias.`}</div>}
      {g.length > 1 && (
        <SerieTempo titulo={`Tráfego de internet em ${r.estado}: últimas ${g.length} h (fração do pico)`} agora={agora} unidade="" altura={120}
          formato={(v) => v.toFixed(2)}
          series={[{ nome: "Agora", classe: "s-principal", pontos: g.map((p) => ({ t: Date.parse(p.t), v: p.v })) },
            { nome: "Normal (mesmo dia e hora)", classe: "s-secundaria", pontos: g.map((p) => ({ t: Date.parse(p.t), v: p.normal })) }]} />
      )}
      <TableContainer component={Paper} className="saude-tabela">
        <Table aria-label="Tráfego por operadora">
          <TableHead><TableRow><TableCell>Operadora</TableCell><TableCell align="right">Agora</TableCell>
            <TableCell align="right" className="col-larga">Pior 7 d</TableCell><TableCell align="right" className="col-larga">Fatia</TableCell><TableCell className="col-larga">Situação</TableCell></TableRow></TableHead>
          <TableBody>
            {(r.operadoras ?? []).map((o) => (
              <TableRow key={o.asn} className="tab-chuva" title={`AS${o.asn}`}>
                <TableCell component="th" scope="row" className="tab-nome">{`${nomeProprio(o.nome).slice(0, 26)}${o.casa ? " (sua internet)" : ""}`}</TableCell>
                <TableCell align="right" className={classe(o)}>{o.erro ? "—" : pctRazao(o.razao)}</TableCell>
                <TableCell align="right" className="col-larga">{pctRazao(o.pior_7d)}</TableCell>
                <TableCell align="right" className="col-larga fraco">{o.fatia != null ? `${o.fatia.toFixed(1).replace(".", ",")}%` : ""}</TableCell>
                <TableCell className="col-larga fraco">{o.queda ? `queda há ${o.horas_abaixo} h` : o.base_baixa ? "pouco tráfego" : ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {(r.alertas ?? []).length > 0 && (
        <ul className="amb-lista">
          {(r.alertas ?? []).slice(0, 4).map((a, i) => (
            <li key={i} className={a.ativa ? "risco-laranja" : undefined}>
              {`${a.tipo === "queda" ? "Queda confirmada" : `Anomalia${a.nome ? ` em ${a.nome}` : ""}`}${a.causa ? ` (${CAUSA[a.causa] ?? a.causa})` : ""}`
                + `${a.inicio ? `, desde ${new Date(a.inicio).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}${a.ativa ? ", ativa" : ", encerrada"}`}
            </li>
          ))}
        </ul>
      )}
      <div className="fraco">{`Atenção com tráfego ≤ ${limiar}% do normal por ${r.horas ?? 2} h seguidas no seu estado ou numa operadora grande (operadora pequena, como a de casa quando tem pouco tráfego no estado: ≤ 50%). O Radar vê o tráfego que passa pela Cloudflare (grande parte da internet, não toda). Dados: ${r.fonte ?? "Cloudflare Radar"}.`}</div>
    </>
  );
}

/** Interferencia de GPS: avioes com posicao imprecisa no circulo, pela regua do GPSJam (nivel vem do backend). */
export function BlocoGps({ g }: { g: GpsInterferencia }) {
  const faixa = g.faixa ? `Interferência ${g.faixa}` : "Amostra pequena";
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{g.pct != null ? `${g.pct.toFixed(1).replace(".", ",")}%` : "—"}</span>
        <span className="amb-txt">{faixa}</span>
        <span className="fraco">{`${g.ruins} de ${g.avioes} avião(ões) a até ${g.raio_km} km com GPS impreciso agora`}</span>
      </div>
      {g.pct == null && <div className="amb-na">{`Menos de 2 aviões com ADS-B a até ${g.raio_km} km agora: não dá para avaliar.`}</div>}
      {g.lista.length > 0 && (
        <ul className="amb-lista">
          {g.lista.map((a) => <li key={a.id}>{`${a.id}: ${a.km} km, ${typeof a.alt === "number" ? `${Math.round(a.alt * 0.3048).toLocaleString("pt-BR")} m` : "no solo"}, precisão ${a.nacp} (normal ≥ 8)`}</li>)}
        </ul>
      )}
      {g.falhas.length > 0 && <div className="fraco">{`Fora agora: ${g.falhas.join("; ")}.`}</div>}
      <div className="fraco">{"Cada avião informa a precisão da própria posição (NACp); abaixo de 8 conta como GPS ruim (mínimo da FAA para ADS-B). "
        + "Porcentagem e faixas do GPSJam: (ruins − 1) ÷ aviões; até 2% baixa, 2–10% média (Atenção), acima de 10% alta (Alerta). "
        + "É o retrato de agora; avião no alto sente mais que o chão, e a fonte não diz a causa (bloqueio, falsificação ou defeito). "
        + `Só ADS-B com integridade declarada; ${g.ignorados} ignorado(s). Dados: ${g.fontes.join(" e ") || "adsb.lol"}.`}</div>
    </>
  );
}

const PAISES: Record<string, string> = { Brazil: "Brasil", "United States": "Estados Unidos", Portugal: "Portugal", Spain: "Espanha",
  "Cape Verde": "Cabo Verde", Angola: "Angola", Cameroon: "Camarões", Morocco: "Marrocos", Mauritania: "Mauritânia",
  "French Guiana": "Guiana Francesa", Suriname: "Suriname", Colombia: "Colômbia", Argentina: "Argentina", Uruguay: "Uruguai",
  Chile: "Chile", Peru: "Peru", Mexico: "México", Venezuela: "Venezuela", Bermuda: "Bermudas", "Puerto Rico": "Porto Rico",
  "Dominican Republic": "República Dominicana", "Costa Rica": "Costa Rica", Guatemala: "Guatemala", Ecuador: "Equador",
  France: "França", "United Kingdom": "Reino Unido", Italy: "Itália", Nigeria: "Nigéria", "South Africa": "África do Sul",
  Senegal: "Senegal", Ireland: "Irlanda", Canada: "Canadá", Japan: "Japão", China: "China", India: "Índia" };
const pais = (p: string) => PAISES[p] ?? p;

/** Cabos submarinos que chegam perto: de onde vem a internet da regiao. Contexto, sem nivel. */
export function BlocoCabos({ c, quedaInternet }: { c: CabosSubmarinos; quedaInternet: boolean }) {
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{c.em_operacao}</span>
        <span className="fraco">{c.no_raio ? `cabo(s) submarino(s) em operação chegam a até ${c.raio_km} km de você` : "nenhum cabo chega perto; o ponto de chegada mais próximo:"}</span>
      </div>
      {quedaInternet && <div className="amb-txt">Há queda de tráfego de internet na região agora. A fonte dos cabos não informa rompimento: a causa pode ser outra.</div>}
      {c.pontos.map((p) => (
        <section key={p.id} aria-label={`Cabos em ${p.nome}`}>
          <div className="rot">{`${p.nome} · ${p.km} km`}</div>
          <ul className="amb-lista">
            {p.cabos.map((x) => (
              <li key={x.id}>{`${x.nome}${x.ano ? ` (${x.planejado ? "previsto para " : ""}${x.ano})` : ""}: `
                + (x.paises.length ? `liga a ${x.paises.map(pais).join(", ")}` : x.nacional ? "só dentro do país" : "sem outro ponto informado")}</li>
            ))}
          </ul>
        </section>
      ))}
      <div className="fraco">Submarine Cable Map (TeleGeography, CC BY-NC-SA 3.0): onde cada cabo chega e o que liga; não diz se está funcionando. Queda medida fica com o Cloudflare Radar e a IODA. Informativo: não muda o nível do card.</div>
    </>
  );
}

type Peca = { chave: string; el: ReactNode };   // chave = bloco do backend (niveis, motivos_bloco)

/** Blocos do card em posicao fixa (ISA-101); o anormal ganha selo e abre sozinho. `internet` vem do PainelConectividade. */
export function PainelInfra({ dados, erro, internet }: { dados: InfraCard | null; erro: string | null; internet?: Peca }) {
  if (!dados) {
    return (
      <div className="ambiente">
        {erro && <div className="sub">{`Energia e água indisponíveis (${erro}).`}</div>}
        {internet && <div className="amb-grade">{internet.el}</div>}
      </div>
    );
  }
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  const en = dados.energia;
  const vi = dados.vias;
  // nivel de cada bloco pela regua do backend (niveis): o painel nao recalcula limiar
  const nv = (b: string) => dados.niveis?.[b] ?? undefined;
  const id = (b: string) => idBloco("infra", b);
  const pecas: Peca[] = [
    ...(internet ? [internet] : []),
    { chave: "energia", el: <Bloco key="energia" titulo="Energia elétrica (ONS)" erro={e.energia} classe="largo" nivel={nv("energia")} id={id("energia")}>{en && <BlocoEnergia e={en} agora={agora} />}</Bloco> },
    ...(dados.quedas || e.quedas ? [{ chave: "quedas",
      el: <Bloco key="quedas" titulo="Quedas de energia registradas (ONS)" erro={e.quedas} classe="largo" nivel={nv("quedas")} id={id("quedas")}>{dados.quedas && <BlocoQuedas q={dados.quedas} />}</Bloco> }] : []),
    { chave: "agua", el: <Bloco key="agua" titulo="Água: reservatórios (ANA)" erro={e.agua} classe="largo" nivel={nv("agua")} id={id("agua")}>{dados.agua && <BlocoAgua a={dados.agua} />}</Bloco> },
    { chave: "combustivel", el: <Bloco key="combustivel" titulo="Combustível (ANP)" erro={e.combustivel} classe="largo" nivel={nv("combustivel")} id={id("combustivel")}>{dados.combustivel && <BlocoCombustivel c={dados.combustivel} />}</Bloco> },
    { chave: "alimentos", el: <Bloco key="alimentos" titulo="Preço dos alimentos (IBGE)" erro={e.alimentos} fechado>{dados.alimentos && <BlocoAlimentos a={dados.alimentos} />}</Bloco> },
    ...(dados.radar && (dados.radar.cobertura || e.radar) ? [{ chave: "radar",
      el: <Bloco key="radar" titulo="Quedas de internet (Cloudflare Radar)" erro={e.radar} classe="largo" nivel={nv("radar")} id={id("radar")}><BlocoRadar r={dados.radar} agora={agora} /></Bloco> }] : []),
    ...(dados.gps || e.gps ? [{ chave: "gps",
      el: <Bloco key="gps" titulo="Interferência de GPS (aviões, ADS-B)" erro={e.gps} classe="largo" nivel={nv("gps")} id={id("gps")}>{dados.gps && <BlocoGps g={dados.gps} />}</Bloco> }] : []),
    ...(dados.cabos || e.cabos ? [{ chave: "cabos",
      el: <Bloco key="cabos" titulo="Cabos submarinos de internet" erro={e.cabos} classe="largo" fechado id={id("cabos")}>{dados.cabos && <BlocoCabos c={dados.cabos}
        quedaInternet={!!dados.radar?.ativo && (!!dados.radar.estado_trafego?.queda || (dados.radar.operadoras ?? []).some((o) => o.queda))} />}</Bloco> }] : []),
    { chave: "vias", el: <Bloco key="vias" titulo="Vias e trânsito (TomTom)" erro={e.vias} classe="largo" nivel={nv("vias")} id={id("vias")}>{vi && <BlocoVias v={vi} centro={{ lat: dados.lat, lon: dados.lon }} />}</Bloco> },
    { chave: "servicos", el: <Bloco key="servicos" titulo="Abastecimento perto de você" classe="largo"><BlocoServicos centro={{ lat: dados.lat, lon: dados.lon }} /></Bloco> },
  ];
  return (
    <div className="ambiente">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} porBloco={dados.motivos_bloco} card="infra" alvos={pecas.map((p) => p.chave)} />
      <div className="amb-grade">
        {pecas.map((p) => p.el)}
        <Bloco titulo="Fontes e método" classe="largo" fechado>
          <div className="sub">
            {internet && "Internet: medida própria da rede do servidor, visão regional pela IODA, Cinturão Digital (ETICE, só no Ceará) e clima espacial da NOAA. "}
            Carga verificada e programada pelo ONS (a cada 30 min, ~1 min de atraso) e energia armazenada diária do subsistema;
            quedas registradas pelo ONS (interrupção de carga do SIPER desde 2007, por estado e distribuidora, publicada por dia;
            uma perturbação que atinge vários estados aparece uma vez, com todos eles; queda no seu estado deixa em Atenção
            nas 24 h depois de publicada; região e país são contexto);
            reservatórios pelo SAR da ANA (medição diária, data em cada linha); combustível pelo levantamento semanal da ANP;
            alimentos pelo IPCA mensal do IBGE; interferência de GPS pela precisão que os aviões informam no ADS-B (adsb.lol e adsb.fi, régua do GPSJam);
            cabos submarinos pelo Submarine Cable Map (TeleGeography); trânsito pelo TomTom; estabelecimentos pelo OpenStreetMap.
          </div>
        </Bloco>
      </div>
    </div>
  );
}
