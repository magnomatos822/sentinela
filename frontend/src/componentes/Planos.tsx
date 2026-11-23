// Planos por tipo de crise (planos.ts): em lugar fixo, logo abaixo da cabine. No Normal e biblioteca (fechada); fora
// dele, o plano do tipo ativo, previsto ou que terminou abre sozinho na etapa que a fase pede.
import { Checkbox, Paper } from "@mui/material";
import { useState } from "react";
import { ETAPAS, ORIENTACAO_GERAL, PLANOS, agir, type Etapa, type ItemPlano, type Plano, type TipoPlano } from "../planos";
import { duracao } from "./FalhasEmCadeia";

const CHAVE_FEITO = "sentinela:plano-feito";
function lerFeito(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(CHAVE_FEITO) ?? "{}") as Record<string, number>; } catch { return {}; }
}

function Lista({ itens, feito, alternar, prefixo }: { itens: ItemPlano[]; feito: Record<string, number>; alternar: (k: string) => void; prefixo: string }) {
  return (
    <ul className="vg-plano-itens">
      {itens.map((i) => {
        const k = `${prefixo}${i.id}`;
        return (
          <li key={i.id} className={feito[k] ? "feito" : undefined}>
            <Checkbox checked={!!feito[k]} onChange={() => alternar(k)} slotProps={{ input: { "aria-label": i.texto } }} />
            <span>
              <span className="vg-plano-txt">{i.texto}</span>
              <span className={`vg-plano-fonte${i.fonte === ORIENTACAO_GERAL ? " geral" : ""}`}>
                {i.fonte === ORIENTACAO_GERAL ? "orientação geral (sem fonte específica)" : `Fonte: ${i.fonte}`}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function UmPlano({ p, aberta, fim, agora, feito, alternar }: {
  p: Plano; aberta: Etapa | undefined; fim: number | undefined; agora: number; feito: Record<string, number>; alternar: (k: string) => void;
}) {
  const [etapa, setEtapa] = useState<Etapa>(aberta ?? "preparar");
  // Recuperar marca por crise (a proxima comeca do zero); Preparar vale ate desmarcar (o kit continua em casa)
  const prefixo = etapa === "recuperar" ? `${fim ?? 0}|` : "";
  return (
    <details className={`vg-plano plano-${p.tipo}`} open={!!aberta}>
      <summary>
        <span className="vg-plano-tit">{p.titulo}</span>
        {aberta && <span className="vg-plano-agora">{aberta === "agir" ? "acontecendo agora" : aberta === "recuperar"
          ? `terminou há ${duracao(agora - (fim ?? agora))}` : "previsto"}</span>}
      </summary>
      <div className="vg-plano-etapas" role="group" aria-label={`Etapas do plano: ${p.titulo}`}>
        {ETAPAS.map((e) => (
          <button key={e.chave} type="button" className={etapa === e.chave ? "ativa" : undefined} aria-pressed={etapa === e.chave}
            onClick={() => setEtapa(e.chave)}>{e.titulo}</button>
        ))}
      </div>
      {etapa === "agir" ? agir(p).map((g) => (
        <div key={g.guia} className="vg-plano-guia">
          {p.guias.length > 1 && <h5>{g.titulo}</h5>}
          <ol>{g.passos.map((t) => <li key={t}>{t}</li>)}</ol>
        </div>
      )) : <Lista itens={etapa === "preparar" ? p.preparar : p.recuperar} feito={feito} alternar={alternar} prefixo={prefixo} />}
    </details>
  );
}

export function Planos({ abertas, fins, agora }: { abertas: Partial<Record<TipoPlano, Etapa>>; fins: Partial<Record<TipoPlano, number>>; agora: number }) {
  const [feito, setFeito] = useState<Record<string, number>>(lerFeito);
  const alternar = (k: string) => {
    const novo = { ...feito };
    if (novo[k]) delete novo[k]; else novo[k] = Date.now();
    setFeito(novo);
    try { localStorage.setItem(CHAVE_FEITO, JSON.stringify(novo)); } catch { /* sem armazenamento: so nesta tela */ }
  };
  const algum = Object.keys(abertas).length > 0;
  // os que pedem atencao primeiro; a biblioteca segue a ordem fixa do catalogo
  const ordem = [...PLANOS].sort((a, b) => (abertas[a.tipo] ? 0 : 1) - (abertas[b.tipo] ? 0 : 1));
  return (
    <Paper component="details" className="vg-planos" open={algum} aria-label="Planos por tipo de crise">
      <summary>
        <span className="amb-tit">Planos por tipo de crise</span>
        <span className="vg-meta"><span>{algum ? `${Object.keys(abertas).length} em uso agora` : "Preparar, agir e recuperar: para estudar antes"}</span></span>
      </summary>
      <div className="vg-planos-lista">
        {ordem.map((p) => (
          <UmPlano key={`${p.tipo}-${abertas[p.tipo] ?? ""}`} p={p} aberta={abertas[p.tipo]} fim={fins[p.tipo]} agora={agora} feito={feito} alternar={alternar} />
        ))}
      </div>
      <div className="vg-meta"><span>Orientação geral de segurança: não substitui instrução de autoridade local. Itens marcados ficam só neste navegador.</span></div>
    </Paper>
  );
}
