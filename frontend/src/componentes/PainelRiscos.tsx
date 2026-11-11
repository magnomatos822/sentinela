import { useJanela } from "../janela";
import type { Desastre, Detalhe, RiscosCard } from "../tipos";
import { Atencao, Bloco, BlocoFogo, BlocoRios, BlocoSismos, Reserva } from "./blocosAmbiente";
import { MapaRiscos } from "./MapaRiscos";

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
  if (!e.fogo && r.fogo && !r.fogo.ativo) vazios.push("incêndios (inativo: defina FIRMS_MAP_KEY no .env)");
  else if (!e.fogo && r.fogo && !(r.fogo.incendios?.length) && r.fogo.por_dia.every((x) => !x.focos)) vazios.push("incêndios a até 25 km em 7 dias");
  if (!e.rios && (!r.rios || !r.rios.relevante)) vazios.push(r.rios ? "rios (nenhum rio relevante perto)" : "rios (fora da rede do modelo)");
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
        {(e.rios || !vazio("rios")) && (
          <Bloco titulo="Rios e cheias" erro={e.rios}>{dados.rios && <BlocoRios rios={dados.rios} janela={janela} />}</Bloco>
        )}
      </div>
      {vazios.length > 0 && <div className="amb-vazios"><b>Sem ocorrência:</b>{` ${vazios.join(" · ")}`}</div>}
      <div className="sub">Desastres pelo GDACS (perto = você dentro da área do evento ou a até 500 km); sismos pelo USGS; incêndios pela NASA FIRMS; rios pelo GloFAS (~5 km).</div>
    </div>
  );
}
