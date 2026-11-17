// Infraestrutura no ponto do usuario (GET /api/infraestrutura): energia (ONS), agua (ANA) e o quadro de servicos
// essenciais, que junta sinais de outros blocos e cards. Fica dentro do card Conectividade e infraestrutura.
import { useServicosPerto } from "../api";
import { useJanela } from "../janela";
import { servicosEmCrise } from "../servicos";
import type { Agua, Alimentos, Combustivel, Conectividade, Energia, InfraCard, Ponto, RadarTrafego, SaudeCard, Vias } from "../tipos";
import { MapaVias, classeVia } from "./MapaVias";
import { Atencao, Bloco } from "./blocosAmbiente";
import { nomeProprio } from "./PainelSaude";
import { SerieTempo } from "./SerieTempo";

const NOME_CARD: Record<string, string> = { saude: "Saúde" };
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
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
      <ul className="saude-recs">
        {linhas.map((l) => {
          const link = l.card ? ancora?.(l.card) : null;
          return (
            <li key={l.servico} className={`rec ${l.estado}`}>
              <i className="led" />
              <b>{l.servico}</b>{`: ${l.texto}`}
              <small className="fraco">{` · ${l.fonte}`}{link && <> · <a href={link}>{`ver ${NOME_CARD[l.card!] ?? l.card}`}</a></>}</small>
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
        <span className={`saude-nivel ${e.queda ? "id-4" : "id-1"}`}>{e.queda ? "queda repentina" : "normal"}</span>
        <span className="fraco">da carga programada</span>
      </div>
      {e.agora_mw != null && (
        <div className="amb-txt">{`${e.area_nome}: ${num(e.agora_mw)} MW verificados${e.programada_mw != null ? ` · ${num(e.programada_mw)} MW programados` : ""}`
          + (e.ultimo ? ` · ${hora(e.ultimo)}` : "")}</div>
      )}
      {e.por_subsistema && <div className="fraco">{`O ONS não publica série da sua UF (${e.uf}): mostra o subsistema ${e.subsistema}.`}</div>}
      {e.parado && <div className="amb-fora">{e.atraso_h != null ? `ONS sem atualizar há ${e.atraso_h.toFixed(0)} h.` : "ONS sem dado verificado recente."}</div>}
      {janela !== "agora" && serie.length > 0 && (
        <SerieTempo titulo={`Carga (MW) · ${titulo}`} agora={agora} unidade="MW" formato={num} altura={150}
          series={[{ nome: "Verificada", classe: "s-principal", pontos: serie.map((p) => ({ t: Date.parse(p.t), v: p.verificada })) },
            { nome: "Programada", classe: "s-secundaria", pontos: serie.map((p) => ({ t: Date.parse(p.t), v: p.programada })) }]} />
      )}
      {e.ear ? (
        <div className="amb-txt">
          {`Energia armazenada (${e.ear.subsistema}): `}<b className={e.ear.pct < 25 ? "var-queda" : undefined}>{`${e.ear.pct.toFixed(0)}%`}</b>
          {` em ${dataCurta(e.ear.data)}`}
          {e.ear.variacao_30d != null && ` · ${e.ear.variacao_30d > 0 ? "+" : ""}${e.ear.variacao_30d.toFixed(1).replace(".", ",")} p.p. em 30 dias`}
        </div>
      ) : e.erro_ear && <div className="amb-fora">{`Energia armazenada: ${e.erro_ear}`}</div>}
      <div className="fraco">Sinal regional: queda da carga frente à programada indica apagão amplo; falta de luz na sua rua não aparece aqui.</div>
    </>
  );
}

const RESERVATORIOS_VISIVEIS = 8;

export function BlocoAgua({ a }: { a: Agua }) {
  if (!a.cobertura) return <div className="amb-na">{FORA}</div>;
  const lista = a.reservatorios ?? [];
  if (!lista.length) return <div className="amb-na">{`Nenhum reservatório monitorado pela ANA a até ${a.raio_km} km.`}</div>;
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${classePct(a.agregado_pct ?? null) ?? ""}`}>{a.agregado_pct != null ? `${a.agregado_pct.toFixed(0)}%` : "—"}</span>
        <span className="fraco">{`do volume · ${a.total} reservatório(s) a até ${a.raio_km} km`}</span>
      </div>
      <div className="fraco">{"Média ponderada pela capacidade, só com medição dos últimos 15 dias"
        + (a.desatualizados ? ` (${a.desatualizados} com medição antiga ficam fora).` : ".")}</div>
      {a.copia_de && <div className="amb-fora">{`A ANA está sem dados agora: mostrando a última cópia, de ${new Date(a.copia_de).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`}</div>}
      <div className="tab-saude" role="table" aria-label="Reservatórios perto de você">
        {lista.slice(0, RESERVATORIOS_VISIVEIS).map((r) => (
          <div key={`${r.sistema}-${r.nome}`} className="tab-lin tab-estoque" role="row" title={`${r.sistema}${r.classe ? ` · ${r.classe}` : ""}`}>
            <span role="cell" className="tab-nome">{nomeProprio(r.nome)}</span>
            <span role="cell" className={classePct(r.pct)}>{r.pct != null ? `${r.pct.toFixed(0)}%` : "—"}</span>
            <span role="cell" className="fraco">{`${r.km} km${r.capacidade_hm3 != null ? ` · ${num(r.capacidade_hm3)} hm³` : ""}`}</span>
            <span role="cell" className={r.atual ? "fraco" : "amb-fora"}>{r.data ? `${r.atual ? "" : "medição antiga: "}${dataCurta(r.data)}` : "sem data"}</span>
          </div>
        ))}
      </div>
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
      <div className="fraco">{`${c.escala === "municipio" ? c.lugar : `${c.lugar} (seu município não é pesquisado: média do estado)`} · semana até ${c.semana ? `${c.semana.slice(8, 10)}/${c.semana.slice(5, 7)}` : "?"}`}</div>
      <div className="tab-saude" role="table" aria-label="Preços de combustível">
        <div className="tab-comb fraco" role="row"><span role="columnheader">produto</span><span role="columnheader">preço</span>
          <span role="columnheader">{`${lista[0].semanas ?? "?"} sem.`}</span><span role="columnheader">postos</span></div>
        {lista.map((x) => (
          <div key={x.nome} className="tab-comb" role="row">
            <span role="cell" className="tab-nome">{x.nome}</span>
            <span role="cell">{reais(x.preco)}</span>
            <span role="cell" className={x.variacao_pct === null ? "fraco" : x.alerta && x.variacao_pct >= 10 ? "var-queda" : x.variacao_pct >= 3 ? "var-baixa" : "fraco"}>
              {x.variacao_pct === null ? "—" : `${pct(x.variacao_pct)}`}</span>
            <span role="cell" className="fraco">{`${x.postos} p.`}</span>
          </div>
        ))}
      </div>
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
        <span className="fraco">{`alimentação no domicílio · ${a.ultimo?.nome ?? ""}${a.acumulado_12m != null ? ` · ${pct(a.acumulado_12m)} em 12 meses` : ""}`}</span>
      </div>
      <div className="ipca-barras" role="img" aria-label={`Variação mensal do preço dos alimentos: ${meses.map((m) => `${m.nome} ${m.variacao}%`).join(", ")}`}>
        {meses.map((m) => (
          <span key={m.mes} title={`${m.nome}: ${pct(m.variacao)}`}>
            <i className={m.variacao < 0 ? "neg" : undefined} style={{ height: `${Math.max(4, (Math.abs(m.variacao) / teto) * 100)}%` }} />
            <small>{m.nome.slice(0, 3)}</small>
          </span>
        ))}
      </div>
      <div className="fraco">{`${a.propria ? a.area : `Brasil (seu estado não tem área medida pelo IPCA)`} · IBGE, mensal: mostra tendência, não alerta.`}</div>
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
      <div className="tab-saude" role="table" aria-label="Mais próximos">
        {Object.entries(NOMES_SERV).flatMap(([k, nome]) => (dados.proximos[k] ?? []).slice(0, 2).map((l, i) => (
          <div key={`${k}-${i}`} className="tab-lin tab-estoque" role="row">
            <span role="cell" className="tab-nome">{l.nome ?? `${nome.slice(0, -1)} sem nome`}</span>
            <span role="cell" className="fraco">{nome.slice(0, -1).toLowerCase()}</span>
            <span role="cell" className="fraco">{l.horario ?? "horário não cadastrado"}</span>
            <span role="cell">{`${l.km.toFixed(1).replace(".", ",")} km`}</span>
          </div>
        )))}
      </div>
      <div className="fraco">{`A até ${dados.raio_km} km, pelo OpenStreetMap (cadastro colaborativo): mostra onde ficam, não se estão abertos ou abastecidos agora.`}</div>
    </>
  );
}

export function BlocoVias({ v, centro }: { v: Vias; centro: Ponto }) {
  if (!v.ativo) return <div className="amb-na">Inativo: defina TOMTOM_KEY no .env (chave gratuita em developer.tomtom.com).</div>;
  const lista = v.lista ?? [];
  const destaque = lista.filter((o) => o.categoria !== 6).slice(0, 8);
  const tipos = Object.entries(v.por_tipo ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${(v.alagamentos ?? 0) > 0 || (v.interdicoes_novas ?? 0) >= 3 ? "var-baixa" : ""}`}>{v.interdicoes_novas ?? 0}</span>
        <span className="fraco">{`interdição(ões) nova(s) (últimas 6 h) · ${v.total ?? 0} ocorrência(s) a até ${v.raio_km} km`}</span>
      </div>
      {tipos.length > 0 && <div className="legenda sub emb-legenda">{tipos.map(([t, n]) => <span key={t}>{`${t} ${n}`}</span>)}</div>}
      {lista.length > 0 && <MapaVias centro={centro} lista={lista} raioKm={v.raio_km ?? 10} />}
      <div className="legenda sub emb-legenda">
        <span><i className="l-via via-alag" />alagamento</span><span><i className="l-via via-nova" />interdição nova</span>
        <span><i className="l-via via-antiga" />interdição antiga (obra)</span><span><i className="l-via via-acid" />acidente</span>
        <span><i className="l-via via-cong" />congestionamento</span>
      </div>
      {destaque.length > 0 ? (
        <div className="tab-saude" role="table" aria-label="Ocorrências que pesam">
          {destaque.map((o, i) => (
            <div key={i} className={`tab-lin tab-emb ${classeVia(o)}`} role="row">
              <span role="cell" className="tab-nome">{`${o.tipo}${o.nova ? " · nova" : ""}`}</span>
              <span role="cell">{[o.de, o.para].filter(Boolean).join(" → ") || "—"}</span>
              <span role="cell" className="fraco">{[o.dois_sentidos ? "dois sentidos" : "", o.horas == null ? "" : o.horas < 48 ? `há ${o.horas.toFixed(0)} h` : `há ${(o.horas / 24).toFixed(0)} dias`].filter(Boolean).join(" · ")}</span>
              <span role="cell">{`${o.km.toFixed(1).replace(".", ",")} km`}</span>
            </div>
          ))}
        </div>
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
        <SerieTempo titulo={`Tráfego de internet em ${r.estado} · últimas ${g.length} h (fração do pico)`} agora={agora} unidade="" altura={120}
          formato={(v) => v.toFixed(2)}
          series={[{ nome: "Agora", classe: "s-principal", pontos: g.map((p) => ({ t: Date.parse(p.t), v: p.v })) },
            { nome: "Normal (mesmo dia e hora)", classe: "s-secundaria", pontos: g.map((p) => ({ t: Date.parse(p.t), v: p.normal })) }]} />
      )}
      <div className="tab-saude" role="table" aria-label="Tráfego por operadora">
        <div className="tab-chuva fraco" role="row">
          <span role="columnheader">operadora</span><span role="columnheader">agora</span><span role="columnheader">pior 7 d</span>
          <span role="columnheader">fatia</span><span role="columnheader" />
        </div>
        {(r.operadoras ?? []).map((o) => (
          <div key={o.asn} className="tab-chuva" role="row" title={`AS${o.asn}`}>
            <span role="cell" className="tab-nome">{`${nomeProprio(o.nome).slice(0, 26)}${o.casa ? " (sua internet)" : ""}`}</span>
            <span role="cell" className={classe(o)}>{o.erro ? "—" : pctRazao(o.razao)}</span>
            <span role="cell">{pctRazao(o.pior_7d)}</span>
            <span role="cell" className="fraco">{o.fatia != null ? `${o.fatia.toFixed(1).replace(".", ",")}%` : ""}</span>
            <span role="cell" className="fraco">{o.queda ? `queda há ${o.horas_abaixo} h` : o.base_baixa ? "pouco tráfego" : ""}</span>
          </div>
        ))}
      </div>
      {(r.alertas ?? []).length > 0 && (
        <ul className="amb-lista">
          {(r.alertas ?? []).slice(0, 4).map((a, i) => (
            <li key={i} className={a.ativa ? "risco-laranja" : undefined}>
              {`${a.tipo === "queda" ? "Queda confirmada" : `Anomalia${a.nome ? ` em ${a.nome}` : ""}`}${a.causa ? ` · ${CAUSA[a.causa] ?? a.causa}` : ""}`
                + `${a.inicio ? ` · desde ${new Date(a.inicio).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}${a.ativa ? " · ativa" : " · encerrada"}`}
            </li>
          ))}
        </ul>
      )}
      <div className="fraco">{`Atenção com tráfego ≤ ${limiar}% do normal por ${r.horas ?? 2} h seguidas no seu estado ou numa operadora grande (operadora pequena, como a de casa quando tem pouco tráfego no estado: ≤ 50%). O Radar vê o tráfego que passa pela Cloudflare (grande parte da internet, não toda). Dados: ${r.fonte ?? "Cloudflare Radar"}.`}</div>
    </>
  );
}

export function PainelInfra({ dados, erro }: { dados: InfraCard | null; erro: string | null }) {
  if (!dados) return erro ? <div className="sub">{`Energia e água indisponíveis (${erro}).`}</div> : null;
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  return (
    <div className="ambiente">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <div className="amb-grade">
        <Bloco titulo="Energia elétrica (ONS)" erro={e.energia} classe="largo">{dados.energia && <BlocoEnergia e={dados.energia} agora={agora} />}</Bloco>
        <Bloco titulo="Água: reservatórios (ANA)" erro={e.agua} classe="largo">{dados.agua && <BlocoAgua a={dados.agua} />}</Bloco>
        <Bloco titulo="Combustível (ANP)" erro={e.combustivel}>{dados.combustivel && <BlocoCombustivel c={dados.combustivel} />}</Bloco>
        <Bloco titulo="Preço dos alimentos (IBGE)" erro={e.alimentos} fechado>{dados.alimentos && <BlocoAlimentos a={dados.alimentos} />}</Bloco>
        {dados.radar && (dados.radar.cobertura || e.radar) && (
          <Bloco titulo="Quedas de internet (Cloudflare Radar)" erro={e.radar} classe="largo"><BlocoRadar r={dados.radar} agora={agora} /></Bloco>
        )}
        <Bloco titulo="Vias e trânsito (TomTom)" erro={e.vias} classe="largo">{dados.vias && <BlocoVias v={dados.vias} centro={{ lat: dados.lat, lon: dados.lon }} />}</Bloco>
        <Bloco titulo="Abastecimento perto de você" classe="largo"><BlocoServicos centro={{ lat: dados.lat, lon: dados.lon }} /></Bloco>
      </div>
      <div className="sub">
        Carga verificada e programada pelo ONS (a cada 30 min, ~1 min de atraso) e energia armazenada diária do subsistema;
        reservatórios pelo SAR da ANA (medição diária, data em cada linha); combustível pelo levantamento semanal da ANP;
        alimentos pelo IPCA mensal do IBGE; trânsito pelo TomTom; estabelecimentos pelo OpenStreetMap.
      </div>
    </div>
  );
}
