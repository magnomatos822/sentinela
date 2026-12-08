// Meu Modo Rua (U4): o NAVEGADOR gera o par de chaves e cifra a privada com a senha da conta; o servidor recebe so a
// chave publica e a privada ja cifrada (nao conhece a senha). Formato lido por crise/public/cofre.js (abrirChaveV4).
import { useEffect, useState, type FormEvent } from "react";

// funciona com ArrayBuffer e Uint8Array de qualquer "realm" (instanceof falha entre iframe/worker/Node)
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
export const ITERACOES = 600_000;
export const SENHA_MIN = 10;

const de64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
/** AAD da privada cifrada (igual a cofre.js, AAD_ASSINATURA): prende a ela a chave publica do servidor que assina os
 * pacotes. O celular so abre a privada com a mesma chave do servidor que estava aqui: trocar a chave em chave.json, no
 * Firebase, faz a senha certa nao abrir (backend/app/pacotes.py, docstring). */
export const AAD_ASSINATURA = "sentinela-v4-chave-do-servidor:";
const aad = (assinatura: string) => {
  const p = new TextEncoder().encode(AAD_ASSINATURA), k = de64(assinatura), s = new Uint8Array(p.length + k.length);
  s.set(p); s.set(k, p.length);
  return s;
};

async function chaveDaSenha(senha: string, sal: Uint8Array, iteracoes: number, uso: KeyUsage, c: Crypto) {
  const base = await c.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
  return c.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: sal as BufferSource, iterations: iteracoes }, base,
    { name: "AES-GCM", length: 256 }, false, [uso]);
}

/** privada (pkcs8) cifrada com PBKDF2-SHA256(senha) + AES-256-GCM (AAD = chave do servidor, se houver): iv(12) || cifra. */
async function cifrarPrivada(pkcs8: ArrayBuffer, senha: string, iteracoes: number, c: Crypto, assinatura: string | null) {
  const sal = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
  const k = await chaveDaSenha(senha, sal, iteracoes, "encrypt", c);
  const cifra = new Uint8Array(await c.subtle.encrypt({ name: "AES-GCM", iv, ...(assinatura ? { additionalData: aad(assinatura) } : {}) }, k, pkcs8));
  const privada = new Uint8Array(12 + cifra.length);
  privada.set(iv); privada.set(cifra, 12);
  return { privada: b64(privada), sal: b64(sal), iter: iteracoes, ...(assinatura ? { assinatura } : {}) };
}

/** Par ECDH P-256; privada cifrada com a senha e presa a chave de assinatura do servidor (`assinatura`, base64). */
export async function gerarChave(senha: string, iteracoes = ITERACOES, c: Crypto = globalThis.crypto, assinatura: string | null = null) {
  const par = await c.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publica = await c.subtle.exportKey("raw", par.publicKey);
  const pkcs8 = await c.subtle.exportKey("pkcs8", par.privateKey);
  return { chave_publica: b64(publica), ...(await cifrarPrivada(pkcs8, senha, iteracoes, c, assinatura)) };
}

interface ChaveJson { v: number; iter: number; sal: string; privada: string; publica: string; assinatura?: string }

/** Conta anterior a assinatura: abre a privada guardada com a senha e cifra de novo, presa a chave do servidor. O par
 * de chaves e o mesmo (a chave lembrada no celular continua valendo); so muda o envelope. */
export async function renovarAssinatura(senha: string, chave: ChaveJson, assinatura: string, iteracoes = ITERACOES,
  c: Crypto = globalThis.crypto) {
  const emb = de64(chave.privada);
  const k = await chaveDaSenha(senha, de64(chave.sal), chave.iter, "decrypt", c);
  const pkcs8 = await c.subtle.decrypt({ name: "AES-GCM", iv: emb.slice(0, 12), ...(chave.assinatura ? { additionalData: aad(chave.assinatura) } : {}) },
    k, emb.slice(12));
  return { chave_publica: chave.publica, ...(await cifrarPrivada(pkcs8, senha, Math.max(iteracoes, chave.iter), c, assinatura)) };
}

interface Estado { configurado: boolean; id_publico: string | null; criado?: string; pacote_pronto?: boolean; endereco?: string | null;
  assinatura?: string; assinada?: boolean }

const JSON_PUT = { method: "PUT", headers: { "Content-Type": "application/json", Accept: "application/json" } };

/** Ativa o Modo Rua no momento do login, quando a senha ainda esta na mao: gera o par de chaves neste navegador e
 * manda a privada ja cifrada. Assim a pagina #modo-rua nao pede a senha de novo (ela so existe na memoria da sessao
 * ate o primeiro reload; depois, so o cookie, que nao revela a senha). Conta ja ativada mas sem assinatura (anterior a
 * ela, ou servidor reinstalado com chave nova): renova o envelope da privada. Falha e silenciosa: sem rede ou
 * navegador sem WebCrypto, a propria pagina #modo-rua continua sendo o caminho manual. */
export async function ativarSePreciso(senha: string, fetch_ = fetch, iteracoes = ITERACOES): Promise<void> {
  try {
    const g = await fetch_("/api/conta/modo-rua", { headers: { Accept: "application/json" } });
    const e = (await g.json().catch(() => ({}))) as Partial<Estado>;
    if (!g.ok) return;
    if (!e.configurado) {
      const corpo = await gerarChave(senha, iteracoes, globalThis.crypto, e.assinatura ?? null);
      await fetch_("/api/conta/modo-rua", { ...JSON_PUT, body: JSON.stringify(corpo) });
      return;
    }
    if (e.assinada || !e.assinatura || !e.id_publico) return;
    const r = await fetch_(`/api/pacote/${e.id_publico}/chave.json`, { headers: { Accept: "application/json" } });
    if (!r.ok) return;   // pacote ainda nao montado: tenta no proximo login
    const corpo = await renovarAssinatura(senha, (await r.json()) as ChaveJson, e.assinatura, iteracoes);
    await fetch_("/api/conta/modo-rua", { ...JSON_PUT, body: JSON.stringify(corpo) });
  } catch { /* login nao pode falhar por causa do Modo Rua */ }
}

export function PaginaModoRua({ temCasa, senhaConta = null }: { temCasa: boolean; senhaConta?: string | null }) {
  const [e, setE] = useState<Estado | null>(null);
  const [senhaManual, setSenhaManual] = useState(""), [msg, setMsg] = useState<string | null>(null);
  const [trocando, setTrocando] = useState(false), [ocupado, setOcupado] = useState(false), [copiado, setCopiado] = useState(false);
  const carregar = () => fetch("/api/conta/modo-rua", { headers: { Accept: "application/json" } }).then((r) => r.json()).then(setE).catch(() => setMsg("não consegui consultar agora"));
  useEffect(() => { carregar(); }, []);
  const criar = async (ev: FormEvent) => {
    ev.preventDefault();
    const senha = senhaConta || senhaManual;
    if (senha.length < SENHA_MIN) { setMsg(`a senha da conta precisa de pelo menos ${SENHA_MIN} caracteres`); return; }
    setOcupado(true); setMsg("gerando a chave neste navegador…");
    try {
      const corpo = await gerarChave(senha, ITERACOES, globalThis.crypto, e?.assinatura ?? null);
      const r = await fetch("/api/conta/modo-rua", { method: "PUT", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(corpo) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || `HTTP ${r.status}`);
      setE({ ...e, ...j }); setTrocando(false); setMsg("Pronto. Em alguns minutos o seu pacote é publicado.");
    } catch (x) { setMsg((x as Error).message); }
    finally { setOcupado(false); setSenhaManual(""); }
  };
  const link = e?.id_publico && e.endereco ? `${e.endereco}/rua/?u=${e.id_publico}` : null;
  const local = e?.id_publico ? `/crise/rua/?u=${e.id_publico}` : null;
  const copiar = async () => { try { await navigator.clipboard.writeText(link || ""); setCopiado(true); } catch { /* sem area de transferencia */ } };
  return (
    <section className="card pessoas" aria-labelledby="tit-modo-rua">
      <h2><span className="sec">EU</span><span className="tit" id="tit-modo-rua">Meu Modo Rua</span></h2>
      <p className="res"><a href="#sec-00">‹ Voltar ao painel</a></p>
      {!temCasa && <p className="conta-erro">Cadastre sua casa em "Minha casa", na barra lateral: o Modo Rua leva o retrato da sua casa.</p>}
      {e && e.configurado && !trocando && (
        <>
          <p className="sub">{e.pacote_pronto ? "Seu pacote está pronto e é atualizado a cada ciclo." : "Seu pacote será montado no próximo ciclo (até 30 min)."}</p>
          {link && (
            <div className="pessoas-link">
              <p className="sub">Abra este link no celular uma vez, com internet, e adicione à tela inicial:</p>
              <code>{link}</code>
              <button type="button" onClick={copiar}>{copiado ? "Copiado" : "Copiar link"}</button>
            </div>
          )}
          <div className="loc-recentes">
            {local && <a className="conta-botao" href={local}>Abrir aqui</a>}
            <button type="button" className="fraco-bt" onClick={() => { setTrocando(true); setMsg(null); }}>Trocar a senha</button>
          </div>
          <p className="sub">Para abrir, o celular pede a mesma senha da sua conta (pode lembrar a chave no aparelho). O servidor não conhece essa senha.</p>
        </>
      )}
      {e && (!e.configurado || trocando) && (
        <form className="pessoas-convite" onSubmit={criar}>
          <p className="sub">{trocando ? "A chave será refeita com a senha atual da sua conta." : "O Modo Rua usa a senha da sua conta e funciona no celular mesmo sem internet."}</p>
          {!senhaConta && <input className="loc-casa-campo" aria-label="Senha da conta" type="password" autoComplete="current-password" placeholder={`senha da conta (${SENHA_MIN}+ caracteres)`} value={senhaManual} onChange={(x) => setSenhaManual(x.target.value)} />}
          <button type="submit" disabled={ocupado}>{trocando ? "Refazer Modo Rua" : "Ativar meu Modo Rua"}</button>
        </form>
      )}
      {msg && <p className="sub" role="status">{msg}</p>}
    </section>
  );
}
