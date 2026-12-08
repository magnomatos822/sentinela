import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEstado, useMar, usePeriodico } from "./api";
import { Painel } from "./App";
import { estadoTeste } from "./teste/dados";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.useRealTimers();
});

const ok = { estado: estadoTeste(), erro: null, ultimaResposta: new Date("2026-11-10T16:16:00Z") };

describe("Painel", () => {
  it("abre na visao geral com os 9 setores e a barra lateral", () => {
    const { container } = render(<Painel leitura={ok} />);
    expect(container.querySelectorAll(".vg-dom")).toHaveLength(9);
    expect(container.querySelectorAll(".lateral .item")).toHaveLength(10);
    expect(container.querySelector(".item.ativo")?.getAttribute("href")).toBe("#sec-00");
    expect(container.querySelector(".geral")?.className).toContain("n1");
    expect(screen.getByText("Rede online")).toBeTruthy();
    expect(container.querySelector(".vg-dom.nx")).toBeTruthy(); // nivel null -> cinza
  });

  it("mostra o login da conta conectada na barra lateral", () => {
    render(<Painel leitura={ok} eu={{ id: 1, login: "admin", nome: "Administrador", admin: true }} />);
    expect(screen.getByLabelText("Usuário conectado").textContent).toContain("admin");
  });

  it("abre a aba da ancora e mostra o mapa com a foto da coleta enquanto o ao vivo nao chega", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {}))); // ao vivo pendente
    window.location.hash = "#sec-07";
    const { container } = render(<Painel leitura={ok} />);
    expect(container.querySelector(".vg-dom")).toBeNull();
    expect(container.querySelector(".item.ativo")?.getAttribute("href")).toBe("#sec-07");
    expect(container.querySelector(".mapa")?.getAttribute("aria-label")).toBe("Mapa: 4 aeronave(s) a até 50 km");
    expect(container.querySelectorAll(".alvos .av-lin")).toHaveLength(4);
    expect(container.querySelector(".alvos .sub")?.textContent).toBe("4 no raio de 50 km · foto da coleta das 13:16");
    vi.unstubAllGlobals();
  });

  it("texto da API e renderizado como texto e link perigoso vira texto", () => {
    window.location.hash = "#sec-09"; // noticias: lista de texto padrao
    const { container } = render(<Painel leitura={ok} />);
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>alert(1)</script>")).toBeTruthy();
    const links = [...container.querySelectorAll(".card a")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["https://g1/1"]);
    expect(screen.getByText("link ruim").tagName).toBe("LI");
  });

  it("falha da API mostra aviso e mantem o ultimo estado", () => {
    const { container } = render(<Painel leitura={{ ...ok, erro: "HTTP 502" }} />);
    expect(screen.getByRole("alert").textContent).toMatch(/Dados desatualizados · última resposta 10\/11\/2026 13:16 · HTTP 502/);
    expect(container.querySelectorAll(".vg-dom")).toHaveLength(9);
  });

  it("barra lateral mostra o pais da localizacao e o botao explica quando nao da para localizar", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.startsWith("/api/local")
        ? { lat: -3.7171, lon: -38.5359, fonte: "padrao", pais: { codigo: "BR", nome: "Brasil" } } : {}), { status: 200 })));
    const { container } = render(<Painel leitura={ok} />);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/local", expect.anything());
    expect(container.querySelector(".marca")?.textContent).toBe("SentinelaBrasil · posição aproximada");   // a origem curta so aparece no celular (CSS)
    // celular: "detalhes" abre e fecha localizacao, casa, conta e status
    const bt = container.querySelector<HTMLButtonElement>(".lateral-detalhes")!;
    expect(bt.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(bt);
    expect(container.querySelector(".lateral")?.className).toContain("aberta");
    expect(bt.textContent).toBe("fechar");
    expect(container.querySelector(".loc-val")?.textContent).toBe("Brasil");
    expect(screen.getByText("-3.717, -38.536 · posição aproximada (permita a localização)")).toBeTruthy();
    expect(container.textContent).not.toMatch(/\.env/);                  // detalhe de instalacao nao aparece
    fireEvent.click(screen.getByText("Usar minha localização")); // jsdom nao tem geolocalizacao
    expect(screen.getByText("localização do navegador só funciona em https ou localhost")).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it("ver outro lugar: busca, escolhe, mostra a faixa e volta", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith("/api/buscar-lugar")) return new Response(JSON.stringify({ lugares: [{ nome: "Recife, Pernambuco, Brasil", lat: -8.05849, lon: -34.88482 }] }));
      if (url.startsWith("/api/local")) return new Response(JSON.stringify({ lat: -8.0585, lon: -34.8848, fonte: "usuario", pais: { codigo: "BR", nome: "Brasil" } }));
      return new Response("", { status: 404 });
    }));
    const { container } = render(<Painel leitura={ok} />);
    await act(async () => {});
    expect(container.querySelector(".faixa-lugar")).toBeNull();
    fireEvent.change(screen.getByLabelText("Ver outro lugar"), { target: { value: "Recife" } });
    fireEvent.submit(container.querySelector(".loc-busca")!);
    await act(async () => {});
    expect(urls).toContain("/api/buscar-lugar?q=Recife");
    fireEvent.click(screen.getByText("Recife, Pernambuco, Brasil"));
    await act(async () => {});
    expect(container.querySelector(".faixa-lugar")?.textContent).toMatch(/^Vendo Recife, Pernambuco: não é a sua localização/);
    expect(container.querySelector(".loc-val")?.textContent).toBe("Recife, Pernambuco");
    expect(urls.some((u) => u.startsWith("/api/tempo?lat=-8.0585&lon=-34.8848"))).toBe(true);   // os cards seguem o lugar
    fireEvent.click(screen.getByText("Voltar para a minha"));
    await act(async () => {});
    expect(container.querySelector(".faixa-lugar")).toBeNull();
    expect(container.querySelector(".loc-recentes button")?.textContent).toBe("Recife");
    vi.unstubAllGlobals();
  });

  it("seletor de janela: troca, fica guardado e as consultas pedem 7 dias", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { urls.push(url); return new Response("", { status: 404 }); }));
    const { container } = render(<Painel leitura={ok} />);
    await act(async () => {});
    const botoes = [...container.querySelectorAll(".seletor-janela button")];
    expect(botoes.map((b) => b.textContent)).toEqual(["Agora", "24 h", "7 dias"]);
    expect(container.querySelector('.seletor-janela [aria-checked="true"]')?.textContent).toBe("24 h");
    expect(urls).toContain("/api/tempo");
    expect(urls).toContain("/api/saude-local");
    expect(urls).toContain("/api/riscos");
    fireEvent.click(botoes[2]);
    await act(async () => {});
    expect(localStorage.getItem("sentinela.janela")).toBe("7d");
    expect(urls).toContain("/api/tempo?janela=7d");
    expect(urls).toContain("/api/saude-local?janela=7d");
    expect(urls).toContain("/api/riscos?janela=7d");
    expect(urls).toContain("/api/mar?janela=7d");
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("sem estado ainda mostra a tela de espera", () => {
    render(<Painel leitura={{ estado: null, erro: "primeira coleta em andamento", ultimaResposta: null }} />);
    expect(screen.getByRole("status").textContent).toBe("AGUARDANDO BACKEND · primeira coleta em andamento");
  });
});

describe("useEstado", () => {
  it("busca de novo no intervalo e uma falha nao apaga o estado", async () => {
    vi.useFakeTimers();
    const respostas: (() => Promise<ReturnType<typeof estadoTeste>>)[] = [
      () => Promise.resolve(estadoTeste()),
      () => Promise.reject(new Error("HTTP 502")),
      () => Promise.resolve({ ...estadoTeste(), geral: 2 as const }),
    ];
    let n = 0;
    const buscar = vi.fn(() => respostas[n++]());
    const { result } = renderHook(() => useEstado(buscar, 60_000));
    await act(async () => {});
    expect(result.current.estado?.geral).toBe(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(result.current.erro).toBe("HTTP 502");
    expect(result.current.estado?.geral).toBe(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(result.current.erro).toBeNull();
    expect(result.current.estado?.geral).toBe(2);
    expect(buscar).toHaveBeenCalledTimes(3);
  });

  it("trocar de lugar começa vazio; trocar a janela no mesmo lugar mantém o dado", async () => {
    const pedidos: string[] = [];
    const nunca = new Promise<string>(() => {});
    const { result, rerender } = renderHook(({ chave, lugar }) =>
      usePeriodico(chave, () => (pedidos.push(chave), chave.endsWith("lenta") ? nunca : Promise.resolve(chave)), 60_000, lugar),
    { initialProps: { chave: "/api/x?lat=1", lugar: "1" } });
    await act(async () => {});
    expect(result.current.dados).toBe("/api/x?lat=1");
    rerender({ chave: "/api/x?lat=1&janela=7d&lenta", lugar: "1" });   // janela nova, ainda carregando
    await act(async () => {});
    expect(result.current.dados).toBe("/api/x?lat=1");
    rerender({ chave: "/api/x?lat=2&lenta", lugar: "2" });             // outro lugar, ainda carregando
    await act(async () => {});
    expect(result.current.dados).toBeNull();                           // nunca o dado do lugar anterior
    expect(pedidos).toHaveLength(3);
  });

  it("antes da primeira resposta tenta a cada 5 s", async () => {
    vi.useFakeTimers();
    const buscar = vi.fn(() => Promise.reject(new Error("primeira coleta em andamento")));
    renderHook(() => useEstado(buscar, 60_000));
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(buscar).toHaveBeenCalledTimes(4);
  });

  it("estado vindo da cópia do aparelho (service worker) mostra o aviso de sem conexão com a hora", () => {
    render(<Painel leitura={{ ...ok, copia: "2026-11-12T14:30:00Z" }} />);
    expect(screen.getByText(/^Sem conexão com o servidor do Sentinela: mostrando os dados guardados neste aparelho \(de 12\/11/)).toBeTruthy();
  });

  it("card lento vindo da cópia não acusa o servidor inteiro", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({}), { status: 200,
      headers: { "X-Sentinela-Offline": "1", "X-Sentinela-Guardado": "2026-11-12T14:30:00Z" } })));
    render(<Painel leitura={ok} />);
    await act(async () => {});
    expect(screen.queryByText(/^Sem conexão com o servidor/)).toBeNull();
    vi.unstubAllGlobals();
  });

  it("resposta da cópia do aparelho fica marcada no próprio dado, com a hora", async () => {
    const r = new Response(JSON.stringify({ n: 1 }), { status: 200,
      headers: { "X-Sentinela-Offline": "1", "X-Sentinela-Guardado": "2026-11-12T14:30:00Z" } });
    vi.stubGlobal("fetch", vi.fn(async () => r));
    const { result } = renderHook(() => useMar(null));
    await act(async () => {});
    expect(result.current.dados).toEqual({ n: 1 });
    expect(result.current.copia).toBe("2026-11-12T14:30:00Z");
    vi.unstubAllGlobals();
  });

  it("ao voltar para a aba busca na hora só se a próxima consulta já passou da hora", async () => {
    vi.useFakeTimers();
    const buscar = vi.fn(async () => ({ n: 1 }));
    renderHook(() => usePeriodico("x", buscar, 60_000));
    await act(async () => {});
    expect(buscar).toHaveBeenCalledTimes(1);
    const visivel = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(buscar).toHaveBeenCalledTimes(1);                       // acabou de buscar: nada
    vi.setSystemTime(Date.now() + 120_000);                         // aba congelada: o relogio andou, o timer nao
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(buscar).toHaveBeenCalledTimes(2);
    visivel.mockRestore();
  });
});
