import type { Estado, Setor } from "../tipos";

const CENTRO = { lat: -3.7171, lon: -38.5359 };
const KX = 111.32 * Math.cos((CENTRO.lat * Math.PI) / 180);
const KY = 110.57;
export const em = (dnKm: number, deKm: number) => ({ lat: CENTRO.lat + dnKm / KY, lon: CENTRO.lon + deKm / KX });

const setor = (i: number, chave: string, titulo: string, nivel: Setor["nivel"], extra: Partial<Setor> = {}): Setor => ({
  chave, codigo: `SEC-${String(i).padStart(2, "0")}`, titulo, nivel,
  rotulo: ({ "0": "VERDE", "1": "AMARELO", "2": "VERMELHO", null: "SEM DADOS" } as Record<string, string>)[String(nivel)],
  resumo: `resumo ${chave}`, detalhes: [{ t: "linha", u: null }], radar: null, ...extra,
});

export function estadoTeste(): Estado {
  return {
    atualizado_em: "2026-11-10T13:16:11-03:00", geral: 1, rede: 0,
    local: { lat: -3.7319, lon: -38.5267, raio_nm: 250 },
    setores: [
      setor(1, "conectividade", "Conectividade (medida daqui)", 0),
      setor(2, "inmet", "Avisos meteorológicos INMET", 1, {
        resumo: "<script>alert(1)</script>",
        detalhes: [{ t: "aviso oficial", u: "https://inmet/1" }, { t: "link ruim", u: "javascript:alert(1)" }],
      }),
      setor(3, "clima", "Tempo em Fortaleza", 0),
      setor(4, "ar", "Qualidade do ar", null),
      setor(5, "espaco", "Clima espacial (NOAA SWPC)", 0),
      setor(6, "voos", "Tráfego aéreo regional", 0, {
        radar: {
          hora: "13:16", centro: CENTRO, raio_km: 50, aeroporto: { nome: "SBFZ", lat: -3.7763, lon: -38.5326 },
          ac: [
            { id: "NORTE20", tipo: "B738", ...em(20, 0), km: 20, alt: 12850, rumo: 90, gs: 300, emerg: false },
            { id: "LESTE30", tipo: "A321", ...em(0, 30), km: 30, alt: 3800, rumo: 0, gs: 250, emerg: false },
            { id: "PATIO1", tipo: "A21N", lat: -3.7763, lon: -38.5326, km: 6.6, alt: "ground", rumo: null, gs: 10, emerg: false },
            { id: "SOCORRO", tipo: "", ...em(-10, 10), km: 14, alt: "ground", rumo: 180, gs: null, emerg: true },
          ],
        },
      }),
      setor(7, "economia", "Câmbio", 0, { detalhes: [] }),
      setor(8, "saude", "Surtos (OMS)", 0),
      setor(9, "desastres", "Desastres globais (GDACS)", 0),
      setor(10, "noticias", "Notícias", 2),
    ],
  };
}
