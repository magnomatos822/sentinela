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
    polen: [], fuso: "America/Fortaleza",
    serie: Array.from({ length: 73 }, (_, k) => ({ t: new Date(AGORA + (k - 24) * 3_600_000).toISOString(), aqi: 50 + (k === 60 ? 30 : 0), pm25: 10 })),
    pico: { t: new Date(AGORA + 36 * 3_600_000).toISOString(), aqi: 80, categoria: "Moderado", cor: "#ffff00" },
  },
  rios: { serie: [{ dia: "2026-11-10", vazao: 100, mediana: 110 }, { dia: "2026-11-11", vazao: 250, mediana: 120 },
    { dia: "2026-11-12", vazao: 420, mediana: 130 }], hoje: "2026-11-10", pico_m3s: 420, pico_dia: "2026-11-12", fator: 3.2, relevante: true },
  sismos: [{ mag: 4.8, lugar: "50 km W of X", km: 40, lat: -3.7, lon: -38.9, quando: "2026-11-10T09:00:00Z", horas: 6, link: "https://earthquake.usgs.gov/e/1" }],
  fogo: { ativo: false, focos: 0, mais_perto_km: null, lista: [], incendios: [], satelites: [], ultima_deteccao: null, por_dia: [] },
  nivel: 1, motivos: ["rio com vazão prevista 3.2× a mediana (2026-11-12)"], erros: {}, atualizado: new Date(AGORA).toISOString(),
});

const base = () => {
  const b = blocos();
  return { lat: b.lat, lon: b.lon, janela: "24h", erros: {}, atualizado: b.atualizado };
};

const semanas = (n: number, f: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ t: new Date(AGORA - (n - i) * 7 * 86_400_000).toISOString().slice(0, 10), v: f(i) }));

export const saudeCard = (extra: Partial<SaudeCard> = {}): SaudeCard => ({
  ...base(), ar: blocos().ar, nivel: 1, motivos: ["surto recente no seu país (OMS): Dengue - Brazil"],
  calor: { risco: 1, categoria: "moderado", sensacao_max: 35.2, dia_sensacao: "2026-11-10", noite_min: 25.1, dia_noite: "2026-11-11",
    sensacao_min: 26, uv: { max: 11.2, hora_max: "11:00", categoria: "Extremo", cor: "#b567a4" } },
  mosquitos: { cobertura: true, municipio: { codigo: "2304400", nome: "Fortaleza" }, sem_dados: ["Zika"], doencas: [
    { chave: "dengue", nome: "Dengue", nivel: 1, nivel_nome: "baixo", casos_est: 91, casos: 5, incidencia: 3.5, rt: 0.89, semana: "44/2026",
      inicio_semana: "2026-11-01", municipio: "Fortaleza", serie: semanas(12, (i) => 80 + i).map((s) => ({ t: s.t, casos: s.v })) },
    { chave: "chikungunya", nome: "Chikungunya", nivel: 2, nivel_nome: "atenção", casos_est: 7, casos: 1, incidencia: 0.3, rt: 1.1,
      semana: "44/2026", inicio_semana: "2026-11-01", municipio: "Fortaleza", serie: [] }] },
  respiratorios: { cobertura: true, pais: "Brasil", tendencia: "estável",
    semanas: semanas(12, (i) => 2 + (i % 3)).map((s, i) => ({ t: s.t, semana: `${33 + i}/2026`, amostras: i === 11 ? 50 : 9000, influenza: 200,
      positividade: s.v, vsr: 100, completa: i !== 11 })),
    ultima: { t: "2026-10-26", semana: "43/2026", amostras: 9418, influenza: 214, positividade: 2.3, vsr: 107, completa: true } },
  medicamentos: { cobertura: true, municipio: { codigo: "2304400", nome: "Fortaleza" }, reporta: true, posicao: "2026-11-08", dias_desde_posicao: 3,
    unidades: 7, unidades_paradas: 1, produtos: 420, lotes: 1299, vencendo_30d: 12, posicao_anterior: "2026-10-18", produtos_antes: 500, variacao_pct: -16,
    programas: [
      { sigla: "AF", nome: "Farmácia básica", produtos: 120, lotes: 332, vencendo_30d: 5, produtos_antes: 160, variacao_pct: -25 },
      { sigla: "ODONTO", nome: "Odontologia", produtos: 200, lotes: 380, vencendo_30d: 0, produtos_antes: 190, variacao_pct: 5.3 },
      { sigla: "JUD", nome: "Demandas judiciais", produtos: 100, lotes: 312, vencendo_30d: 7, produtos_antes: null, variacao_pct: null }],
    historico: [{ t: "2026-10-18", produtos: 500 }, { t: "2026-11-01", produtos: 450 }, { t: "2026-11-08", produtos: 420 }] },
  fumaca: { provavel: false, incendio_km: null, pm25: 10 },
  recomendacoes: [
    { grupo: "todos", texto: "Surto recente no seu país: Dengue - Brazil. Veja o boletim da OMS.", fonte: "OMS", card: "saude", nivel: 1 },
    { grupo: "todos", texto: "Calor moderado: beba água ao longo do dia e evite sol e esforço das 10h às 16h.", fonte: "Open-Meteo", card: "clima", nivel: 0 },
    { grupo: "sensiveis", texto: "Idosos, crianças e gestantes sofrem mais com o calor: mantenha ambientes ventilados.", fonte: "Open-Meteo", card: "clima", nivel: 0 }],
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
      link: "https://gdacs/1", data: null, codigo: "DR", lat: -8, lon: -40, caixa: [-45, -35, -12, -2] }],
    mundo: [{ titulo: "Orange cyclone", tipo: "Ciclone tropical", alerta: "LARANJA", grau: 1, km: 18000, na_area: false, seu_pais: false,
      pais: "Philippines", link: "javascript:alert(1)", data: null }],
    mundo_total: 1, atualizado: new Date(AGORA).toISOString(),
  },
  ...extra,
});
