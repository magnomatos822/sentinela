import type { Aviso, Avisos } from "../tipos";

export const aviso = (extra: Partial<Aviso> = {}): Aviso => ({
  id: "a1", fonte: "INMET", evento: "Acumulado de Chuva", severidade: "Perigo Potencial", grau: 1, cor: "#FFFE00",
  inicio: "2026-11-10T00:01:00-03:00", fim: "2026-11-10T23:59:00-03:00", area: "Metropolitana de Fortaleza",
  titulo: "Acumulado de Chuva · Perigo Potencial", riscos: ["Chuva de até 50 mm/dia."], instrucoes: ["Evite áreas alagadas."],
  link: "https://apiprevmet3.inmet.gov.br/avisos/rss/1",
  poligonos: [[[[-38.7, -3.9], [-38.3, -3.9], [-38.3, -3.5], [-38.7, -3.5], [-38.7, -3.9]]]], atinge: true, distancia_km: 0,
  ...extra,
});

export const avisos = (extra: Partial<Avisos> = {}): Avisos => ({
  lat: -3.7171, lon: -38.5359, pais: { codigo: "BR", nome: "Brasil" }, fonte: "INMET", cobertura: true, nota: null,
  erro: null, nivel: 1, ativos: [aviso()], proximos: [], longe_no_pais: 9, pendentes: 0, atualizado: "2026-11-10T15:00:00Z",
  ...extra,
});
