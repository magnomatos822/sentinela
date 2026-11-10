// Geometria das aeronaves no mapa: distancia, ponto a frente pelo rumo, arco ate o destino.
import type { AeronaveVivo, Ponto, Rota } from "./tipos";

const R_TERRA = 6371;
const rad = (g: number) => (g * Math.PI) / 180;
const graus = (r: number) => (r * 180) / Math.PI;

export const MINUTOS_A_FRENTE = 5;

export function distKm(a: Ponto, b: Ponto): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return R_TERRA * 2 * Math.asin(Math.sqrt(h));
}

/** Ponto a `km` de `p` seguindo o rumo (0 = norte, sentido horario), sobre a esfera. */
export function destino(p: Ponto, rumo: number, km: number): Ponto {
  const d = km / R_TERRA;
  const la1 = rad(p.lat);
  const th = rad(rumo);
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(th));
  const lo2 = rad(p.lon) + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return { lat: graus(la2), lon: ((graus(lo2) + 540) % 360) - 180 };
}

/** Pontos do arco de grande circulo de a ate b (para a linha tracejada ate o destino). */
export function arco(a: Ponto, b: Ponto, n = 48): Ponto[] {
  const d = distKm(a, b) / R_TERRA;
  if (d < 1e-9) return [a, b];
  const [la1, lo1, la2, lo2] = [rad(a.lat), rad(a.lon), rad(b.lat), rad(b.lon)];
  const pts: Ponto[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
    const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
    const z = A * Math.sin(la1) + B * Math.sin(la2);
    pts.push({ lat: graus(Math.atan2(z, Math.hypot(x, y))), lon: graus(Math.atan2(y, x)) });
  }
  return pts;
}

/** Onde a aeronave estara em MINUTOS_A_FRENTE mantendo rumo e velocidade; null se parada ou sem dados. */
export function pontoAFrente(a: AeronaveVivo, minutos = MINUTOS_A_FRENTE): Ponto | null {
  if (a.alt === "ground" || typeof a.rumo !== "number" || typeof a.gs !== "number" || a.gs < 30) return null;
  return destino(a, a.rumo, (a.gs * 1.852 * minutos) / 60);
}

export function estiloRota(rota: Rota): { classe: string; rotulo: string } {
  if (rota.plausivel) return { classe: "rota", rotulo: "rota programada" };
  return { classe: "rota incerta", rotulo: rota.plausivel === false ? "rota não confirmada pelo rumo" : "rota programada (rumo desconhecido)" };
}

export function fmtAlt(alt: number | string | null): string {
  if (alt === "ground") return "SOLO";
  if (typeof alt !== "number") return "alt ?";
  return alt < 10000 ? `${alt.toFixed(0)} ft` : `FL${String(Math.round(alt / 100)).padStart(3, "0")}`;
}

export const fmtRota = (r: Rota) => `${r.origem.iata || r.origem.icao} → ${r.destino.iata || r.destino.icao}`;
