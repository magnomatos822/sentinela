// Conferir a casa no mapa antes de salvar: a posicao do navegador pode errar por centenas de metros (rede/IP) e a busca
// devolve o centro da rua ou do bairro. O marcador arrasta, e tocar no mapa tambem move.
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { criarMapa, ll } from "../mapaBase";
import type { Ponto } from "../tipos";

/** Margem a partir da qual a leitura do navegador provavelmente nao e a casa (GPS de celular ao ar livre fica em ~5-30 m). */
export const PRECISAO_DUVIDOSA_M = 100;

export function ConferirCasa({ inicio, precisaoM = null, onSalvar, onVoltar }: {
  inicio: Ponto; precisaoM?: number | null; onSalvar: (p: Ponto) => void; onVoltar: () => void;
}) {
  const div = useRef<HTMLDivElement>(null);
  const [ponto, setPonto] = useState<Ponto>(inicio);

  useEffect(() => {
    if (!div.current) return;
    const m = criarMapa(div.current);
    m.setView(ll(inicio), precisaoM && precisaoM > 500 ? 14 : 16);
    if (precisaoM) L.circle(ll(inicio), { radius: precisaoM, className: "casa-precisao", interactive: false }).addTo(m);
    const marca = L.marker(ll(inicio), {
      draggable: true, title: "Sua casa: arraste até o lugar certo", keyboard: true,
      icon: L.divIcon({ className: "casa-marca casa-marca-grande", iconSize: [18, 18] }),
    }).addTo(m);
    const mover = (p: L.LatLng) => { marca.setLatLng(p); setPonto({ lat: p.lat, lon: p.lng }); };
    marca.on("dragend", () => mover(marca.getLatLng()));
    m.on("click", (e: L.LeafletMouseEvent) => mover(e.latlng));
    const t = setTimeout(() => m.invalidateSize(), 0);   // a lateral pode ter acabado de abrir
    return () => { clearTimeout(t); m.remove(); };
  }, [inicio, precisaoM]);

  const duvidosa = precisaoM != null && precisaoM > PRECISAO_DUVIDOSA_M;
  return (
    <div className="casa-conferir">
      <div className="sub">Arraste o marcador (ou toque no mapa) até a sua casa.</div>
      {duvidosa && (
        <div className="sub casa-aviso">
          O navegador deu a posição com margem de ±{Math.round(precisaoM!)} m: confira no mapa antes de salvar.
        </div>
      )}
      <div ref={div} className="casa-mapa" role="application" aria-label="Mapa para marcar a casa" />
      <div className="loc-recentes">
        <button type="button" onClick={() => onSalvar(ponto)}>Salvar aqui</button>
        <button type="button" onClick={onVoltar}>Voltar</button>
      </div>
    </div>
  );
}
