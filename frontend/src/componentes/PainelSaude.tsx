// Saude no ponto do usuario, integrada a Tempo (calor, UV) e Riscos (incendios -> fumaca): GET /api/saude-local.
import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import type { ReactNode } from "react";
import { useJanela } from "../janela";
import type { Detalhe, Mpox, MpoxEstado, Recomendacao, SaudeCard, SomaSrag, Srag } from "../tipos";
import { Atencao, Bloco, BlocoAr, BlocoPolen, Reserva, idBloco } from "./blocosAmbiente";
import { BlocoCalorOficial } from "./Observatorio";
import { SerieTempo } from "./SerieTempo";
import { SeloFonte } from "./Estado";
import { dataCurta as data } from "../formato";

/** Dia (AAAA-MM-DD do local) curto, sem passar pelo fuso do navegador. */
const diaCurto = (dia: string | null) => (dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : "");
const semanaT = (t: string) => Date.parse(`${t}T12:00:00`);
const CLASSE_NIVEL = ["n0", "n1", "n2", "n3"];
const PROGRAMAS_VISIVEIS = 8;
/** "FORTALEZA" -> "Fortaleza" (o BNAFAR manda em caixa alta). */
export const nomeProprio = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\S)/g, (m) => m.toUpperCase()).replace(/\b(D[aeo]s?)\b/g, (m) => m.toLowerCase());
const NOME_CARD: Record<string, string> = { clima: "Tempo", riscos: "Riscos naturais" };

/** Nivel de um bloco para ordenar o card: o que esta fora do normal sobe. Sem dado seguro, 0 (fica na ordem atual). */
type Peca = { chave: string; el: ReactNode };   // chave = bloco do backend (niveis, motivos_bloco)

/** Celula de variacao de estoque com a cor so quando cai (palavra junto: o sinal e o numero). */
const classeVar = (v: number | null) => (v === null ? "fraco" : v <= -20 ? "var-queda" : v < 0 ? "var-baixa" : "var-alta");
const textoVar = (v: number | null, antes: number | null) => (v === null ? (antes === null ? "sem comparação ainda" : "—") : `${v > 0 ? "+" : ""}${v.toFixed(0)}%`);

function ItemRec({ r, ancora }: { r: Recomendacao; ancora?: (chave: string) => string | null }) {
  const link = r.card !== "saude" ? ancora?.(r.card) : null;
  return (
    <li className={`rec vg-motivo ${CLASSE_NIVEL[r.nivel] ?? "n0"}`}>
      <span>{r.texto}</span>
      <span className="vg-meta"><span>{`Fonte: ${r.fonte}`}</span>{link && <a href={link}>{`Abrir ${NOME_CARD[r.card] ?? r.card}`}</a>}</span>
    </li>
  );
}

export function HojeSaude({ recs, ancora }: { recs: Recomendacao[]; ancora?: (chave: string) => string | null }) {
  const grupos = [["todos", "Todos"], ["sensiveis", "Grupos sensíveis (crianças, idosos, gestantes, doença respiratória ou cardíaca)"]] as const;
  return (
    <section className="saude-hoje" aria-label="Hoje para sua saúde">
      <h3 className="amb-tit">Hoje para sua saúde</h3>
      {recs.length === 0 ? <div className="amb-txt">Sem alertas de saúde para hoje.</div> : (
        <div className="saude-grupos">
          {grupos.map(([g, rotulo]) => {
            const lista = recs.filter((r) => r.grupo === g);
            return lista.length ? (
              <div key={g}>
                <div className="rot">{rotulo}</div>
                <ul className="saude-recs vg-motivos">{lista.map((r, i) => <ItemRec key={i} r={r} ancora={ancora} />)}</ul>
              </div>
            ) : null;
          })}
        </div>
      )}
    </section>
  );
}

const diaAno = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const inteiro = (v: number) => v.toLocaleString("pt-BR");

const variacaoPct = (agora: number, antes: number | null | undefined) =>
  (antes ? ` (${agora >= antes ? "+" : ""}${Math.round((100 * (agora - antes)) / antes)}%)` : "");

/** Mpox no estado e no municipio de residencia (e-SUS Sinan): confirmados + provaveis, com a data da publicacao. */
function MpoxEstadoBloco({ s, agora }: { s: MpoxEstado; agora: number }) {
  const { janela } = useJanela();
  const meses = Math.round(s.compara_dias / 30);
  return (
    <section aria-label={`Mpox em ${s.uf_nome}`}>
      <div className="aqi-cab">
        <span className="aqi-num">{inteiro(s.confirmados_12m + s.provaveis_12m)}</span>
        <span className="fraco">{`caso(s) em ${s.uf_nome} em 12 meses (${inteiro(s.confirmados_12m)} confirmado(s), ${inteiro(s.provaveis_12m)} provável(is))`}</span>
      </div>
      <div className="vg-meta vg-meta-forte">
        {s.municipio.nome && <span>{`${s.municipio.nome}: ${inteiro(s.municipio.casos_12m)}`}</span>}
        <span>{`Últimos ${meses} meses: ${inteiro(s.recentes)}`
          + (s.anteriores != null ? `; ${meses} anteriores: ${inteiro(s.anteriores)}${variacaoPct(s.recentes, s.anteriores)}` : "")}</span>
        {s.obitos_12m > 0 && <span>{`${s.obitos_12m} óbito(s) por mpox`}</span>}
      </div>
      <div className="fraco">{`Notificações até ${diaAno(s.ate)} (há ${s.atraso_dias} dias): o Ministério republica sem data fixa, e as semanas mais recentes ainda recebem casos.`}</div>
      {janela !== "agora" && s.serie.some((x) => x.casos > 0) && (
        <SerieTempo titulo={`Mpox em ${s.uf_nome}: casos por semana de início dos sintomas`} agora={agora} unidade="casos" altura={110}
          formato={(v) => v.toFixed(0)}
          series={[{ nome: "Casos", classe: "s-principal", pontos: s.serie.map((x) => ({ t: semanaT(x.t), v: x.casos })) }]} />
      )}
    </section>
  );
}

/** Mpox: estado e municipio pelo e-SUS Sinan (so Brasil) e pais pela OMS. Informativo (sem nivel). */
export function BlocoMpox({ x, agora }: { x: Mpox; agora: number }) {
  const { janela } = useJanela();
  if (!x.cobertura) return <div className="amb-na">País não identificado para este ponto.</div>;
  const meses = Math.round((x.compara_dias ?? 91) / 30);
  const periodo = x.cadencia === "mensal" ? "mês" : "semana";
  const serie = x.serie ?? [];
  return (
    <>
      {x.estado ? <MpoxEstadoBloco s={x.estado} agora={agora} />
        : x.erro_estado && <div className="amb-fora">{`Casos no seu estado: ${x.erro_estado}.`}</div>}
      {x.estado && <div className="rot">{`${x.pais} (OMS)`}</div>}
      {x.erro_pais ? <div className="amb-fora">{`Casos no país: ${x.erro_pais}.`}</div>
        : x.sem_registro ? <div className="amb-na">{`A OMS não tem registro de casos de mpox em ${x.pais}.`}</div> : (
        <>
          <div className="aqi-cab">
            <span className="aqi-num">{inteiro(x.recentes ?? 0)}</span>
            <span className="fraco">{`caso(s) confirmado(s) em ${x.pais} nos últimos ${meses} meses de dados`}</span>
          </div>
          <div className="vg-meta vg-meta-forte">
            {x.anteriores != null && <span>{`${meses} meses anteriores: ${inteiro(x.anteriores)}${variacaoPct(x.recentes ?? 0, x.anteriores)}`}</span>}
            {x.ultimo && <span>{`Último dado: ${periodo} de ${diaAno(x.ultimo.data)}, ${inteiro(x.ultimo.casos)} caso(s)${x.ultimo.mortes ? ` e ${x.ultimo.mortes} morte(s)` : ""}`}</span>}
            {x.total_casos != null && <span>{`Desde 2022: ${inteiro(x.total_casos)} casos, ${inteiro(x.total_mortes ?? 0)} mortes`}</span>}
          </div>
          {janela !== "agora" && serie.length > 1 && (
            <SerieTempo titulo={`Mpox: casos confirmados por ${periodo}, ${x.pais}`} agora={agora} unidade="casos" altura={120}
              formato={(v) => v.toFixed(0)}
              series={[{ nome: "Casos", classe: "s-principal", pontos: serie.map((s) => ({ t: semanaT(s.t), v: s.casos })) }]} />
          )}
          <div className="fraco">{`OMS: casos confirmados por país, sem divisão por estado ou cidade; publica por ${periodo}`
            + `${x.atraso_dias != null ? ` e o último dado tem ${x.atraso_dias} dias` : ""}.`}</div>
        </>
      )}
      <div className="fraco">Informativo: não muda o nível do card.</div>
    </>
  );
}

const detalheSrag = (x: SomaSrag) => [`${inteiro(x.uti)} em UTI`, `${inteiro(x.obitos)} óbito(s)`,
  `influenza ${inteiro(x.influenza)}, covid ${inteiro(x.covid)}, VSR ${inteiro(x.vsr)}`].join(" · ");

/** SRAG (casos graves, quase sempre internados) no municipio e no estado, pelo SIVEP-Gripe. Sem nivel oficial (o
 *  InfoGripe, que corrige o atraso, esta fora): as ultimas semanas ficam fora do grafico e do resumo. Informativo. */
export function BlocoSrag({ x, agora }: { x: Srag; agora: number }) {
  const { janela } = useJanela();
  if (!x.cobertura) return <div className="amb-na">Fonte (SIVEP-Gripe) não cobre sua região: só municípios do Brasil.</div>;
  const semanas = x.semanas ?? [];
  if (!semanas.length || !x.recentes || !x.publicado) {
    return <div className="amb-na">{x.pendente ? "Lendo o banco do SIVEP-Gripe (arquivo de ~290 MB, cerca de 1 minuto); aparece na próxima atualização."
      : "SIVEP-Gripe sem dados para este ponto."}</div>;
  }
  const r = x.recentes;
  const mun = x.municipio?.nome ?? x.municipio?.codigo ?? "seu município";
  const completas = semanas.filter((s) => s.completa);
  const incompletas = semanas.length - completas.length;
  const grafico = (titulo: string, chave: "municipio" | "uf") => (
    <SerieTempo titulo={titulo} agora={agora} unidade="casos" altura={110} formato={(v) => v.toFixed(0)}
      series={[{ nome: "Casos", classe: "s-principal", pontos: completas.map((s) => ({ t: semanaT(s.t), v: s[chave] })) }]} />
  );
  return (
    <section aria-label={`SRAG em ${mun}`}>
      <div className="aqi-cab">
        <span className="aqi-num">{inteiro(r.municipio.casos)}</span>
        <span className="fraco">{`caso(s) de SRAG em ${mun} nas ${r.semanas} últimas semanas completas${r.desde ? ` (desde ${diaAno(r.desde)})` : ""}`}</span>
      </div>
      <div className="vg-meta vg-meta-forte">
        <span>{`${mun}: ${detalheSrag(r.municipio)}`}</span>
        <span>{`${x.uf_nome ?? x.uf ?? "Estado"}: ${inteiro(r.uf.casos)} caso(s) · ${detalheSrag(r.uf)}`}</span>
      </div>
      {janela !== "agora" && completas.length > 1 && (
        <>
          {grafico(`SRAG em ${mun}: casos por semana de início dos sintomas`, "municipio")}
          {grafico(`SRAG em ${x.uf_nome ?? x.uf ?? "seu estado"}: casos por semana`, "uf")}
        </>
      )}
      <div className="fraco">{`Notificações até ${x.ate ? diaAno(x.ate) : "?"}, publicadas em ${diaAno(x.publicado)} (há ${x.atraso_dias ?? "?"} dias; o Ministério publica toda semana). `
        + `As ${incompletas} semanas mais recentes ainda recebem casos e ficam fora do gráfico e da soma. Vírus só onde o exame saiu; sem nível oficial: informativo, não muda o nível do card.`}</div>
    </section>
  );
}

export function PainelSaude({ dados, erro, detalhes, ancora }: {
  dados: SaudeCard | null; erro: string | null; detalhes: Detalhe[]; ancora?: (chave: string) => string | null;
}) {
  const { janela } = useJanela();
  if (!dados) return <Reserva erro={erro} detalhes={detalhes} oque="saúde" />;
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  const { calor: c, mosquitos: m, respiratorios: g, surtos, fumaca: f, medicamentos: med } = dados;
  const linkTempo = ancora?.("clima");
  const dengue = m?.doencas.find((d) => d.chave === "dengue") ?? m?.doencas[0];
  const semanasOk = g?.semanas.filter((s) => s.completa) ?? [];
  const nomeMun = (x: { nome: string; codigo: string }) => nomeProprio(x.nome) || x.codigo;
  // nivel de cada bloco pela regua do backend (niveis); posicao fixa: nada muda de lugar com a gravidade (ISA-101)
  const nv = (b: string) => dados.niveis?.[b] ?? undefined;
  const id = (b: string) => idBloco("saude", b);
  const pecas: Peca[] = [];

  pecas.push({ chave: "ar", el: (
    <Bloco key="ar" titulo="Qualidade do ar" erro={e.ar} classe="largo" nivel={nv("ar")} id={id("ar")}>
      {f?.provavel && (
        <div className="diagnostico n1"><i className="led" />{`Fumaça provável: incêndio a ${f.incendio_km?.toFixed(0)} km e PM2.5 ${f.pm25?.toFixed(0)} µg/m³.`}</div>
      )}
      {dados.ar && <BlocoAr ar={dados.ar} agora={agora} janela={janela} />}
    </Bloco>
  ) });

  if (e.calor_oficial || dados.calor_oficial?.cobertura) {
    pecas.push({ chave: "calor_oficial", el: (
      <Bloco key="protocolo" titulo="Protocolo municipal de calor" erro={e.calor_oficial} classe="largo" nivel={nv("calor_oficial")} id={id("calor_oficial")}>
        {dados.calor_oficial?.cobertura && <BlocoCalorOficial c={dados.calor_oficial} janela={janela} />}
      </Bloco>
    ) });
  }

  pecas.push({ chave: "calor", el: (
    <Bloco key="calor" titulo="Calor e frio" erro={e.calor} nivel={nv("calor")} id={id("calor")}>
      {c && (
        <>
          {dados.calor_oficial?.cobertura && dados.calor_oficial.nivel && (
            <div className="fraco">O nível de calor do card segue o protocolo municipal; esta previsão é referência.</div>
          )}
          <div className="aqi-cab">
            <SeloFonte classe={["n0", "n0", "n1", "n2"][c.risco]} texto={c.categoria} />
            <span className="fraco">próximas 48 h</span>
          </div>
          {c.sensacao_max !== null && <div className="amb-txt">{`Sensação máxima ${c.sensacao_max.toFixed(0)} °C (${diaCurto(c.dia_sensacao)})`}</div>}
          {c.noite_min !== null && <div className="amb-txt">{`Noite mais quente: mínima de ${c.noite_min.toFixed(0)} °C (${diaCurto(c.dia_noite)})`}</div>}
          {c.sensacao_min !== null && c.sensacao_min <= 0 && <div className="amb-txt">{`Frio: sensação de ${c.sensacao_min.toFixed(0)} °C`}</div>}
          {c.uv && (
            <div className="vg-meta">
              <span><span className="aqi-cat"><i style={{ background: c.uv.cor }} /></span>{`UV ${c.uv.max.toFixed(0)} (${c.uv.categoria}) às ${c.uv.hora_max}`}</span>
              {linkTempo && <a href={linkTempo}>detalhes em Tempo</a>}
            </div>
          )}
        </>
      )}
    </Bloco>
  ) });

  pecas.push({ chave: "mosquitos", el: (
    <Bloco key="mosquitos" titulo="Doenças por mosquito" erro={e.mosquitos} classe={m?.cobertura ? "largo" : ""} nivel={nv("mosquitos")} id={id("mosquitos")}>
      {m && (!m.cobertura ? <div className="amb-na">Fonte (InfoDengue) não cobre sua região: só municípios do Brasil.</div>
        : !m.municipio ? <div className="amb-na">Município não identificado para este ponto.</div> : (
          <>
            <div className="vg-meta">
              <span>{m.municipio.nome || m.municipio.codigo}</span><span>{`Semana epidemiológica ${dengue?.semana ?? "?"}`}</span><span>Dados semanais, InfoDengue</span>
            </div>
            <TableContainer component={Paper} className="saude-tabela">
              <Table aria-label="Arboviroses no seu município">
                <TableHead><TableRow>
                  <TableCell>Doença</TableCell><TableCell>Nível</TableCell><TableCell align="right">Casos est.</TableCell>
                  <TableCell align="right" className="col-larga">Incidência</TableCell><TableCell align="right" className="col-larga">Rt</TableCell>
                </TableRow></TableHead>
                <TableBody>
                  {m.doencas.map((d) => (
                    <TableRow key={d.chave} className="tab-lin">
                      <TableCell component="th" scope="row" className="tab-nome">{d.nome}</TableCell>
                      <TableCell><SeloFonte classe={`id-${d.nivel}`} texto={d.nivel_nome} /></TableCell>
                      <TableCell align="right">{d.casos_est !== null ? d.casos_est.toFixed(0) : "—"}</TableCell>
                      <TableCell align="right" className="col-larga fraco">{d.incidencia !== null ? `${d.incidencia.toFixed(1)}/100 mil` : "—"}</TableCell>
                      <TableCell align="right" className="col-larga fraco">{d.rt !== null ? d.rt.toFixed(2) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {m.sem_dados.length > 0 && <div className="fraco">{`${m.sem_dados.join(", ")}: sem dados do InfoDengue para o município.`}</div>}
            {janela !== "agora" && dengue && dengue.serie.length > 1 && (
              <SerieTempo titulo={`${dengue.nome}: casos estimados por semana, últimas ${dengue.serie.length} semanas`} agora={agora}
                unidade="casos" formato={(v) => v.toFixed(0)} altura={140}
                series={[{ nome: dengue.nome, classe: "s-principal", pontos: dengue.serie.map((p) => ({ t: semanaT(p.t), v: p.casos })) }]} />
            )}
          </>
        ))}
    </Bloco>
  ) });

  pecas.push({ chave: "respiratorios", el: (
    <Bloco key="respiratorios" titulo="Vírus respiratórios" erro={e.respiratorios} classe="largo">
      {g && (!g.cobertura ? <div className="amb-na">{`A FluNet (OMS) não tem dados recentes para ${g.pais ?? "o seu país"}.`}</div> : (
        <>
          {g.ultima && (
            <div className="vg-meta vg-meta-forte">
              <span>{`Influenza em ${g.ultima.positividade?.toFixed(1) ?? "?"}% dos testes (semana ${g.ultima.semana})`}</span>
              {g.tendencia && <span>{`Tendência: ${g.tendencia}`}</span>}
              {g.ultima.vsr !== null && <span>{`VSR: ${g.ultima.vsr} caso(s)`}</span>}
            </div>
          )}
          {janela !== "agora" && semanasOk.length > 1 && (
            <SerieTempo titulo={`Influenza: % de testes positivos, ${g.pais}`} agora={agora} unidade="%" altura={130} teto={100}
              formato={(v) => v.toFixed(0)}
              series={[{ nome: "Influenza", classe: "s-principal", pontos: semanasOk.map((s) => ({ t: semanaT(s.t), v: s.positividade })) }]} />
          )}
          <div className="fraco">{`FluNet (OMS), dados semanais de ${g.pais}; a semana ainda incompleta fica fora da tendência.`}</div>
        </>
      ))}
    </Bloco>
  ) });

  if (dados.srag || e.srag) pecas.push({ chave: "srag", el: (
    <Bloco key="srag" titulo="Síndrome respiratória grave (SRAG)" erro={e.srag} classe={dados.srag?.cobertura ? "largo" : ""} id={id("srag")}>
      {dados.srag && <BlocoSrag x={dados.srag} agora={agora} />}
    </Bloco>
  ) });

  if (dados.mpox || e.mpox) pecas.push({ chave: "mpox", el: (
    <Bloco key="mpox" titulo={dados.mpox?.estado ? "Mpox no seu estado e no país" : "Mpox no país (OMS)"} erro={e.mpox} classe="largo" id={id("mpox")}>
      {dados.mpox && <BlocoMpox x={dados.mpox} agora={agora} />}
    </Bloco>
  ) });

  pecas.push({ chave: "medicamentos", el: (
    <Bloco key="medicamentos" titulo="Medicamentos na rede municipal (SUS)" erro={e.medicamentos} classe={med?.reporta ? "largo" : ""} nivel={nv("medicamentos")} id={id("medicamentos")}>
      {med && (!med.cobertura ? <div className="amb-na">Fonte (BNAFAR/Hórus) não cobre sua região: só municípios do Brasil.</div>
        : !med.municipio ? <div className="amb-na">Município não identificado para este ponto.</div>
        : !med.reporta ? (
          <div className="amb-na">
            {med.posicao ? `${med.municipio.nome || med.municipio.codigo}: última posição de estoque enviada há ${med.dias_desde_posicao} dias (${diaCurto(med.posicao)}); o município não está reportando ao BNAFAR.`
              : `${med.municipio.nome || med.municipio.codigo} não envia estoque ao BNAFAR/Hórus.`}
          </div>
        ) : (
          <>
            <div className="vg-meta">
              <span>{nomeMun(med.municipio)}</span>
              <span>{`Posição de ${diaCurto(med.posicao)} (há ${med.dias_desde_posicao} dia(s))`}</span>
              <span>{`${med.unidades} unidade(s) reportando`}</span>
              {med.unidades_paradas > 0 && <span>{`${med.unidades_paradas} parada(s)`}</span>}
              <span>
                {`${med.produtos} produtos em estoque`}
                {med.variacao_pct !== null && med.posicao_anterior && (
                  <span className={classeVar(med.variacao_pct)}>{` (${med.variacao_pct > 0 ? "+" : ""}${med.variacao_pct.toFixed(0)}% desde ${diaCurto(med.posicao_anterior)})`}</span>
                )}
              </span>
            </div>
            <TableContainer component={Paper} className="saude-tabela">
              <Table aria-label="Estoque por programa">
                <TableHead><TableRow>
                  <TableCell>Programa</TableCell><TableCell align="right">Produtos</TableCell><TableCell align="right">Variação</TableCell>
                  <TableCell align="right" className="col-larga">Vencendo em 30 d</TableCell>
                </TableRow></TableHead>
                <TableBody>
                  {med.programas.slice(0, PROGRAMAS_VISIVEIS).map((p) => (
                    <TableRow key={p.sigla} className="tab-lin tab-estoque" title={p.sigla}>
                      <TableCell component="th" scope="row" className="tab-nome">{p.nome}</TableCell>
                      <TableCell align="right">{p.produtos}</TableCell>
                      <TableCell align="right" className={classeVar(p.variacao_pct)}>{textoVar(p.variacao_pct, p.produtos_antes)}</TableCell>
                      <TableCell align="right" className="col-larga fraco">{p.vencendo_30d ? `${p.vencendo_30d} lote(s)` : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {med.programas.length > PROGRAMAS_VISIVEIS && (
              <details className="amb-mais">
                <summary className="fraco">{`Mais ${med.programas.length - PROGRAMAS_VISIVEIS} programas menores (${med.programas.slice(PROGRAMAS_VISIVEIS).reduce((s, p) => s + p.produtos, 0)} produtos)`}</summary>
                <div className="fraco">{med.programas.slice(PROGRAMAS_VISIVEIS).map((p) => `${p.nome}: ${p.produtos}${p.variacao_pct !== null ? ` (${p.variacao_pct > 0 ? "+" : ""}${p.variacao_pct.toFixed(0)}%)` : ""}`).join("; ")}</div>
              </details>
            )}
            {janela !== "agora" && med.historico.length > 1 && (
              <SerieTempo titulo="Produtos em estoque na rede municipal: posições guardadas" agora={agora} unidade="produtos"
                formato={(v) => v.toFixed(0)} altura={120}
                series={[{ nome: "Produtos", classe: "s-principal", pontos: med.historico.map((h) => ({ t: semanaT(h.t), v: h.produtos })) }]} />
            )}
            <div className="fraco">A base só lista o que há em estoque: desabastecimento aparece como queda no número de produtos. A comparação usa a posição guardada há 3 semanas ou mais (o painel guarda uma por semana).</div>
          </>
        ))}
    </Bloco>
  ) });

  pecas.push({ chave: "surtos", el: (
    <Bloco key="surtos" titulo="Surtos de doenças (OMS)" erro={e.surtos} classe="largo" fechado nivel={nv("surtos")} id={id("surtos")}>
      {surtos && (
        <>
          <div className="amb-txt">
            {(() => {
              const meus = surtos.lista.filter((s) => s.seu_pais && s.recente).length;
              return meus ? `${meus} boletim(ns) recente(s) sobre ${surtos.pais ?? "o seu país"}` : `Nenhum boletim recente sobre ${surtos.pais ?? "o seu país"}`;
            })()}
          </div>
          <ul className="amb-lista">
            {surtos.lista.slice(0, 6).map((s, i) => (
              <li key={i} className={s.seu_pais ? "recente" : undefined}>
                <b>{data(s.data)}</b>{" "}
                {s.link && /^https?:\/\//i.test(s.link) ? <a href={s.link} target="_blank" rel="noopener noreferrer">{s.titulo}</a> : s.titulo}
                {s.seu_pais && <span className="fraco"> (seu país)</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Bloco>
  ) });

  return (
    <div className="ambiente saude">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} porBloco={dados.motivos_bloco} card="saude" alvos={pecas.map((p) => p.chave)} />
      <HojeSaude recs={dados.recomendacoes ?? []} ancora={ancora} />
      <div className="amb-grade">
        {pecas.map((p) => p.el)}
        {dados.ar && dados.ar.polen.length > 0 && <Bloco titulo="Pólen" fechado><BlocoPolen polen={dados.ar.polen} /></Bloco>}
        <Bloco titulo="Fontes e método" classe="largo" fechado>
          <div className="sub">
            {"Ar pelo CAMS (~40 km); calor e UV da previsão do card Tempo; fumaça cruza incêndios do card Riscos com o PM2.5; "
              + "arboviroses pelo InfoDengue (Fiocruz/FGV, municípios do Brasil); vírus respiratórios pela FluNet (OMS); SRAG no município e no estado de residência pelo SIVEP-Gripe (Ministério da Saúde, Brasil, semanal; sem o ajuste de atraso do InfoGripe, as 2 últimas semanas ficam de fora); mpox no estado e município de residência pelo e-SUS Sinan (confirmados e prováveis, Brasil, republicado sem data fixa) e no país pela OMS (confirmados, semanal ou mensal, ~1 mês de atraso); informativo; estoque de medicamentos pelo BNAFAR/Hórus (DATASUS, municípios do Brasil); surtos pela OMS"
              + (dados.ar && dados.ar.polen.length === 0 ? "; pólen: o modelo só cobre a Europa" : "")
              + ". Orientação geral de saúde pública; não substitui avaliação médica."}
          </div>
        </Bloco>
      </div>
    </div>
  );
}
