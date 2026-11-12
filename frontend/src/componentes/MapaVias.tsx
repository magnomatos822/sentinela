// Mapa das ocorrencias de transito (TomTom): voce no centro, anel do raio e cada trecho como linha.
// A cor segue o tipo, e o tipo tambem vai escrito no balao e na lista (cor nunca e a unica pista).
import L from "leaflet";
import { useEffect, useRef } from "react";
import { criarMapa, enquadrar } from "../mapaBase";
import type { OcorrenciaVia, Ponto } from "../tipos";
import { balao } from "./MapaRiscos";

export const classeVia = (o: OcorrenciaVia) =>
  o.categoria === 11 ? "via-alag" : o.categoria === 8 ? (o.nova ? "via-nova" : "via-antiga") : o.categoria === 1 ? "via-acid" : o.categoria === 6 ? "via-cong" : "via-outra";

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
    // congestionamento por baixo, o que pesa por cima
    for (const o of [...lista].sort((a, b) => (a.categoria === 6 ? -1 : 0) - (b.categoria === 6 ? -1 : 0))) {
      const quando = o.horas == null ? "" : o.horas < 48 ? `há ${o.horas.toFixed(0)} h` : `há ${(o.horas / 24).toFixed(0)} dias`;
      const b = balao(`${o.tipo}${o.nova ? " (nova)" : ""}`, [o.de, o.para].filter(Boolean).join(" → "), o.dois_sentidos ? "nos dois sentidos" : "",
        o.atraso_s ? `atraso ${Math.round(o.atraso_s / 60)} min` : "", quando, `${o.km.toFixed(1)} km`);
      const pts = o.linha.map(([la, lo]) => [la, lo] as [number, number]);
      (pts.length > 1 ? L.polyline(pts, { className: `via ${classeVia(o)}`, weight: 4 }) : L.circleMarker(pts[0], { radius: 6, className: `via ${classeVia(o)}` }))
        .bindPopup(b, { className: "balao-hud", closeButton: false }).addTo(g);
    }
    L.marker([centro.lat, centro.lon], { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
    enquadrar(m, L.latLng(centro.lat, centro.lon).toBounds(2 * raioKm * 1000), centro, 12);
  }, [centro.lat, centro.lon, lista, raioKm]);
  return <div className="mapa mapa-emb" ref={div} role="region" aria-label={`Mapa de trânsito: ${lista.length} ocorrência(s) a até ${raioKm} km`} />;
}
