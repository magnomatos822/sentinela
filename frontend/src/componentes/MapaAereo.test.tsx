import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { urlAeronaves } from "../api";
import { estadoTeste } from "../teste/dados";
import type { Aeronaves } from "../tipos";
import { useLocalizacao } from "../useLocalizacao";
import { renderHook } from "@testing-library/react";
import { ProvedorLocalizacao, urlLocal } from "../localizacao";
import { MapaAereo } from "./MapaAereo";

const montar = () => render(<ProvedorLocalizacao><MapaAereo foto={foto} /></ProvedorLocalizacao>);

const foto = estadoTeste().setores.find((s) => s.radar)!.radar!;
const FOR = { iata: "FOR", icao: "SBFZ", cidade: "Fortaleza", lat: -3.776, lon: -38.533 };
const GRU = { iata: "GRU", icao: "SBGR", cidade: "São Paulo", lat: -23.436, lon: -46.473 };

const vivo: Aeronaves = {
  hora: "2026-11-17T16:40:05+00:00", centro: { lat: -3.7171, lon: -38.5359 }, raio_km: 50,
  aeroporto: { nome: "Pinto Martins International Airport (FOR)", lat: -3.7758, lon: -38.5322 },
  ac: [
    { id: "TAM3506", tipo: "A320", matricula: "PR-XYZ", lat: -4.1, lon: -38.6, km: 43, alt: 8000, rumo: 20, gs: 280,
      vs: -900, squawk: "", emerg: false, rota: { origem: GRU, destino: FOR, plausivel: true } },
    { id: "TAM3487", tipo: "A321", matricula: "", lat: -3.5, lon: -38.4, km: 28, alt: 18550, rumo: 350, gs: 400,
      vs: null, squawk: "", emerg: false, rota: { origem: FOR, destino: { ...GRU, iata: "SSA" }, plausivel: false } },
    { id: "<img src=x onerror=alert(1)>", tipo: "", matricula: "", lat: -3.6, lon: -38.5, km: 13, alt: 3000, rumo: 0,
      gs: 150, vs: null, squawk: "7700", emerg: true, rota: null },
  ],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(vivo), { status: 200 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("MapaAereo", () => {
  it("troca a foto pelos dados ao vivo e desenha aeronaves, direcao e rotas", async () => {
    const { container } = montar();
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/aeronaves?raio_km=50", expect.anything());
    expect(container.querySelector(".alvos .sub")?.textContent).toBe("3 no raio de 50 km · ao vivo 13:40"); // 16:40 UTC no fuso do navegador (America/Sao_Paulo nos testes)
    const itens = [...container.querySelectorAll<HTMLTableRowElement>(".alvos .av-lin")].map((tr) => [...tr.cells].map((c) => c.textContent).join(" · "));
    expect(itens[0]).toBe("TAM3506 · A320 · 43.0 km · 8000 ft · 519 km/h · GRU → FOR");
    expect(container.querySelector(".av-lin.emerg .av-emerg")?.textContent).toBe("Emergência 7700");
    expect(itens[1]).toContain("FOR → SSA (?)");
    expect(container.querySelectorAll(".av-icone")).toHaveLength(3);
    expect(container.querySelectorAll(".av-icone.emerg")).toHaveLength(1);
    expect(container.querySelectorAll("path.vetor")).toHaveLength(3);            // todas voando com rumo e velocidade
    expect(container.querySelectorAll("path.rota:not(.incerta):not(.apt-destino)")).toHaveLength(1);
    expect(container.querySelectorAll("path.rota.incerta:not(.apt-destino)")).toHaveLength(1);
    expect([...container.querySelectorAll(".rot-destino")].map((t) => t.textContent)).toEqual(
      expect.arrayContaining(["FOR", "SSA", "Pinto Martins International Airport (FOR)"]));
    expect(container.querySelector(".voce")).toBeTruthy();
    const tiles = [...container.querySelectorAll("img.leaflet-tile")].map((t) => t.getAttribute("src") ?? "");
    expect(tiles.some((s) => s.includes("/World_Dark_Gray_Base/MapServer/tile/"))).toBe(true);
    expect(tiles.some((s) => s.includes("/World_Dark_Gray_Reference/MapServer/tile/"))).toBe(true);
    expect(tiles.every((s) => s.startsWith("https://server.arcgisonline.com/"))).toBe(true);
    const camadas = [...container.querySelectorAll<HTMLElement>(".leaflet-tile-pane .leaflet-layer")];
    expect(camadas.map((c) => c.style.opacity)).toEqual(["", "0.5"]); // fundo opaco (padrao), nomes a 50%
  });

  it("texto da API nunca vira HTML no mapa", async () => {
    const { container } = montar();
    await act(async () => {});
    expect(container.querySelector(".leaflet-marker-pane img")).toBeNull(); // so os tiles do fundo usam <img>
    expect(container.querySelector(".av-icone.emerg .av-rot")?.firstChild?.textContent).toBe("<img src=x");
  });

  it("aeroporto nulo no ao vivo: sem referencia, resto do mapa segue", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...vivo, aeroporto: null }), { status: 200 })));
    const { container } = montar();
    await act(async () => {});
    expect(container.querySelectorAll(".apt-ref")).toHaveLength(0);
    expect(container.querySelectorAll(".av-icone")).toHaveLength(3);
    expect(container.querySelector(".alvos .sub")?.textContent).toContain("ao vivo 13:40");
  });

  it("falha do ao vivo mantem a foto e avisa", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
    const { container } = montar();
    await act(async () => {});
    expect(container.querySelector(".alvos .sub")?.textContent).toBe(
      "4 no raio de 50 km · foto da coleta das 13:16 · ao vivo indisponível (HTTP 502)");
    expect(container.querySelectorAll(".av-icone")).toHaveLength(4);
  });

  it("mostra de onde vem o ao vivo e avisa a rede que nao respondeu", async () => {
    const comFontes = { ...vivo, fontes: ["adsb.lol", "adsb.fi"], falhas: [] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(comFontes), { status: 200 })));
    const { container, unmount } = montar();
    await act(async () => {});
    expect(container.querySelector(".alvos .sub")?.textContent).toBe("3 no raio de 50 km · ao vivo 13:40"); // contagem intacta
    expect(container.querySelector(".av-fontes")?.textContent).toBe(
      "Fontes: adsb.lol + adsb.fi · redes comunitárias de ADS-B, podem não ver todos os voos");
    unmount();
    const umaFalhou = { ...vivo, fontes: ["adsb.lol"], falhas: ["adsb.fi: HTTP 429"] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(umaFalhou), { status: 200 })));
    const outro = montar();
    await act(async () => {});
    expect(outro.container.querySelector(".av-fontes")?.textContent).toBe(
      "Fontes: adsb.lol · redes comunitárias de ADS-B, podem não ver todos os voos" +
      " · sem resposta de adsb.fi (HTTP 429): pode faltar aeronave na lista");
  });

  it("foto antiga sem fontes nao mostra a linha; foto nova mostra", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
    const { container, unmount } = montar(); // estadoTeste: radar sem fontes
    await act(async () => {});
    expect(container.querySelector(".av-fontes")).toBeNull();
    unmount();
    const nova = render(<ProvedorLocalizacao><MapaAereo foto={{ ...foto, fontes: ["adsb.fi"], falhas: [] }} /></ProvedorLocalizacao>);
    await act(async () => {});
    expect(nova.container.querySelector(".av-fontes")?.textContent).toContain("Fontes: adsb.fi ·");
  });

  it("sem a posicao do navegador o mapa diz que usa a posicao aproximada e onde ativar", async () => {
    montar();
    await act(async () => {});
    expect(screen.getByText("Centro: posição aproximada · ative sua localização ou escolha um lugar na barra lateral")).toBeTruthy();
  });
});

describe("localizacao e URL", () => {
  it("URL do pais leva o ponto escolhido", () => {
    expect(urlLocal(null)).toBe("/api/local");
    expect(urlLocal({ lat: 38.72, lon: -9.14 })).toBe("/api/local?lat=38.7200&lon=-9.1400");
  });

  it("URL leva o centro escolhido com 4 casas", () => {
    expect(urlAeronaves(null, 50)).toBe("/api/aeronaves?raio_km=50");
    expect(urlAeronaves({ lat: -3.123456, lon: -38.987654 }, 30)).toBe("/api/aeronaves?raio_km=30&lat=-3.1235&lon=-38.9877");
  });

  it("por padrao pede a posicao do navegador ao abrir", () => {
    const geo = {
      getCurrentPosition: vi.fn((ok: PositionCallback) =>
        ok({ coords: { latitude: -3.75, longitude: -38.5, accuracy: 120 } } as GeolocationPosition)),
    } as unknown as Geolocation;
    vi.stubGlobal("isSecureContext", true);
    const { result } = renderHook(() => useLocalizacao(geo));
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);           // sem clique: e o padrao
    expect(result.current.fonte).toBe("navegador");
    expect(result.current.ponto).toEqual({ lat: -3.75, lon: -38.5 });
    expect(result.current.precisaoM).toBe(120);
  });

  it("ver outro lugar: troca o ponto, lembra, guarda recentes e volta para a minha", () => {
    const geo = { getCurrentPosition: vi.fn((ok: PositionCallback) =>
      ok({ coords: { latitude: -3.75, longitude: -38.5, accuracy: 50 } } as GeolocationPosition)) } as unknown as Geolocation;
    vi.stubGlobal("isSecureContext", true);
    const { result } = renderHook(() => useLocalizacao(geo));
    act(() => result.current.escolherLugar({ nome: "Recife, Pernambuco, Brasil", lat: -8.05, lon: -34.88 }));
    expect(result.current.fonte).toBe("lugar");
    expect(result.current.ponto).toEqual({ lat: -8.05, lon: -34.88 });
    expect(result.current.gps).toEqual({ lat: -3.75, lon: -38.5 });    // a sua posicao continua conhecida
    act(() => result.current.escolherLugar({ nome: "Lisboa, Portugal", lat: 38.7, lon: -9.1 }));
    act(() => result.current.escolherLugar({ nome: "Recife, Pernambuco, Brasil", lat: -8.05, lon: -34.88 }));
    expect(result.current.recentes.map((l) => l.nome)).toEqual(["Recife, Pernambuco, Brasil", "Lisboa, Portugal"]);   // sem repetir

    const reaberto = renderHook(() => useLocalizacao(geo));            // reabrir: continua no lugar escolhido
    expect(reaberto.result.current.lugar?.nome).toBe("Recife, Pernambuco, Brasil");
    expect(reaberto.result.current.recentes).toHaveLength(2);

    act(() => result.current.voltarParaMinha());
    expect(result.current.fonte).toBe("navegador");
    expect(result.current.ponto).toEqual({ lat: -3.75, lon: -38.5 });
    expect(localStorage.getItem("sentinela.lugar")).toBeNull();
    localStorage.setItem("sentinela.lugar", "{lixo");                  // armazenamento corrompido nao derruba
    expect(renderHook(() => useLocalizacao(geo)).result.current.lugar).toBeNull();
  });

  it("permissao negada vira mensagem", () => {
    const geo = { getCurrentPosition: vi.fn((_: PositionCallback, erro: PositionErrorCallback) =>
      erro({ code: 1, message: "denied" } as GeolocationPositionError)) } as unknown as Geolocation;
    vi.stubGlobal("isSecureContext", true);
    const { result } = renderHook(() => useLocalizacao(geo));
    expect(result.current.erro).toBe("permissão de localização negada");
    expect(result.current.fonte).toBe("servidor");
  });
});
