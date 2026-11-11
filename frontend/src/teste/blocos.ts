import type { BlocosAmbiente, RiscosCard, SaudeCard } from "../tipos";

const AGORA = Date.parse("2026-11-10T15:00:00Z");

const blocos = (): BlocosAmbiente => ({
  lat: -3.72, lon: -38.54,
  ar: {
    aqi: 53, categoria: "Moderado", cor: "#ffff00", aqi_europeu: 30,
    recomendacao: "Pessoas muito sensíveis devem evitar esforço prolongado ao ar livre.",
    poluentes: [{ chave: "pm2_5", nome: "PM2.5", valor: 10, ref_oms: 15, pct: 67 },
      { chave: "pm10", nome: "PM10", valor: 18.2, ref_oms: 45, pct: 40 },
      { chave: "ozone", nome: "O₃", valor: 250, ref_oms: 100, pct: 250 }],
    dominante: "O₃", poeira: 4,
    uv: { agora: 0, max: 11.2, hora_max: "11:00", categoria: "Extremo", cor: "#b567a4",
      orientacao: "Evite exposição nas horas de pico.", horas: [{ hora: "10:00", uv: 6.5 }, { hora: "11:00", uv: 11.2 }] },
    uv_amanha: { max: 9.4, categoria: "Muito alto", cor: "#e53210" },
    polen: [], fuso: "America/Fortaleza",
    serie: Array.from({ length: 73 }, (_, k) => ({ t: new Date(AGORA + (k - 24) * 3_600_000).toISOString(), aqi: 50 + (k === 60 ? 30 : 0), pm25: 10 })),
    pico: { t: new Date(AGORA + 36 * 3_600_000).toISOString(), aqi: 80, categoria: "Moderado", cor: "#ffff00" },
  },
  rios: { serie: [{ dia: "2026-11-10", vazao: 100, mediana: 110 }, { dia: "2026-11-11", vazao: 250, mediana: 120 },
    { dia: "2026-11-12", vazao: 420, mediana: 130 }], hoje: "2026-11-10", pico_m3s: 420, pico_dia: "2026-11-12", fator: 3.2, relevante: true },
  sismos: [{ mag: 4.8, lugar: "50 km W of X", km: 40, quando: "2026-11-10T09:00:00Z", horas: 6, link: "https://earthquake.usgs.gov/e/1" }],
  fogo: { ativo: false, focos: 0, mais_perto_km: null, lista: [], satelites: [], ultima_deteccao: null, por_dia: [] },
  nivel: 1, motivos: ["rio com vazão prevista 3.2× a mediana (2026-11-12)"], erros: {}, atualizado: new Date(AGORA).toISOString(),
});

const base = () => {
  const b = blocos();
  return { lat: b.lat, lon: b.lon, janela: "24h", erros: {}, atualizado: b.atualizado };
};

export const saudeCard = (extra: Partial<SaudeCard> = {}): SaudeCard => ({
  ...base(), ar: blocos().ar, nivel: 1, motivos: ["surto recente no seu país (OMS): Dengue - Brazil"],
  surtos: { pais: "Brasil", lista: [
    { titulo: "Dengue - Brazil", data: "2026-11-01T00:00:00Z", recente: true, seu_pais: true, link: "https://www.who.int/d/1" },
    { titulo: "Ebola - Democratic Republic of the Congo", data: "2026-11-06T00:00:00Z", recente: true, seu_pais: false, link: null },
  ] },
  ...extra,
});

export const riscosCard = (extra: Partial<RiscosCard> = {}): RiscosCard => ({
  ...base(), sismos: blocos().sismos, fogo: blocos().fogo, rios: blocos().rios, nivel: 2,
  motivos: ["alerta vermelho do GDACS: seca (você está na área do evento)", "rio com vazão prevista 3.2× a mediana (2026-11-12)"],
  desastres: {
    perto: [{ titulo: "Red drought", tipo: "Seca", alerta: "VERMELHO", grau: 2, km: 480, na_area: true, seu_pais: true, pais: "Brazil",
      link: "https://gdacs/1", data: null }],
    mundo: [{ titulo: "Orange cyclone", tipo: "Ciclone tropical", alerta: "LARANJA", grau: 1, km: 18000, na_area: false, seu_pais: false,
      pais: "Philippines", link: "javascript:alert(1)", data: null }],
    mundo_total: 1, atualizado: new Date(AGORA).toISOString(),
  },
  ...extra,
});
