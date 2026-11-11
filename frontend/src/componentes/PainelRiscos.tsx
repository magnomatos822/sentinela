import { useJanela } from "../janela";
import type { Desastre, Detalhe, RiscosCard } from "../tipos";
import { Atencao, Bloco, BlocoFogo, BlocoRios, BlocoSismos, Reserva } from "./blocosAmbiente";

function LinhaDesastre({ d }: { d: Desastre }) {
  const onde = d.na_area ? "você está na área" : `a ${d.km} km`;
  return (
    <li className={d.grau >= 2 ? "risco-vermelho" : d.grau === 1 ? "risco-laranja" : undefined}>
      <b>{d.alerta}</b>{` · ${d.tipo} · ${onde}${d.pais ? ` · ${d.pais}` : ""} · `}
      {d.link && /^https?:\/\//i.test(d.link) ? <a href={d.link} target="_blank" rel="noopener noreferrer">GDACS</a> : "GDACS"}
    </li>
  );
}

export function PainelRiscos({ dados, erro, detalhes }: { dados: RiscosCard | null; erro: string | null; detalhes: Detalhe[] }) {
  const { janela } = useJanela();
  if (!dados) return <Reserva erro={erro} detalhes={detalhes} oque="riscos naturais" />;
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  const d = dados.desastres;
  return (
    <div className="ambiente">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <div className="amb-grade">
        <Bloco titulo="Desastres perto de você (GDACS)" erro={e.desastres} classe="largo">
          {d && (
            <>
              {d.perto.length ? <ul className="amb-lista">{d.perto.map((x, i) => <LinhaDesastre key={i} d={x} />)}</ul>
                : <div className="amb-na">Nenhum evento do GDACS na sua área nem a até 500 km.</div>}
              {d.mundo.length > 0 && (
                <>
                  <div className="fraco">{`No mundo: ${d.mundo_total} alerta(s) laranja/vermelho`}</div>
                  <ul className="amb-lista">{d.mundo.slice(0, 4).map((x, i) => <LinhaDesastre key={i} d={x} />)}</ul>
                </>
              )}
            </>
          )}
        </Bloco>
        <Bloco titulo="Sismos" erro={e.sismos}>{dados.sismos && <BlocoSismos sismos={dados.sismos} agora={agora} janela={janela} />}</Bloco>
        <Bloco titulo="Focos de incêndio" erro={e.fogo}><BlocoFogo fogo={dados.fogo} janela={janela} /></Bloco>
        <Bloco titulo="Rios e cheias" erro={e.rios}>
          {dados.rios ? <BlocoRios rios={dados.rios} janela={janela} /> : <div className="amb-na">Fora da rede de rios do modelo.</div>}
        </Bloco>
      </div>
      <div className="sub">Desastres pelo GDACS (perto = você dentro da área do evento ou a até 500 km); sismos pelo USGS; focos pela NASA FIRMS; rios pelo GloFAS (~5 km).</div>
    </div>
  );
}
