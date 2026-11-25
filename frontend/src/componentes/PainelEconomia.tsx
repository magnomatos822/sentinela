// Economia do mundo a sua casa (GET /api/economia): a cadeia mundo -> pais -> cidade -> casa, meios de pagamento,
// a sua cesta (IPCA por item), o orcamento da casa (valores so no navegador), safra, macro e mundo.
import { Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField } from "@mui/material";
import { useEffect, useState, type ReactNode } from "react";
import type { Detalhe, EconomiaCard, ItemCesta, Nivel } from "../tipos";
import { Atencao, Bloco, Reserva, idBloco } from "./blocosAmbiente";
import { EstadoChip } from "./Estado";
import { Faisca } from "./Tendencias";

const CLASSE = ["n0", "n1", "n2", "n3"];
const n = (v: number | null | undefined, c = 1) => (v == null ? "—" : v.toFixed(c).replace(".", ","));
const pct = (v: number | null | undefined, c = 1) => (v == null ? "—" : `${v > 0 ? "+" : ""}${n(v, c)}%`);
const reais = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;
const CAMADAS = ["mundo", "país", "cidade", "casa"];

/** Tabela MUI no padrao dos cards: cabecalho fraco, primeira coluna e o nome da linha. */
function Tabela({ rotulo, colunas, children }: { rotulo: string; colunas: [string, ("left" | "right")?][]; children: ReactNode }) {
  return (
    <TableContainer component={Paper} className="saude-tabela">
      <Table aria-label={rotulo}>
        <TableHead><TableRow>{colunas.map(([c, a]) => <TableCell key={c} align={a ?? "left"}>{c}</TableCell>)}</TableRow></TableHead>
        <TableBody>{children}</TableBody>
      </Table>
    </TableContainer>
  );
}

export function Cadeia({ e }: { e: EconomiaCard }) {
  const grupos = CAMADAS.map((c) => ({ c, elos: e.cadeia.elos.filter((x) => x.camada === c) })).filter((g) => g.elos.length);
  return (
    <section className="eco-cadeia" aria-label="Do mundo à sua casa">
      <h3 className="amb-tit">Do mundo à sua casa</h3>
      <div className="eco-fluxo">
        {grupos.map((g, i) => (
          <div key={g.c} className="eco-camada">
            <div className="rot">{g.c}</div>
            {g.elos.map((x) => (
              <div key={x.titulo} className={`eco-elo ${CLASSE[x.estado] ?? "n0"}`}>
                <span className="eco-elo-tit">{x.titulo}</span>
                <span className="eco-elo-val">{x.valor}</span>
                <span className="fraco">{x.detalhe}</span>
              </div>
            ))}
            {i < grupos.length - 1 && <span className="eco-seta" aria-hidden="true">→</span>}
          </div>
        ))}
      </div>
      {e.cadeia.risco_alta.length > 0 && (
        <p className="amb-txt"><b>Itens com maior risco de alta na sua casa:</b>{` ${e.cadeia.risco_alta.join(", ")}.`}</p>
      )}
    </section>
  );
}

/** Indicador do Statuspage (none/minor/major/critical) no estado do painel; sem leitura = Sem dados. */
const nivelStatus = (ind: string | null, erro: string | null): Nivel => (erro || !ind ? null : ind === "none" ? 0 : ind === "minor" ? 1 : ind === "major" ? 2 : 3);   // Statuspage: minor / major / critical

function Pagamentos({ p }: { p: NonNullable<EconomiaCard["pagamentos"]> }) {
  const r = p.relatos;
  const linhas: { nome: string; nivel: Nivel; detalhe: ReactNode }[] = p.status.map((s) => ({
    nome: s.nome, nivel: nivelStatus(s.indicador, s.erro),
    detalhe: <>{s.erro ? `status indisponível (${s.erro})` : s.descricao || s.indicador}
      {!s.conta && <small className="fraco"> · informativo (vive com manutenções regionais)</small>}</>,
  }));
  if (p.internet) linhas.push({ nome: "Internet da sua região", nivel: p.internet === "queda" ? 3 : p.internet === "instavel" ? 1 : 0, detalhe: p.internet });
  if (p.energia) linhas.push({ nome: "Energia (ONS)", nivel: p.energia === "queda" ? 3 : 0, detalhe: p.energia });
  return (
    <>
      <Tabela rotulo="Meios de pagamento e o que eles precisam" colunas={[["Serviço"], ["Estado"], ["Detalhe"]]}>
        {linhas.map((l) => (
          <TableRow key={l.nome} className="eco-pag">
            <TableCell component="th" scope="row" className="tab-nome">{l.nome}</TableCell>
            <TableCell><EstadoChip nivel={l.nivel} /></TableCell>
            <TableCell className="fonte-det">{l.detalhe}</TableCell>
          </TableRow>
        ))}
      </Tabela>
      {r && !r.erro && (
        <div className="eco-relatos">
          <div className="aqi-cab">
            <span className={`aqi-num ${(r.veiculos ?? 0) >= 5 ? "var-baixa" : ""}`}>{r.veiculos ?? 0}</span>
            <span className="fraco">veículo(s) relatando falha de Pix, cartão ou app de banco nas últimas 24 h</span>
          </div>
          {(r.citadas ?? []).length > 0 && (
            <div className="not-filtros" aria-label="Mais citados nos relatos">
              {r.citadas!.map(([nome, q]) => <Chip key={nome} className="not-chip" label={`${nome} ${q}`} />)}
            </div>
          )}
          <ul className="not-lista">
            {(r.itens ?? []).slice(0, 4).map((x, i) => (
              <li key={i} className="not-item"><div className="not-tit">
                {x.link && /^https?:\/\//.test(x.link) ? <a href={x.link} target="_blank" rel="noopener noreferrer">{x.titulo}</a> : x.titulo}
              </div><div className="not-meta vg-meta"><span>{x.fonte}</span></div></li>
            ))}
          </ul>
        </div>
      )}
      {r?.erro && <div className="amb-fora">{`Imprensa: ${r.erro}`}</div>}
      {!p.brasil && <div className="fraco">Relatos na imprensa e energia: só no Brasil.</div>}
      <div className="fraco">Bancos não publicam status: Pix e apps de banco aparecem pelos relatos na imprensa (indiretos, com atraso de horas).</div>
    </>
  );
}

const COLS_CESTA: [string, ("left" | "right")?][] = [["Item"], ["12 meses", "right"], ["3 meses", "right"], ["Brasil 12 m", "right"]];

function Cesta({ c }: { c: NonNullable<EconomiaCard["cesta"]> }) {
  const linha = (i: ItemCesta) => (
    <TableRow key={i.codigo} className="tab-comb">
      <TableCell component="th" scope="row" className="tab-nome">{i.nome}</TableCell>
      <TableCell align="right" className={i.acum_12m >= 15 ? "var-queda" : i.acum_12m >= 8 ? "var-baixa" : undefined}>{pct(i.acum_12m)}</TableCell>
      <TableCell align="right" className={i.acum_3m >= 3 ? "var-baixa" : "fraco"}>{pct(i.acum_3m)}</TableCell>
      <TableCell align="right" className="fraco">{pct(i.brasil_12m)}</TableCell>
    </TableRow>
  );
  return (
    <>
      <Tabela rotulo="Itens que mais subiram" colunas={COLS_CESTA}>{(c.mais_subiram ?? []).map(linha)}</Tabela>
      {(c.aceleraram ?? []).length > 0 && <p className="amb-txt">{`Aceleraram nos últimos 3 meses: ${c.aceleraram!.map((i) => i.nome.toLowerCase()).join(", ")}.`}</p>}
      <details className="amb-mais"><summary className="fraco">{`Todos os ${(c.itens ?? []).length} itens`}</summary>
        <Tabela rotulo="Todos os itens" colunas={COLS_CESTA}>{(c.itens ?? []).map(linha)}</Tabela></details>
      <div className="fraco">{`IPCA do IBGE: ${c.propria ? c.area : "Brasil (seu estado não tem área medida)"}, mensal, com ~10 dias de atraso.`}</div>
    </>
  );
}

const CATEGORIAS: [string, string][] = [["mercado", "Mercado"], ["gas", "Gás de botijão"], ["energia", "Energia elétrica"], ["combustivel", "Combustível"]];
const CHAVE_ORC = "sentinela:orcamento";

/** Orcamento da casa: o usuario digita os gastos mensais; ficam so neste navegador (localStorage). */
export function Orcamento({ itens }: { itens: ItemCesta[] }) {
  const [gastos, setGastos] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem(CHAVE_ORC) ?? "{}"); } catch { return {}; }
  });
  useEffect(() => { try { localStorage.setItem(CHAVE_ORC, JSON.stringify(gastos)); } catch { /* sem armazenamento */ } }, [gastos]);
  const indice = (cat: string) => itens.find((i) => i.categoria === cat)?.acum_12m ?? null;
  const linhas = CATEGORIAS.map(([k, nome]) => {
    const g = gastos[k] ?? 0, a = indice(k);
    return { k, nome, g, a, extra: a != null && g > 0 ? g - g / (1 + a / 100) : 0 };
  });
  const total = linhas.reduce((s, l) => s + l.extra, 0);
  return (
    <>
      <Tabela rotulo="Orçamento da casa" colunas={[["Gasto"], ["R$ por mês"], ["12 meses", "right"], ["A mais", "right"]]}>
        {linhas.map((l) => (
          <TableRow key={l.k} className="eco-orc-lin">
            <TableCell component="th" scope="row" className="tab-nome">{l.nome}</TableCell>
            <TableCell className="eco-orc-campo">
              <TextField type="number" placeholder="R$/mês" value={l.g || ""} fullWidth
                onChange={(ev) => setGastos({ ...gastos, [l.k]: Math.max(0, Number(ev.target.value) || 0) })}
                slotProps={{ htmlInput: { min: 0, step: 10, inputMode: "decimal", "aria-label": `Gasto mensal com ${l.nome}` } }} />
            </TableCell>
            <TableCell align="right" className="fraco">{pct(l.a)}</TableCell>
            <TableCell align="right" className={l.extra > 0 ? "var-baixa" : "fraco"}>{l.extra > 0 ? `+${reais(l.extra)}` : "—"}</TableCell>
          </TableRow>
        ))}
      </Tabela>
      <p className="amb-txt">{total > 0 ? <><b>{`+${reais(total)}/mês`}</b>{" a mais que há 12 meses pelo mesmo consumo."}</> : "Digite quanto sua casa gasta por mês para ver o impacto da inflação local."}</p>
      <div className="fraco">Os valores ficam só neste navegador: não vão para o servidor nem para ninguém. É aproximado: aplica o índice da categoria na sua cidade.</div>
    </>
  );
}

const GRUPOS_FAO: [string, string][] = [["cereais", "Cereais"], ["oleos", "Óleos"], ["carnes", "Carnes"], ["lacteos", "Lácteos"], ["acucar", "Açúcar"]];

export function PainelEconomia({ dados, erro, detalhes }: { dados: EconomiaCard | null; erro: string | null; detalhes: Detalhe[] }) {
  if (!dados) return <Reserva erro={erro} detalhes={detalhes} oque="economia" />;
  const e = dados.erros;
  const { safra: s, macro: m, mundo: mu, cesta: c, pagamentos: p } = dados;
  return (
    <div className="ambiente economia">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} porBloco={dados.motivos_bloco} card="economia" alvos={["pagamentos", "safra", "macro"]} />
      <Cadeia e={dados} />
      {dados.recomendacoes.length > 0 && (
        <section className="saude-hoje" aria-label="O que fazer">
          <h3 className="amb-tit">Para proteger sua casa</h3>
          <ul className="saude-recs">{dados.recomendacoes.map((r, i) => (
            <li key={i} className={`rec ${CLASSE[r.nivel] ?? "n0"}`}><i className="led" /><span>{r.texto}</span><small className="fraco">{` · ${r.fonte}`}</small></li>
          ))}</ul>
        </section>
      )}
      <div className="amb-grade">
        <Bloco titulo="Conseguir pagar: Pix, cartão e maquininhas" erro={e.pagamentos} classe="largo" nivel={dados.niveis?.pagamentos} id={idBloco("economia", "pagamentos")}>{p && <Pagamentos p={p} />}</Bloco>
        <Bloco titulo="Sua cesta (IPCA por item)" erro={e.cesta} classe="largo">
          {c && (c.cobertura ? <Cesta c={c} /> : <div className="amb-na">Fonte não cobre sua região: o IPCA é só do Brasil.</div>)}
        </Bloco>
        <Bloco titulo="Orçamento da sua casa" classe="largo">
          {c?.cobertura && c.itens ? <Orcamento itens={c.itens} /> : <div className="amb-na">Precisa do IPCA da sua cidade (só Brasil).</div>}
        </Bloco>
        <Bloco titulo="Safra de alimentos (IBGE)" erro={e.safra} fechado nivel={dados.niveis?.safra} id={idBloco("economia", "safra")}>
          {s && (s.cobertura ? (
            <>
              <Tabela rotulo="Safra frente ao ano anterior" colunas={[["Cultura"], ["Variação", "right"], ["Situação"], ["Produção", "right"]]}>
                {(s.culturas ?? []).map((x) => (
                  <TableRow key={x.nome} className="tab-comb">
                    <TableCell component="th" scope="row" className="tab-nome">{x.nome}</TableCell>
                    <TableCell align="right" className={x.quebra ? "var-queda" : x.variacao_pct != null && x.variacao_pct < 0 ? "var-baixa" : "fraco"}>{pct(x.variacao_pct)}</TableCell>
                    <TableCell>{x.quebra ? <Chip label="quebra" color="error" /> : x.basica ? <Chip label="básico" /> : null}</TableCell>
                    <TableCell align="right" className="fraco">{`${n(x.toneladas / 1e6, 1)} mi t`}</TableCell>
                  </TableRow>
                ))}
              </Tabela>
              <div className="fraco">{`Estimativa de ${s.referencia?.slice(4)}/${s.referencia?.slice(0, 4)} × a safra final do ano anterior. Quebra = queda de 10% ou mais num básico.`}</div>
              <p className="amb-txt">{s.estoques_conab}</p>
            </>
          ) : <div className="amb-na">Fonte não cobre sua região (só Brasil).</div>)}
        </Bloco>
        <Bloco titulo="Juros, dólar e inflação (Banco Central)" erro={e.macro} fechado nivel={dados.niveis?.macro} id={idBloco("economia", "macro")}>
          {m && (m.cobertura ? (
            <>
              <div className="mar-agora">
                <div className="mar-med"><div className="rot">Dólar</div><div className="mar-val">{m.dolar ? reais(m.dolar.valor) : "—"}</div><div className="fraco">{`${pct(m.dolar?.variacao_30d)} em ~4 semanas`}</div></div>
                <div className="mar-med"><div className="rot">Selic</div><div className="mar-val">{`${n(m.selic, 2)}%`}</div><div className="fraco">ao ano</div></div>
                <div className="mar-med"><div className="rot">IPCA 12 meses</div><div className="mar-val">{`${n(m.ipca_12m, 2)}%`}</div><div className="fraco">{m.ipca_12m_mes}</div></div>
              </div>
              {m.dolar && <Faisca valores={m.dolar.serie.map((x) => x.v)} rotulo="Dólar nas últimas semanas" />}
              {m.focus_ipca && <div className="fraco">{`Mercado espera (Focus): IPCA ${Object.entries(m.focus_ipca).slice(0, 3).map(([a, v]) => `${a} ${n(v, 1)}%`).join(", ")}`}</div>}
            </>
          ) : <div className="amb-na">Fonte não cobre sua região (só Brasil).</div>)}
        </Bloco>
        <Bloco titulo="Alimentos no mundo (FAO)" erro={e.mundo} fechado>
          {mu && (
            <>
              <div className="aqi-cab">
                <span className="aqi-num">{n(mu.fao.ultimo.indice as number, 1)}</span>
                <span className="fraco">{`índice ${mu.fao.ultimo.mes} (2014–16 = 100), ${pct(mu.fao.variacao_12m.indice)} em 12 meses`}</span>
              </div>
              <Faisca valores={mu.fao.serie.map((x) => x.indice as number)} rotulo="Índice FAO em 2 anos" />
              <Tabela rotulo="Grupos FAO em 12 meses" colunas={[["Grupo"], ["12 meses", "right"]]}>
                {GRUPOS_FAO.map(([k, nome]) => (
                  <TableRow key={k} className="tab-comb">
                    <TableCell component="th" scope="row" className="tab-nome">{nome}</TableCell>
                    <TableCell align="right" className={(mu.fao.variacao_12m[k] ?? 0) >= 10 ? "var-baixa" : "fraco"}>{pct(mu.fao.variacao_12m[k])}</TableCell>
                  </TableRow>
                ))}
              </Tabela>
              {mu.cambio && mu.cambio.moeda !== "BRL" && <div className="amb-txt">{`Câmbio ${mu.cambio.moeda}/USD: ${n(mu.cambio.valor, 2)} (${pct(mu.cambio.variacao_30d)} em 30 dias)`}</div>}
            </>
          )}
        </Bloco>
        <Bloco titulo="Fontes e método" classe="largo" fechado>
          <div className="sub">
            FAO (mensal), Banco Central (diário/semanal), IBGE: safra LSPA e IPCA (mensais), páginas de status das maquininhas (ao vivo) e
            imprensa (24 h). Heurísticas de triagem, não previsão econômica.
          </div>
        </Bloco>
      </div>
    </div>
  );
}
