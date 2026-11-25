import type { Periodico } from "../api";
import { cls, type Alagamentos, type Tempestade, type Avisos, type Conectividade, type InfraCard, type Municipal, type MarCosta, type NoticiasCard, type Tendencias, type EconomiaCard, type RiscosCard, type SaudeCard, type Setor as SetorT, type TempoCard } from "../tipos";
import { MapaAereo } from "./MapaAereo";
import { PainelAvisos } from "./PainelAvisos";
import { PainelConectividade } from "./PainelConectividade";
import { PainelMar } from "./PainelMar";
import { PainelNoticias } from "./PainelNoticias";
import { PainelEconomia } from "./PainelEconomia";
import { PainelRiscos } from "./PainelRiscos";
import { PainelSaude } from "./PainelSaude";
import { PainelTempo } from "./PainelTempo";
import { EstadoChip, SeloFrescor } from "./Estado";
import { FaixaNumeros } from "./FaixaNumeros";
import { faixaDoSetor } from "../faixas";
import { INTERVALO_CARD, frescor } from "../frescor";
import { ICONE_DOMINIO, Icone } from "../icones";
import { diaHoraNumerico } from "../formato";
import { periodicoDoSetor } from "../status";

const PROPRIOS = ["conectividade", "avisos", "clima", "saude", "riscos", "mar", "noticias", "economia"]; // cards com painel proprio: a lista de texto vira reserva dentro dele

/** Card servido da memoria de crise: todas as fontes cairam e este e o ultimo dado bom guardado. */
export function MemoriaCrise({ velho }: { velho?: string | null }) {
  if (!velho) return null;
  const d = new Date(velho);
  const horas = Math.round((Date.now() - d.getTime()) / 3_600_000);
  return (
    <div className="diagnostico n1" role="status"><i className="led" />
      {`Fontes fora do ar: mostrando os últimos dados guardados, de ${diaHoraNumerico(d)}`
        + (horas >= 1 ? ` (há ${horas < 48 ? `${horas} h` : `${Math.round(horas / 24)} dias`})` : "") + "."}
    </div>
  );
}

export function Setor({ setor, avisos, tempo, saude, riscos, mar, conectividade, infra, noticias, tendencias, economia, municipal, tempestade, alagamentos, padrao = false, ancora }: {
  setor: SetorT; avisos?: Periodico<Avisos>; tempo?: Periodico<TempoCard>; saude?: Periodico<SaudeCard>; riscos?: Periodico<RiscosCard>;
  mar?: Periodico<MarCosta>; conectividade?: Periodico<Conectividade>; infra?: Periodico<InfraCard>; noticias?: Periodico<NoticiasCard>; tendencias?: Periodico<Tendencias>; economia?: Periodico<EconomiaCard>; municipal?: Periodico<Municipal>; tempestade?: Periodico<Tempestade>; alagamentos?: Periodico<Alagamentos>; padrao?: boolean;
  ancora?: (chave: string) => string | null; // link para outro card (ex.: recomendacao de saude que vem de Tempo) // padrao = sem posicao do navegador (reserva do .env)
}) {
  // um mapa so contexto -> dados (status.ts): frescor do selo e memoria de crise leem o mesmo periodico
  const p = periodicoDoSetor({ avisos, tempo, saude, riscos, mar, conectividade, infra, noticias, economia }, setor.chave) as
    Periodico<{ atualizado?: string | null; velho_de?: string | null }> | undefined;
  return (
    <section className={`card ${cls(setor.nivel)}`} aria-labelledby={`tit-${setor.chave}`}>
      <h2>
        <Icone nome={ICONE_DOMINIO[setor.chave] ?? "info"} className="ic ic-card" />
        <span className="tit" id={`tit-${setor.chave}`}>{setor.titulo}</span>
        <SeloFrescor f={frescor(p, INTERVALO_CARD[setor.chave] ?? 600_000)} />
        <EstadoChip nivel={setor.nivel} rotulo={setor.rotulo} />
      </h2>
      <p className="res">{setor.resumo}</p>
      <MemoriaCrise velho={p?.dados?.velho_de} />
      <FaixaNumeros faixa={faixaDoSetor(setor.chave, { avisos: avisos?.dados, tempo: tempo?.dados, mar: mar?.dados, riscos: riscos?.dados,
        saude: saude?.dados, conectividade: conectividade?.dados, infra: infra?.dados, economia: economia?.dados })} />
      {setor.radar && <MapaAereo foto={setor.radar} />}
      {setor.chave === "conectividade" && (
        <PainelConectividade dados={conectividade?.dados ?? null} erro={conectividade?.erro ?? null} detalhes={setor.detalhes}
          infra={infra?.dados ?? null} erroInfra={infra?.erro ?? null} saude={saude?.dados ?? null} ancora={ancora} />
      )}
      {setor.chave === "avisos" && (
        <PainelAvisos dados={avisos?.dados ?? null} erro={avisos?.erro ?? null} detalhes={setor.detalhes} />
      )}
      {setor.chave === "clima" && <PainelTempo dados={tempo?.dados ?? null} erro={tempo?.erro ?? null} detalhes={setor.detalhes} padrao={padrao}
        tempestade={tempestade?.dados && Array.isArray(tempestade.dados.celulas) ? tempestade.dados : null}
        tendencias={tendencias?.dados ?? null} municipal={municipal?.dados ?? null} />}
      {setor.chave === "saude" && <PainelSaude dados={saude?.dados ?? null} erro={saude?.erro ?? null} detalhes={setor.detalhes} ancora={ancora} />}
      {setor.chave === "riscos" && <PainelRiscos dados={riscos?.dados ?? null} erro={riscos?.erro ?? null} detalhes={setor.detalhes}
        alagamentos={alagamentos?.dados && Array.isArray(alagamentos.dados.pontos) ? alagamentos.dados : null} />}
      {setor.chave === "economia" && <PainelEconomia dados={economia?.dados ?? null} erro={economia?.erro ?? null} detalhes={setor.detalhes} />}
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
