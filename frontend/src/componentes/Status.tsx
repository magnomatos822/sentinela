// Procedimento por alarme e bloco Status da coluna Alertas e acoes (status.ts), no modelo do ECAM: falha -> procedimento
// (passos marcaveis, fechado ate abrir) -> STATUS (o que esta fora do ar e as limitacoes que isso traz).
import { Checkbox, Paper } from "@mui/material";
import { useState, type ReactNode } from "react";
import type { Procedimento, Status } from "../status";

type Ancora = (k: string) => string | null;
const CHAVE_PASSOS = "sentinela:passos";
const hoje = (agora: number) => new Date(agora).toLocaleDateString("sv");   // AAAA-MM-DD local

/** Passos marcados hoje (so neste navegador); os de outros dias somem na leitura. */
export function lerPassos(agora = Date.now()): Record<string, number> {
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE_PASSOS) ?? "{}") as Record<string, number>;
    return Object.fromEntries(Object.entries(d).filter(([k]) => k.startsWith(`${hoje(agora)}|`)));
  } catch { return {}; }
}
function gravarPassos(v: Record<string, number>) {
  try { localStorage.setItem(CHAVE_PASSOS, JSON.stringify(v)); } catch { /* navegador sem armazenamento: so nesta tela */ }
}

export function Procedimentos({ lista, agora }: { lista: Procedimento[]; agora: number }) {
  const [feito, setFeito] = useState<Record<string, number>>(() => lerPassos(agora));
  if (!lista.length) return null;
  const chave = (p: Procedimento, i: number) => `${hoje(agora)}|${p.chave}|${i}`;
  const alternar = (k: string) => {
    const novo = { ...feito };
    if (novo[k]) delete novo[k]; else novo[k] = Date.now();
    setFeito(novo);
    gravarPassos(novo);
  };
  return (
    <Paper component="section" className="vg-proc" aria-label="Procedimentos">
      <h3 className="amb-tit">Procedimentos</h3>
      {lista.map((p) => {
        const n = p.passos.filter((_, i) => feito[chave(p, i)]).length;
        return (
          <details key={p.chave} className={`vg-proc-item proc-${p.chave}`}>
            <summary>
              <span className="vg-proc-tit">{`Procedimento: ${p.titulo}`}</span>
              <span className="vg-meta"><span>{`${n} de ${p.passos.length} passos`}</span><span>{p.motivo}</span></span>
            </summary>
            <ol className="vg-passos">
              {p.passos.map((t, i) => (
                <li key={i} className={feito[chave(p, i)] ? "feito" : undefined}>
                  <Checkbox checked={!!feito[chave(p, i)]} onChange={() => alternar(chave(p, i))} slotProps={{ input: { "aria-label": t } }} />
                  <span>{t}</span>
                </li>
              ))}
            </ol>
          </details>
        );
      })}
      <div className="vg-meta"><span>Orientação geral de segurança e Defesa Civil: não substitui instrução de autoridade local. Passos marcados ficam só neste navegador, até o fim do dia.</span></div>
    </Paper>
  );
}

const ESTADO = { confirmado: "Confirmado", provavel: "Provável" } as const;
/** STATUS e resumo: as consequencias completas, com acao e base, estao na falha em cadeia logo acima. */
const MAX_LIMITACOES = 5;

/** STATUS em lugar fixo: com tudo funcionando, uma linha so; fora disso, o que esta fora e o que isso limita. */
export function BlocoStatus({ s, ancora, extra }: { s: Status; ancora: Ancora; extra?: ReactNode }) {
  const tudoBem = !s.fora.length && !s.limitacoes.length;
  return (
    <Paper component="section" className={`vg-status${tudoBem ? " ok" : ""}`} aria-label="Status">
      <h3 className="amb-tit">Status</h3>
      <div className={`vg-fontes ${s.fontesOk < s.fontesTotal ? "n1" : "n0"}`}>
        {tudoBem ? `Todas as ${s.fontesTotal} fontes respondendo; nenhum serviço fora.` : `${s.fontesOk} de ${s.fontesTotal} fontes respondendo.`}
      </div>
      {s.fora.length > 0 && (
        <>
          <h4>Fora do ar ou não confiável</h4>
          <ul className="vg-status-fora">
            {s.fora.map((i) => {
              const link = i.card ? ancora(i.card) : null;
              return <li key={i.texto} className={i.classe}><i className="led" /><span>{i.texto}{link && <> <a href={link}>Abrir</a></>}</span></li>;
            })}
          </ul>
        </>
      )}
      {s.limitacoes.length > 0 && (
        <>
          <h4>Limitações</h4>
          <ul className="vg-status-lim">
            {s.limitacoes.slice(0, MAX_LIMITACOES).map((l) => <li key={l.texto}>{l.texto} <span className="vg-lim-estado">{ESTADO[l.estado]}</span></li>)}
          </ul>
          {s.limitacoes.length > MAX_LIMITACOES && <div className="vg-meta"><span>{`Mais ${s.limitacoes.length - MAX_LIMITACOES} em Falhas em cadeia, acima.`}</span></div>}
        </>
      )}
      {extra}
    </Paper>
  );
}
