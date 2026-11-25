// Tempestade com raios no painel: bloco do card Tempo, nivel, barra, mapa e o sinal do motor adiante.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodico } from "./api";
import { adiante, chegadaNoPonto, entradaDosCards, idaParaCasa } from "./adiante";
import { BarraStatus } from "./componentes/BarraStatus";
import { MapaSituacao } from "./componentes/MapaSituacao";
import { BlocoTempestade, fraseCelula } from "./componentes/Tempestade";
import { deTempo } from "./nivelLocal";
import { estadoTeste } from "./teste/dados";
import { tempoCard } from "./teste/tempo";
import type { CelulaTempestade, Tempestade } from "./tipos";

const AGORA = Date.parse("2026-11-10T15:00:00Z");   // 12:00 em Fortaleza
const PONTO = { lat: -3.72, lon: -38.54 };
const p = <T,>(dados: T | null): Periodico<T> => ({ dados, erro: null, ultimaResposta: null });
const leste = (km: number) => ({ lat: PONTO.lat, lon: PONTO.lon + km / (111.32 * Math.cos((PONTO.lat * Math.PI) / 180)) });

function celula(extra: Partial<CelulaTempestade> = {}): CelulaTempestade {
  return { id: "c1", ...leste(30), raio_km: 6, raios_10min: 40, taxa: 4, intensidade: "moderada", salto: false, vel_kmh: 30, rumo: 270,
    trilha: [leste(40), leste(35), leste(30)], dist_km: 30, de: "L", chega: true, eta_min: 38, menor_km: 0, ...extra };
}
function tempestade(extra: Partial<Tempestade> = {}): Tempestade {
  return { cobertura: true, ativo: true, atraso_s: 60, celulas: [celula()], raios: [{ ...leste(30), idade_min: 3 }],
    raio_mais_perto_km: 28, nivel: 2, motivos: ["tempestade moderada com raios chega em ~38 min"],
    efeitos: ["Raio: abrigue-se num prédio ou carro fechado; nunca embaixo de árvore, em campo aberto ou na água."],
    fonte: "GOES-19 GLM (NOAA)", observado: new Date(AGORA).toISOString(), nota: "Só tempestades com raios aparecem.", ...extra };
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("tempestade no painel", () => {
  it("bloco do card Tempo: onde, de onde, quando, intensidade, efeitos e fonte; sem célula some", () => {
    expect(fraseCelula(celula(), AGORA)).toBe("a 30 km, vindo de L a 30 km/h · chega em ~38 min (12:38)");
    expect(fraseCelula(celula({ vel_kmh: null, rumo: null, chega: false, eta_min: null }), AGORA)).toBe("a 30 km, parada ou sem direção definida");
    const { container } = render(<BlocoTempestade t={tempestade()} agora={AGORA} />);
    expect(container.querySelector(".amb-tit")?.textContent).toBe("Tempestade com raios a caminho");
    expect(container.querySelector(".tempestade-frase")?.textContent).toBe("Tempestade moderada com raios a 30 km, vindo de L a 30 km/h · chega em ~38 min (12:38).");
    expect(container.querySelector(".tempestade-efeitos li")?.textContent).toMatch(/^Raio: abrigue-se/);
    expect(container.querySelector(".sub")?.textContent).toMatch(/^Fontes: GOES-19 GLM \(NOAA\) \(raios de 1 min atrás\)/);
    cleanup();
    expect(render(<BlocoTempestade t={tempestade({ celulas: [], nivel: 0 })} />).container.innerHTML).toBe("");
    expect(render(<BlocoTempestade t={tempestade({ cobertura: false })} />).container.innerHTML).toBe("");
  });

  it("tempestade soma ao nível do card Tempo e vai na frente do resumo", () => {
    const r = deTempo(tempoCard({ nivel: 0, motivos: [] }), tempestade());
    expect(r?.nivel).toBe(2);
    expect(r?.resumo).toMatch(/^Tempestade moderada com raios chega em ~38 min · /);
    expect(deTempo(tempoCard({ nivel: 1 }), tempestade({ cobertura: false }))?.nivel).toBe(1);
  });

  it("barra mostra a chegada antes do Prepare-se; mapa desenha a célula, a trilha e o cone", async () => {
    const { container } = render(<BarraStatus estado={estadoTeste()} cards={{ tempo: p(tempoCard()), tempestade: p(tempestade()) }} lugar="x" agora={AGORA} />);
    expect(container.querySelector(".bs-tempestade")?.textContent).toBe("Tempestade: chega em ~38 min");
    expect(container.querySelector(".bs-tempestade")?.getAttribute("href")).toMatch(/^#sec-\d\d$/);
    cleanup();
    const m = render(<MapaSituacao cards={{ tempestade: p(tempestade()) }} centro={PONTO} abertoInicial />);
    await act(async () => {});
    expect(m.container.querySelector("path.celula-area.moderada.chega")).toBeTruthy();
    expect(m.container.querySelector("path.celula-trilha")).toBeTruthy();
    expect(m.container.querySelector("path.celula-cone.chega")).toBeTruthy();
    expect(m.container.querySelectorAll("path.raio-glm")).toHaveLength(1);
  });
});

describe("motor adiante: tempestade", () => {
  it("chegada recalculada com o tempo que passou (mesma conta do servidor)", () => {
    const c = { ...leste(30), raio_km: 6, vel_kmh: 30, rumo: 270, intensidade: "moderada", salto: false };
    const ja = chegadaNoPonto(c, AGORA, PONTO, AGORA);
    expect(ja.chega && ja.de).toBe("L");
    expect(Math.abs((ja.eta_min as number) - 38)).toBeLessThanOrEqual(1);
    const depois = chegadaNoPonto(c, AGORA, PONTO, AGORA + 10 * 60_000);
    expect(Math.abs((depois.eta_min as number) - 28)).toBeLessThanOrEqual(1);   // 10 min depois, chega 10 min antes
    expect(chegadaNoPonto({ ...c, rumo: 0 }, AGORA, PONTO, AGORA).chega).toBe(false);   // indo para o norte: passa ao lado
  });

  it("sinal: Alerta, prazo para sair e chegar em casa, ou abrigar-se", () => {
    const entrada = entradaDosCards({ tempo: p(tempoCard()), tempestade: p(tempestade()) });
    const casa = leste(-2);   // casa 2 km a oeste: ~35 min a pe, nao da tempo -> abrigar
    const longe = adiante({ entrada, agora: AGORA, ida: idaParaCasa(PONTO, casa), pos: PONTO });
    const s = longe.sinais.find((x) => x.id === "tempestade")!;
    expect(s).toMatchObject({ nivel: 2, horizonte: "horas", card: "clima" });
    expect(s.titulo).toMatch(/^Tempestade com raios chega às 12:3\d$/);
    expect(longe.modo).toBe("preparar");
    const perto = adiante({ entrada, agora: AGORA, ida: idaParaCasa(PONTO, leste(-0.5)), pos: PONTO }).sinais.find((x) => x.id === "tempestade")!;
    expect(perto.destinoCasa).toBe(true);
    expect(perto.acao).toMatch(/^Para chegar em casa antes \(\d+ min a pé\), saia até 12:\d\d; senão, abrigue-se num prédio\.$/);
    expect(adiante({ entrada, agora: AGORA }).sinais.find((x) => x.id === "tempestade")).toBeUndefined();   // sem posicao
  });
});
