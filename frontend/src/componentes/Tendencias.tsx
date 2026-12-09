// Tendencias de longo prazo (GET /api/tendencias): chuva e temperatura x normal 1991-2020, El Nino/La Nina e pequenos
// graficos de 2 anos. Um eixo por grafico; legenda escrita; valor de cada barra no title (hover) e tabela acessivel.
import { Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { useLargura } from "../useLargura";
import type { Atlantico, Enso, MesClima, Tendencias } from "../tipos";
import { SeloFonte } from "./Estado";

const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const rotMes = (m: string) => `${MES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const n = (v: number | null | undefined, c = 0) => (v == null ? "—" : v.toFixed(c).replace(".", ","));
const sinal = (v: number, c = 1) => `${v > 0 ? "+" : ""}${n(v, c)}`;

/** Chuva de cada mes (barra) com a normal 1991-2020 (traco); mes parcial apagado. */
export function ChuvaNormal({ meses }: { meses: MesClima[] }) {
  const [ref, largura] = useLargura<HTMLDivElement>(640);
  const A = 150, M = { e: 40, d: 8, t: 8, b: 22 };
  const teto = Math.max(10, ...meses.flatMap((m) => [m.chuva, m.chuva_normal ?? 0])) * 1.1;
  const w = (largura - M.e - M.d) / meses.length;
  const y = (v: number) => M.t + (1 - v / teto) * (A - M.t - M.b);
  const marcas = [0, teto / 2, teto].map((v) => Math.round(v / 10) * 10);
  return (
    <div className="grafico" ref={ref}>
      <div className="grafico-tit">Chuva por mês (mm) · últimos 24 meses × normal 1991–2020</div>
      <svg width={largura} height={A} role="img" aria-label={`Chuva mensal dos últimos ${meses.length} meses comparada à normal`}>
        {marcas.map((v) => (
          <g key={v}>
            <line className="grade" x1={M.e} x2={largura - M.d} y1={y(v)} y2={y(v)} />
            <text className="eixo-y" x={M.e - 6} y={y(v) + 3.5}>{v}</text>
          </g>
        ))}
        {meses.map((m, i) => {
          const x = M.e + i * w;
          const txt = `${rotMes(m.mes)}: ${n(m.chuva)} mm${m.chuva_normal != null ? ` · normal ${n(m.chuva_normal)} mm` : ""}`
            + (m.pct != null ? ` (${m.pct}%)` : m.seco ? " (estação seca)" : "") + (m.parcial ? " · mês em andamento" : "");
          return (
            <g key={m.mes}>
              <title>{txt}</title>
              <rect className={`chuva-barra${m.parcial ? " parcial" : ""}`} x={x + 2} width={Math.max(2, w - 4)} y={y(m.chuva)} height={Math.max(0, A - M.b - y(m.chuva))} rx={2} />
              {m.chuva_normal != null && <line className="chuva-normal" x1={x + 1} x2={x + w - 1} y1={y(m.chuva_normal)} y2={y(m.chuva_normal)} />}
              {i % 3 === 0 && <text className="eixo-x" x={x + w / 2} y={A - 6}>{rotMes(m.mes)}</text>}
            </g>
          );
        })}
      </svg>
      <div className="legenda sub">
        <span><i className="l-chuva" />chuva do mês</span><span><i className="l-normal" />normal 1991–2020</span>
        <span><i className="l-chuva parcial" />mês em andamento</span>
      </div>
    </div>
  );
}

/** Anomalia de temperatura mensal (°C acima/abaixo da normal), barras divergentes a partir do zero. */
export function TempAnomalia({ meses }: { meses: MesClima[] }) {
  const [ref, largura] = useLargura<HTMLDivElement>(640);
  const A = 90, M = { e: 40, d: 8, t: 6, b: 6 };
  const vals = meses.map((m) => m.anomalia ?? 0);
  const lim = Math.max(1, ...vals.map(Math.abs));
  const w = (largura - M.e - M.d) / meses.length;
  const y = (v: number) => M.t + (1 - (v + lim) / (2 * lim)) * (A - M.t - M.b);
  return (
    <div className="grafico" ref={ref}>
      <div className="grafico-tit">Temperatura média · diferença para a normal (°C)</div>
      <svg width={largura} height={A} role="img" aria-label="Anomalia de temperatura mensal">
        <line className="grade" x1={M.e} x2={largura - M.d} y1={y(0)} y2={y(0)} />
        <text className="eixo-y" x={M.e - 6} y={y(lim) + 8}>{sinal(lim, 1)}</text>
        <text className="eixo-y" x={M.e - 6} y={y(0) + 3.5}>0</text>
        <text className="eixo-y" x={M.e - 6} y={y(-lim)}>{sinal(-lim, 1)}</text>
        {meses.map((m, i) => m.anomalia == null ? null : (
          <rect key={m.mes} className={m.anomalia >= 0 ? "anom-quente" : "anom-fria"} x={M.e + i * w + 2} width={Math.max(2, w - 4)} rx={2}
            y={Math.min(y(0), y(m.anomalia))} height={Math.abs(y(m.anomalia) - y(0))}>
            <title>{`${rotMes(m.mes)}: ${n(m.temp, 1)} °C · normal ${n(m.temp_normal, 1)} °C (${sinal(m.anomalia)} °C)`}</title>
          </rect>
        ))}
      </svg>
    </div>
  );
}

/** ONI (El Nino / La Nina): barras por periodo de 3 meses, faixas de +-0,5 como referencia. */
export function BlocoEnso({ e }: { e: Enso }) {
  const lim = Math.max(2.5, ...e.serie.map((x) => Math.abs(x.anom)));
  const classe = e.fase === "El Niño" ? "enso-nino" : e.fase === "La Niña" ? "enso-nina" : "enso-neutro";
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${classe}`}>{sinal(e.atual.anom, 2)}</span>
        <SeloFonte classe={classe} texto={e.fase === "neutro" ? "neutro" : `${e.fase} ${e.intensidade}`} />
        <span className="fraco">{`ONI · ${e.atual.periodo}`}</span>
      </div>
      <div className="enso-barras" role="img" aria-label={`Índice ONI nos últimos ${e.serie.length} períodos`}>
        {e.serie.map((x) => (
          <span key={x.periodo} title={`${x.periodo}: ${sinal(x.anom, 2)}`}>
            <i className={x.anom >= 0.5 ? "enso-nino" : x.anom <= -0.5 ? "enso-nina" : "enso-neutro"}
              style={{ height: `${(Math.abs(x.anom) / lim) * 50}%`, [x.anom >= 0 ? "bottom" : "top"]: "50%" } as React.CSSProperties} />
          </span>
        ))}
      </div>
      {e.impacto && <p className="amb-txt">{`Efeito típico: ${e.impacto}`}</p>}
      <div className="fraco">ONI da NOAA: temperatura do Pacífico equatorial (média de 3 meses). ≥ +0,5 El Niño; ≤ −0,5 La Niña. É tendência climática, não previsão para o seu bairro.</div>
    </>
  );
}

/** Atlantico tropical: gradiente TNA - TSA por mes (barras a partir do zero) e as duas anomalias do ultimo mes.
 *  Sem faixa nem limiar: o efeito e descrito pelo sinal, por regiao (backend). */
export function BlocoAtlantico({ a }: { a: Atlantico }) {
  const lim = Math.max(0.5, ...a.serie.map((x) => Math.abs(x.gradiente)));
  const g = a.atual.gradiente;
  const lado = g > 0 ? "Norte mais quente que o Sul" : g < 0 ? "Sul mais quente que o Norte" : "Norte e Sul iguais";
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{`${sinal(g, 2)} °C`}</span>
        <span className="amb-txt">{lado}</span>
        <span className="fraco">{`Atlântico tropical · ${rotMes(a.atual.mes)}`}</span>
      </div>
      <div className="enso-barras" role="img" aria-label={`Gradiente do Atlântico tropical nos últimos ${a.serie.length} meses`}>
        {a.serie.map((x) => (
          <span key={x.mes} title={`${rotMes(x.mes)}: TNA ${sinal(x.tna, 2)} · TSA ${sinal(x.tsa, 2)} · gradiente ${sinal(x.gradiente, 2)} °C`}>
            <i className="enso-neutro"
              style={{ height: `${(Math.abs(x.gradiente) / lim) * 50}%`, [x.gradiente >= 0 ? "bottom" : "top"]: "50%" } as React.CSSProperties} />
          </span>
        ))}
      </div>
      <div className="amb-txt">{`Norte (TNA) ${sinal(a.atual.tna, 2)} °C · Sul (TSA) ${sinal(a.atual.tsa, 2)} °C em relação à normal 1991–2020.`}</div>
      <p className="amb-txt">{`Efeito típico: ${a.impacto}`}</p>
      <div className="fraco">TNA e TSA da NOAA PSL: temperatura da superfície do mar no Atlântico tropical norte (5,5–23,5° N) e sul (0–20° S), mensal, com cerca de um mês de atraso. Barra acima do zero: Norte mais quente. Tendência climática, não previsão.</div>
    </>
  );
}

export function BlocoClima({ t }: { t: Tendencias }) {
  const c = t.clima;
  return (
    <>
      {c && c.meses.length > 0 && (
        <>
          <div className="amb-txt">
            {c.chuva_3m_pct != null ? <>{"Últimos 3 meses: "}<b className={c.chuva_3m_pct < 60 ? "var-queda" : c.chuva_3m_pct > 160 ? "var-baixa" : undefined}>{`${c.chuva_3m_pct}% da chuva normal`}</b>{` (${n(c.chuva_3m_mm)} mm; normal ${n(c.normal_3m_mm)} mm)`}</>
              : c.estacao_seca_3m ? `Últimos 3 meses: estação seca (${n(c.chuva_3m_mm)} mm; normal ${n(c.normal_3m_mm)} mm). Porcentagem sobre uma normal tão baixa não diz nada.`
                : "Últimos 3 meses: sem dados completos."}
          </div>
          <ChuvaNormal meses={c.meses} />
          <TempAnomalia meses={c.meses} />
          <details className="amb-mais">
            <summary className="fraco">tabela dos 24 meses</summary>
            <TableContainer component={Paper} className="saude-tabela">
              <Table aria-label="Chuva e temperatura mensais">
                <TableHead><TableRow><TableCell>Mês</TableCell><TableCell align="right">Chuva</TableCell>
                  <TableCell align="right">Frente à normal</TableCell><TableCell align="right">Temperatura × normal</TableCell></TableRow></TableHead>
                <TableBody>
                  {c.meses.map((m) => (
                    <TableRow key={m.mes} className="tab-comb">
                      <TableCell component="th" scope="row" className="tab-nome">{`${rotMes(m.mes)}${m.parcial ? " (parcial)" : ""}`}</TableCell>
                      <TableCell align="right">{`${n(m.chuva)} mm`}</TableCell>
                      <TableCell align="right" className="fraco">{m.pct != null ? `${m.pct}% normal` : m.seco ? "seco" : "—"}</TableCell>
                      <TableCell align="right">{m.anomalia != null ? `${sinal(m.anomalia)} °C` : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </details>
        </>
      )}
      {t.erros.clima && <div className="amb-fora">{`Clima: fonte ${t.erros.clima}.`}</div>}
      {t.enso && <BlocoEnso e={t.enso} />}
      {t.atlantico && <BlocoAtlantico a={t.atlantico} />}
      {t.erros.atlantico && <div className="amb-fora">{`Atlântico tropical: fonte ${t.erros.atlantico}.`}</div>}
      <div className="fraco">{"Chuva e temperatura: reanálise ERA5 (Open-Meteo Arquivo, ~10–25 km, ~5 dias de atraso), comparada à normal do mesmo ponto. Informativo: não muda o nível do card."}</div>
    </>
  );
}

/** Mini grafico de linha (ou barras) para os pequenos multiplos da Visao geral. */
export function Faisca({ valores, barras = false, rotulo, umido = false }: { valores: number[]; barras?: boolean; rotulo: string; umido?: boolean }) {
  if (valores.length < 2) return <div className="fraco">coletando…</div>;
  const L = 200, A = 40;
  const min = Math.min(...valores, barras ? 0 : Infinity), max = Math.max(...valores, barras ? 0 : -Infinity);
  const y = (v: number) => 3 + (1 - (v - min) / (max - min || 1)) * (A - 6);
  const x = (i: number) => (i / (valores.length - 1)) * L;
  return (
    <svg className="faisca" viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" role="img" aria-label={rotulo}>
      {barras ? valores.map((v, i) => (
        <rect key={i} x={(i / valores.length) * L + 1} width={L / valores.length - 2} y={Math.min(y(0), y(v))} height={Math.max(1, Math.abs(y(v) - y(0)))}
          className={umido ? (v < 0 ? "faisca-barra" : "anom-fria") : v < 0 ? "anom-fria" : "faisca-barra"} />
      )) : <polyline points={valores.map((v, i) => `${x(i)},${y(v)}`).join(" ")} className="faisca-linha" />}
    </svg>
  );
}

interface Item { nome: string; valor: string; detalhe: string; valores: number[]; barras?: boolean; umido?: boolean; card: string }

export function itensTendencia(t: Tendencias): Item[] {
  const itens: Item[] = [];
  const c = t.clima;
  if (c?.meses.length) itens.push({ nome: "Chuva × normal", card: "clima", barras: true, umido: true,  // azul = mais chuva que o normal
    valor: c.chuva_3m_pct != null ? `${c.chuva_3m_pct}%` : c.estacao_seca_3m ? "seca" : "—",
    detalhe: c.chuva_3m_pct != null ? "da normal nos últimos 3 meses" : `estação seca: ${n(c.chuva_3m_mm)} mm em 3 meses`,
    valores: c.meses.filter((m) => !m.parcial).map((m) => m.chuva - (m.chuva_normal ?? m.chuva)) });
  if (t.enso) itens.push({ nome: "El Niño / La Niña", card: "clima", barras: true, valor: sinal(t.enso.atual.anom, 2),
    detalhe: t.enso.fase === "neutro" ? "neutro" : `${t.enso.fase} ${t.enso.intensidade}`, valores: t.enso.serie.map((x) => x.anom) });
  const en = t.energia;
  if (en?.cobertura && en.serie?.length) {
    const s = en.serie;
    itens.push({ nome: "Energia armazenada", card: "conectividade", valor: `${n(s[s.length - 1].pct)}%`,
      detalhe: `${en.subsistema} · ${sinal(s[s.length - 1].pct - s[0].pct)} p.p. em 2 anos`, valores: s.map((x) => x.pct) });
  }
  const d = t.dengue;
  if (d?.cobertura && d.serie?.length) {
    const s = d.serie.filter((x) => x.casos != null);
    if (s.length) itens.push({ nome: "Dengue", card: "saude", valor: n(s[s.length - 1].casos), detalhe: "casos estimados na última semana",
      valores: s.map((x) => x.casos as number) });
  }
  const a = t.alimentos;
  if (a?.cobertura && a.serie?.length) itens.push({ nome: "Preço dos alimentos", card: "conectividade", barras: true,
    valor: a.acumulado_12m != null ? `${sinal(a.acumulado_12m)}%` : "—", detalhe: `em 12 meses · ${a.propria ? a.area : "Brasil"}`, valores: a.serie.map((x) => x.variacao) });
  const g = t.guardadas;
  if (g?.cobertura) {
    for (const [k, nome, u] of [["reservatorios_pct", "Reservatórios", "%"], ["gasolina", "Gasolina", "R$"]] as const) {
      const s = g.series?.[k] ?? [];
      itens.push({ nome, card: "conectividade", valor: s.length ? (u === "R$" ? `R$ ${n(s[s.length - 1].v, 2)}` : `${n(s[s.length - 1].v)}%`) : "—",
        detalhe: s.length ? `guardado desde ${s[0].t.slice(8, 10)}/${s[0].t.slice(5, 7)}/${s[0].t.slice(0, 4)}` : "começou a ser guardado agora",
        valores: s.map((x) => x.v) });
    }
  }
  return itens;
}

export function TendenciasVisao({ t, ancora }: { t: Tendencias; ancora: (k: string) => string | null }) {
  const itens = itensTendencia(t);
  if (!itens.length) return null;
  return (
    <section className="vg-tend-sec" aria-label="Tendências de 2 anos">
      <h3 className="amb-tit">Tendências de 2 anos · o que muda devagar</h3>
      <div className="vg-tend-grade">
        {itens.map((i) => (
          <a key={i.nome} className="vg-tend-item" href={ancora(i.card) ?? undefined}>
            <span className="rot">{i.nome}</span>
            <span className="vg-tend-valor">{i.valor}</span>
            <span className="fraco">{i.detalhe}</span>
            <Faisca valores={i.valores} barras={i.barras} umido={i.umido} rotulo={`${i.nome}: ${i.valores.length} pontos`} />
          </a>
        ))}
      </div>
    </section>
  );
}
