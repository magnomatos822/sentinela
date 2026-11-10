import { cls, type Setor } from "../tipos";
import { Tag } from "./Tag";

export function VisaoGeral({ setores }: { setores: Setor[] }) {
  return (
    <section className="visao" aria-labelledby="tit-visao">
      <h2 id="tit-visao">
        <span className="sec">SEC-00</span> Visão geral
      </h2>
      <div className="resumo">
        {setores.map((s) => (
          <a key={s.chave} className={`mini ${cls(s.nivel)}`} href={`#${idAba(s.codigo)}`}>
            <span className="cab">
              <span className="sec">{s.codigo}</span>
              <span className="tit">{s.titulo}</span>
              <Tag rotulo={s.rotulo} />
            </span>
            <span className="res">{s.resumo}</span>
          </a>
        ))}
      </div>
    </section>
  );
}

/** "SEC-06" -> "sec-06" */
export const idAba = (codigo: string) => codigo.toLowerCase();
