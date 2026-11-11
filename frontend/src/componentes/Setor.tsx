import type { Periodico } from "../api";
import { cls, type Avisos, type MarCosta, type RiscosCard, type SaudeCard, type Setor as SetorT } from "../tipos";
import { MapaAereo } from "./MapaAereo";
import { PainelAvisos } from "./PainelAvisos";
import { PainelConectividade } from "./PainelConectividade";
import { PainelMar } from "./PainelMar";
import { PainelRiscos } from "./PainelRiscos";
import { PainelSaude } from "./PainelSaude";
import { Tag } from "./Tag";

const PROPRIOS = ["conectividade", "avisos", "saude", "riscos", "mar"]; // cards com painel proprio: a lista de texto vira reserva dentro dele

export function Setor({ setor, avisos, saude, riscos, mar }: {
  setor: SetorT; avisos?: Periodico<Avisos>; saude?: Periodico<SaudeCard>; riscos?: Periodico<RiscosCard>; mar?: Periodico<MarCosta>;
}) {
  return (
    <section className={`card ${cls(setor.nivel)}`} aria-labelledby={`tit-${setor.chave}`}>
      <h2>
        <span className="sec">{setor.codigo}</span>
        <span className="tit" id={`tit-${setor.chave}`}>{setor.titulo}</span>
        <Tag rotulo={setor.rotulo} />
      </h2>
      <p className="res">{setor.resumo}</p>
      {setor.radar && <MapaAereo foto={setor.radar} />}
      {setor.chave === "conectividade" && <PainelConectividade detalhes={setor.detalhes} />}
      {setor.chave === "avisos" && (
        <PainelAvisos dados={avisos?.dados ?? null} erro={avisos?.erro ?? null} detalhes={setor.detalhes} />
      )}
      {setor.chave === "saude" && <PainelSaude dados={saude?.dados ?? null} erro={saude?.erro ?? null} detalhes={setor.detalhes} />}
      {setor.chave === "riscos" && <PainelRiscos dados={riscos?.dados ?? null} erro={riscos?.erro ?? null} detalhes={setor.detalhes} />}
      {setor.chave === "mar" && <PainelMar dados={mar?.dados ?? null} erro={mar?.erro ?? null} detalhes={setor.detalhes} />}
      {!PROPRIOS.includes(setor.chave) && setor.detalhes.length > 0 && (
        <ul>
          {setor.detalhes.map((d, i) => (
            <li key={i}>
              {d.u && /^https?:\/\//i.test(d.u) ? (
                <a href={d.u} target="_blank" rel="noopener noreferrer">{d.t}</a>
              ) : (
                d.t
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
