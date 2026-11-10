import { ROTULO, cls, type Nivel } from "../tipos";

export function FaixaAmeaca({ nivel }: { nivel: Nivel }) {
  return (
    <div className={`geral ${cls(nivel)}`} role="status">
      <div>
        <div className="rot">NÍVEL DE AMEAÇA</div>
        <div className="val">{ROTULO[String(nivel)]}</div>
      </div>
      <div className="medidor" aria-hidden="true">
        <i className="s0" />
        <i className="s1" />
        <i className="s2" />
      </div>
    </div>
  );
}
