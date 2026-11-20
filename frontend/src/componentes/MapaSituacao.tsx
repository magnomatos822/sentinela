// Mapa de situacao (quadro operacional comum, como PDC DisasterAware e ArcGIS Crisis): um mapa so com as camadas que ja
// existem nos cards, ligaveis por chips. A escolha fica no navegador. Aeronaves e navios ficam nos cards deles (ao vivo).
import { Chip } from "@mui/material";
import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { desenharAvisos, desenharDesastres, desenharFogo, desenharSismos, desenharVias, desenharVoce } from "../camadas";
import { criarMapa, enquadrar, ll } from "../mapaBase";
import type { Ponto } from "../tipos";
import type { Cards } from "../visao";
import { LEGENDA, LegendaMapa } from "./LegendaMapa";

export type Camada = "avisos" | "fogo" | "sismos" | "desastres" | "vias";
export const CAMADAS: { chave: Camada; nome: string }[] = [
  { chave: "avisos", nome: "Avisos oficiais" }, { chave: "fogo", nome: "Incêndios" }, { chave: "sismos", nome: "Sismos (7 dias)" },
  { chave: "desastres", nome: "Desastres (GDACS)" }, { chave: "vias", nome: "Vias e alagamentos" },
];
const CHAVE = "sentinela:camadas";
const ANEL_KM = 25;
const SISMOS_H = 7 * 24;

export function lerCamadas(): Set<Camada> {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || "null");
    if (Array.isArray(v)) return new Set(v.filter((x) => CAMADAS.some((c) => c.chave === x)));
  } catch { /* sem armazenamento */ }
  return new Set(CAMADAS.map((c) => c.chave));
}

/** Quantas ocorrencias cada camada tem (o chip mostra; camada vazia continua ligavel). */
export function contagem(c: Cards): Record<Camada, number> {
  const a = c.avisos?.dados, r = c.riscos?.dados, v = c.infra?.dados?.vias;
  return {
    avisos: (a?.ativos.length ?? 0) + (a?.proximos.length ?? 0),
    fogo: r?.fogo?.incendios?.length ?? 0,
    sismos: (r?.sismos ?? []).filter((s) => s.horas <= SISMOS_H && s.lat != null).length,
    desastres: r?.desastres?.perto.length ?? 0,
    vias: v?.ativo ? (v.lista ?? []).length : 0,
  };
}

function Mapa({ cards, centro, casa, ligadas }: { cards: Cards; centro: Ponto; casa: Ponto | null; ligadas: Set<Camada> }) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const grupo = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    const m = criarMapa(div.current!);
    grupo.current = L.layerGroup().addTo(m);
    mapa.current = m;
    return () => { m.remove(); mapa.current = null; };
  }, []);
  useEffect(() => {
    const m = mapa.current, g = grupo.current;
    if (!m || !g) return;
    g.clearLayers();
    const limites = L.latLng(centro.lat, centro.lon).toBounds(2 * ANEL_KM * 1000);
    L.circle(ll(centro), { radius: ANEL_KM * 1000, className: "anel-risco anel-situacao", interactive: false }).addTo(g);
    const a = cards.avisos?.dados, r = cards.riscos?.dados, v = cards.infra?.dados?.vias;
    if (ligadas.has("avisos") && a) desenharAvisos(g, a, limites);
    if (ligadas.has("desastres") && r?.desastres) desenharDesastres(g, r.desastres.perto, limites);
    if (ligadas.has("sismos") && r?.sismos) desenharSismos(g, r.sismos, limites, SISMOS_H);
    if (ligadas.has("fogo") && r?.fogo?.incendios) desenharFogo(g, r.fogo.incendios, limites);
    if (ligadas.has("vias") && v?.ativo && v.lista) desenharVias(g, v.lista);
    if (casa) limites.extend(ll(casa));
    desenharVoce(g, centro, casa);
    enquadrar(m, limites, centro, 10);
  }, [cards, centro.lat, centro.lon, casa?.lat, casa?.lon, ligadas]); // eslint-disable-line -- centro e casa recriados a cada render
  const n = [...ligadas].length;
  return <div className="mapa mapa-situacao" ref={div} role="region" aria-label={`Mapa de situação: ${n} camada(s) ligada(s)`} />;
}

/** Bloco recolhivel: aberto em atencao/crise, recolhido no normal; fechado, o Leaflet nem e montado. */
export function MapaSituacao({ cards, centro, casa = null, abertoInicial }: { cards: Cards; centro: Ponto | null; casa?: Ponto | null; abertoInicial: boolean }) {
  const [aberto, setAberto] = useState(abertoInicial);
  const [ligadas, setLigadas] = useState<Set<Camada>>(lerCamadas);
  const n = contagem(cards);
  const alternar = (k: Camada) => {
    const novo = new Set(ligadas);
    if (novo.has(k)) novo.delete(k); else novo.add(k);
    setLigadas(novo);
    try { localStorage.setItem(CHAVE, JSON.stringify([...novo])); } catch { /* sem armazenamento */ }
  };
  return (
    <details className="vg-situacao" open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>{`Mapa de situação${Object.values(n).some(Boolean) ? `: ${Object.values(n).reduce((s, x) => s + x, 0)} ocorrência(s)` : ""}`}</summary>
      {aberto && (
        centro ? (
          <>
            <div className="vg-camadas" role="group" aria-label="Camadas do mapa">
              {CAMADAS.map((c) => (
                <Chip key={c.chave} component="button" label={`${c.nome} ${n[c.chave]}`} aria-pressed={ligadas.has(c.chave)}
                  color={ligadas.has(c.chave) ? "primary" : "default"} variant={ligadas.has(c.chave) ? "filled" : "outlined"}
                  onClick={() => alternar(c.chave)} />
              ))}
            </div>
            <Mapa cards={cards} centro={centro} casa={casa} ligadas={ligadas} />
            <LegendaMapa itens={[
              ...(ligadas.has("avisos") || ligadas.has("desastres") ? LEGENDA.niveis : []),
              ...(ligadas.has("avisos") && n.avisos ? [LEGENDA.avisoPrevisto] : []),
              ...(ligadas.has("fogo") ? [LEGENDA.incendio] : []), ...(ligadas.has("sismos") ? [LEGENDA.sismo] : []),
              ...(ligadas.has("vias") ? [LEGENDA.via] : []), LEGENDA.voce, ...(casa ? [LEGENDA.casa] : []),
            ]} nota={`Anel de ${ANEL_KM} km em volta de você.`} />
          </>
        ) : <div className="amb-na">Sem posição para centrar o mapa.</div>
      )}
    </details>
  );
}
