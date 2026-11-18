// Barra de status do topo: nivel geral (Chip com a palavra) e quais dominios estao fora do normal.
import { cls, type Nivel, type Setor } from "../tipos";
import { EstadoChip } from "./Estado";

export function FaixaAmeaca({ nivel, setores = [] }: { nivel: Nivel; setores?: Setor[] }) {
  const fora = setores.filter((s) => (s.nivel ?? 0) > 0).sort((a, b) => (b.nivel ?? 0) - (a.nivel ?? 0));
  return (
    <div className={`geral ${cls(nivel)}`} role="status">
      <span className="rot">Nível geral</span>
      <EstadoChip nivel={nivel} grande />
      <span className="geral-resumo">
        {fora.length ? `${fora.length} domínio(s) fora do normal: ${fora.map((s) => s.titulo).join(", ")}.` : "Todos os domínios dentro do normal."}
      </span>
    </div>
  );
}
