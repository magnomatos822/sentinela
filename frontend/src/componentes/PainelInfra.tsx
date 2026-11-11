// Infraestrutura no ponto do usuario (GET /api/infraestrutura): energia (ONS), agua (ANA) e o quadro de servicos
// essenciais, que junta sinais de outros blocos e cards. Fica dentro do card Conectividade e infraestrutura.
import { useJanela } from "../janela";
import { servicosEmCrise } from "../servicos";
import type { Agua, Conectividade, Energia, InfraCard, SaudeCard } from "../tipos";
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
      </div>
      <div className="sub">
        Carga verificada e programada pelo ONS (a cada 30 min, ~1 min de atraso) e energia armazenada diária do subsistema;
        reservatórios pelo SAR da ANA (medição diária, data em cada linha).
      </div>
    </div>
  );
}
