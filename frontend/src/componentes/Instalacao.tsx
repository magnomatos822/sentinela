// Pagina Instalacao (#instalacao, so administrador): configuracao deste Sentinela que nao e segredo, gravada no banco
// por cima do padrao da instalacao (backend/app/instalacao.py). O backend le na inicializacao: salvar so grava, e
// "Aplicar agora" reinicia o backend. Segredos (chaves, senhas, credenciais) nunca passam por aqui.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { pedir } from "../conta";

export interface CampoInstalacao {
  chave: string; rotulo: string; ajuda: string; tipo: "texto" | "numero"; inteiro: boolean;
  minimo: number | null; maximo: number | null;
  padrao: string | number; em_uso: string | number; salvo: string | number | null;
  atualizado: string | null; por: string | null; pendente: boolean;
}
interface Resposta { campos: CampoInstalacao[]; pendente: boolean }

/** Valor como a pessoa le e digita: numero com virgula decimal; texto vazio vira "(vazio)" so na exibicao. */
export const mostrar = (v: string | number | null | undefined) =>
  v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v;
const exibir = (v: string | number) => (v === "" ? "(vazio)" : mostrar(v));

/** O que vai no PUT: so os campos que a pessoa mudou em relacao ao que vale depois de reiniciar (salvo ou padrao). */
export function mudancas(campos: CampoInstalacao[], form: Record<string, string>): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const c of campos) {
    const atual = mostrar(c.salvo ?? c.padrao);
    const novo = (form[c.chave] ?? atual).trim();
    if (novo !== atual) saida[c.chave] = novo;
  }
  return saida;
}

/** Espera o backend voltar depois de reiniciar (healthcheck livre de login). */
async function esperarVoltar(tentativas = 40, passoMs = 1500): Promise<boolean> {
  await new Promise((ok) => setTimeout(ok, 2000));
  for (let i = 0; i < tentativas; i++) {
    try { if ((await fetch("/api/saude", { cache: "no-store" })).ok) return true; } catch { /* ainda fora */ }
    await new Promise((ok) => setTimeout(ok, passoMs));
  }
  return false;
}

export function PaginaInstalacao() {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null), [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const aplicar = (r: Resposta) => { setDados(r); setForm(Object.fromEntries(r.campos.map((c) => [c.chave, mostrar(c.salvo ?? c.padrao)]))); };
  const carregar = useCallback(async () => {
    try { aplicar(await pedir<Resposta>("/api/instalacao")); setErro(null); } catch (x) { setErro((x as Error).message); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const salvar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!dados) return;
    const valores = mudancas(dados.campos, form);
    if (!Object.keys(valores).length) { setAviso("Nada mudou."); return; }
    setOcupado(true); setErro(null); setAviso(null);
    try {
      aplicar(await pedir<Resposta>("/api/instalacao", "PUT", { valores }));
      setAviso("Salvo. Passa a valer quando o backend reiniciar.");
    } catch (x) { setErro((x as Error).message); }
    setOcupado(false);
  };
  const padrao = async (c: CampoInstalacao) => {
    const par = c.chave === "CASA_LAT" || c.chave === "CASA_LON" ? ["CASA_LAT", "CASA_LON"] : [c.chave];   // andam juntas
    try { aplicar(await pedir<Resposta>("/api/instalacao/padrao", "POST", { chaves: par })); setAviso("Voltou ao padrão. Passa a valer quando o backend reiniciar."); }
    catch (x) { setErro((x as Error).message); }
  };
  const reiniciar = async () => {
    if (!window.confirm("Reiniciar o backend agora? O painel fica fora do ar por alguns segundos e a coleta daquele instante pode se perder.")) return;
    setOcupado(true); setErro(null); setAviso("Reiniciando o backend…");
    try {
      await pedir("/api/instalacao/reiniciar", "POST");
      setAviso((await esperarVoltar()) ? "Backend reiniciado: a configuração nova está em uso." : "O backend ainda não voltou. Confira o servidor.");
      await carregar();
    } catch (x) { setErro((x as Error).message); setAviso(null); }
    setOcupado(false);
  };

  return (
    <section className="card pessoas instalacao" aria-labelledby="tit-instalacao">
      <h2><span className="sec">ADM</span><span className="tit" id="tit-instalacao">Instalação</span></h2>
      <p className="res"><a href="#sec-00">‹ Voltar ao painel</a></p>
      <p className="sub">
        Configuração deste Sentinela que não é segredo. Fica no banco e vai nas cópias do HD e do Drive. Senhas, chaves de
        acesso e o que o servidor de publicação usa continuam fora daqui, no arquivo de configuração do servidor.
      </p>
      {erro && <p className="conta-erro" role="alert">{erro}</p>}
      {aviso && <p className="sub" role="status">{aviso}</p>}
      {dados?.pendente && (
        <div className="instalacao-pendente">
          <span>Há mudança salva que ainda não está em uso.</span>
          <button type="button" onClick={reiniciar} disabled={ocupado}>Aplicar agora (reinicia o backend)</button>
        </div>
      )}
      {dados && (
        <form className="instalacao-form" onSubmit={salvar}>
          {dados.campos.map((c) => (
            <div key={c.chave} className="instalacao-campo">
              <label htmlFor={`inst-${c.chave}`}>{c.rotulo}</label>
              <input id={`inst-${c.chave}`} value={form[c.chave] ?? ""} inputMode={c.tipo === "numero" ? "decimal" : undefined}
                onChange={(e) => setForm({ ...form, [c.chave]: e.target.value })} disabled={ocupado}
                placeholder={c.tipo === "numero" ? `${mostrar(c.minimo)} a ${mostrar(c.maximo)}` : undefined} />
              <small className="fraco">{c.ajuda}</small>
              <small className="fraco instalacao-meta">
                {`Padrão: ${exibir(c.padrao)}`}
                {c.salvo != null && ` · alterado${c.por ? ` por ${c.por}` : ""}${c.atualizado ? ` em ${new Date(c.atualizado).toLocaleDateString("pt-BR")}` : ""}`}
                {c.pendente && ` · em uso agora: ${exibir(c.em_uso)}`}
              </small>
              {c.salvo != null && <button type="button" className="fraco-bt" onClick={() => padrao(c)} disabled={ocupado}>Voltar ao padrão</button>}
            </div>
          ))}
          <button type="submit" disabled={ocupado}>Salvar</button>
        </form>
      )}
    </section>
  );
}
