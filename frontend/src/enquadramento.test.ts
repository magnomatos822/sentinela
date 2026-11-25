// Enquadramento dos mapas: sempre no lugar escolhido, no anel de 25 km; so o que esta perto (ate 50 km) amplia o quadro.
// Caso real (23/11/2026): Juazeiro do Norte dentro de um aviso de Baixa Umidade do INMET que cobria boa parte do Nordeste,
// com uma seca do GDACS a 422 km; o mapa ia para a escala da regiao, centrado no aviso.
import L from "leaflet";
import { describe, expect, it } from "vitest";
import { MAPA_PERTO_KM, QuadroPerto, desenharAvisos, desenharDesastres, desenharVulcoes, foraDoQuadro } from "./camadas";
import { aviso } from "./teste/avisos";
import type { Desastre } from "./tipos";

const JUAZEIRO = { lat: -7.21, lon: -39.31 };
const FORTALEZA = { lat: -3.72, lon: -38.54 };
// o poligono real: lat -10,1..-3,4, lon -44,2..-36,4 ([lon, lat])
const baixaUmidade = aviso({ evento: "Baixa Umidade", atinge: true,
  poligonos: [[[[-44.2, -10.1], [-36.4, -10.1], [-36.4, -3.4], [-44.2, -3.4], [-44.2, -10.1]]]] });
const seca: Desastre = { titulo: "Seca", codigo: "DR", tipo: "Seca", alerta: "LARANJA", grau: 1, km: 422, na_area: false, seu_pais: true,
  pais: "Brasil", link: null, data: null, lat: -5.0, lon: -36.0 };
const tamanhoKm = (b: L.LatLngBounds) => b.getSouthWest().distanceTo(b.getNorthEast()) / 1000;

describe("quadro sempre no lugar", () => {
  it("Juazeiro: o aviso do tamanho da região e a seca a 422 km não tiram o lugar do centro nem do raio", () => {
    const g = L.layerGroup();
    const q = new QuadroPerto(JUAZEIRO, 25);
    const antes = tamanhoKm(q);
    desenharAvisos(g, { ativos: [baixaUmidade], proximos: [] }, q);
    desenharDesastres(g, [seca], q);
    q.extend(L.latLng(FORTALEZA.lat, FORTALEZA.lon));                          // casa em Fortaleza, a ~400 km
    expect(tamanhoKm(q)).toBeCloseTo(antes, 0);                                 // continua o quadro do anel (~70 km de diagonal)
    expect(q.getCenter().lat).toBeCloseTo(JUAZEIRO.lat, 2);
    expect(q.getCenter().lng).toBeCloseTo(JUAZEIRO.lon, 2);
    expect(g.getLayers().length).toBeGreaterThan(0);                            // tudo continua desenhado
  });

  it("o que está perto entra: incêndio a ~30 km amplia; caixa pequena entra inteira", () => {
    const q = new QuadroPerto(JUAZEIRO, 25);
    const antes = tamanhoKm(q);
    q.extend([JUAZEIRO.lat + 0.27, JUAZEIRO.lon]);                              // ~30 km ao norte
    expect(tamanhoKm(q)).toBeGreaterThan(antes);
    const q2 = new QuadroPerto(JUAZEIRO, 25);
    q2.extend(L.latLngBounds([[JUAZEIRO.lat - 0.3, JUAZEIRO.lon - 0.3], [JUAZEIRO.lat + 0.3, JUAZEIRO.lon + 0.3]]));   // aviso municipal
    expect(tamanhoKm(q2)).toBeGreaterThan(antes);
    const q3 = new QuadroPerto(JUAZEIRO, 25);
    q3.extend([JUAZEIRO.lat - 1.8, JUAZEIRO.lon]);                              // ~200 km: fica fora
    expect(tamanhoKm(q3)).toBeCloseTo(antes, 0);
    expect(MAPA_PERTO_KM).toBe(50);
  });
});

describe("linha 'fora do quadro'", () => {
  it("Juazeiro: diz que você está dentro do aviso, a seca a 422 km e a casa longe", () => {
    expect(foraDoQuadro({ centro: JUAZEIRO, avisos: [baixaUmidade], desastres: [seca], casa: FORTALEZA })).toEqual([
      "você está dentro de um aviso de baixa umidade que cobre uma área maior que o mapa", "Seca (GDACS) a 422 km",
      `sua casa, a ${Math.round(L.latLng(JUAZEIRO.lat, JUAZEIRO.lon).distanceTo([FORTALEZA.lat, FORTALEZA.lon]) / 1000)} km`]);
  });
  it("Pacatuba sem nada longe: linha vazia; sismos e incêndios longe resumidos", () => {
    const pacatuba = { lat: -3.98, lon: -38.62 };
    expect(foraDoQuadro({ centro: pacatuba, casa: FORTALEZA })).toEqual([]);   // casa a ~30 km: dentro do quadro
    const s = (mag: number, km: number) => ({ mag, lugar: "", km, lat: 0, lon: 0, quando: "", horas: 1, link: null });
    expect(foraDoQuadro({ centro: pacatuba, sismos: [s(4.1, 200)] })).toEqual(["sismo M4,1 a 200 km"]);
    expect(foraDoQuadro({ centro: pacatuba, sismos: [s(4.1, 200), s(3, 20)], incendios: [{ km: 80, lat: 0, lon: 0, focos: 1, frp: 1, confianca: "nominal" }] }))
      .toEqual(["sismo M4,1 a 200 km", "1 incêndio(s) a mais de 50 km"]);
  });

  it("vulcão longe só entra em fora do quadro; perto não amplia além de 50 km", () => {
    const centro = { lat: 14.6, lon: -90.5 };
    const v = (nome: string, km: number, lat: number, lon: number) => ({ nome, pais: "Guatemala", km, lat, lon, periodo: "", status: "", link: null });
    expect(foraDoQuadro({ centro, vulcoes: [v("Fuego", 45, 14.47, -90.88), v("Santa Maria", 110, 14.76, -91.55)] })).toEqual(["vulcão Santa Maria a 110 km"]);
    const g = L.layerGroup(), q = new QuadroPerto(centro, 25);
    desenharVulcoes(g, [v("Fuego", 45, 14.47, -90.88), v("Santa Maria", 110, 14.76, -91.55)], q);
    expect(g.getLayers()).toHaveLength(2);                        // os dois desenhados (ao afastar o zoom aparecem)
    expect(q.contains([14.76, -91.55])).toBe(false);              // o de 110 km nao amplia o quadro
  });
});
