// Camadas de mapa compartilhadas: os cards (Riscos, Avisos, Vias) e o mapa de situacao da Visao geral desenham com as
// mesmas funcoes. Cada uma recebe o grupo do Leaflet e os limites a enquadrar, e devolve se desenhou algo relevante.
// Nada vindo da API vira HTML: baloes so com textContent (mapaBase.el).
import L from "leaflet";
import { corSegura } from "./avisos";
import { el, ll } from "./mapaBase";
import type { Aviso, Avisos, Desastre, Incendio, OcorrenciaVia, Ponto, SismosBloco } from "./tipos";

type Sismo = SismosBloco[number];

export const OPCOES_BALAO = { className: "balao-hud", closeButton: false } as const;

/** Balao com texto seguro: nada da API vira HTML. */
export function balao(titulo: string, ...linhas: string[]) {
  const b = el("div", "balao");
  b.appendChild(el("strong", "", titulo));
  linhas.filter(Boolean).forEach((t) => b.appendChild(el("div", "", t)));
  return b;
}

/** Classe do incendio pela potencia radiativa (MW): sem dado / ate 10 / ate 100 / acima. */
export const classeFogo = (frp: number | null) => (frp === null ? "fogo-1" : frp < 10 ? "fogo-1" : frp < 100 ? "fogo-2" : "fogo-3");
/** Raio (px) do sismo pela magnitude. */
export const raioSismo = (mag: number) => Math.round(3 + Math.max(0, mag - 2) * 2.5);
export const classeVia = (o: OcorrenciaVia) =>
  o.categoria === 11 ? "via-alag" : o.categoria === 8 ? (o.nova ? "via-nova" : "via-antiga") : o.categoria === 1 ? "via-acid" : o.categoria === 6 ? "via-cong" : "via-outra";

/** Avisos ativos (cheios) e previstos (tracejados); os que atingem o ponto entram no enquadramento. */
export function desenharAvisos(g: L.LayerGroup, dados: Pick<Avisos, "ativos" | "proximos">, limites: L.LatLngBounds): boolean {
  let algumAtinge = false;
  const desenhar = (a: Aviso, futuro: boolean) => {
    for (const poligono of a.poligonos) {
      const aneis = poligono.map((anel) => anel.map(([lon, lat]) => [lat, lon] as L.LatLngTuple));
      const p = L.polygon(aneis, {
        color: corSegura(a), weight: a.atinge ? 2.5 : 1.5, fillOpacity: futuro ? 0.06 : a.atinge ? 0.3 : 0.16,
        dashArray: futuro ? "5 6" : undefined, className: `av-poligono${futuro ? " futuro" : ""}`,
      });
      const b = el("div", "balao");
      b.appendChild(el("strong", "", a.evento || a.titulo));
      b.appendChild(el("div", "", `${a.severidade}${futuro ? " · previsto" : ""}`));
      if (a.area) b.appendChild(el("div", "", a.area));
      p.bindPopup(b, OPCOES_BALAO).addTo(g);
      if (a.atinge) {
        limites.extend(p.getBounds());
        algumAtinge = true;
      }
    }
  };
  dados.proximos.forEach((a) => desenhar(a, true));
  dados.ativos.forEach((a) => desenhar(a, false));
  return algumAtinge;
}

/** Desastres do GDACS: area (so laranja/vermelho: a verde cobre regioes inteiras e polui) e ponto; perto entra no quadro. */
export function desenharDesastres(g: L.LayerGroup, perto: Desastre[], limites: L.LatLngBounds, raioKm = 500): boolean {
  let algum = false;
  for (const d of perto) {
    if (d.caixa && d.grau >= 1) {
      const [o, l, s, n] = d.caixa;
      L.rectangle([[s, o], [n, l]], { className: `gdacs-area g${d.grau}`, interactive: false }).addTo(g);
    }
    if (d.lat != null && d.lon != null) {
      L.circleMarker([d.lat, d.lon], { radius: 7, className: `gdacs-ponto g${d.grau}` })
        .bindPopup(balao(`${d.tipo} · ${d.alerta}`, d.na_area ? "você está na área" : `a ${d.km} km`, d.pais ?? ""), OPCOES_BALAO).addTo(g);
      if (d.km <= raioKm) { limites.extend([d.lat, d.lon]); algum = true; }
    }
  }
  return algum;
}

export function desenharSismos(g: L.LayerGroup, sismos: Sismo[], limites: L.LatLngBounds, soRecentesH: number | null = null): boolean {
  let algum = false;
  for (const s of sismos) {
    if (s.lat == null || s.lon == null || (soRecentesH != null && s.horas > soRecentesH)) continue;
    const quando = s.horas < 48 ? `há ${s.horas.toFixed(0)} h` : `há ${(s.horas / 24).toFixed(0)} dias`;
    L.circleMarker([s.lat, s.lon], { radius: raioSismo(s.mag), className: `sismo${s.horas <= 24 ? " recente" : ""}` })
      .bindPopup(balao(`Sismo M${s.mag.toFixed(1)}`, `${s.km} km · ${quando}`, s.lugar ?? ""), OPCOES_BALAO).addTo(g);
    limites.extend([s.lat, s.lon]);
    algum = true;
  }
  return algum;
}

export function desenharFogo(g: L.LayerGroup, incendios: Incendio[], limites: L.LatLngBounds): boolean {
  for (const i of incendios) {
    L.circleMarker([i.lat, i.lon], { radius: 4 + Math.min(6, i.focos), className: `incendio ${classeFogo(i.frp)}` })
      .bindPopup(balao(`Incêndio a ${i.km.toFixed(1)} km`, `${i.focos} foco(s)${i.frp !== null ? ` · ${i.frp.toFixed(1)} MW` : ""}`,
        `confiança ${i.confianca}`), OPCOES_BALAO).addTo(g);
    limites.extend([i.lat, i.lon]);
  }
  return incendios.length > 0;
}

/** Ocorrencias de transito: congestionamento por baixo, o que pesa por cima. */
export function desenharVias(g: L.LayerGroup, lista: OcorrenciaVia[], limites: L.LatLngBounds | null = null): boolean {
  for (const o of [...lista].sort((a, b) => (a.categoria === 6 ? -1 : 0) - (b.categoria === 6 ? -1 : 0))) {
    const quando = o.horas == null ? "" : o.horas < 48 ? `há ${o.horas.toFixed(0)} h` : `há ${(o.horas / 24).toFixed(0)} dias`;
    const b = balao(`${o.tipo}${o.nova ? " (nova)" : ""}`, [o.de, o.para].filter(Boolean).join(" → "), o.dois_sentidos ? "nos dois sentidos" : "",
      o.atraso_s ? `atraso ${Math.round(o.atraso_s / 60)} min` : "", quando, `${o.km.toFixed(1)} km`);
    const pts = o.linha.map(([la, lo]) => [la, lo] as [number, number]);
    if (!pts.length) continue;
    (pts.length > 1 ? L.polyline(pts, { className: `via ${classeVia(o)}`, weight: 4 }) : L.circleMarker(pts[0], { radius: 6, className: `via ${classeVia(o)}` }))
      .bindPopup(b, OPCOES_BALAO).addTo(g);
    if (limites && o.categoria !== 6) pts.forEach((p) => limites.extend(p));
  }
  return lista.length > 0;
}

/** Voce (ponto pulsante) e, se houver, a casa. */
export function desenharVoce(g: L.LayerGroup, voce: Ponto, casa: Ponto | null = null) {
  if (casa) L.marker(ll(casa), { icon: L.divIcon({ className: "casa-marca", iconSize: [12, 12] }), title: "Sua casa", keyboard: false }).addTo(g);
  L.marker(ll(voce), { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
}
