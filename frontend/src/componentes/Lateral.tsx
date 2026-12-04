import { useEffect, useRef, useState, type FormEvent } from "react";
import { buscarLugares } from "../api";
import { sair, type Eu } from "../conta";
import { useLocal } from "../localizacao";
import { cls, type Estado, type Nivel } from "../tipos";
import { semGps, type Lugar } from "../useLocalizacao";
import { idAba } from "./VisaoGeral";
import { ConferirCasa } from "./ConferirCasa";
import { EstadoChip } from "./Estado";
import { ICONE_DOMINIO, Icone, type NomeIcone } from "../icones";

const REDE: Record<string, string> = { "0": "Rede online", "1": "Rede instável", "2": "Rede offline", null: "Rede sem dados" };

// fuso do navegador do usuario (AGENTS.md, regra 6)
export const horaLocal = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit",
    minute: "2-digit" }).replace(",", "");

// o endereco continua #sec-NN (links salvos); na tela, so o nome do contexto
function Item({ id, nome, nivel, ativo, icone }: { id: string; nome: string; nivel: Nivel; ativo: boolean; icone: NomeIcone }) {
  return (
    <a className={`item ${cls(nivel)}${ativo ? " ativo" : ""}`} href={`#${id}`} aria-current={ativo ? "page" : undefined}>
      <Icone nome={icone} className="ic ic-item" />
      <span className="nome">{nome}</span>
      {nivel !== 0 && <EstadoChip nivel={nivel} className="item-selo" />}
    </a>
  );
}

/** Ver outro lugar: busca por texto (no backend, Nominatim/OSM, global) e lugares recentes. */
function OutroLugar() {
  const loc = useLocal();
  const [texto, setTexto] = useState("");
  const [achados, setAchados] = useState<Lugar[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const buscar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg("buscando…");
    setAchados(null);
    try {
      const l = await buscarLugares(texto);
      setAchados(l);
      setMsg(l.length ? null : "nada encontrado: tente cidade e estado ou país");
    } catch {
      setMsg("busca indisponível agora");
    }
  };
  const escolher = (l: Lugar) => { loc.escolherLugar(l); setAchados(null); setTexto(""); setMsg(null); };
  const recentes = loc.recentes.filter((r) => r.nome !== loc.lugar?.nome);
  return (
    <div className="loc-outro">
      <form className="loc-busca" onSubmit={buscar} role="search">
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ver outro lugar…"
          aria-label="Ver outro lugar" minLength={2} maxLength={120} required />
        <button type="submit"><Icone nome="busca" />buscar</button>
      </form>
      {msg && <div className="sub">{msg}</div>}
      {achados && achados.length > 0 && (
        <ul className="loc-lista">
          {achados.map((l) => <li key={`${l.lat},${l.lon}`}><button type="button" onClick={() => escolher(l)}>{l.nome}</button></li>)}
        </ul>
      )}
      {recentes.length > 0 && (
        <div className="loc-recentes"><span className="sub">Recentes:</span>
          {recentes.map((l) => <button key={l.nome} type="button" onClick={() => escolher(l)}>{l.nome.split(",")[0]}</button>)}
        </div>
      )}
    </div>
  );
}

/** Casa da pessoa (U2): definir pela busca ou pela posicao atual, ver e remover. Fica cifrada no servidor. */
function MinhaCasa() {
  const loc = useLocal();
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(""), [texto, setTexto] = useState("");
  const [achados, setAchados] = useState<Lugar[] | null>(null), [msg, setMsg] = useState<string | null>(null);
  // ponto a conferir no mapa antes de salvar (GPS ou resultado da busca): nenhum dos dois cai exatamente na casa
  const [conferir, setConferir] = useState<{ ponto: { lat: number; lon: number }; precisaoM: number | null } | null>(null);
  const estouEmCasa = async () => {
    setMsg("obtendo a posição pelo GPS…");
    try {
      const r = await loc.pedirPreciso();
      setConferir({ ponto: r.ponto, precisaoM: r.precisaoM }); setMsg(null);
    } catch (e) {
      if (loc.gps) { setConferir({ ponto: loc.gps, precisaoM: loc.precisaoM }); setMsg(null); }   // a leitura que o painel ja tinha
      else setMsg((e as Error).message);
    }
  };
  const salvar = async (p: { lat: number; lon: number }) => {
    setMsg("salvando…");
    try {
      const r = await fetch("/api/conta/casa", { method: "PUT", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ nome: nome.trim() || "Casa", lat: p.lat, lon: p.lon }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || `HTTP ${r.status}`);
      loc.definirCasa(j.casa);
      setEditando(false); setAchados(null); setTexto(""); setMsg(null); setConferir(null);
    } catch (e) { setMsg((e as Error).message); }
  };
  const buscar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg("buscando…");
    try { const l = await buscarLugares(texto); setAchados(l); setMsg(l.length ? null : "nada encontrado"); } catch { setMsg("busca indisponível agora"); }
  };
  const remover = async () => {
    if (!window.confirm("Remover sua casa? O histórico dela também sai.")) return;
    await fetch("/api/conta/casa", { method: "DELETE" });
    loc.definirCasa(null);
  };
  if (!editando) {
    return (
      <div className="loc-casa">
        <div className="sub">Minha casa</div>
        {loc.casa ? (
          <>
            <div className="loc-casa-nome">{loc.casa.nome}</div>
            <div className="loc-recentes">
              <button type="button" onClick={() => loc.escolherLugar({ nome: loc.casa!.nome, lat: loc.casa!.lat, lon: loc.casa!.lon, casa: true })}>Ver</button>
              <button type="button" onClick={() => { setNome(loc.casa!.nome); setEditando(true); }}>Mudar</button>
              <button type="button" onClick={remover}>Remover</button>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => { setNome("Casa"); setEditando(true); }}>Cadastrar minha casa</button>
        )}
      </div>
    );
  }
  if (conferir) {
    return (
      <div className="loc-casa">
        <ConferirCasa inicio={conferir.ponto} precisaoM={conferir.precisaoM} onSalvar={salvar} onVoltar={() => { setConferir(null); setMsg(null); }} />
        {msg && <div className="sub">{msg}</div>}
      </div>
    );
  }
  return (
    <div className="loc-casa">
      <div className="sub">Onde fica sua casa?</div>
      <input aria-label="Nome da casa" className="loc-casa-campo" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={40} placeholder="nome (ex.: Casa, Casa da mãe)" />
      {/* so com posicao precisa: no notebook/computador sem GPS a leitura e de internet e cai longe da casa */}
      {loc.disponivel && !semGps(loc.precisaoM) && <button type="button" onClick={estouEmCasa}>Estou em casa agora</button>}
      <form className="loc-busca" onSubmit={buscar} role="search">
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="CEP, endereço ou bairro…" aria-label="Endereço da casa" minLength={2} required />
        <button type="submit">buscar</button>
      </form>
      {achados && achados.length > 0 && (
        <ul className="loc-lista">{achados.map((l) => <li key={`${l.lat},${l.lon}`}><button type="button" onClick={() => { setConferir({ ponto: { lat: l.lat, lon: l.lon }, precisaoM: null }); setMsg(null); }}>{l.nome}</button></li>)}</ul>
      )}
      {msg && <div className="sub">{msg}</div>}
      <button type="button" onClick={() => { setEditando(false); setMsg(null); setAchados(null); }}>Cancelar</button>
      <div className="sub miudo">Fica cifrada no servidor. Serve para o histórico e, nas próximas versões, para alertas e Modo Rua.</div>
    </div>
  );
}

type Loc = ReturnType<typeof useLocal>;
// resposta malformada de /api/local (ex.: {} de uma copia antiga) nao pode derrubar o painel
const localValido = (loc: Loc) => (loc.local && typeof loc.local.lat === "number" && typeof loc.local.lon === "number" ? loc.local : null);
const nomeDoLugar = (loc: Loc) => {
  const local = localValido(loc);
  return loc.lugar ? loc.lugar.nome.split(",").slice(0, 2).join(",") : local ? (local.pais ? local.pais.nome : "fora das fronteiras conhecidas") : "…";
};

function SuaLocalizacao() {
  const loc = useLocal();
  const local = localValido(loc);
  const origem = loc.fonte === "casa" ? (loc.gps ? "sua casa (o navegador não dá posição precisa)" : "sua casa (sem localização do navegador)") : loc.fonte === "lugar" ? (loc.lugar?.casa ? "sua casa" : "lugar escolhido")
    : loc.fonte === "navegador" ? `navegador${loc.precisaoM ? ` · ±${Math.round(loc.precisaoM)} m` : ""}`
      : "posição aproximada (permita a localização)";
  const titulo = loc.fonte === "lugar" ? (loc.lugar?.casa ? "Vendo sua casa" : "Vendo outro lugar") : "Sua localização";
  const nome = nomeDoLugar(loc);
  return (
    <div className={`loc${loc.fonte === "lugar" ? " outro" : ""}`}>
      <div className="sub">{titulo}</div>
      <div className="loc-val">{nome}</div>
      {local && <div className="sub">{`${local.lat.toFixed(3)}, ${local.lon.toFixed(3)} · ${origem}`}</div>}
      {loc.fonte === "lugar" ? (
        <button type="button" onClick={loc.voltarParaMinha}><Icone nome="alvo" />Voltar para minha localização</button>
      ) : loc.fonte === "servidor" ? (
        <button type="button" onClick={loc.usarNavegador} disabled={loc.buscando}>
          <Icone nome="alvo" />{loc.buscando ? "Localizando…" : "Usar minha localização"}
        </button>
      ) : null}
      {loc.erro && loc.fonte !== "lugar" && <div className="loc-erro">{loc.erro}</div>}
      <OutroLugar />
      <MinhaCasa />
    </div>
  );
}

/** Local num cartao recolhido (so o nome e a origem): a navegacao vem primeiro. Abre sozinho quando pede acao: vendo outro
 *  lugar, posicao aproximada (falta permitir o navegador) ou erro; e no celular quando "detalhes" abre a lateral. */
function CartaoLocal({ forcar }: { forcar: boolean }) {
  const loc = useLocal();
  const pede = loc.fonte === "lugar" || loc.fonte === "servidor" || !!loc.erro;
  const [aberto, setAberto] = useState(pede || forcar);
  useEffect(() => { if (pede || forcar) setAberto(true); }, [pede, forcar]);
  const origem = loc.fonte === "navegador" ? "sua posição" : loc.fonte === "lugar" ? "outro lugar" : loc.fonte === "casa" ? "sua casa" : "posição aproximada";
  return (
    <details className={`loc-cartao${loc.fonte === "lugar" ? " outro" : ""}`} open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>
        <Icone nome="local" className="ic" />
        <span className="loc-cartao-nome">{nomeDoLugar(loc)}</span>
        <span className="loc-cartao-origem">{origem}</span>
      </summary>
      <SuaLocalizacao />
    </details>
  );
}

export function Lateral({ estado, aba, eu = null }: { estado: Estado; aba: string; eu?: Eu | null }) {
  const itens = useRef<HTMLDivElement>(null);
  const [aberta, setAberta] = useState(false);   // celular: localizacao, casa, conta e status so com "detalhes"

  // centraliza a aba ativa na barra horizontal do celular (no desktop nao ha rolagem)
  useEffect(() => {
    const b = itens.current;
    const a = b?.querySelector<HTMLElement>(".item.ativo");
    if (b && a) b.scrollLeft = a.offsetLeft - (b.clientWidth - a.offsetWidth) / 2;
  }, [aba]);

  const { local, fonte } = useLocal();
  const origemCurta = fonte === "navegador" ? "sua posição" : fonte === "lugar" ? "outro lugar" : fonte === "casa" ? "sua casa" : "posição aproximada";
  return (
    <nav className={`lateral${aberta ? " aberta" : ""}`} aria-label="Setores">
      <div className="lateral-topo">
        <div className="marca">
          Sentinela
          <span className="marca-pais">{local?.pais?.nome ?? "—"}<span className="marca-origem">{` · ${origemCurta}`}</span></span>
        </div>
        <button type="button" className="lateral-detalhes" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
          {aberta ? "fechar" : "detalhes"}
        </button>
      </div>
      <div className="itens" ref={itens}>
        <Item id="sec-00" nome="Visão geral" nivel={estado.geral} ativo={aba === "sec-00"} icone="escudo" />
        {estado.setores.map((s) => (
          <Item key={s.chave} id={idAba(s.codigo)} nome={s.titulo} nivel={s.nivel}
            ativo={aba === idAba(s.codigo)} icone={ICONE_DOMINIO[s.chave] ?? "info"} />
        ))}
      </div>
      {/* Modo Rua: pagina leve para o celular fora de casa (crise/public/rua/); no Firebase (https) tem GPS e offline */}
      <a className="modo-rua" href={eu ? "#modo-rua" : "/crise/rua/"}>Estou fora de casa · Modo Rua</a>
      <CartaoLocal forcar={aberta} />
      {eu && (
        <div className="conta-lateral">
          <span className="sub conta-usuario" aria-label="Usuário conectado">Usuário: <strong>{eu.login}</strong> · {eu.nome}</span>
          <span className="conta-acoes">
            <a href="#alertas">Alertas</a>
            {eu.admin && <a href="#pessoas">Pessoas</a>}
            {eu.admin && <a href="#instalacao">Instalação</a>}
            <button type="button" onClick={() => { void sair(); }}>Sair</button>
          </span>
        </div>
      )}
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
