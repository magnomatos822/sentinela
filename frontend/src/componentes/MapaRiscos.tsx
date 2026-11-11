// Mapa de riscos naturais: voce no centro, aneis de alcance de cada fonte, sismos, incendios e alertas do GDACS.
import L from "leaflet";
import { useEffect, useRef } from "react";
import { criarMapa, el, enquadrar, ll } from "../mapaBase";
import type { RiscosCard } from "../tipos";

export const ANEIS = [
  { km: 25, nome: "incêndios", classe: "anel-fogo" },
  { km: 300, nome: "sismos", classe: "anel-sismo" },
  { km: 500, nome: "GDACS", classe: "anel-gdacs" },
] as const;

/** Classe do incendio pela potencia radiativa (MW): sem dado / ate 10 / ate 100 / acima. */
export const classeFogo = (frp: number | null) => (frp === null ? "fogo-1" : frp < 10 ? "fogo-1" : frp < 100 ? "fogo-2" : "fogo-3");
/** Raio (px) do sismo pela magnitude. */
export const raioSismo = (mag: number) => Math.round(3 + Math.max(0, mag - 2) * 2.5);

/** Balao com texto seguro: nada da API vira HTML. */
export function balao(titulo: string, ...linhas: string[]) {
  const b = el("div", "balao");
  b.appendChild(el("strong", "", titulo));
  linhas.filter(Boolean).forEach((t) => b.appendChild(el("div", "", t)));
  return b;
}

export function MapaRiscos({ dados }: { dados: RiscosCard }) {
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
    const voce = { lat: dados.lat, lon: dados.lon };
    const opcoesBalao = { className: "balao-hud", closeButton: false };
    // enquadra o que existe; sem nada, o anel de 25 km
    const limites = L.latLng(voce.lat, voce.lon).toBounds(2 * 25_000);
    for (const a of ANEIS) {
      if (a.nome === "incêndios" && !dados.fogo?.ativo) continue;
      L.circle(ll(voce), { radius: a.km * 1000, className: `anel-risco ${a.classe}`, interactive: false }).addTo(g);
    }
    for (const d of dados.desastres?.perto ?? []) {
      if (d.caixa && d.grau >= 1) { // area de alerta verde (ex.: sismo moderado) cobre regioes inteiras e so polui
        const [o, l, s, n] = d.caixa;
        L.rectangle([[s, o], [n, l]], { className: `gdacs-area g${d.grau}`, interactive: false }).addTo(g);
      }
      if (d.lat != null && d.lon != null) {
        L.circleMarker([d.lat, d.lon], { radius: 7, className: `gdacs-ponto g${d.grau}` })
          .bindPopup(balao(`${d.tipo} · ${d.alerta}`, d.na_area ? "você está na área" : `a ${d.km} km`, d.pais), opcoesBalao).addTo(g);
        if (d.km <= 500) limites.extend([d.lat, d.lon]);
      }
    }
    for (const s of dados.sismos ?? []) {
      if (s.lat == null || s.lon == null) continue;
      const quando = s.horas < 48 ? `há ${s.horas.toFixed(0)} h` : `há ${(s.horas / 24).toFixed(0)} dias`;
      L.circleMarker([s.lat, s.lon], { radius: raioSismo(s.mag), className: `sismo${s.horas <= 24 ? " recente" : ""}` })
        .bindPopup(balao(`Sismo M${s.mag.toFixed(1)}`, `${s.km} km · ${quando}`, s.lugar), opcoesBalao).addTo(g);
      limites.extend([s.lat, s.lon]);
    }
    for (const i of dados.fogo?.incendios ?? []) {
      L.circleMarker([i.lat, i.lon], { radius: 4 + Math.min(6, i.focos), className: `incendio ${classeFogo(i.frp)}` })
        .bindPopup(balao(`Incêndio a ${i.km.toFixed(1)} km`, `${i.focos} foco(s)${i.frp !== null ? ` · ${i.frp.toFixed(1)} MW` : ""}`,
          `confiança ${i.confianca}`), opcoesBalao).addTo(g);
      limites.extend([i.lat, i.lon]);
    }
    L.marker(ll(voce), { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
    enquadrar(m, limites, voce, 9);
  }, [dados]);

  const n = (dados.sismos?.length ?? 0) + (dados.fogo?.incendios?.length ?? 0) + (dados.desastres?.perto.length ?? 0);
  return (
    <div className="mapa-riscos-caixa">
      <div className="mapa mapa-riscos" ref={div} role="region" aria-label={`Mapa de riscos naturais: ${n} ocorrência(s) perto de você`} />
      <div className="legenda sub">
        <span><i className="l-sismo" />sismos (30 dias; recentes em destaque)</span>
        <span><i className="l-incendio" />incêndios (24 h; cor pela potência)</span>
        <span><i className="l-gdacs" />alertas GDACS</span>
        <span>{`anéis: ${ANEIS.filter((a) => a.nome !== "incêndios" || dados.fogo?.ativo).map((a) => `${a.km} km ${a.nome}`).join(" · ")}`}</span>
      </div>
    </div>
  );
}
