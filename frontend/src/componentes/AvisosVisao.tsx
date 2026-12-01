// Avisos oficiais que atingem o ponto, no topo da coluna Alertas da Visao geral: o que o Briefing nao mostra (validade, fonte
// oficial, link). Sempre renderizado, na mesma posicao (ISA-101): sem aviso, uma linha neutra. Atinge = o ponto do usuario dentro
// do poligono do aviso (AGENTS.md, regra 4), nunca texto. A ciencia (Ciente) continua so no Briefing, para os contadores da
// barra e do resumo nao divergirem; a lista completa, com mapa, fica no card Alertas oficiais.
import { Paper } from "@mui/material";
import type { Periodico } from "../api";
import { diaSemanaHora } from "../formato";
import { IconeNivel } from "../icones";
import { nivelAviso, type Avisos } from "../tipos";
import { ordenarAvisos } from "./PainelAvisos";

/** Quantos avisos o bloco lista; o resto fica no card (que tem todos). */
export const AVISOS_NO_BLOCO = 5;

export function AvisosVisao({ avisos, ancora, ver }: {
  avisos?: Periodico<Avisos>; ancora: (chave: string) => string | null;
  ver?: (id: string) => (() => void) | null;   // "Ver no mapa" daquele aviso (null = sem contorno para mostrar)
}) {
  const d = avisos?.dados ?? null;
  const card = ancora("avisos");
  const meus = d?.cobertura ? ordenarAvisos(d.ativos.filter((a) => a.atinge === true)) : [];
  const lista = meus.slice(0, AVISOS_NO_BLOCO);
  let corpo;
  if (!d) corpo = <p className="vg-avisos-txt">{avisos?.erro ? `Alertas oficiais indisponíveis (${avisos.erro}).` : "Carregando alertas oficiais…"}</p>;
  else if (!d.cobertura) corpo = <p className="vg-avisos-txt">Fonte não cobre sua região.</p>;
  else if (d.erro && !meus.length) corpo = <p className="vg-avisos-txt">{`Alertas oficiais indisponíveis (${d.erro}).`}</p>;
  else if (!meus.length) corpo = <p className="vg-avisos-txt">Nenhum aviso oficial atinge você.</p>;
  else {
    corpo = (
      <ul className="vg-avisos-lista">
        {lista.map((a) => (
          <li key={a.id} className={`vg-aviso grau${a.grau}`}>
            <IconeNivel nivel={nivelAviso(a.grau)} />
            <span className="vg-aviso-txt">
              <strong>{a.evento || a.titulo}</strong>
              <span className="vg-aviso-sev">{a.severidade}</span>
              {a.fim && <span className="fraco">{`até ${diaSemanaHora(a.fim)}`}</span>}
              {a.link && /^https?:\/\//i.test(a.link) && (
                <a href={a.link} target="_blank" rel="noopener noreferrer">{`Fonte oficial (${a.fonte}) ↗`}</a>
              )}
              {(() => { const f = ver?.(a.id); return f ? <button type="button" className="vg-vermapa" onClick={f}>Ver no mapa</button> : null; })()}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <Paper component="section" className="vg-avisos" aria-label="Avisos oficiais que atingem você">
      <div className="vg-cab">
        <h3 className="amb-tit">Avisos oficiais que atingem você</h3>
        {meus.length > 0 && <span className="vg-meta"><span>{`${meus.length} · ${d!.fonte ?? "fonte oficial"}`}</span></span>}
      </div>
      {corpo}
      {meus.length > lista.length && card && <a className="vg-avisos-mais" href={card}>{`+${meus.length - lista.length} no card Alertas oficiais`}</a>}
    </Paper>
  );
}
