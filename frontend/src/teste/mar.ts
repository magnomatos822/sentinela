import type { HoraMar, MarCosta } from "../tipos";

const AGORA = Date.parse("2026-11-10T15:00:00Z"); // 12:00 em UTC-3

const hora = (i: number): HoraMar => ({
  t: new Date(AGORA + i * 3_600_000).toISOString(), mare: Math.round(1.2 * Math.sin((2 * Math.PI * (i + 2)) / 12.42) * 100) / 100,
  onda: 1.2, onda_dir: 70, onda_periodo: 5.5, swell: 0.5, swell_dir: 60, swell_periodo: 9, onda_vento: 0.9,
  vento: 20, rajada: 35, vento_dir: 100, corrente: 0.5, corrente_dir: 310, agua: 29.5,
});

export const marCosta = (extra: Partial<MarCosta> = {}): MarCosta => ({
  lat: -3.72, lon: -38.54, litoral: true, costa_km: 2.4, celula_km: 19.8, fuso: "America/Fortaleza",
  agora: hora(0), serie: Array.from({ length: 85 }, (_, k) => hora(k - 12)),
  mares: [{ t: "2026-11-10T10:47:00-03:00", altura: -0.79, tipo: "baixa" }, { t: "2026-11-10T16:54:00Z", altura: 1.11, tipo: "alta" }],
  proximas_mares: [{ t: "2026-11-10T16:54:00Z", altura: 1.11, tipo: "alta" }, { t: "2026-11-10T22:42:00-03:00", altura: -0.98, tipo: "baixa" }],
  amplitude_hoje: 2.36, sizigia: { ativa: true, fase: "Lua nova", dias_da_sizigia: 1.1 },
  sol: { nascer: "2026-11-10T05:09:00-03:00", por: "2026-11-10T17:26:00-03:00" },
  nivel: 0, motivos: [], atualizado: new Date(AGORA).toISOString(), ...extra,
});
