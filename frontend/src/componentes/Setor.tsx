import type { Periodico } from "../api";
import { cls, type Avisos, type Conectividade, type InfraCard, type MarCosta, type NoticiasCard, type RiscosCard, type SaudeCard, type Setor as SetorT, type TempoCard } from "../tipos";
import { MapaAereo } from "./MapaAereo";
import { PainelAvisos } from "./PainelAvisos";
import { PainelConectividade } from "./PainelConectividade";
import { PainelMar } from "./PainelMar";
import { PainelNoticias } from "./PainelNoticias";
import { PainelRiscos } from "./PainelRiscos";
import { PainelSaude } from "./PainelSaude";
import { PainelTempo } from "./PainelTempo";
import { Tag } from "./Tag";

const PROPRIOS = ["conectividade", "avisos", "clima", "saude", "riscos", "mar", "noticias"]; // cards com painel proprio: a lista de texto vira reserva dentro dele

export function Setor({ setor, avisos, tempo, saude, riscos, mar, conectividade, infra, noticias, padrao = false, ancora }: {
  setor: SetorT; avisos?: Periodico<Avisos>; tempo?: Periodico<TempoCard>; saude?: Periodico<SaudeCard>; riscos?: Periodico<RiscosCard>;
  mar?: Periodico<MarCosta>; conectividade?: Periodico<Conectividade>; infra?: Periodico<InfraCard>; noticias?: Periodico<NoticiasCard>; padrao?: boolean;
  ancora?: (chave: string) => string | null; // link para outro card (ex.: recomendacao de saude que vem de Tempo) // padrao = sem posicao do navegador (reserva do .env)
}) {
  return (
    <section className={`card ${cls(setor.nivel)}`} aria-labelledby={`tit-${setor.chave}`}>
      <h2>
        <span className="sec">{setor.codigo}</span>
        <span className="tit" id={`tit-${setor.chave}`}>{setor.titulo}</span>
        <Tag rotulo={setor.rotulo} />
      </h2>
      <p className="res">{setor.resumo}</p>
      {setor.radar && <MapaAereo foto={setor.radar} />}
      {setor.chave === "conectividade" && (
        <PainelConectividade dados={conectividade?.dados ?? null} erro={conectividade?.erro ?? null} detalhes={setor.detalhes}
          infra={infra?.dados ?? null} erroInfra={infra?.erro ?? null} saude={saude?.dados ?? null} ancora={ancora} />
      )}
      {setor.chave === "avisos" && (
        <PainelAvisos dados={avisos?.dados ?? null} erro={avisos?.erro ?? null} detalhes={setor.detalhes} />
      )}
      {setor.chave === "clima" && <PainelTempo dados={tempo?.dados ?? null} erro={tempo?.erro ?? null} detalhes={setor.detalhes} padrao={padrao} />}
      {setor.chave === "saude" && <PainelSaude dados={saude?.dados ?? null} erro={saude?.erro ?? null} detalhes={setor.detalhes} ancora={ancora} />}
      {setor.chave === "riscos" && <PainelRiscos dados={riscos?.dados ?? null} erro={riscos?.erro ?? null} detalhes={setor.detalhes} />}
      {setor.chave === "noticias" && <PainelNoticias dados={noticias?.dados ?? null} erro={noticias?.erro ?? null} detalhes={setor.detalhes} />}
      {setor.chave === "mar" && <PainelMar dados={mar?.dados ?? null} erro={mar?.erro ?? null} detalhes={setor.detalhes} />}
      {!PROPRIOS.includes(setor.chave) && setor.detalhes.length > 0 && (
        <ul>
          {setor.detalhes.map((d, i) => (
            <li key={i}>
              {d.u && /^https?:\/\//i.test(d.u) ? (
                <a href={d.u} target="_blank" rel="noopener noreferrer">{d.t}</a>
              ) : (
                d.t
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
