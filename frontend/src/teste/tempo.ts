import type { DiaTempo, HoraTempo, TempoCard } from "../tipos";

const AGORA = Date.parse("2026-11-10T15:00:00Z");

const hora = (k: number): HoraTempo => ({
  t: new Date(AGORA + (k - 24) * 3_600_000).toISOString(), temp: 26 + (k % 24) / 6, sensacao: 29 + (k % 24) / 6,
  chuva_prob: k > 30 ? 60 : 10, chuva: k === 40 ? 2.5 : 0, neve: 0, codigo: 2, vento: 18, rajada: 32, uv: 0,
});

const dia = (i: number): DiaTempo => ({
  dia: `2026-11-${String(10 + i).padStart(2, "0")}`, codigo: i === 1 ? 63 : 2, condicao: i === 1 ? "Chuva moderada" : "Parcialmente nublado",
  icone: i === 1 ? "chuva" : "parcial", max: 31, min: 24, sensacao_max: 35, sensacao_min: 26, chuva: i === 1 ? 18 : 0,
  chuva_prob: i === 1 ? 80 : 20, neve: 0, rajada: 40, uv_max: 11,
  nascer: `2026-11-${String(10 + i).padStart(2, "0")}T05:30:00-03:00`, por: `2026-11-${String(10 + i).padStart(2, "0")}T17:40:00-03:00`,
});

export function tempoCard(extra: Partial<TempoCard> = {}): TempoCard {
  return {
    lat: -3.72, lon: -38.54, janela: "24h", fuso: "America/Fortaleza",
    agora: { temp: 29.4, sensacao: 33.1, umidade: 70, chuva: 0, nuvens: 40, pressao: 1011.2, vento: 18, vento_dir: 100, rajada: 32,
      dia: true, codigo: 2, condicao: "Parcialmente nublado", icone: "parcial" },
    serie: Array.from({ length: 49 }, (_, k) => hora(k)),
    dias: Array.from({ length: 7 }, (_, i) => dia(i)),
    uv: { agora: 9, max: 11.2, hora_max: "11:00", categoria: "Extremo", cor: "#b567a4",
      orientacao: "Evite exposição nas horas de pico.", horas: [{ hora: "10:00", uv: 6.5 }, { hora: "11:00", uv: 11.2 }] },
    uv_amanha: { max: 9.4, categoria: "Muito alto", cor: "#e53210" },
    sol: { nascer: "2026-11-10T05:30:00-03:00", por: "2026-11-10T17:40:00-03:00" },
    nivel: 1, motivos: ["chuva de até 60 mm prevista (amanhã)"], atualizado: new Date(AGORA).toISOString(),
    ...extra,
  };
}
