import { useEffect, useRef } from "react";
import { useLocal } from "../localizacao";
import { cls, type Estado, type Nivel } from "../tipos";
import { idAba } from "./VisaoGeral";

const REDE: Record<string, string> = { "0": "REDE ONLINE", "1": "REDE INSTÁVEL", "2": "REDE OFFLINE", null: "REDE SEM DADOS" };

// fuso do navegador do usuario (AGENTS.md, regra 6)
export const horaLocal = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit",
    minute: "2-digit" }).replace(",", "");

function Item({ id, codigo, nome, nivel, ativo }: { id: string; codigo: string; nome: string; nivel: Nivel; ativo: boolean }) {
  return (
    <a className={`item ${cls(nivel)}${ativo ? " ativo" : ""}`} href={`#${id}`} aria-current={ativo ? "page" : undefined}>
      <span className="sec">{codigo}</span>
      <span className="nome">{nome}</span>
      <i className="led" />
    </a>
  );
}

function SuaLocalizacao() {
  const loc = useLocal();
  // resposta malformada de /api/local (ex.: {} de uma copia antiga) nao pode derrubar o painel
  const local = loc.local && typeof loc.local.lat === "number" && typeof loc.local.lon === "number" ? loc.local : null;
  const origem =
    loc.fonte === "navegador"
      ? `navegador${loc.precisaoM ? ` · ±${Math.round(loc.precisaoM)} m` : ""}`
      : "posição padrão do .env";
  return (
    <div className="loc">
      <div className="sub">Sua localização</div>
      <div className="loc-val">{local ? (local.pais ? local.pais.nome : "fora das fronteiras conhecidas") : "…"}</div>
      {local && <div className="sub">{`${local.lat.toFixed(3)}, ${local.lon.toFixed(3)} · ${origem}`}</div>}
      {loc.fonte === "navegador" ? (
        <button type="button" onClick={loc.usarCasa}>Usar posição do .env</button>
      ) : (
        <button type="button" onClick={loc.usarNavegador} disabled={loc.buscando}>
          {loc.buscando ? "Localizando…" : "◎ Usar minha localização"}
        </button>
      )}
      {loc.erro && <div className="loc-erro">{loc.erro}</div>}
    </div>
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

  const { local } = useLocal();
  return (
    <nav className="lateral" aria-label="Setores">
      <div className="marca">
        SENTINELA <span>//</span>
        <br />
        {local?.pais?.codigo ?? "—"}
      </div>
      <SuaLocalizacao />
      <div className="itens" ref={itens}>
        <Item id="sec-00" codigo="00" nome="Visão geral" nivel={estado.geral} ativo={aba === "sec-00"} />
        {estado.setores.map((s) => (
          <Item key={s.chave} id={idAba(s.codigo)} codigo={s.codigo.slice(-2)} nome={s.titulo} nivel={s.nivel}
            ativo={aba === idAba(s.codigo)} />
        ))}
      </div>
      {/* Modo Rua: pagina leve para o celular fora de casa (crise/public/rua/); no Firebase (https) tem GPS e offline */}
      <a className="modo-rua" href="/crise/rua/">Estou fora de casa · Modo Rua</a>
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
