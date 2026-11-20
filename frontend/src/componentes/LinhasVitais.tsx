// Linhas vitais (FEMA) em grade fixa: a mesma funcao sempre no mesmo lugar (memoria espacial, ISA-101). Cada quadro tem
// icone, nome, estado com forma, uma frase e o selo de dado velho; o quadro inteiro leva ao card de detalhe.
import { Icone } from "../icones";
import { cls } from "../tipos";
import type { LinhaVital } from "../vitais";
import { EstadoChip, SeloFrescor } from "./Estado";

export function LinhasVitais({ linhas, ancora }: { linhas: LinhaVital[]; ancora: (k: string) => string | null }) {
  return (
    <section className="vg-vitais" aria-label="Linhas vitais">
      <h3 className="amb-tit">Linhas vitais</h3>
      <div className="vg-vitais-grade">
        {linhas.map((l) => {
          const href = l.card ? ancora(l.card) : null;
          const conteudo = (
            <>
              <span className="vg-vital-cab">
                <Icone nome={l.icone} className="ic ic-vital" />
                <span className="vg-vital-nome">{l.titulo}</span>
              </span>
              <EstadoChip nivel={l.nivel} rotulo={l.semFonte ? "Sem fonte" : undefined} />
              <span className="vg-vital-frase">{l.frase}</span>
              {l.frescor && <SeloFrescor f={l.frescor} />}
            </>
          );
          const classe = `vg-vital ${cls(l.nivel)}${l.semFonte ? " sem-fonte" : ""}`;
          return href
            ? <a key={l.chave} className={classe} href={href} title={l.fontes.length ? `Fontes: ${l.fontes.join(", ")}` : undefined}>{conteudo}</a>
            : <div key={l.chave} className={classe}>{conteudo}</div>;
        })}
      </div>
    </section>
  );
}
