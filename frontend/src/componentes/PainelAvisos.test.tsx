import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aviso, avisos } from "../teste/avisos";
import { Painel } from "../App";
import { ProvedorLocalizacao } from "../localizacao";
import { estadoTeste } from "../teste/dados";
import { ordenarAvisos, PainelAvisos } from "./PainelAvisos";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const montar = (dados: Parameters<typeof PainelAvisos>[0]["dados"], erro: string | null = null) =>
  render(<ProvedorLocalizacao><PainelAvisos dados={dados} erro={erro} detalhes={[{ t: "reserva da coleta", u: null }]} /></ProvedorLocalizacao>);

describe("PainelAvisos", () => {
  it("cartoes ativos e proximos, situacao de cada um e poligonos no mapa", async () => {
    const { container } = montar(avisos({
      ativos: [aviso(), aviso({ id: "a2", evento: "Ventos Costeiros", grau: 2, severidade: "Perigo", atinge: false, distancia_km: 38.4,
        link: "javascript:alert(1)" }), aviso({ id: "a3", evento: "Tempestade", atinge: null, distancia_km: null, poligonos: [] })],
      proximos: [aviso({ id: "p1", evento: "Chuvas Intensas", inicio: "2099-01-01T00:00:00Z", fim: "2099-01-02T00:00:00Z" })],
    }));
    await act(async () => {});
    expect(container.querySelectorAll(".av-cartao")).toHaveLength(4);
    expect([...container.querySelectorAll(".av-tag")].map((t) => t.textContent)).toEqual(
      ["Atinge você", "A 38 km de você", "Área não informada", "Atinge você"]);
    expect(screen.getByText("Ativos agora")).toBeTruthy();
    expect(screen.getByText("1 atinge(m) você")).toBeTruthy();
    // "O que fazer" ja aberto em quem atinge voce; fechado nos outros
    expect([...container.querySelectorAll(".av-cartao details")].map((d) => (d as HTMLDetailsElement).open)).toEqual([true, false, false, true]);
    expect(container.querySelector<HTMLDetailsElement>(".av-mapa")?.open).toBe(true);           // ha aviso por perto: mapa aberto
    expect(screen.getByText("Próximos")).toBeTruthy();
    expect(screen.getAllByText("O que fazer")).toHaveLength(4);
    const links = [...container.querySelectorAll(".av-link")].map((a) => a.getAttribute("href"));
    expect(links).not.toContain("javascript:alert(1)"); // link perigoso nao vira <a>
    expect(container.querySelectorAll("path.av-poligono")).toHaveLength(3);         // a3 nao tem area
    expect(container.querySelectorAll("path.av-poligono.futuro")).toHaveLength(1);
    expect(screen.getByText("9 aviso(s) em outras regiões do país, longe de você (não mostrados).")).toBeTruthy();
    expect(container.querySelector(".av-cartao")?.getAttribute("style")).toContain("--sev: #FFFE00");
  });

  it("texto da fonte nunca vira HTML", async () => {
    const { container } = montar(avisos({ ativos: [aviso({ evento: "<img src=x onerror=alert(1)>", area: "<b>x</b>" })] }));
    await act(async () => {});
    expect(container.querySelector(".av-lista img")).toBeNull(); // so os tiles do mapa usam <img>
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });

  it("vazio, sem cobertura, nota, erro da fonte e CAPs pendentes", async () => {
    montar(avisos({ ativos: [], nota: "Nenhum aviso do seu país no agregador da WMO agora.", fonte: "WMO", pendentes: 12,
      erro: null, pais: { codigo: "JP", nome: "Japão" } }));
    await act(async () => {});
    expect(screen.getByText("Nenhum aviso ativo na sua localização nem nos arredores.")).toBeTruthy();
    expect(screen.getByText("Nenhum aviso do seu país no agregador da WMO agora.")).toBeTruthy();
    expect(screen.getByText("Fonte: WMO")).toBeTruthy();
    expect(screen.getByText("Baixando mais 12 aviso(s) da WMO…")).toBeTruthy();
    // nada por perto: mapa recolhido e o Leaflet nem e montado
    expect(document.querySelector<HTMLDetailsElement>(".av-mapa")?.open).toBe(false);
    expect(document.querySelector(".mapa-avisos")).toBeNull();
    cleanup();
    montar(avisos({ cobertura: false, fonte: null, pais: null }));
    expect(screen.getByText("Nenhuma fonte de avisos meteorológicos cobre local sem país identificado.")).toBeTruthy();
    cleanup();
    montar(null, "HTTP 502");
    expect(screen.getByText("Avisos para sua localização indisponíveis (HTTP 502): mostrando a última coleta.")).toBeTruthy();
    expect(screen.getByText("reserva da coleta")).toBeTruthy();
  });
});

describe("ordem dos avisos", () => {
  it("quem atinge primeiro, depois o mais grave", () => {
    const l = ordenarAvisos([aviso({ id: "x", atinge: false, grau: 3 }), aviso({ id: "y", atinge: true, grau: 1 }), aviso({ id: "z", atinge: true, grau: 2 })]);
    expect(l.map((a) => a.id)).toEqual(["z", "y", "x"]);
  });
});

describe("painel inteiro", () => {
  it("a faixa de ameaca e o card usam os avisos da posicao do usuario", async () => {
    const respostas: Record<string, unknown> = {
      "/api/avisos": avisos({ nivel: 2, ativos: [aviso({ grau: 3, severidade: "Grande Perigo" })] }),
      "/api/local": { lat: -3.7, lon: -38.5, fonte: "padrao", pais: { codigo: "BR", nome: "Brasil" } },
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const r = respostas[url.split("?")[0]];
      return r ? new Response(JSON.stringify(r), { status: 200 }) : new Response("", { status: 404 });
    }));
    window.location.hash = "#sec-01";
    const { container } = render(<Painel leitura={{ estado: estadoTeste(), erro: null, ultimaResposta: new Date() }} />);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/avisos", expect.anything());
    expect(container.querySelector(".geral .vg-estado")?.textContent).toBe("Perigo");
    expect(container.querySelector(".card h2 .vg-estado")?.textContent).toBe("Perigo");
    expect(container.querySelector(".card .res")?.textContent).toBe("1 aviso(s) ativo(s) na sua localização · fonte INMET");
    expect(container.querySelector('.item[href="#sec-01"]')?.className).toContain("n2");
  });
});
