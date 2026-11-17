// Saude no ponto do usuario, integrada a Tempo (calor, UV) e Riscos (incendios -> fumaca): GET /api/saude-local.
import { useJanela } from "../janela";
import type { Detalhe, Recomendacao, SaudeCard } from "../tipos";
import { Atencao, Bloco, BlocoAr, BlocoPolen, Reserva } from "./blocosAmbiente";
import { BlocoCalorOficial } from "./Observatorio";
import { SerieTempo } from "./SerieTempo";

const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "?");
/** Dia (AAAA-MM-DD do local) curto, sem passar pelo fuso do navegador. */
const diaCurto = (dia: string | null) => (dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : "");
const semanaT = (t: string) => Date.parse(`${t}T12:00:00`);
const CLASSE_NIVEL = ["n0", "n1", "n2"];
const PROGRAMAS_VISIVEIS = 8;
/** "FORTALEZA" -> "Fortaleza" (o BNAFAR manda em caixa alta). */
export const nomeProprio = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\S)/g, (m) => m.toUpperCase()).replace(/\b(D[aeo]s?)\b/g, (m) => m.toLowerCase());
const NOME_CARD: Record<string, string> = { clima: "Tempo", riscos: "Riscos naturais" };

function ItemRec({ r, ancora }: { r: Recomendacao; ancora?: (chave: string) => string | null }) {
  const link = r.card !== "saude" ? ancora?.(r.card) : null;
  return (
    <li className={`rec ${CLASSE_NIVEL[r.nivel] ?? "n0"}`}>
      <i className="led" />
      <span>{r.texto}</span>
      <small className="fraco">{` · ${r.fonte}`}{link && <> · <a href={link}>{`ver ${NOME_CARD[r.card] ?? r.card}`}</a></>}</small>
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
                <ul className="saude-recs">{lista.map((r, i) => <ItemRec key={i} r={r} ancora={ancora} />)}</ul>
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
  return (
    <div className="ambiente saude">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <HojeSaude recs={dados.recomendacoes ?? []} ancora={ancora} />
      <div className="amb-grade">
        <Bloco titulo="Qualidade do ar" erro={e.ar} classe="largo">
          {f?.provavel && (
            <div className="diagnostico n1"><i className="led" />{`Fumaça provável: incêndio a ${f.incendio_km?.toFixed(0)} km e PM2.5 ${f.pm25?.toFixed(0)} µg/m³.`}</div>
          )}
          {dados.ar && <BlocoAr ar={dados.ar} agora={agora} janela={janela} />}
        </Bloco>

        {(e.calor_oficial || dados.calor_oficial?.cobertura) && (
          <Bloco titulo="Protocolo municipal de calor" erro={e.calor_oficial} classe="largo">
            {dados.calor_oficial?.cobertura && <BlocoCalorOficial c={dados.calor_oficial} janela={janela} />}
          </Bloco>
        )}

        <Bloco titulo="Calor e frio" erro={e.calor}>
          {c && (
            <>
              {dados.calor_oficial?.cobertura && dados.calor_oficial.nivel && (
                <div className="fraco">O nível de calor do card segue o protocolo municipal (acima); esta previsão é referência.</div>
              )}
              <div className="aqi-cab">
                <span className={`saude-nivel ${["n0", "n0", "n1", "n2"][c.risco]}`}>{c.categoria.toUpperCase()}</span>
                <span className="fraco">próximas 48 h</span>
              </div>
              {c.sensacao_max !== null && <div className="amb-txt">{`Sensação máxima ${c.sensacao_max.toFixed(0)} °C (${diaCurto(c.dia_sensacao)})`}</div>}
              {c.noite_min !== null && <div className="amb-txt">{`Noite mais quente: mínima de ${c.noite_min.toFixed(0)} °C (${diaCurto(c.dia_noite)})`}</div>}
              {c.sensacao_min !== null && c.sensacao_min <= 0 && <div className="amb-txt">{`Frio: sensação de ${c.sensacao_min.toFixed(0)} °C`}</div>}
              {c.uv && (
                <div className="fraco">
                  <span className="aqi-cat"><i style={{ background: c.uv.cor }} /></span>{`UV ${c.uv.max.toFixed(0)} (${c.uv.categoria}) às ${c.uv.hora_max}`}
                  {linkTempo && <> · <a href={linkTempo}>detalhes em Tempo</a></>}
                </div>
              )}
            </>
          )}
        </Bloco>

        <Bloco titulo="Doenças por mosquito" erro={e.mosquitos} classe={m?.cobertura ? "largo" : ""}>
          {m && (!m.cobertura ? <div className="amb-na">Fonte (InfoDengue) não cobre sua região: só municípios do Brasil.</div>
            : !m.municipio ? <div className="amb-na">Município não identificado para este ponto.</div> : (
              <>
                <div className="amb-txt">{`${m.municipio.nome || m.municipio.codigo} · semana epidemiológica ${dengue?.semana ?? "?"} (dados semanais, InfoDengue)`}</div>
                <div className="tab-saude" role="table" aria-label="Arboviroses no seu município">
                  {m.doencas.map((d) => (
                    <div key={d.chave} className="tab-lin" role="row">
                      <span role="cell" className="tab-nome">{d.nome}</span>
                      <span role="cell"><span className={`saude-nivel id-${d.nivel}`}>{d.nivel_nome}</span></span>
                      <span role="cell">{d.casos_est !== null ? `${d.casos_est.toFixed(0)} casos est.` : "—"}</span>
                      <span role="cell" className="fraco">{d.incidencia !== null ? `${d.incidencia.toFixed(1)}/100 mil` : ""}</span>
                      <span role="cell" className="fraco">{d.rt !== null ? `Rt ${d.rt.toFixed(2)}` : ""}</span>
                    </div>
                  ))}
                </div>
                {m.sem_dados.length > 0 && <div className="fraco">{`${m.sem_dados.join(", ")}: sem dados do InfoDengue para o município.`}</div>}
                {janela !== "agora" && dengue && dengue.serie.length > 1 && (
                  <SerieTempo titulo={`${dengue.nome} · casos estimados por semana · últimas ${dengue.serie.length} semanas`} agora={agora}
                    unidade="casos" formato={(v) => v.toFixed(0)} altura={140}
                    series={[{ nome: dengue.nome, classe: "s-principal", pontos: dengue.serie.map((p) => ({ t: semanaT(p.t), v: p.casos })) }]} />
                )}
              </>
            ))}
        </Bloco>

        <Bloco titulo="Vírus respiratórios" erro={e.respiratorios}>
          {g && (!g.cobertura ? <div className="amb-na">{`A FluNet (OMS) não tem dados recentes para ${g.pais ?? "o seu país"}.`}</div> : (
            <>
              {g.ultima && (
                <div className="amb-txt">
                  {`Influenza em ${g.ultima.positividade?.toFixed(1) ?? "?"}% dos testes (semana ${g.ultima.semana})`}
                  {g.tendencia && ` · ${g.tendencia}`}
                  {g.ultima.vsr !== null && ` · VSR ${g.ultima.vsr} caso(s)`}
                </div>
              )}
              {janela !== "agora" && semanasOk.length > 1 && (
                <SerieTempo titulo={`Influenza · % de testes positivos · ${g.pais}`} agora={agora} unidade="%" altura={130} teto={100}
                  formato={(v) => v.toFixed(0)}
                  series={[{ nome: "Influenza", classe: "s-principal", pontos: semanasOk.map((s) => ({ t: semanaT(s.t), v: s.positividade })) }]} />
              )}
              <div className="fraco">{`FluNet (OMS), dados semanais de ${g.pais}; a semana ainda incompleta fica fora da tendência.`}</div>
            </>
          ))}
        </Bloco>

        <Bloco titulo="Medicamentos na rede municipal (SUS)" erro={e.medicamentos} classe={med?.reporta ? "largo" : ""}>
          {med && (!med.cobertura ? <div className="amb-na">Fonte (BNAFAR/Hórus) não cobre sua região: só municípios do Brasil.</div>
            : !med.municipio ? <div className="amb-na">Município não identificado para este ponto.</div>
            : !med.reporta ? (
              <div className="amb-na">
                {med.posicao ? `${med.municipio.nome || med.municipio.codigo}: última posição de estoque enviada há ${med.dias_desde_posicao} dias (${diaCurto(med.posicao)}); o município não está reportando ao BNAFAR.`
                  : `${med.municipio.nome || med.municipio.codigo} não envia estoque ao BNAFAR/Hórus.`}
              </div>
            ) : (
              <>
                <div className="amb-txt">
                  {`${nomeProprio(med.municipio.nome) || med.municipio.codigo} · posição de ${diaCurto(med.posicao)} (há ${med.dias_desde_posicao} dia(s)) · ${med.unidades} unidade(s) reportando`}
                  {med.unidades_paradas > 0 && ` · ${med.unidades_paradas} parada(s)`}
                  {` · ${med.produtos} produtos em estoque`}
                  {med.variacao_pct !== null && med.posicao_anterior && (
                    <span className={med.variacao_pct <= -20 ? "var-queda" : med.variacao_pct < 0 ? "var-baixa" : "var-alta"}>
                      {` (${med.variacao_pct > 0 ? "+" : ""}${med.variacao_pct.toFixed(0)}% desde ${diaCurto(med.posicao_anterior)})`}
                    </span>
                  )}
                </div>
                <div className="tab-saude" role="table" aria-label="Estoque por programa">
                  {med.programas.slice(0, PROGRAMAS_VISIVEIS).map((p) => (
                    <div key={p.sigla} className="tab-lin tab-estoque" role="row" title={p.sigla}>
                      <span role="cell" className="tab-nome">{p.nome}</span>
                      <span role="cell">{`${p.produtos} produto(s)`}</span>
                      <span role="cell" className={p.variacao_pct === null ? "fraco" : p.variacao_pct <= -20 ? "var-queda" : p.variacao_pct < 0 ? "var-baixa" : "var-alta"}>
                        {p.variacao_pct === null ? (p.produtos_antes === null ? "sem comparação ainda" : "—") : `${p.variacao_pct > 0 ? "+" : ""}${p.variacao_pct.toFixed(0)}%`}
                      </span>
                      <span role="cell" className="fraco">{p.vencendo_30d ? `${p.vencendo_30d} lote(s) vencendo em 30 d` : ""}</span>
                    </div>
                  ))}
                </div>
                {med.programas.length > PROGRAMAS_VISIVEIS && (
                  <details className="amb-mais">
                    <summary className="fraco">{`+${med.programas.length - PROGRAMAS_VISIVEIS} programas menores (${med.programas.slice(PROGRAMAS_VISIVEIS).reduce((s, p) => s + p.produtos, 0)} produtos)`}</summary>
                    <div className="fraco">{med.programas.slice(PROGRAMAS_VISIVEIS).map((p) => `${p.nome} ${p.produtos}${p.variacao_pct !== null ? ` (${p.variacao_pct > 0 ? "+" : ""}${p.variacao_pct.toFixed(0)}%)` : ""}`).join(" · ")}</div>
                  </details>
                )}
                {janela !== "agora" && med.historico.length > 1 && (
                  <SerieTempo titulo="Produtos em estoque na rede municipal · posições guardadas" agora={agora} unidade="produtos"
                    formato={(v) => v.toFixed(0)} altura={120}
                    series={[{ nome: "Produtos", classe: "s-principal", pontos: med.historico.map((h) => ({ t: semanaT(h.t), v: h.produtos })) }]} />
                )}
                <div className="fraco">A base só lista o que há em estoque: desabastecimento aparece como queda no número de produtos. A comparação usa a posição guardada há 3 semanas ou mais (o painel guarda uma por semana).</div>
              </>
            ))}
        </Bloco>

        <Bloco titulo="Surtos de doenças (OMS)" erro={e.surtos} classe="largo" fechado>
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
                    <b>{data(s.data)}</b>{" · "}
                    {s.link && /^https?:\/\//i.test(s.link) ? <a href={s.link} target="_blank" rel="noopener noreferrer">{s.titulo}</a> : s.titulo}
                    {s.seu_pais && " · seu país"}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Bloco>
        {dados.ar && dados.ar.polen.length > 0 && <Bloco titulo="Pólen" fechado><BlocoPolen polen={dados.ar.polen} /></Bloco>}
      </div>
      <div className="sub">
        {"Ar pelo CAMS (~40 km); calor e UV da previsão do card Tempo; fumaça cruza incêndios do card Riscos com o PM2.5; "
          + "arboviroses pelo InfoDengue (Fiocruz/FGV, municípios do Brasil); vírus respiratórios pela FluNet (OMS); estoque de medicamentos pelo BNAFAR/Hórus (DATASUS, municípios do Brasil); surtos pela OMS"
          + (dados.ar && dados.ar.polen.length === 0 ? "; pólen: o modelo só cobre a Europa" : "")
          + ". Orientação geral de saúde pública; não substitui avaliação médica."}
      </div>
    </div>
  );
}
