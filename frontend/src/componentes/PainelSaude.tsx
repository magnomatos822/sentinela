// Saude no ponto do usuario, integrada a Tempo (calor, UV) e Riscos (incendios -> fumaca): GET /api/saude-local.
import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import type { ReactNode } from "react";
import { useJanela } from "../janela";
import type { Detalhe, Recomendacao, SaudeCard } from "../tipos";
import { Atencao, Bloco, BlocoAr, BlocoPolen, Reserva } from "./blocosAmbiente";
import { BlocoCalorOficial } from "./Observatorio";
import { SerieTempo } from "./SerieTempo";
import { SeloFonte } from "./Estado";

const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "?");
/** Dia (AAAA-MM-DD do local) curto, sem passar pelo fuso do navegador. */
const diaCurto = (dia: string | null) => (dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : "");
const semanaT = (t: string) => Date.parse(`${t}T12:00:00`);
const CLASSE_NIVEL = ["n0", "n1", "n2", "n3"];
const PROGRAMAS_VISIVEIS = 8;
/** "FORTALEZA" -> "Fortaleza" (o BNAFAR manda em caixa alta). */
export const nomeProprio = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\S)/g, (m) => m.toUpperCase()).replace(/\b(D[aeo]s?)\b/g, (m) => m.toLowerCase());
const NOME_CARD: Record<string, string> = { clima: "Tempo", riscos: "Riscos naturais" };

/** Nivel de um bloco para ordenar o card: o que esta fora do normal sobe. Sem dado seguro, 0 (fica na ordem atual). */
type Peca = { chave: string; nivel: number; el: ReactNode };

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
  const pecas: Peca[] = [];

  const aqi = dados.ar?.aqi ?? 0;
  pecas.push({ chave: "ar", nivel: Math.max(f?.provavel ? 1 : 0, aqi >= 201 ? 3 : aqi >= 151 ? 2 : aqi >= 101 ? 1 : 0), el: (   // categorias da EPA
    <Bloco key="ar" titulo="Qualidade do ar" erro={e.ar} classe="largo">
      {f?.provavel && (
        <div className="diagnostico n1"><i className="led" />{`Fumaça provável: incêndio a ${f.incendio_km?.toFixed(0)} km e PM2.5 ${f.pm25?.toFixed(0)} µg/m³.`}</div>
      )}
      {dados.ar && <BlocoAr ar={dados.ar} agora={agora} janela={janela} />}
    </Bloco>
  ) });

  if (e.calor_oficial || dados.calor_oficial?.cobertura) {
    const n = dados.calor_oficial?.nivel ?? 0;
    pecas.push({ chave: "protocolo", nivel: n >= 5 ? 3 : n >= 4 ? 2 : n >= 3 ? 1 : 0, el: (   // OBS_CALOR_NIVEL
      <Bloco key="protocolo" titulo="Protocolo municipal de calor" erro={e.calor_oficial} classe="largo">
        {dados.calor_oficial?.cobertura && <BlocoCalorOficial c={dados.calor_oficial} janela={janela} />}
      </Bloco>
    ) });
  }

  pecas.push({ chave: "calor", nivel: c ? [0, 0, 1, 2][c.risco] ?? 0 : 0, el: (
    <Bloco key="calor" titulo="Calor e frio" erro={e.calor}>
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

  const nMosq = Math.max(0, ...(m?.doencas ?? []).map((d) => (d.nivel >= 4 ? 3 : d.nivel >= 3 ? 2 : d.nivel >= 2 ? 1 : 0)));   // cores do InfoDengue
  pecas.push({ chave: "mosquitos", nivel: nMosq, el: (
    <Bloco key="mosquitos" titulo="Doenças por mosquito" erro={e.mosquitos} classe={m?.cobertura ? "largo" : ""}>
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

  pecas.push({ chave: "respiratorios", nivel: 0, el: (
    <Bloco key="respiratorios" titulo="Vírus respiratórios" erro={e.respiratorios}>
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

  const quedaMed = med?.reporta && ((med.variacao_pct ?? 0) <= -20 || med.programas.some((p) => (p.variacao_pct ?? 0) <= -20));
  pecas.push({ chave: "medicamentos", nivel: quedaMed ? 1 : 0, el: (
    <Bloco key="medicamentos" titulo="Medicamentos na rede municipal (SUS)" erro={e.medicamentos} classe={med?.reporta ? "largo" : ""}>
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

  pecas.push({ chave: "surtos", nivel: 0, el: (
    <Bloco key="surtos" titulo="Surtos de doenças (OMS)" erro={e.surtos} classe="largo" fechado>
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

  // o que esta fora do normal sobe; empate mantem a ordem acima (sort estavel)
  const ordenadas = pecas.map((p, i) => ({ p, i })).sort((a, b) => b.p.nivel - a.p.nivel || a.i - b.i).map((x) => x.p);
  return (
    <div className="ambiente saude">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <HojeSaude recs={dados.recomendacoes ?? []} ancora={ancora} />
      <div className="amb-grade">
        {ordenadas.map((p) => p.el)}
        {dados.ar && dados.ar.polen.length > 0 && <Bloco titulo="Pólen" fechado><BlocoPolen polen={dados.ar.polen} /></Bloco>}
        <Bloco titulo="Fontes e método" fechado>
          <div className="sub">
            {"Ar pelo CAMS (~40 km); calor e UV da previsão do card Tempo; fumaça cruza incêndios do card Riscos com o PM2.5; "
              + "arboviroses pelo InfoDengue (Fiocruz/FGV, municípios do Brasil); vírus respiratórios pela FluNet (OMS); estoque de medicamentos pelo BNAFAR/Hórus (DATASUS, municípios do Brasil); surtos pela OMS"
              + (dados.ar && dados.ar.polen.length === 0 ? "; pólen: o modelo só cobre a Europa" : "")
              + ". Orientação geral de saúde pública; não substitui avaliação médica."}
          </div>
        </Bloco>
      </div>
    </div>
  );
}
