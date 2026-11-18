// Fonte municipal (Observatorio de Riscos Climaticos da prefeitura), so dentro da cobertura: app/observatorio.py.
// Saude: protocolo oficial de calor. Tempo: estacao municipal mais proxima. Riscos: chuva das estacoes, ocorrencias
// da Defesa Civil e limpeza de canais e lagoas (contexto, nao muda o nivel).
import type { Janela } from "../janela";
import type { CalorOficial, ChuvaMunicipal, Municipal, Ocorrencias, RecursosHidricos } from "../tipos";
import { SerieTempo } from "./SerieTempo";
import { SeloFonte } from "./Estado";

const num = (v: number | null | undefined, casas = 1) => (v == null ? "—" : v.toFixed(casas).replace(".", ","));
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const NOMES = ["Monitoramento", "Atenção", "Alerta", "Emergência", "Resposta ampliada"];

function Fonte({ texto, link }: { texto?: string; link?: string }) {
  if (!texto) return null;
  return (
    <div className="fraco">
      {"Fonte: "}{link && /^https:\/\//.test(link) ? <a href={link} target="_blank" rel="noopener noreferrer">{texto}</a> : texto}
    </div>
  );
}

/** Escala de 5 niveis do protocolo, com o nivel vigente marcado (cor + texto, nunca so cor). */
export function EscalaProtocolo({ nivel, nomes }: { nivel: number; nomes?: Record<string, string> }) {
  return (
    <ol className="protocolo" aria-label={`Nível ${nivel} de 5`}>
      {NOMES.map((padrao, i) => {
        const n = i + 1;
        return (
          <li key={n} className={`prot-${n}${n === nivel ? " ativo" : ""}`} aria-current={n === nivel ? "step" : undefined}>
            <b>{n}</b><span>{nomes?.[String(n)] ?? padrao}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function BlocoCalorOficial({ c, janela }: { c: CalorOficial; janela: Janela }) {
  const nivel = c.nivel ?? 0;
  const serie = c.serie ?? [];
  const t = (d: string) => Date.parse(`${d}T12:00:00`);
  return (
    <>
      <div className="aqi-cab">
        <SeloFonte classe={`prot-txt-${nivel}`} texto={c.nivel_nome ?? ""} />
        <span className="fraco">{`nível ${nivel} de 5 · protocolo municipal (sensação térmica UTCI)`}</span>
      </div>
      <EscalaProtocolo nivel={nivel} nomes={c.niveis} />
      {c.situacao && <div className="amb-txt">{c.situacao}</div>}
      {c.aviso && <div className="fraco">{c.aviso}</div>}
      {c.estacao && (
        <div className="amb-txt">
          {`Estação mais perto: ${c.estacao.nome} (${num(c.estacao.km)} km) · agora ${num(c.estacao.agora)} °C`}
          {c.estacao.dia_max != null && ` · máxima de hoje ${num(c.estacao.dia_max)} °C`}
        </div>
      )}
      {c.max_dia && (
        <div className="fraco">{`Maior da cidade hoje: ${num(c.max_dia.valor)} °C em ${c.max_dia.estacao}${c.max_dia.hora ? ` às ${c.max_dia.hora}` : ""}`}</div>
      )}
      {janela !== "agora" && serie.length > 1 && (
        <SerieTempo titulo={`Sensação térmica máxima do dia (UTCI, °C) · últimos ${serie.length} dias`} agora={Date.now()} unidade="°C"
          formato={(v) => v.toFixed(0)} altura={140}
          series={[{ nome: "Maior da cidade", classe: "s-principal", pontos: serie.map((p) => ({ t: t(p.data), v: p.cidade })) },
            ...(c.estacao ? [{ nome: `Estação ${c.estacao.nome}`, classe: "s-secundaria", pontos: serie.map((p) => ({ t: t(p.data), v: p.estacao })) }] : [])]} />
      )}
      {(c.ranking?.length ?? 0) > 0 && (
        <details className="obs-mais">
          <summary>{`Sensação por estação (${c.ranking!.length})`}</summary>
          <div className="tab-saude" role="table" aria-label="Sensação térmica por estação municipal">
            <div className="tab-chuva fraco" role="row">
              <span role="columnheader">estação</span><span role="columnheader">agora</span><span role="columnheader">máx. hoje</span>
              <span role="columnheader">nível</span><span role="columnheader" />
            </div>
            {c.ranking!.map((e) => (
              <div key={e.nome} className="tab-chuva" role="row">
                <span role="cell" className="tab-nome">{e.nome}</span>
                <span role="cell">{num(e.agora)}</span>
                <span role="cell">{num(e.dia_max)}</span>
                <span role="cell">{e.dia_nivel ? NOMES[e.dia_nivel - 1] : "—"}</span>
                <span role="cell" />
              </div>
            ))}
          </div>
        </details>
      )}
      <div className="fraco">Critério: Atenção = UTCI ≥ 38 °C por 4 h ou mais; Alerta = 3 dias seguidos ≥ 38 °C; Emergência = ≥ 40 °C depois disso; Resposta ampliada = acima de 46 °C. O nível vale para todo o município.</div>
      <Fonte texto={c.fonte} link={c.link} />
    </>
  );
}

/** Estacao meteorologica municipal mais proxima (o observado, ao lado da previsao do card Tempo). */
export function BlocoEstacaoMunicipal({ m }: { m: Municipal }) {
  if (m.erro) return <div className="amb-fora">{`Fonte ${m.erro}`}</div>;
  const e = m.estacao;
  if (!e) return null;
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{`${num(e.temp)} °C`}</span>
        <span className="fraco">{`${e.nome} · a ${num(e.km)} km · leitura às ${hora(e.leitura)} (há ${e.idade_min} min)`}</span>
      </div>
      <div className="obs-medidas">
        <span>{`Mín. ${num(e.min)} · máx. ${num(e.max)} °C`}</span>
        <span>{`Sensação ${num(e.sensacao)} °C`}</span>
        <span>{`Umidade ${num(e.umidade, 0)} %`}</span>
        <span>{`Vento ${num(e.vento_kmh)} km/h${e.vento_de ? ` de ${e.vento_de}` : ""}${e.rajada_kmh != null ? ` · rajada máx. ${num(e.rajada_kmh, 0)}` : ""}`}</span>
        <span>{`Chuva ${num(e.chuva_24h)} mm em 24 h · ${num(e.chuva_mes)} mm no mês`}</span>
        <span>{`UV ${num(e.uv)}${e.uv_categoria ? ` (${e.uv_categoria})` : ""} · ${num(e.pressao, 0)} hPa`}</span>
      </div>
      {m.velho && <div className="fraco">Observatório fora do ar: última leitura guardada.</div>}
      <Fonte texto={m.fonte} link={m.link} />
    </>
  );
}

export function BlocoChuvaMunicipal({ c }: { c: ChuvaMunicipal }) {
  const lista = c.lista ?? [];
  const max = c.max_24h ?? 0;
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${max >= 100 ? "var-queda" : max >= 60 ? "var-baixa" : ""}`}>{`${num(max)} mm`}</span>
        <span className="fraco">{`em 24 h · maior entre ${lista.length} estação(ões) municipal(is) a até 10 km${c.estacao_max ? ` (${c.estacao_max})` : ""}`}</span>
      </div>
      <div className="tab-saude" role="table" aria-label="Chuva nas estações municipais (mm)">
        <div className="tab-chuva fraco" role="row">
          <span role="columnheader">estação (mm)</span><span role="columnheader">24 h</span><span role="columnheader">hoje</span>
          <span role="columnheader">mês</span><span role="columnheader">km</span>
        </div>
        {lista.slice(0, 6).map((x) => (
          <div key={x.nome} className="tab-chuva" role="row">
            <span role="cell" className="tab-nome">{x.nome}</span>
            <span role="cell">{num(x.mm_24h)}</span><span role="cell">{num(x.mm_hoje)}</span><span role="cell">{num(x.mm_mes)}</span>
            <span role="cell" className="fraco">{num(x.km)}</span>
          </div>
        ))}
      </div>
      <div className="fraco">Mesmo limiar do Cemaden: 60 mm em 24 h (atenção) e 100 mm (perigo).</div>
      <Fonte texto={c.fonte} link={c.link} />
    </>
  );
}

/** Media de chamados da Defesa Civil por mes do calendario, com o mes atual destacado (contexto sazonal). */
export function BlocoOcorrencias({ o }: { o: Ocorrencias }) {
  const meses = o.meses ?? [];
  const teto = Math.max(1, ...meses.map((m) => m.ocorrencias_media ?? 0));
  const cmp = o.comparacao;
  return (
    <>
      {o.mes && (
        <div className="amb-txt">
          {`${o.mes.mes}: em média ${num(o.mes.ocorrencias_media, 0)} chamados por mês (${o.mes.posicao}º mês mais movimentado do ano)`}
          {o.pico && o.pico.mes !== o.mes.mes && `; o pico é ${o.pico.mes}, com ${num(o.pico.ocorrencias_media, 0)}.`}
        </div>
      )}
      <div className="obs-barras" role="table" aria-label="Média de chamados da Defesa Civil por mês">
        {meses.map((m) => (
          <div key={m.mes} role="row" className={`obs-barra${m.mes === o.mes?.mes ? " atual" : ""}`}
            title={`${m.mes}: ${num(m.ocorrencias_media, 0)} chamados/mês · chuva média ${num(m.chuva_media, 0)} mm`}>
            <i role="cell" style={{ height: `${(((m.ocorrencias_media ?? 0) / teto) * 100).toFixed(0)}%` }} />
            <span role="cell">{m.mes}</span>
          </div>
        ))}
      </div>
      {cmp && (
        <div className="fraco">{`${cmp.de} a ${cmp.ate}: ${cmp.chamados[0]} chamados em ${cmp.anos[0]} × ${cmp.chamados[1]} em ${cmp.anos[1]}.`}</div>
      )}
      {o.tipologia && <div className="fraco">{`Mais frequente: ${o.tipologia.nome} (${num(o.tipologia.pct, 0)}% dos chamados).`}</div>}
      <div className="fraco">{`${o.total?.toLocaleString("pt-BR") ?? "?"} chamados de ${o.periodo?.join("–") ?? "?"}; último registro na base: ${o.ultimo_registro ?? "?"} (a base tem atraso).`}</div>
      <Fonte texto={o.fonte} link={o.link} />
    </>
  );
}

export function BlocoRecursos({ r }: { r: RecursosHidricos }) {
  const por = r.por_status ?? [];
  const n = (k: string) => por.find((s) => s.chave === k)?.n ?? 0;
  return (
    <>
      <div className="amb-txt">
        {`${r.total} canais e lagoas: ${n("dia")} com limpeza em dia, ${n("atrasada")} com prazo vencido`}
        {r.atrasados_prioridade ? ` (${r.atrasados_prioridade} prioritários)` : ""}
        {`, ${n("andamento")} em andamento e ${n("sem-registro")} sem conclusão registrada.`}
      </div>
      {(r.atrasados?.length ?? 0) > 0 && (
        <details className="obs-mais">
          <summary>Há mais tempo sem limpeza</summary>
          <ul className="amb-lista">
            {r.atrasados!.map((a) => (
              <li key={a.nome}>{`${a.nome} · ${a.bairro} · última em ${a.ultima ?? "?"} (${a.dias ?? "?"} dias)${a.prioridade ? " · prioritário" : ""}`}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="fraco">Canal sujo agrava alagamento na chuva forte. Informativo: não muda o nível do card.</div>
      <Fonte texto={r.fonte} link={r.link} />
    </>
  );
}
