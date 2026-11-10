import { useEffect, useRef } from "react";
import { cls, type Estado, type Nivel } from "../tipos";
import { idAba } from "./VisaoGeral";

const REDE: Record<string, string> = { "0": "REDE ONLINE", "1": "REDE INSTÁVEL", "2": "REDE OFFLINE", null: "REDE SEM DADOS" };

export const horaLocal = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit",
    year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");

function Item({ id, codigo, nome, nivel, ativo }: { id: string; codigo: string; nome: string; nivel: Nivel; ativo: boolean }) {
  return (
    <a className={`item ${cls(nivel)}${ativo ? " ativo" : ""}`} href={`#${id}`} aria-current={ativo ? "page" : undefined}>
      <span className="sec">{codigo}</span>
      <span className="nome">{nome}</span>
      <i className="led" />
    </a>
  );
}

export function Lateral({ estado, aba }: { estado: Estado; aba: string }) {
  const itens = useRef<HTMLDivElement>(null);

  // centraliza a aba ativa na barra horizontal do celular (no desktop nao ha rolagem)
  useEffect(() => {
    const b = itens.current;
    const a = b?.querySelector<HTMLElement>(".item.ativo");
    if (b && a) b.scrollLeft = a.offsetLeft - (b.clientWidth - a.offsetWidth) / 2;
  }, [aba]);

  const { local } = estado;
  return (
    <nav className="lateral" aria-label="Setores">
      <div>
        <div className="marca">
          SENTINELA <span>//</span>
          <br />
          FORTALEZA
        </div>
        <div className="sub">
          LAT {local.lat.toFixed(4)} · LON {local.lon.toFixed(4)}
          <br />
          RAIO {local.raio_nm} NM
        </div>
      </div>
      <div className="itens" ref={itens}>
        <Item id="sec-00" codigo="00" nome="Visão geral" nivel={estado.geral} ativo={aba === "sec-00"} />
        {estado.setores.map((s) => (
          <Item key={s.chave} id={idAba(s.codigo)} codigo={s.codigo.slice(-2)} nome={s.titulo} nivel={s.nivel}
            ativo={aba === idAba(s.codigo)} />
        ))}
      </div>
      <div className={`status ${cls(estado.rede)}`}>
        <span className="dot" />
        {REDE[String(estado.rede)]}
        <div className="sub">
          Última varredura
          <br />
          {horaLocal(estado.atualizado_em)} (horário local)
        </div>
      </div>
    </nav>
  );
}
