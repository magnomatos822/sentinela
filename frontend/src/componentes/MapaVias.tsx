// Mapa das ocorrencias de transito (TomTom): voce no centro, anel do raio e cada trecho como linha.
// A cor segue o tipo, e o tipo tambem vai escrito no balao e na lista (cor nunca e a unica pista).
import L from "leaflet";
import { useEffect, useRef } from "react";
import { criarMapa, enquadrar } from "../mapaBase";
import type { OcorrenciaVia, Ponto } from "../tipos";
import { desenharVias, desenharVoce } from "../camadas";

export { classeVia } from "../camadas";

export function MapaVias({ centro, lista, raioKm }: { centro: Ponto; lista: OcorrenciaVia[]; raioKm: number }) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const camada = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    const m = criarMapa(div.current!);
    camada.current = L.layerGroup().addTo(m);
    mapa.current = m;
    return () => {
      m.remove();
      mapa.current = null;
    };
  }, []);
  useEffect(() => {
    const m = mapa.current;
    const g = camada.current;
    if (!m || !g) return;
    g.clearLayers();
    L.circle([centro.lat, centro.lon], { radius: raioKm * 1000, className: "anel-risco anel-emb", interactive: false }).addTo(g);
    desenharVias(g, lista);
    desenharVoce(g, centro);
    enquadrar(m, L.latLng(centro.lat, centro.lon).toBounds(2 * raioKm * 1000), centro, 12);
  }, [centro.lat, centro.lon, lista, raioKm]);
  return <div className="mapa mapa-emb" ref={div} role="region" aria-label={`Mapa de trânsito: ${lista.length} ocorrência(s) a até ${raioKm} km`} />;
}
