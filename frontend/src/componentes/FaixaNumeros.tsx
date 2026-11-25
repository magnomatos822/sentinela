// Faixa de numeros de destaque no topo do card (faixas.ts): rotulo pequeno, valor em --fs-6, unidade e uma linha de detalhe.
// Cor so para estado: o numero so ganha forma, palavra e borda do nivel quando o backend ja deu o nivel daquele bloco.
import { IconeNivel } from "../icones";
import type { Faixa } from "../faixas";
import { ROTULO, cls } from "../tipos";

export function FaixaNumeros({ faixa }: { faixa: Faixa | null }) {
  if (!faixa) return null;
  if (!faixa.numeros.length) return faixa.aviso ? <p className="faixa-numeros-aviso">{faixa.aviso}</p> : null;
  return (
    <dl className="faixa-numeros" aria-label="Números do momento">
      {faixa.numeros.map((n) => {
        const anormal = (n.nivel ?? 0) >= 1;
        return (
          <div key={n.rotulo} className={`num-peca${anormal ? ` ${cls(n.nivel!)} anormal` : ""}${n.valor.length > 7 ? " longo" : ""}`}>
            <dt className="num-rot">{n.rotulo}</dt>
            <dd className="num-val">
              {n.prefixo && <span className="num-un">{n.prefixo}</span>}{n.valor}{n.unidade && <span className="num-un">{n.unidade}</span>}
            </dd>
            {(n.detalhe || anormal) && (
              <dd className="num-det">
                {anormal && <span className="num-nivel"><IconeNivel nivel={n.nivel!} />{ROTULO[String(n.nivel)]}</span>}
                {n.detalhe}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}
