// O que e medido na costa, no card Mar e costa: nivel do mar no marégrafo mais proximo (medido x previsto) e tsunami
// (mensagens dos centros oficiais e DART do mesmo oceano). So contexto: nenhum dos dois muda o nivel do card.
import type { HoraMar, Maregrafo, TsunamiBloco } from "../tipos";
import { Bloco } from "./blocosAmbiente";
import { SerieTempo } from "./SerieTempo";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const diaHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "");
const km = (v: number) => `${v.toLocaleString("pt-BR")} km`;
const metros = (v: number) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;
const ATRASO_MIN = 10; // espelha MAR_ATRASO_MIN_MIN (backend/app/config.py)

/** Horario da mare medida x modelo: so medidas que resistem ao erro de horario do modelo (app/maregrafos.py). */
function Horario({ m }: { m: Maregrafo }) {
  if (m.atraso_min == null) {
    return <div className="fraco">{`Ainda sem horas suficientes para comparar com a maré prevista (${m.comparadas_h ?? 0} de 18).`}</div>;
  }
  if (!m.encaixe_bom) return <div className="fraco">As curvas medida e prevista não se encaixam bem hoje: os horários do modelo ficam sem correção.</div>;
  if (Math.abs(m.atraso_min) < ATRASO_MIN) return <p className="mar-dif">{`A maré medida está no horário previsto (diferença menor que ${ATRASO_MIN} min).`}</p>;
  return (
    <>
      <p className="mar-dif">{`Pelo marégrafo, a maré está chegando ~${Math.abs(m.atraso_min)} min ${m.atraso_min > 0 ? "depois" : "antes"} do horário previsto.`}</p>
      {m.mares_corrigidas && m.mares_corrigidas.length > 0 && (
        <ul className="mar-corrigidas">
          {m.mares_corrigidas.map((c) => (
            <li key={c.modelo}>{`${c.tipo === "alta" ? "Preamar" : "Baixa-mar"} provável às ${hora(c.provavel)}`}
              <span className="fraco">{` (modelo: ${hora(c.modelo)})`}</span></li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Medido x previsto como variacao em torno da media de cada serie nas horas em comum (os zeros sao diferentes). */
export function emTornoDaMedia(medido: { t: number; v: number }[], previsto: { t: number; v: number | null }[]) {
  const prev = new Map(previsto.filter((p) => p.v != null).map((p) => [p.t, p.v as number]));
  const comuns = medido.filter((p) => prev.has(p.t));
  if (comuns.length < 2) return null;
  const mo = comuns.reduce((s, p) => s + p.v, 0) / comuns.length;
  const mp = comuns.reduce((s, p) => s + prev.get(p.t)!, 0) / comuns.length;
  return {
    medido: medido.map((p) => ({ t: p.t, v: p.v - mo })),
    // so o periodo com medicao: o futuro do modelo ja esta no grafico de mare do card
    previsto: previsto.filter((p) => p.v != null && p.t >= comuns[0].t && p.t <= medido[medido.length - 1].t).map((p) => ({ t: p.t, v: (p.v as number) - mp })),
  };
}

export function BlocoMaregrafo({ m, serie, agora }: { m: Maregrafo; serie: HoraMar[]; agora: number }) {
  if (m.erro && !m.estacao) return <Bloco titulo="Nível do mar medido" erro={m.erro}><span /></Bloco>;
  if (!m.cobertura) {
    return (
      <Bloco titulo="Nível do mar medido">
        <div className="amb-na">{`Nenhum marégrafo aberto a até ${m.raio_km ?? 50} km: a maré acima é só a do modelo.`}</div>
      </Bloco>
    );
  }
  const e = m.estacao!;
  const curva = m.serie?.length
    ? emTornoDaMedia(m.serie.map((p) => ({ t: Date.parse(p.t), v: p.nivel })), serie.map((p) => ({ t: Date.parse(p.t), v: p.mare })))
    : null;
  return (
    <Bloco titulo="Nível do mar medido" classe="mar-maregrafo">
      <div className="sub">
        {`Marégrafo ${e.nome}, a ${km(e.km)}`}{m.ultimo && ` · última leitura ${hora(m.ultimo.t)}`}
      </div>
      {m.erro ? <div className="amb-fora">{`Leitura indisponível (${m.erro}).`}</div> : <Horario m={m} />}
      {m.amplitude_medida != null && (
        <div className="fraco">{`Amplitude nas últimas 24 h: medida ${metros(m.amplitude_medida)}`}
          {m.amplitude_prevista != null && ` · prevista ${metros(m.amplitude_prevista)}`}</div>
      )}
      {curva && (
        <SerieTempo titulo="Medido x previsto (variação em torno da média, m)" agora={agora} unidade="m" altura={150}
          series={[{ nome: "Medido", classe: "s-principal", pontos: curva.medido }, { nome: "Previsto", classe: "s-secundaria", pontos: curva.previsto }]} />
      )}
      <div className="fraco">Só contexto: medido x previsto não muda o nível (não há limiar oficial). Elevação persistente do nível médio não aparece aqui.</div>
    </Bloco>
  );
}

export function BlocoTsunami({ t }: { t: TsunamiBloco }) {
  const fora = Object.keys(t.erros);
  const evento = t.dart.filter((d) => d.evento);
  return (
    <Bloco titulo="Tsunami" classe="mar-tsunami">
      {t.mensagens.length ? (
        <ul className="mar-tsu-msgs">
          {t.mensagens.map((m) => (
            <li key={`${m.centro}-${m.t}-${m.regiao}`}>
              <b>{m.categoria}</b>{` · ${m.regiao}${m.magnitude != null ? ` · magnitude ${m.magnitude.toLocaleString("pt-BR")}` : ""}`}
              <span className="fraco">{` · ${diaHora(m.t)} · a ${km(m.km)} de você · ${m.centro}`}</span>
              {m.link && <> <a href={m.link} target="_blank" rel="noopener noreferrer">boletim</a></>}
            </li>
          ))}
        </ul>
      ) : <div className="amb-txt">Nenhuma mensagem dos centros oficiais (NTWC e PTWC, da NOAA) nas últimas 24 h.</div>}
      {t.dart.length > 0 && (
        <div className={`sub${evento.length ? " mar-tsu-evento" : ""}`}>
          {evento.length ? `Em modo evento (onda anômala no fundo do oceano): ${evento.map((d) => `DART ${d.id}`).join(", ")}. ` : ""}
          {`DART mais próximas no ${t.bacia}: `}
          {t.dart.map((d) => `${d.id} a ${km(d.km)}${d.erro ? " (sem leitura)" : d.evento ? " (modo evento)" : ""}`).join(" · ")}
          {!evento.length && t.dart.every((d) => !d.erro) && " · todas em modo normal."}
        </div>
      )}
      {fora.length > 0 && <div className="amb-fora">{`Fora do ar: ${fora.join(", ")}.`}</div>}
      <div className="fraco">O nível de tsunami vem dos alertas oficiais e do GDACS (card Riscos naturais); aqui é a observação.</div>
    </Bloco>
  );
}
