// Mapa de situacao (MapaSituacao.tsx): camadas dos cards, radar de chuva animado e camadas ao vivo sob demanda.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodico } from "../api";
import L from "leaflet";
import { QuadroPerto, balao, desenharAvisos } from "../camadas";
import { aviso, avisos } from "../teste/avisos";
import { infraCard, riscosCard } from "../teste/blocos";
import type { Cards } from "../visao";
import { CARD_DA_CAMADA, MapaSituacao, PADRAO, anexarCard, contagem, fontesDoMapa, estadoVivo, lerCamadas, resumoPerto, temNoMapa, textoFoco } from "./MapaSituacao";

const p = <T,>(dados: T | null): Periodico<T> => ({ dados, erro: null, ultimaResposta: null });
const cards = (): Cards => ({ avisos: p(avisos()), riscos: p(riscosCard()), infra: p(infraCard()) });
const CENTRO = { lat: -3.72, lon: -38.54 };
const RADAR = { host: "https://tilecache.rainviewer.com", zoom_max: 7, fonte: "Radar: RainViewer", link: "https://www.rainviewer.com/", velho: false,
  quadros: [{ t: 1763649000, caminho: "/v2/radar/1763649000" }, { t: 1763649600, caminho: "/v2/radar/1763649600" }] };
let pedidos: string[] = [];

beforeEach(() => {
  pedidos = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    pedidos.push(url);
    if (url.startsWith("/api/radar-chuva")) return new Response(JSON.stringify(RADAR), { status: 200 });
    if (url.startsWith("/api/aeronaves")) return new Response(JSON.stringify({ hora: "2026-11-20T15:00:00Z", centro: CENTRO, raio_km: 50, aeroporto: null,
      ac: [{ id: "TAM1", tipo: "A320", matricula: "", lat: -3.8, lon: -38.6, km: 10, alt: 5000, rumo: 90, gs: 250, vs: null, squawk: "", emerg: false, rota: null }] }), { status: 200 });
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("mapa de situação", () => {
  it("contagem das camadas dos cards; padrão sem aeronaves e navios", () => {
    const n = contagem(cards());
    expect(n.avisos).toBe(avisos().ativos.length + avisos().proximos.length);
    expect(n.desastres).toBe(riscosCard().desastres!.perto.length);
    expect([...lerCamadas()]).toEqual(PADRAO);
    expect(contagem({})).toEqual({ tempestade: 0, alagou: 0, avisos: 0, fogo: 0, sismos: 0, desastres: 0, vias: 0 });
  });

  it("chips e título contam só até 50 km; histórico separado; aviso previsto fora do título", () => {
    const c = {
      avisos: p({ ativos: [{ atinge: true, distancia_km: 0 }, { atinge: false, distancia_km: 120 }], proximos: [{ atinge: true, distancia_km: 0 }] }),
      riscos: p({ fogo: { incendios: [{ km: 10 }, { km: 12 }, { km: 80 }] }, sismos: [], desastres: { perto: [] } }),
      infra: p({ vias: { ativo: true, lista: [{ km: 3 }, { km: 70 }] } }),
      alagamentos: p({ pontos: [{ km: 1 }, { km: 2 }], areas: [{ km: 60 }] }),
    } as unknown as Cards;
    expect(contagem(c)).toEqual({ tempestade: 0, alagou: 2, avisos: 2, fogo: 2, sismos: 0, desastres: 0, vias: 1 });
    expect(contagem(c, Infinity).fogo).toBe(3);                                       // a legenda olha tudo o que está desenhado
    expect(resumoPerto(c)).toBe("1 aviso oficial em vigor, 2 incêndios e 1 ocorrência nas vias a até 50 km · 2 locais que já alagaram (histórico)");
    expect(resumoPerto({})).toBe("nada a até 50 km de você agora");
  });

  it("estado da camada ao vivo: carregando, fora do ar (com a hora do último dado) ou normal", () => {
    const vazio = { dados: null, erro: null, ultimaResposta: null };
    expect(estadoVivo(vazio, false)).toBeNull();
    expect(estadoVivo(vazio, true)).toEqual({ texto: "carregando…", fora: false });
    expect(estadoVivo({ ...vazio, erro: "HTTP 502" }, true)).toEqual({ texto: "fora do ar", fora: true });
    expect(estadoVivo({ dados: {}, erro: "HTTP 502", ultimaResposta: new Date(2026, 11, 1, 10, 42) }, true)?.texto).toBe("fora do ar (dado de 10:42)");
    expect(estadoVivo({ dados: {}, erro: null, ultimaResposta: new Date() }, true)).toBeNull();
  });

  it("chips em 3 grupos com rótulo; zero diz nenhum; fonte ao vivo fora do ar fica tracejada", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      pedidos.push(url);
      return url.startsWith("/api/aeronaves") ? new Response("erro", { status: 502 }) : new Response(JSON.stringify(RADAR), { status: 200 });
    }));
    const { container } = render(<MapaSituacao cards={{}} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    expect(container.querySelector("summary")?.textContent).toBe("Mapa de situação: nada a até 50 km de você agora");
    const nomes = (g: string) => within(screen.getByRole("group", { name: g })).getAllByRole("button").map((b) => b.textContent);
    expect(nomes("Agora")).toEqual(["Raios e tempestades: nenhum", "Radar de chuva", "Avisos oficiais: nenhum", "Incêndios: nenhum", "Vias e alagamentos: nenhum"]);
    expect(nomes("Contexto")).toEqual(["Já alagou: nenhum", "Sismos (7 dias): nenhum", "Desastres (GDACS): nenhum"]);
    expect(nomes("Ao vivo")).toEqual(["Aeronaves", "Navios (AIS)"]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Aeronaves" })); });
    await act(async () => {});
    const av = screen.getByRole("button", { name: "Aeronaves: fora do ar" });
    expect(av.classList.contains("vg-chip-fora")).toBe(true);
  });

  it("Ver no mapa: abre o mapa fechado, liga a camada sem gravar, diz o que mostra e contorna o aviso", async () => {
    localStorage.setItem("sentinela:camadas", JSON.stringify(["vias"]));               // avisos desligado na escolha
    const limpar = vi.fn();
    const r = render(<MapaSituacao cards={{ avisos: p(avisos()) }} centro={CENTRO} abertoInicial={false}
      foco={{ camada: "avisos", alvo: "a1", n: 1 }} aoLimparFoco={limpar} />);
    await act(async () => {});
    expect(r.container.querySelector(".mapa-situacao")).toBeTruthy();
    const linha = screen.getByRole("status");
    expect(linha.textContent).toMatch(/^Mostrando no mapa: Acumulado de Chuva \(contorno em destaque\)\./);
    expect(document.activeElement).toBe(linha);
    expect(r.container.querySelector("path.foco-destaque")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Avisos oficiais/ }).getAttribute("aria-pressed")).toBe("true");
    expect(lerCamadas().has("avisos")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao quadro" }));
    expect(limpar).toHaveBeenCalled();
  });

  it("texto do foco e se a camada tem o que mostrar", () => {
    expect(textoFoco({}, { camada: "fogo", n: 1 })).toBe("Nada de incêndios a até 50 km; veja “Fora do quadro”, abaixo do mapa.");
    const c = { riscos: p({ fogo: { incendios: [{ km: 10, lat: -3.8, lon: -38.6 }] }, sismos: [], desastres: { perto: [] } }) } as unknown as Cards;
    expect(textoFoco(c, { camada: "fogo", n: 1 })).toBe("Mostrando no mapa: 1 incêndio a até 50 km.");
    expect(temNoMapa(c, "fogo")).toBe(true);
    expect(temNoMapa(c, "sismos")).toBe(false);
    expect(temNoMapa({ avisos: p(avisos()) }, "avisos", "a1")).toBe(true);
    expect(temNoMapa({ avisos: p(avisos()) }, "avisos", "outro")).toBe(false);
  });

  it("balão ganha o link do card de origem, inclusive em grupo aninhado; sem card, nada muda", () => {
    const g = L.layerGroup();
    desenharAvisos(g, { ativos: [aviso()], proximos: [] }, new QuadroPerto(CENTRO, 25));
    const dentro = L.layerGroup().addTo(g);
    L.marker([-3.7, -38.5]).bindPopup(balao("Incêndio a 3 km")).addTo(dentro);
    const conteudos = () => { const xs: HTMLElement[] = [];
      const ir = (x: L.LayerGroup) => x.eachLayer((l) => {
        if (l instanceof L.LayerGroup) ir(l); else if (l.getPopup()) xs.push(l.getPopup()!.getContent() as HTMLElement);
      });
      ir(g); return xs; };
    expect(conteudos()).toHaveLength(2);                                             // o aviso e o do grupo aninhado
    anexarCard(g, null);
    expect(conteudos().some((c) => c.querySelector(".balao-card"))).toBe(false);
    anexarCard(g, { href: "#sec-01", nome: "Alertas oficiais" });
    anexarCard(g, { href: "#sec-01", nome: "Alertas oficiais" });                    // de novo: não duplica
    for (const c of conteudos()) {
      const links = c.querySelectorAll<HTMLAnchorElement>("a.balao-card");
      expect(links).toHaveLength(1);
      expect(links[0].getAttribute("href")).toBe("#sec-01");
      expect(links[0].textContent).toBe("Abrir card Alertas oficiais");
    }
    expect(CARD_DA_CAMADA).toMatchObject({ avisos: "avisos", tempestade: "clima", fogo: "riscos", alagou: "riscos", vias: "conectividade", aeronaves: "voos", navios: "mar" });
  });

  it("Fontes e método: só as camadas ligadas, com a fonte do próprio dado onde existe; começa fechado", async () => {
    const c = { avisos: p(avisos()), tempestade: p({ fonte: "GOES-19 GLM (NOAA)" }), alagamentos: p({ fontes: ["Histórico do Sentinela", "Prefeitura"] }) } as unknown as Cards;
    const f = fontesDoMapa(c, new Set(["avisos", "tempestade", "alagou", "radar", "fogo"]), RADAR);
    expect(f).toEqual([
      { nome: "Raios e tempestades", texto: "GOES-19 GLM (NOAA)" },
      { nome: "Já alagou", texto: "Histórico do Sentinela; Prefeitura" },
      { nome: "Radar de chuva", texto: "RainViewer; últimas 2 h, só onde há radar, visão de região" },
      { nome: "Avisos oficiais", texto: "INMET; \"atinge\" = seu ponto dentro do contorno oficial do aviso" },
      { nome: "Incêndios", texto: "NASA FIRMS (focos de calor por satélite)" },
    ]);
    expect(fontesDoMapa({}, new Set(["tempestade"]), null)).toEqual([{ nome: "Raios e tempestades", texto: "sem dados agora" }]);
    localStorage.setItem("sentinela:camadas", JSON.stringify(["avisos", "sismos"]));
    const r = render(<MapaSituacao cards={cards()} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    const det = r.container.querySelector<HTMLDetailsElement>(".vg-sit-fontes")!;
    expect(det.open).toBe(false);
    expect([...det.querySelectorAll("li")].map((l) => l.textContent)).toEqual([
      "Avisos oficiais: INMET; \"atinge\" = seu ponto dentro do contorno oficial do aviso.", "Sismos (7 dias): USGS, últimos 7 dias."]);
  });

  it("níveis na legenda só com aviso ou desastre no mapa", async () => {
    const sem = render(<MapaSituacao cards={{}} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    expect(sem.container.querySelector(".leg-nivel")).toBeNull();
    cleanup();
    const com = render(<MapaSituacao cards={{ avisos: p(avisos()) }} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    expect(com.container.querySelector(".leg-nivel")).toBeTruthy();
  });

  it("fechado não monta o mapa nem consulta nada ao vivo", async () => {
    const r = render(<MapaSituacao cards={cards()} centro={CENTRO} abertoInicial={false} />);
    await act(async () => {});
    expect(r.container.querySelector(".mapa-situacao")).toBeNull();
    expect(pedidos).toEqual([]);
  });

  it("radar: peças do quadro mais recente, régua troca o quadro; chips guardam a escolha", async () => {
    const { container } = render(<MapaSituacao cards={cards()} centro={CENTRO} casa={{ lat: -3.7171, lon: -38.5359 }} abertoInicial />);
    await act(async () => {});
    expect(pedidos).toEqual(["/api/radar-chuva"]);                                   // aeronaves e navios desligados
    const pecas = () => [...container.querySelectorAll(".camada-radar img")].map((i) => i.getAttribute("src") ?? "");
    expect(pecas().length).toBeGreaterThan(0);
    expect(pecas().every((u) => u.startsWith("https://tilecache.rainviewer.com/v2/radar/1763649600/256/") && u.endsWith("/2/1_0.png"))).toBe(true);
    expect(container.querySelector(".vg-radar-hora")?.textContent).toMatch(/\(mais recente\)$/);
    fireEvent.change(screen.getByRole("slider", { name: "Hora do radar" }), { target: { value: "0" } });
    await act(async () => {});
    expect(pecas().every((u) => u.includes("/v2/radar/1763649000/"))).toBe(true);
    expect(container.querySelector(".casa-marca")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Avisos oficiais \d+$/ }));
    expect(lerCamadas().has("avisos")).toBe(false);
  });

  it("no Normal (poupar) abre sem consultar nada ao vivo; o radar só vem quando a pessoa liga o chip", async () => {
    const { container } = render(<MapaSituacao cards={cards()} centro={CENTRO} abertoInicial poupar />);
    await act(async () => {});
    expect(container.querySelector(".mapa-situacao")).toBeTruthy();
    expect(pedidos).toEqual([]);
    const chip = screen.getByRole("button", { name: "Radar de chuva" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(lerCamadas().has("radar")).toBe(true);                                    // a escolha guardada não muda
    await act(async () => { fireEvent.click(chip); });
    await act(async () => {});
    expect(pedidos).toEqual(["/api/radar-chuva"]);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".camada-radar")).toBeTruthy();
  });

  it("aeronaves só consultam quando ligadas", async () => {
    const { container } = render(<MapaSituacao cards={cards()} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    expect(pedidos.some((u) => u.startsWith("/api/aeronaves"))).toBe(false);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Aeronaves/ })); });
    await act(async () => {});
    expect(pedidos.some((u) => u.startsWith("/api/aeronaves"))).toBe(true);
    expect(container.querySelectorAll(".av-icone")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Aeronaves 1" })).toBeTruthy();
  });

  it("resposta fora do formato não quebra; sem posição diz que não há onde centrar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const r = render(<MapaSituacao cards={cards()} centro={CENTRO} abertoInicial />);
    await act(async () => {});
    expect(r.container.querySelector(".mapa-situacao")).toBeTruthy();
    expect(r.container.querySelector(".vg-radar")).toBeNull();
    cleanup();
    render(<MapaSituacao cards={cards()} centro={null} abertoInicial />);
    expect(screen.getByText(/^Sem posição para centrar o mapa: ative a localização/)).toBeTruthy();
  });
});
