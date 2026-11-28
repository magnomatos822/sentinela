// Contas (U1): entrar, aceitar convite, sair e a pagina "Pessoas" (convites e membros, so administrador).
// A API exige login; 401 em qualquer consulta dispara EVENTO_SESSAO e o painel volta para a tela de entrar.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button, Paper, TextField } from "@mui/material";
import { ativarSePreciso } from "./modoRua";
import { lerDiario } from "./ciencia";
import { ROTULO } from "./tipos";

export const EVENTO_SESSAO = "sentinela:sessao";
const CHAVE_EU = "sentinela.eu";       // ultimo usuario, para abrir offline (as copias da API sao dele)
const CACHE_API = "sentinela-api-v1";  // copias de /api/* do service worker: apagadas ao sair (aparelho compartilhado)

export interface Eu { id: number; login: string; nome: string; admin: boolean }
export interface Convite { id: number; admin: boolean; criado: string; expira: string; link?: string }
export interface Membro { id: number; login: string; nome: string; admin: boolean; criado: string }

export async function pedir<T>(url: string, metodo = "GET", corpo?: unknown): Promise<T> {
  const r = await fetch(url, { method: metodo, credentials: "same-origin",
    headers: { Accept: "application/json", ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j && j.detail) || `HTTP ${r.status}`), { status: r.status });
  return j as T;
}

const lerEu = (): Eu | null => { try { return JSON.parse(localStorage.getItem(CHAVE_EU) || "null"); } catch { return null; } };
const gravarEu = (u: Eu | null) => { try { if (u) localStorage.setItem(CHAVE_EU, JSON.stringify(u)); else localStorage.removeItem(CHAVE_EU); } catch { /* privado */ } };

export async function sair() {
  try { await pedir("/api/conta/sair", "POST"); } catch { /* sem rede: limpa assim mesmo */ }
  gravarEu(null);
  try { await caches.delete(CACHE_API); } catch { /* sem Cache Storage */ }
  window.dispatchEvent(new CustomEvent(EVENTO_SESSAO));
}

/** Estado da conta: undefined = conferindo; null = precisa entrar. Offline usa o ultimo usuario deste aparelho. */
export function useConta() {
  const [eu, setEu] = useState<Eu | null | undefined>(undefined);
  const [senhaSessao, setSenhaSessao] = useState<string | null>(null);
  const conferir = useCallback(async () => {
    try {
      const u = await pedir<Eu>("/api/conta/eu");
      gravarEu(u);
      setEu(u);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401) { gravarEu(null); setEu(null); setSenhaSessao(null); } else setEu(lerEu());   // sem rede: segue com as copias
    }
  }, []);
  useEffect(() => {
    conferir();
    const voltar = () => conferir();
    window.addEventListener(EVENTO_SESSAO, voltar);
    return () => window.removeEventListener(EVENTO_SESSAO, voltar);
  }, [conferir]);
  return { eu, senhaSessao, conferir, entrou: (u: Eu, senha?: string) => { gravarEu(u); setEu(u); setSenhaSessao(senha || null); } };
}

function Cartao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="conta-fundo">
      <Paper component="form" className="conta-cartao" onSubmit={(e) => e.preventDefault()}>
        <div className="marca">Sentinela</div>
        <h1>{titulo}</h1>
        {children}
      </Paper>
    </div>
  );
}

export function Entrar({ onEntrou }: { onEntrou: (u: Eu, senha: string) => void }) {
  const [login, setLogin] = useState(""), [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null), [enviando, setEnviando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true); setErro(null);
    try {
      const u = await pedir<Eu>("/api/conta/entrar", "POST", { login, senha });
      void ativarSePreciso(senha);   // Modo Rua com a senha ainda na mao: o card nao pede de novo
      onEntrou(u, senha);
    }
    catch (x) { setErro((x as Error).message); }
    finally { setEnviando(false); setSenha(""); }
  };
  return (
    <Cartao titulo="Entrar">
      <p className="sub">Acesso só para convidados.</p>
      <TextField label="Login" placeholder="login" autoComplete="username" slotProps={{ htmlInput: { "aria-label": "Login" } }} value={login} onChange={(e) => setLogin(e.target.value)} required fullWidth />
      <TextField label="Senha" placeholder="senha" type="password" autoComplete="current-password" slotProps={{ htmlInput: { "aria-label": "Senha" } }} value={senha} onChange={(e) => setSenha(e.target.value)} required fullWidth />
      <Button type="submit" variant="contained" onClick={enviar} disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</Button>
      {erro && <p className="conta-erro" role="alert">{erro}</p>}
    </Cartao>
  );
}

export function AceitarConvite({ token, onEntrou }: { token: string; onEntrou: (u: Eu, senha: string) => void }) {
  const [valido, setValido] = useState<boolean | null>(null);
  const [nome, setNome] = useState(""), [login, setLogin] = useState(""), [senha, setSenha] = useState(""), [senha2, setSenha2] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => { pedir<{ valido: boolean }>(`/api/conta/convite/${encodeURIComponent(token)}`).then((r) => setValido(r.valido)).catch(() => setValido(false)); }, [token]);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (senha !== senha2) { setErro("as senhas não conferem"); return; }
    try {
      const u = await pedir<Eu>(`/api/conta/convite/${encodeURIComponent(token)}`, "POST", { login, nome, senha });
      window.history.replaceState(null, "", "/");
      void ativarSePreciso(senha);
      onEntrou(u, senha);
    } catch (x) { setErro((x as Error).message); }
  };
  if (valido === null) return <Cartao titulo="Convite"><p className="sub">Conferindo o convite…</p></Cartao>;
  if (!valido) return <Cartao titulo="Convite"><p className="conta-erro">Este convite não vale mais (vencido ou já usado). Peça um novo a quem convidou você.</p></Cartao>;
  return (
    <Cartao titulo="Criar sua conta">
      <p className="sub">Você foi convidado para o Sentinela. Escolha como entrar.</p>
      <input aria-label="Seu nome" placeholder="seu nome" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={60} />
      <input aria-label="Login" placeholder="login (ex.: maria)" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value.toLowerCase())} required />
      <input aria-label="Senha" placeholder="senha (10+ caracteres)" type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} required minLength={10} />
      <input aria-label="Repita a senha" placeholder="repita a senha" type="password" autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} required />
      <button type="submit" onClick={enviar}>Criar conta</button>
      {erro && <p className="conta-erro" role="alert">{erro}</p>}
    </Cartao>
  );
}

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

export function Pessoas({ eu }: { eu: Eu }) {
  const [membros, setMembros] = useState<Membro[]>([]), [convites, setConvites] = useState<Convite[]>([]);
  const [novo, setNovo] = useState<Convite | null>(null), [erro, setErro] = useState<string | null>(null), [copiado, setCopiado] = useState(false);
  const carregar = useCallback(async () => {
    try {
      setMembros((await pedir<{ usuarios: Membro[] }>("/api/conta/usuarios")).usuarios);
      setConvites((await pedir<{ convites: Convite[] }>("/api/conta/convites")).convites);
    } catch (x) { setErro((x as Error).message); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  const convidar = async () => { setCopiado(false); setNovo(await pedir<Convite>("/api/conta/convites", "POST", { admin: false })); carregar(); };
  const remover = async (m: Membro) => {
    if (!window.confirm(`Remover ${m.nome} (${m.login})? A pessoa perde o acesso na hora.`)) return;
    try { await pedir(`/api/conta/usuarios/${m.id}`, "DELETE"); carregar(); } catch (x) { setErro((x as Error).message); }
  };
  const cancelar = async (c: Convite) => { await pedir(`/api/conta/convites/${c.id}`, "DELETE"); carregar(); };
  const copiar = async () => { try { await navigator.clipboard.writeText(novo?.link || ""); setCopiado(true); } catch { /* sem area de transferencia */ } };
  return (
    <section className="card pessoas" aria-labelledby="tit-pessoas">
      <h2><span className="sec">ADM</span><span className="tit" id="tit-pessoas">Pessoas</span></h2>
      <p className="res"><a href="#sec-00">‹ Voltar ao painel</a></p>
      {erro && <p className="conta-erro" role="alert">{erro}</p>}
      <div className="pessoas-convite">
        <button type="button" onClick={convidar}>Convidar alguém</button>
        {novo?.link && (
          <div className="pessoas-link">
            <p className="sub">{`Envie este link para a pessoa (vale até ${data(novo.expira)}, uso único):`}</p>
            <code>{novo.link}</code>
            <button type="button" onClick={copiar}>{copiado ? "Copiado" : "Copiar link"}</button>
          </div>
        )}
      </div>
      <h3 className="amb-tit">Membros</h3>
      <ul className="pessoas-lista">
        {membros.map((m) => (
          <li key={m.id}>
            <span>{m.nome}<small className="fraco">{` · ${m.login}${m.admin ? " · administrador" : ""} · desde ${data(m.criado)}`}</small></span>
            {m.id !== eu.id && <button type="button" className="fraco-bt" onClick={() => remover(m)}>Remover</button>}
          </li>
        ))}
      </ul>
      {convites.length > 0 && (
        <>
          <h3 className="amb-tit">Convites pendentes</h3>
          <ul className="pessoas-lista">
            {convites.map((c) => (
              <li key={c.id}>
                <span>{`Criado em ${data(c.criado)}`}<small className="fraco">{` · vence ${data(c.expira)}`}</small></span>
                <button type="button" className="fraco-bt" onClick={() => cancelar(c)}>Cancelar</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="sub">Cada pessoa vê o painel pela posição dela. Casa, alertas e Modo Rua por pessoa chegam nas próximas fases.</p>
    </section>
  );
}

export interface Alertas { ativo: boolean; topico: string | null; nivel_min: number; link: string | null; ultimo_envio?: string | null }

/** Alertas no celular (U3): topico proprio no ntfy, avisa quando o nivel da casa sobe. */
/** Diario de mudancas de nivel da sua posicao (ciencia.ts), o mesmo da Visao geral: as ultimas 10. */
function DiarioRecente() {
  const entradas = lerDiario("minha").slice(-10).reverse();
  if (!entradas.length) return null;
  const quando = (t: number) => new Date(t).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "");
  return (
    <>
      <h3 className="amb-tit">Diário: últimas mudanças de nível</h3>
      <ol className="vg-diario-lista">
        {entradas.map((e, i) => <li key={`${e.t}-${i}`}><span className="vg-diario-hora">{quando(e.t)}</span>{`${e.titulo}: ${ROTULO[String(e.de)]} → ${ROTULO[String(e.para)]}`}</li>)}
      </ol>
      <p className="sub">Guardado só neste navegador, 7 dias, para a sua posição.</p>
    </>
  );
}

export function PaginaAlertas({ temCasa }: { temCasa: boolean }) {
  const [a, setA] = useState<Alertas | null>(null), [msg, setMsg] = useState<string | null>(null), [copiado, setCopiado] = useState(false);
  useEffect(() => { pedir<Alertas>("/api/conta/alertas").then(setA).catch((x) => setMsg((x as Error).message)); }, []);
  const acao = async (acao: string, extra: Record<string, unknown> = {}) => {
    setMsg(null);
    try {
      const r = await pedir<Alertas & { teste?: boolean }>("/api/conta/alertas", "POST", { acao, ...extra });
      setA(r);
      if (r.teste) setMsg("Teste enviado: confira o celular.");
    } catch (x) { setMsg((x as Error).message); }
  };
  const copiar = async () => { try { await navigator.clipboard.writeText(a?.topico || ""); setCopiado(true); } catch { /* sem area de transferencia */ } };
  return (
    <section className="card pessoas" aria-labelledby="tit-alertas">
      <h2><span className="sec">EU</span><span className="tit" id="tit-alertas">Alertas no celular</span></h2>
      <p className="res"><a href="#sec-00">‹ Voltar ao painel</a></p>
      {!temCasa && <p className="conta-erro">Cadastre sua casa em "Minha casa", na barra lateral: os alertas são do nível da sua casa.</p>}
      {a && !a.ativo && (
        <div className="pessoas-convite">
          <p className="sub">Receba um aviso no celular quando o nível da sua casa subir (e quando voltar ao normal). Usa o app gratuito ntfy, sem criar conta.</p>
          <button type="button" onClick={() => acao("ativar")}>Ativar alertas</button>
        </div>
      )}
      {a && a.ativo && a.topico && (
        <>
          <ol className="alertas-passos">
            <li>Instale o app <b>ntfy</b>: <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener noreferrer">Android</a> ·{" "}
              <a href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener noreferrer">iPhone</a> ·{" "}
              <a href="https://f-droid.org/packages/io.heckel.ntfy/" target="_blank" rel="noopener noreferrer">F-Droid</a>.</li>
            <li>No app, toque em <b>+</b> (assinar tópico) e cole este nome:
              <div className="pessoas-link"><code>{a.topico}</code><button type="button" onClick={copiar}>{copiado ? "Copiado" : "Copiar"}</button></div>
            </li>
            <li><button type="button" onClick={() => acao("teste")}>Enviar um teste</button></li>
          </ol>
          <h3 className="amb-tit">Avisar a partir de</h3>
          <div className="loc-recentes">
            {[[1, "Atenção"], [2, "Alerta"], [3, "Só perigo"]].map(([n, rotulo]) => (
              <button key={n} type="button" aria-pressed={a.nivel_min === n} className={a.nivel_min === n ? "ativo" : ""} onClick={() => acao("minimo", { nivel_min: n })}>{rotulo}</button>
            ))}
          </div>
          <h3 className="amb-tit">Mais</h3>
          <div className="loc-recentes">
            <button type="button" className="fraco-bt" onClick={() => { if (window.confirm("Trocar o nome do tópico? O celular precisa assinar o novo; o antigo para de receber.")) acao("trocar"); }}>Trocar o tópico</button>
            <button type="button" className="fraco-bt" onClick={() => acao("desativar")}>Desativar</button>
          </div>
          <p className="sub">Quem souber o nome do tópico recebe os mesmos avisos: não compartilhe. A mensagem passa pelo servidor público do ntfy e leva só o nome da sua casa, o nível e os assuntos (ex.: "Tempo"), nunca o endereço.</p>
        </>
      )}
      <DiarioRecente />
      {msg && <p className="sub" role="status">{msg}</p>}
    </section>
  );
}
