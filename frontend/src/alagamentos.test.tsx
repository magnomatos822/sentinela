// Onde ja alagou no painel: camada do mapa de situacao (liga sozinha com tempestade chegando) e bloco do card Riscos.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodico } from "./api";
import { MapaSituacao, lerCamadas } from "./componentes/MapaSituacao";
import { BlocoAlagou } from "./componentes/PainelRiscos";
import type { Alagamentos, Tempestade } from "./tipos";

const CENTRO = { lat: -3.72, lon: -38.54 };
const p = <T,>(dados: T | null): Periodico<T> => ({ dados, erro: null, ultimaResposta: null });
const alag = (extra: Partial<Alagamentos> = {}): Alagamentos => ({
  pontos: [
    { lat: -3.718, lon: -38.538, rua: "Av. Heráclito Graça → Rua Barão de Aracati", km: 0.3, fonte: "Histórico do Sentinela (alagamentos do TomTom)",
      oficial: false, vezes: 4, primeiro: "2026-03-02T15:00:00Z", ultimo: "2026-11-18T12:00:00Z" },
    { lat: -3.709, lon: -38.56, rua: "ZEIS Pirambu: ponto de alagamento", km: 2.6, fonte: "Prefeitura de Fortaleza (PIRF ZEIS, UECE 2019)", oficial: true, ano: 2019 },
  ],
  areas: [{ poligono: [[-3.761, -38.517], [-3.7609, -38.5165], [-3.7612, -38.5161], [-3.761, -38.517]], nome: "ZEIS Lagamar: área de alagamento",
    fonte: "Prefeitura de Fortaleza (PIRF ZEIS, UECE 2019)", ano: 2019, km: 4.7 }],
  fontes: ["Histórico do Sentinela (alagamentos do TomTom)", "Prefeitura de Fortaleza (PIRF ZEIS, UECE 2019)"],
  cobertura_oficial: true, raio_km: 15, erros: [], nota: null, ...extra });
const tempestade = (chega: boolean): Tempestade => ({ cobertura: true, ativo: true, celulas: [{ id: "c1", lat: -3.72, lon: -38.27, raio_km: 6, raios_10min: 40,
  taxa: 4, intensidade: "moderada", salto: false, vel_kmh: 30, rumo: chega ? 270 : 0, trilha: [], dist_km: 30, de: "L", chega, eta_min: chega ? 38 : null,
  menor_km: 0 }], raios: [], nivel: 2, motivos: [], efeitos: [], fonte: "GOES-19 GLM (NOAA)", nota: "" });

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("onde já alagou", () => {
  it("bloco do card Riscos: histórico próprio com vezes e data, depois o levantamento oficial e as fontes", () => {
    const { container } = render(<BlocoAlagou a={alag()} />);
    const itens = [...container.querySelectorAll(".alagou-lista li")].map((l) => l.textContent);
    expect(itens[0]).toBe("Av. Heráclito Graça → Rua Barão de Aracati: alagou em 4 dias, último 18/11/2026 (a 300 m)");
    expect(itens.slice(1)).toEqual(["ZEIS Pirambu: ponto de alagamento (a 2,6 km, 2019)", "ZEIS Lagamar: área de alagamento (a 4,7 km, 2019)"]);
    expect(container.querySelector(".sub")?.textContent).toMatch(/^Fontes: Histórico do Sentinela .*; Prefeitura de Fortaleza/);
    cleanup();
    const vazio = render(<BlocoAlagou a={alag({ pontos: [], areas: [], fontes: [], cobertura_oficial: false, nota: "Sem camada oficial de alagamentos para sua cidade." })} />);
    expect(vazio.container.textContent).toMatch(/^Nenhum alagamento gravado a até 15 km ainda/);
    expect(vazio.container.textContent).toContain("Sem camada oficial");
  });

  it("camada fica desligada no padrão e liga sozinha com tempestade chegando (desligar à mão é respeitado)", async () => {
    expect(lerCamadas().has("alagou")).toBe(false);
    const sem = render(<MapaSituacao cards={{ alagamentos: p(alag()), tempestade: p(tempestade(false)) }} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    expect(sem.container.querySelector("path.alagou")).toBeNull();
    expect(screen.getByRole("button", { name: "Já alagou 3" }).getAttribute("aria-pressed")).toBe("false");
    cleanup();
    const com = render(<MapaSituacao cards={{ alagamentos: p(alag()), tempestade: p(tempestade(true)) }} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    expect(com.container.querySelectorAll("path.alagou")).toHaveLength(2);
    expect(com.container.querySelector("path.alagou.oficial")).toBeTruthy();
    expect(com.container.querySelector("path.alagou-area")).toBeTruthy();
    expect(com.container.querySelector(".l-alagou")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Já alagou 3" })); });
    expect(com.container.querySelector("path.alagou")).toBeNull();
  });
});
