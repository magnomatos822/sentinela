// Medido na costa: marégrafo (medido x previsto) e tsunami (mensagens oficiais e DART do mesmo oceano).
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { marCosta } from "../teste/mar";
import type { Maregrafo, TsunamiBloco } from "../tipos";
import { BlocoMaregrafo, BlocoTsunami, emTornoDaMedia } from "./CostaMedida";
import { PainelMar } from "./PainelMar";

afterEach(cleanup);
const AGORA = Date.parse("2026-11-23T14:35:00Z");
const M: Maregrafo = { fonte: "IOC/UNESCO (marégrafos)", cobertura: true, estacao: { codigo: "fort", nome: "Fortaleza", km: 7.9 },
  sensor: "rad", ultimo: { t: "2026-11-23T14:30:00+00:00", nivel: 5.258 }, serie: [], diferenca_m: 0.12, comparadas_h: 24 };
const T: TsunamiBloco = { fonte: "NOAA", bacia: "Atlântico", erros: {},
  mensagens: [{ centro: "PTWC", boletim: "TSUNAMI INFORMATION STATEMENT NUMBER 1", regiao: "Vanuatu Region", t: "2026-11-23T02:49:16Z",
    lat: -13.5, lon: 172.3, categoria: "Informação", magnitude: 6.5, link: "https://www.tsunami.gov/x.txt", km: 15812 }],
  dart: [{ id: "42407", nome: "SOUTH PUERTO RICO", km: 3712, ultima: "2026-11-23T12:00:00+00:00", evento: false },
    { id: "41421", nome: "NORTH ST THOMAS", km: 4006, ultima: "2026-11-23T12:00:00+00:00", evento: false }] };

describe("marégrafo", () => {
  it("estação, última leitura e a diferença em palavras; nunca muda nível", () => {
    const { container } = render(<BlocoMaregrafo m={M} serie={[]} agora={AGORA} />);
    expect(container.querySelector(".sub")?.textContent).toMatch(/^Marégrafo Fortaleza, a 7,9 km · última leitura \d\d:30$/);
    expect(container.querySelector(".mar-dif")?.textContent).toBe("O mar está 12 cm acima do que a maré previa.");
    expect(screen.getByText(/não muda o nível/)).toBeTruthy();
  });
  it("sem horas para comparar, fora da cobertura e fonte fora", () => {
    render(<BlocoMaregrafo m={{ ...M, diferenca_m: null, comparadas_h: 6 }} serie={[]} agora={AGORA} />);
    expect(screen.getByText("Ainda sem horas suficientes para comparar com a maré prevista (6 de 18).")).toBeTruthy();
    cleanup();
    render(<BlocoMaregrafo m={{ fonte: "IOC", cobertura: false, raio_km: 50 }} serie={[]} agora={AGORA} />);
    expect(screen.getByText("Nenhum marégrafo aberto a até 50 km: a maré acima é só a do modelo.")).toBeTruthy();
    cleanup();
    const { container } = render(<BlocoMaregrafo m={{ fonte: "IOC", erro: "ConnectionError" }} serie={[]} agora={AGORA} />);
    expect(container.querySelector(".amb-fora-tit")?.textContent).toBe(" · fonte indisponível");
  });
  it("medido e previsto em torno da própria média (zeros diferentes)", () => {
    const med = [0, 1, 2].map((i) => ({ t: i, v: 5 + i }));
    const prev = [0, 1, 2].map((i) => ({ t: i, v: -1 + i }));
    expect(emTornoDaMedia(med, prev)).toEqual({ medido: [{ t: 0, v: -1 }, { t: 1, v: 0 }, { t: 2, v: 1 }], previsto: [{ t: 0, v: -1 }, { t: 1, v: 0 }, { t: 2, v: 1 }] });
    expect(emTornoDaMedia(med, [])).toBeNull();
  });
});

describe("tsunami", () => {
  it("mensagem oficial com categoria, distância e boletim; DART do mesmo oceano em modo normal", () => {
    const { container } = render(<BlocoTsunami t={T} />);
    expect(container.querySelector(".mar-tsu-msgs li")?.textContent).toMatch(/^Informação · Vanuatu Region · magnitude 6,5 · .* · a 15\.812 km de você · PTWC boletim$/);
    expect(container.querySelector(".mar-tsunami .sub")?.textContent).toBe("DART mais próximas no Atlântico: 42407 a 3.712 km · 41421 a 4.006 km · todas em modo normal.");
    expect(screen.getByText(/GDACS \(card Riscos naturais\)/)).toBeTruthy();
  });
  it("calmo numa linha; modo evento em destaque; fonte fora dita", () => {
    render(<BlocoTsunami t={{ ...T, mensagens: [], erros: { NTWC: "ConnectionError" } }} />);
    expect(screen.getByText("Nenhuma mensagem dos centros oficiais (NTWC e PTWC, da NOAA) nas últimas 24 h.")).toBeTruthy();
    expect(screen.getByText("Fora do ar: NTWC.")).toBeTruthy();
    cleanup();
    const { container } = render(<BlocoTsunami t={{ ...T, dart: [{ ...T.dart[0], evento: true }] }} />);
    expect(container.querySelector(".mar-tsu-evento")?.textContent).toMatch(/^Em modo evento \(onda anômala no fundo do oceano\): DART 42407\./);
  });
});

describe("no card Mar e costa", () => {
  it("os dois blocos aparecem no litoral, depois das marés", () => {
    const { container } = render(<PainelMar dados={marCosta({ maregrafo: M, tsunami: T })} erro={null} detalhes={[]} />);
    const titulos = [...container.querySelectorAll(".amb-bloco > summary")].map((s) => s.textContent);
    expect(titulos.slice(0, 2)).toEqual(["Nível do mar medido", "Tsunami"]);
    expect(screen.getByText(/PNBOIA não têm acesso aberto/)).toBeTruthy();
  });
});
