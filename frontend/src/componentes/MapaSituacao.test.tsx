// Mapa de situacao (MapaSituacao.tsx): camadas dos cards num mapa so, ligaveis, escolha guardada no navegador.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Periodico } from "../api";
import { avisos } from "../teste/avisos";
import { infraCard, riscosCard } from "../teste/blocos";
import type { Cards } from "../visao";
import { CAMADAS, MapaSituacao, contagem, lerCamadas } from "./MapaSituacao";

const p = <T,>(dados: T | null): Periodico<T> => ({ dados, erro: null, ultimaResposta: null });
const cards = (): Cards => ({ avisos: p(avisos()), riscos: p(riscosCard()), infra: p(infraCard()) });
const CENTRO = { lat: -3.72, lon: -38.54 };

afterEach(() => { cleanup(); localStorage.clear(); });

describe("mapa de situação", () => {
  it("contagem por camada e todas ligadas por padrão", () => {
    const n = contagem(cards());
    expect(Object.keys(n)).toEqual(CAMADAS.map((c) => c.chave));
    expect(n.avisos).toBe(avisos().ativos.length + avisos().proximos.length);
    expect(n.desastres).toBe(riscosCard().desastres!.perto.length);
    expect([...lerCamadas()]).toEqual(CAMADAS.map((c) => c.chave));
    expect(contagem({})).toEqual({ avisos: 0, fogo: 0, sismos: 0, desastres: 0, vias: 0 });
  });

  it("fechado não monta o mapa; aberto mostra os chips e guarda a escolha", async () => {
    const r = render(<MapaSituacao cards={cards()} centro={CENTRO} abertoInicial={false} />);
    expect(r.container.querySelector(".mapa-situacao")).toBeNull();
    cleanup();
    const { container } = render(<MapaSituacao cards={cards()} centro={CENTRO} casa={{ lat: -3.7171, lon: -38.5359 }} abertoInicial />);
    await act(async () => {});
    expect(container.querySelector(".mapa-situacao")?.getAttribute("aria-label")).toBe("Mapa de situação: 5 camada(s) ligada(s)");
    expect(container.querySelector(".casa-marca")).toBeTruthy();
    const chip = screen.getByRole("button", { name: /^Avisos oficiais \d+$/ });
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(JSON.parse(localStorage.getItem("sentinela:camadas")!)).not.toContain("avisos");
    expect(lerCamadas().has("avisos")).toBe(false);
  });

  it("sem posição: diz que não há onde centrar", () => {
    render(<MapaSituacao cards={cards()} centro={null} abertoInicial />);
    expect(screen.getByText("Sem posição para centrar o mapa.")).toBeTruthy();
  });
});
