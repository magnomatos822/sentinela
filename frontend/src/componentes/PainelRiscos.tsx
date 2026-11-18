import { useJanela } from "../janela";
import type { Chuva, Desastre, Detalhe, RiscosCard } from "../tipos";
import { Atencao, Bloco, BlocoFogo, BlocoRios, BlocoSismos, Reserva } from "./blocosAmbiente";
import { MapaRiscos } from "./MapaRiscos";
import { BlocoChuvaMunicipal, BlocoOcorrencias, BlocoRecursos } from "./Observatorio";
import { nomeProprio } from "./PainelSaude";

const num = (v: number) => v.toFixed(v >= 10 ? 0 : 1).replace(".", ",");
const mm = (v: number) => `${num(v)} mm`;
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Chuva observada nas estacoes do Cemaden do municipio: maior acumulado em 24 h e as estacoes que mais choveram. */
export function BlocoChuva({ c }: { c: Chuva }) {
  const lista = c.lista ?? [];
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${(c.max_24h ?? 0) >= 100 ? "var-queda" : (c.max_24h ?? 0) >= 60 ? "var-baixa" : ""}`}>{mm(c.max_24h ?? 0)}</span>
        <span className="fraco">{`em 24 h · maior acumulado entre ${c.ativas} estação(ões) ativa(s)${c.cidade ? ` em ${nomeProprio(c.cidade)}` : ""}`}</span>
      </div>
      {c.max_72h != null && c.max_72h > (c.max_24h ?? 0) && <div className="amb-txt">{`Em 72 h: até ${mm(c.max_72h)}.`}</div>}
      {lista.some((x) => x.mm["72h"] > 0) && (
        <div className="tab-saude" role="table" aria-label="Chuva acumulada por estação (mm)">
          <div className="tab-chuva fraco" role="row">
            <span role="columnheader">estação (mm)</span><span role="columnheader">1 h</span><span role="columnheader">24 h</span>
            <span role="columnheader">72 h</span><span role="columnheader">hora</span>
          </div>
          {lista.filter((x) => x.mm["72h"] > 0).slice(0, 6).map((x) => (
            <div key={x.nome} className="tab-chuva" role="row">
              <span role="cell" className="tab-nome">{x.nome}</span>
              {(["1h", "24h", "72h"] as const).map((k) => <span key={k} role="cell">{num(x.mm[k])}</span>)}
              <span role="cell" className="fraco">{hora(x.t)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="fraco">Limiar do painel: 60 mm em 24 h (atenção) e 100 mm (perigo). A Cemaden usa limiares por município, que não são públicos.</div>
    </>
  );
}

function LinhaDesastre({ d }: { d: Desastre }) {
  const onde = d.na_area ? "você está na área" : `a ${d.km} km`;
  return (
    <li className={d.grau >= 2 ? "risco-vermelho" : d.grau === 1 ? "risco-laranja" : undefined}>
      <b>{d.alerta}</b>{` · ${d.tipo} · ${onde}${d.pais ? ` · ${d.pais}` : ""} · `}
      {d.link && /^https?:\/\//i.test(d.link) ? <a href={d.link} target="_blank" rel="noopener noreferrer">GDACS</a> : "GDACS"}
    </li>
  );
}

/** O que nao tem ocorrencia vira uma linha (blocos grandes so para o que existe). Fonte com erro continua em bloco. */
export function semOcorrencia(r: RiscosCard): string[] {
  const e = r.erros;
  const vazios: string[] = [];
  const d = r.desastres;
  if (!e.desastres && d && !d.perto.length && !d.mundo.length) vazios.push("alertas GDACS a até 500 km");
  if (!e.sismos && r.sismos && !r.sismos.length) vazios.push("sismos ≥ M2.5 a até 300 km em 30 dias");
  if (!e.fogo && r.fogo && !r.fogo.ativo) vazios.push("incêndios (fonte não configurada nesta instalação)");
  else if (!e.fogo && r.fogo && !(r.fogo.incendios?.length) && r.fogo.por_dia.every((x) => !x.focos)) vazios.push("incêndios a até 25 km em 7 dias");
  if (!e.rios && (!r.rios || !r.rios.relevante)) vazios.push(r.rios ? "rios (nenhum rio relevante perto)" : "rios (fora da rede do modelo)");
  const c = r.chuva;
  if (!e.chuva && c) {
    if (!c.cobertura) vazios.push("chuva observada (Cemaden: só cobre o Brasil)");
    else if (!c.estacoes) vazios.push("chuva observada (nenhuma estação do Cemaden no seu município)");
    else if (!c.ativas) vazios.push(`chuva observada (as ${c.estacoes} estações do Cemaden no seu município estão sem leitura recente)`);
    else if (!c.max_72h) vazios.push(`chuva nas ${c.ativas} estações do Cemaden do seu município em 72 h`);
  }
  return vazios;
}

export function PainelRiscos({ dados, erro, detalhes }: { dados: RiscosCard | null; erro: string | null; detalhes: Detalhe[] }) {
  const { janela } = useJanela();
  if (!dados) return <Reserva erro={erro} detalhes={detalhes} oque="riscos naturais" />;
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  const d = dados.desastres;
  const vazios = semOcorrencia(dados);
  const vazio = (trecho: string) => vazios.some((v) => v.startsWith(trecho));
  return (
    <div className="ambiente">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <div className="amb-grade">
        {(e.desastres || !vazio("alertas GDACS")) && (
          <Bloco titulo="Desastres perto de você (GDACS)" erro={e.desastres} classe="largo">
            {d && (
              <>
                {d.perto.length ? <ul className="amb-lista">{d.perto.map((x, i) => <LinhaDesastre key={i} d={x} />)}</ul>
                  : <div className="amb-na">Nenhum evento do GDACS na sua área nem a até 500 km.</div>}
                {d.mundo.length > 0 && (
                  <>
                    <div className="fraco">{`No mundo: ${d.mundo_total} alerta(s) laranja/vermelho de eventos repentinos (secas só no seu país)`}</div>
                    <ul className="amb-lista">{d.mundo.slice(0, 4).map((x, i) => <LinhaDesastre key={i} d={x} />)}</ul>
                  </>
                )}
              </>
            )}
          </Bloco>
        )}
        <section className="amb-bloco largo"><MapaRiscos dados={dados} /></section>
        {(e.fogo || !vazio("incêndios")) && <Bloco titulo="Incêndios" erro={e.fogo}><BlocoFogo fogo={dados.fogo} janela={janela} /></Bloco>}
        {(e.sismos || !vazio("sismos")) && (
          <Bloco titulo="Sismos" erro={e.sismos}>{dados.sismos && <BlocoSismos sismos={dados.sismos} agora={agora} janela={janela} />}</Bloco>
        )}
        {(e.chuva || (dados.chuva && !vazio("chuva"))) && (
          <Bloco titulo="Chuva observada (Cemaden)" erro={e.chuva}>{dados.chuva && <BlocoChuva c={dados.chuva} />}</Bloco>
        )}
        {(e.chuva_municipal || dados.chuva_municipal?.cobertura) && (
          <Bloco titulo="Chuva nas estações municipais" erro={e.chuva_municipal}>
            {dados.chuva_municipal?.cobertura && <BlocoChuvaMunicipal c={dados.chuva_municipal} />}
          </Bloco>
        )}
        {(e.rios || !vazio("rios")) && (
          <Bloco titulo="Rios e cheias" erro={e.rios}>{dados.rios && <BlocoRios rios={dados.rios} janela={janela} />}</Bloco>
        )}
        {(e.ocorrencias || dados.ocorrencias?.cobertura) && (
          <Bloco titulo="Defesa Civil: chamados por mês (histórico)" erro={e.ocorrencias} fechado>
            {dados.ocorrencias?.cobertura && <BlocoOcorrencias o={dados.ocorrencias} />}
          </Bloco>
        )}
        {(e.recursos || dados.recursos?.cobertura) && (
          <Bloco titulo="Limpeza de canais e lagoas" erro={e.recursos} fechado>
            {dados.recursos?.cobertura && <BlocoRecursos r={dados.recursos} />}
          </Bloco>
        )}
      </div>
      {vazios.length > 0 && <div className="amb-vazios"><b>Sem ocorrência:</b>{` ${vazios.join(" · ")}`}</div>}
      <div className="sub">Desastres pelo GDACS (perto = você dentro da área do evento ou a até 500 km); sismos pelo USGS; incêndios pela NASA FIRMS; rios pelo GloFAS (~5 km); chuva observada pelas estações do Cemaden do seu município (leituras de até 3 h){(dados.chuva_municipal?.cobertura || dados.ocorrencias?.cobertura) ? "; estações, Defesa Civil e canais pela fonte municipal, só onde ela cobre" : ""}.</div>
    </div>
  );
}
