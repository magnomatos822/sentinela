import { cls, type Setor as SetorT } from "../tipos";
import { MapaAereo } from "./MapaAereo";
import { PainelConectividade } from "./PainelConectividade";
import { Tag } from "./Tag";

export function Setor({ setor }: { setor: SetorT }) {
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
      {setor.chave !== "conectividade" && setor.detalhes.length > 0 && (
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
