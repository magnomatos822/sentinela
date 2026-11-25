// Barra de abas do celular (ate 820 px; no desktop fica escondida pelo CSS e a barra lateral faz o papel):
// Visao geral · Atencao agora (o contexto de nivel mais alto) · Contextos (lista completa) · Modo Rua. Toque de 48 px.
import { useEffect, useState } from "react";
import { Icone } from "../icones";
import { ROTULO, cls, type Estado } from "../tipos";
import { idAba } from "./VisaoGeral";

/** O contexto que mais pede atencao (nivel >= 1; empate: o primeiro na ordem dos cards), ou null se tudo normal. */
export function maisAtencao(estado: Estado) {
  return estado.setores.reduce<Estado["setores"][number] | null>(
    (m, s) => ((s.nivel ?? 0) >= 1 && (!m || (s.nivel ?? 0) > (m.nivel ?? 0)) ? s : m), null);
}

export function BarraAbas({ estado, aba, modoRua }: { estado: Estado; aba: string; modoRua: string }) {
  const [aberto, setAberto] = useState(false);
  useEffect(() => setAberto(false), [aba]);   // escolheu um contexto: fecha a lista
  const atencao = maisAtencao(estado);
  const naAtencao = atencao && aba === idAba(atencao.codigo);
  return (
    <nav className="barra-abas" aria-label="Navegação">
      {aberto && (
        <div className="abas-lista" id="abas-lista">
          {estado.setores.map((s) => (
            <a key={s.chave} className={`abas-item ${cls(s.nivel)}${aba === idAba(s.codigo) ? " ativo" : ""}`} href={`#${idAba(s.codigo)}`}
              aria-current={aba === idAba(s.codigo) ? "page" : undefined}>
              <i className="led" /><span className="nome">{s.titulo}</span><span className="abas-nivel">{ROTULO[String(s.nivel)]}</span>
            </a>
          ))}
        </div>
      )}
      <a className={`aba ${cls(estado.geral)}${aba === "sec-00" ? " ativo" : ""}`} href="#sec-00" aria-current={aba === "sec-00" ? "page" : undefined}>
        <i className="led" /><span>Visão geral</span>
      </a>
      {atencao ? (
        <a className={`aba ${cls(atencao.nivel)}${naAtencao ? " ativo" : ""}`} href={`#${idAba(atencao.codigo)}`} aria-current={naAtencao ? "page" : undefined}
          aria-label={`Atenção agora: ${atencao.titulo}`}>
          <i className="led" /><span>{atencao.titulo}</span>
        </a>
      ) : (
        <span className="aba n0 aba-calma"><i className="led" /><span>Tudo normal</span></span>
      )}
      <button type="button" className={`aba${aberto ? " ativo" : ""}`} aria-expanded={aberto} aria-controls="abas-lista" onClick={() => setAberto(!aberto)}>
        <Icone nome="menu" className="ic aba-ic" /><span>Contextos</span>
      </button>
      <a className="aba aba-rua" href={modoRua}><Icone nome="seta" className="ic aba-ic" /><span>Modo Rua</span></a>
    </nav>
  );
}
