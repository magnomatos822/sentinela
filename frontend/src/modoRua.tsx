// Meu Modo Rua (U4): o NAVEGADOR gera o par de chaves e cifra a privada com a senha da pessoa; o servidor recebe so a
// chave publica e a privada ja cifrada (nao conhece a senha). Formato lido por crise/public/cofre.js (abrirChaveV3).
import { useEffect, useState, type FormEvent } from "react";

// funciona com ArrayBuffer e Uint8Array de qualquer "realm" (instanceof falha entre iframe/worker/Node)
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)));
export const ITERACOES = 600_000;
export const SENHA_MIN = 12;

/** Par ECDH P-256; privada (pkcs8) cifrada com PBKDF2-SHA256(senha) + AES-256-GCM: iv(12) || cifra. */
export async function gerarChave(senha: string, iteracoes = ITERACOES, c: Crypto = globalThis.crypto) {
  const par = await c.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publica = await c.subtle.exportKey("raw", par.publicKey);
  const pkcs8 = await c.subtle.exportKey("pkcs8", par.privateKey);
  const sal = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
  const base = await c.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
  const k = await c.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteracoes }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const cifra = new Uint8Array(await c.subtle.encrypt({ name: "AES-GCM", iv }, k, pkcs8));
  const privada = new Uint8Array(12 + cifra.length);
  privada.set(iv); privada.set(cifra, 12);
  return { chave_publica: b64(publica), privada: b64(privada), sal: b64(sal), iter: iteracoes };
}

interface Estado { configurado: boolean; id_publico: string | null; criado?: string; pacote_pronto?: boolean; endereco?: string | null }

export function PaginaModoRua({ temCasa }: { temCasa: boolean }) {
  const [e, setE] = useState<Estado | null>(null);
  const [senha, setSenha] = useState(""), [senha2, setSenha2] = useState(""), [msg, setMsg] = useState<string | null>(null);
  const [trocando, setTrocando] = useState(false), [ocupado, setOcupado] = useState(false), [copiado, setCopiado] = useState(false);
  const carregar = () => fetch("/api/conta/modo-rua", { headers: { Accept: "application/json" } }).then((r) => r.json()).then(setE).catch(() => setMsg("não consegui consultar agora"));
  useEffect(() => { carregar(); }, []);
  const criar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (senha.length < SENHA_MIN) { setMsg(`a senha precisa de pelo menos ${SENHA_MIN} caracteres`); return; }
    if (senha !== senha2) { setMsg("as senhas não conferem"); return; }
    setOcupado(true); setMsg("gerando a chave neste navegador…");
    try {
      const corpo = await gerarChave(senha);
      const r = await fetch("/api/conta/modo-rua", { method: "PUT", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(corpo) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || `HTTP ${r.status}`);
      setE({ ...e, ...j }); setTrocando(false); setMsg("Pronto. Em alguns minutos o seu pacote é publicado.");
    } catch (x) { setMsg((x as Error).message); }
    finally { setOcupado(false); setSenha(""); setSenha2(""); }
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
          <p className="sub">Para abrir, o celular pede a senha do Modo Rua (pode lembrar no aparelho). O servidor não conhece essa senha: se esquecer, crie uma nova aqui.</p>
        </>
      )}
      {e && (!e.configurado || trocando) && (
        <form className="pessoas-convite" onSubmit={criar}>
          <p className="sub">{trocando ? "Uma senha nova gera uma chave nova: os celulares vão pedir a senha nova." : "Crie a senha que abre o seu Modo Rua no celular (a página de crise da sua casa, que funciona sem internet)."}</p>
          <input className="loc-casa-campo" aria-label="Senha do Modo Rua" type="password" autoComplete="new-password" placeholder={`senha (${SENHA_MIN}+ caracteres)`} value={senha} onChange={(x) => setSenha(x.target.value)} />
          <input className="loc-casa-campo" aria-label="Repita a senha do Modo Rua" type="password" autoComplete="new-password" placeholder="repita a senha" value={senha2} onChange={(x) => setSenha2(x.target.value)} />
          <p className="sub">Use uma senha diferente da do login e guarde fora do celular: ela não pode ser recuperada.</p>
          <button type="submit" disabled={ocupado}>{trocando ? "Trocar a senha" : "Criar meu Modo Rua"}</button>
        </form>
      )}
      {msg && <p className="sub" role="status">{msg}</p>}
    </section>
  );
}
