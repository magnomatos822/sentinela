// Tempo e clima no ponto do usuario (GET /api/tempo): agora, graficos da janela, proximos dias e UV.
import { Tab, Tabs } from "@mui/material";
import { useState, type ReactNode } from "react";
import { useJanela } from "../janela";
import type { Detalhe, IconeTempo, Municipal, TempoCard, Tempestade, Tendencias } from "../tipos";
import { BlocoClima } from "./Tendencias";
import { Atencao, Bloco, BlocoUv, Reserva } from "./blocosAmbiente";
import { BlocoEstacaoMunicipal } from "./Observatorio";
import { Medida } from "./PainelMar";
import { SerieTempo } from "./SerieTempo";
import { BlocoTempestade } from "./Tempestade";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
/** Dia da semana da data do local (AAAA-MM-DD), sem passar pelo fuso do navegador. */
export const diaSemana = (dia: string, i: number) =>
  i === 0 ? "Hoje" : i === 1 ? "Amanhã"
    : new Date(`${dia}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", timeZone: "UTC" }).replace(".", "");
const grau = (v: number | null) => (v === null ? "—" : `${v.toFixed(0)}°`);

/** Icones proprios (traco, cor do texto): 7 condicoes do codigo WMO. */
export function Icone({ tipo, noite = false, tamanho = 28 }: { tipo: IconeTempo | null; noite?: boolean; tamanho?: number }) {
  const sol = noite
    ? <path className="ic-astro" d="M5 -7A8 8 0 1 0 7 4A6.5 6.5 0 0 1 5 -7Z" />
    : <g className="ic-astro"><circle r="5" />{[0, 45, 90, 135, 180, 225, 270, 315].map((g) => (
      <line key={g} x1="0" y1="-8" x2="0" y2="-10.5" transform={`rotate(${g})`} />))}</g>;
  const nuvem = (dx = 0, dy = 0) => <path className="ic-nuvem" transform={`translate(${dx} ${dy})`}
    d="M-7 5H6A4.5 4.5 0 0 0 5.4 -4A6 6 0 0 0 -6 -2.5A3.8 3.8 0 0 0 -7 5Z" />;
  const gotas = (classe: string, forma: (x: number) => string) => [-4, 0, 4].map((x) => <path key={x} className={classe} d={forma(x)} />);
  const desenho: Record<IconeTempo, ReactNode> = {
    limpo: sol,
    parcial: <><g transform="translate(-3 -3) scale(.8)">{sol}</g>{nuvem(2, 3)}</>,
    nublado: <>{nuvem(-1, -1)}</>,
    nevoa: <g className="ic-nuvem">{[-5, 0, 5].map((y, i) => <line key={y} x1={-9 + i * 2} x2={9 - i} y1={y} y2={y} />)}</g>,
    chuva: <>{nuvem(0, -4)}{gotas("ic-gota", (x) => `M${x} 5L${x - 1.5} 9`)}</>,
    trovoada: <>{nuvem(0, -4)}<path className="ic-raio" d="M1 3L-2.5 8H1L-1 12.5L4 6.5H1L3 3Z" /></>,
    neve: <>{nuvem(0, -4)}{gotas("ic-neve", (x) => `M${x} 6.2v4M${x - 1.7} 7.2l3.4 2M${x + 1.7} 7.2l-3.4 2`)}</>,
  };
  return (
    <svg className="ic-tempo" width={tamanho} height={tamanho} viewBox="-12 -12 24 24" aria-hidden="true">
      {tipo ? desenho[tipo] : nuvem()}
    </svg>
  );
}

type Pts = (k: "temp" | "sensacao" | "chuva_prob" | "chuva" | "vento" | "rajada") => { t: number; v: number | null }[];

/** Graficos das proximas horas em abas escolhidas pelo usuario (nada troca sozinho): um grafico por vez. */
function ProximasHoras({ titulo, agora, choveu, pts }: { dados: TempoCard; titulo: string; agora: number; choveu: boolean; pts: Pts }) {
  const [aba, setAba] = useState(0);
  return (
    <>
      <Tabs value={aba} onChange={(_, v: number) => setAba(v)} aria-label="Gráfico das próximas horas" className="tempo-abas">
        <Tab label="Temperatura" /><Tab label="Chuva" /><Tab label="Vento" />
      </Tabs>
      <div role="tabpanel">
        {aba === 0 && (
          <SerieTempo titulo={`Temperatura (°C): ${titulo}`} agora={agora} unidade="°C" formato={(v) => v.toFixed(0)}
            series={[{ nome: "Temperatura", classe: "s-principal", pontos: pts("temp") },
              { nome: "Sensação", classe: "s-secundaria", pontos: pts("sensacao") }]} />
        )}
        {aba === 1 && (
          <>
            <SerieTempo titulo="Chance de chuva (%)" agora={agora} unidade="%" formato={(v) => v.toFixed(0)} altura={130} teto={100}
              series={[{ nome: "Chance de chuva", classe: "s-principal", pontos: pts("chuva_prob") }]} />
            {choveu ? (
              <SerieTempo titulo="Chuva (mm por hora)" agora={agora} unidade="mm" altura={130}
                series={[{ nome: "Chuva", classe: "s-principal", pontos: pts("chuva") }]} />
            ) : <div className="amb-na">Sem chuva prevista nem medida no período.</div>}
          </>
        )}
        {aba === 2 && (
          <SerieTempo titulo="Vento (km/h)" agora={agora} unidade="km/h" formato={(v) => v.toFixed(0)} altura={140}
            series={[{ nome: "Vento", classe: "s-principal", pontos: pts("vento") }, { nome: "Rajada", classe: "s-secundaria", pontos: pts("rajada") }]} />
        )}
      </div>
    </>
  );
}

export function PainelTempo({ dados, erro, detalhes, padrao = false, tendencias = null, municipal = null, tempestade = null }: {
  dados: TempoCard | null; erro: string | null; detalhes: Detalhe[]; padrao?: boolean; tendencias?: Tendencias | null;
  tempestade?: Tempestade | null; // raios do GOES-19: celula perto ou a caminho (so aparece quando ha)
  municipal?: Municipal | null; // estacao da prefeitura mais proxima (so na cobertura)
}) {
  const { janela } = useJanela();
  if (!dados?.agora) return <Reserva erro={erro} detalhes={detalhes} oque="tempo" />;
  const a = dados.agora;
  const agora = Date.parse(dados.atualizado);
  const titulo = janela === "7d" ? "7 dias atrás até 7 à frente" : "24 h atrás até 24 h à frente";
  const pts = (k: "temp" | "sensacao" | "chuva_prob" | "chuva" | "vento" | "rajada") =>
    dados.serie.map((p) => ({ t: Date.parse(p.t), v: p[k] }));
  const choveu = dados.serie.some((p) => (p.chuva ?? 0) > 0);
  return (
    <div className="tempo">
      <BlocoTempestade t={tempestade} />
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <div className="tempo-agora">
        <Icone tipo={a.icone} noite={!a.dia} tamanho={64} />
        <div>
          <div className="tempo-temp">{a.temp === null ? "—" : `${a.temp.toFixed(0)} °C`}</div>
          <div className="tempo-cond">{a.condicao ?? "Condição indisponível"}</div>
          {a.sensacao !== null && <div className="fraco">{`sensação ${a.sensacao.toFixed(0)} °C`}</div>}
        </div>
      </div>
      <div className="mar-agora">
        <Medida rotulo="Umidade" valor={a.umidade === null ? "—" : `${a.umidade.toFixed(0)} %`} />
        <Medida rotulo="Vento" valor={a.vento === null ? "—" : `${a.vento.toFixed(0)} km/h`}
          detalhe={a.rajada !== null ? `rajada ${a.rajada.toFixed(0)}` : undefined} dir={a.vento_dir} />
        <Medida rotulo="Pressão" valor={a.pressao === null ? "—" : `${a.pressao.toFixed(0)} hPa`} />
        <Medida rotulo="Nuvens" valor={a.nuvens === null ? "—" : `${a.nuvens.toFixed(0)} %`}
          detalhe={a.chuva ? `chuva ${a.chuva.toFixed(1)} mm na última hora` : undefined} />
        {dados.sol && <Medida rotulo="Sol" valor={`${hora(dados.sol.nascer)} – ${hora(dados.sol.por)}`} detalhe="nascer – pôr" />}
      </div>

      {dados.dias.length > 0 && (
        <div className="tempo-dias" role="list" aria-label="Próximos dias">
          {dados.dias.map((d, i) => (
            <div key={d.dia} role="listitem" className="tempo-dia" title={d.condicao ?? undefined}>
              <div className="rot">{diaSemana(d.dia, i)}</div>
              <Icone tipo={d.icone} />
              <div className="tempo-max">{`${grau(d.max)} / `}<span className="fraco">{grau(d.min)}</span></div>
              <div className="fraco">{`chuva ${(d.chuva ?? 0).toFixed(0)} mm${d.chuva_prob !== null ? ` (${d.chuva_prob.toFixed(0)}%)` : ""}`}</div>
              {(d.neve ?? 0) > 0 && <div className="fraco">{`neve ${d.neve!.toFixed(0)} cm`}</div>}
              {d.rajada !== null && <div className="fraco">{`rajada ${d.rajada.toFixed(0)} km/h`}</div>}
              {d.uv_max !== null && <div className="fraco">{`UV máx. ${d.uv_max.toFixed(0)}`}</div>}
            </div>
          ))}
        </div>
      )}

      <div className="amb-grade">
        {janela !== "agora" && (
          <Bloco titulo="Próximas horas" classe="largo">
            <ProximasHoras dados={dados} titulo={titulo} agora={agora} choveu={choveu} pts={pts} />
          </Bloco>
        )}
        {municipal?.cobertura && (
          <Bloco titulo="Observado agora na estação municipal" classe="largo"><BlocoEstacaoMunicipal m={municipal} /></Bloco>
        )}
        {tendencias?.clima || tendencias?.enso ? (
          <Bloco titulo="Clima: últimos 24 meses e El Niño / La Niña" classe="largo" fechado><BlocoClima t={tendencias} /></Bloco>
        ) : null}
        <Bloco titulo="Radiação UV">
          {dados.uv ? <BlocoUv uv={dados.uv} amanha={dados.uv_amanha} /> : <div className="amb-na">Sem previsão de UV para este ponto.</div>}
        </Bloco>
      </div>

      <Bloco titulo="Fontes e método" fechado>
        <div className="sub">
          {`Previsão Open-Meteo (modelos nacionais combinados) para ${dados.lat.toFixed(2)}, ${dados.lon.toFixed(2)}`}
          {padrao ? " (posição aproximada: permita a localização no navegador ou escolha um lugar na barra lateral)" : ""}
          {`; horários no fuso do navegador${dados.fuso ? ` (local: ${dados.fuso})` : ""}. O índice UV é informativo.`}
        </div>
      </Bloco>
    </div>
  );
}
