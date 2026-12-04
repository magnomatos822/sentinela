// Casa por pessoa (U2) no painel: cadastrar pela busca, ver, e usar a casa quando nao ha GPS.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Lateral } from "./componentes/Lateral";
import { ProvedorLocalizacao } from "./localizacao";
import { estadoTeste } from "./teste/dados";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
const resp = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { "Content-Type": "application/json" } });
const EU = { id: 2, login: "maria", nome: "Maria", admin: false };

describe("Minha casa", () => {
  it("cadastra pela busca, envia o ponto escolhido e mostra o nome", async () => {
    const pedidos: [string, string, unknown][] = [];
    let casa: unknown = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit = {}) => {
      pedidos.push([o.method || "GET", u, o.body ? JSON.parse(String(o.body)) : null]);
      if (u === "/api/conta/casa" && o.method === "PUT") { casa = { nome: "Casa da Maria", lat: -8.05, lon: -34.88 }; return resp({ casa }); }
      if (u === "/api/conta/casa") return resp({ casa });
      if (u.startsWith("/api/buscar-lugar")) return resp({ lugares: [{ nome: "Boa Viagem, Recife, Brasil", lat: -8.12, lon: -34.9 }] });
      return resp({ lat: -3.7, lon: -38.5, fonte: "padrao", pais: { codigo: "BR", nome: "Brasil" } });
    }));
    render(<ProvedorLocalizacao><Lateral estado={estadoTeste()} aba="sec-00" eu={EU} /></ProvedorLocalizacao>);
    await act(async () => {});
    fireEvent.click(screen.getByText("Cadastrar minha casa"));
    fireEvent.change(screen.getByLabelText("Nome da casa"), { target: { value: "Casa da Maria" } });
    fireEvent.change(screen.getByLabelText("Endereço da casa"), { target: { value: "Boa Viagem" } });
    await act(async () => { fireEvent.submit(screen.getByLabelText("Endereço da casa").closest("form")!); });
    await act(async () => { fireEvent.click(screen.getByText("Boa Viagem, Recife, Brasil")); });
    expect(pedidos.find(([m]) => m === "PUT")).toBeUndefined();                  // a busca da o centro do bairro: confere antes
    expect(screen.getByLabelText("Mapa para marcar a casa")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText("Salvar aqui")); });
    expect(pedidos.find(([m]) => m === "PUT")).toEqual(["PUT", "/api/conta/casa", { nome: "Casa da Maria", lat: -8.12, lon: -34.9 }]);
    expect(document.querySelector(".loc-casa-nome")?.textContent).toBe("Casa da Maria");
  });

  // precisao da leitura rapida do painel (ao abrir) e da leitura de alta precisao ("Estou em casa agora")
  const comGps = (precisao: number, alta = precisao) => {
    const opcoes: PositionOptions[] = [];
    vi.stubGlobal("navigator", { ...navigator, geolocation: {
      getCurrentPosition: vi.fn((ok: PositionCallback, _f: unknown, o: PositionOptions) => {
        opcoes.push(o);
        ok({ coords: { latitude: -8.05, longitude: -34.88, accuracy: o.enableHighAccuracy ? alta : precisao } } as GeolocationPosition);
      }),
    } });
    return opcoes;
  };

  it("'Estou em casa agora' pede leitura nova de GPS e avisa quando a margem é grande", async () => {
    const opcoes = comGps(850);
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u === "/api/conta/casa" ? resp({ casa: null })
      : resp({ lat: -8.05, lon: -34.88, fonte: "usuario", pais: { codigo: "BR", nome: "Brasil" } }))));
    render(<ProvedorLocalizacao><Lateral estado={estadoTeste()} aba="sec-00" eu={EU} /></ProvedorLocalizacao>);
    await act(async () => {});
    fireEvent.click(screen.getByText("Cadastrar minha casa"));
    await act(async () => { fireEvent.click(screen.getByText("Estou em casa agora")); });
    expect(opcoes.at(-1)).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
    expect(screen.getByText(/margem de ±850 m/)).toBeTruthy();
    expect(screen.getByText("Salvar aqui")).toBeTruthy();
  });

  it("notebook sem GPS: sem 'Estou em casa agora', e a casa cadastrada vale mais que a posição de internet", async () => {
    comGps(4200);
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(u);
      if (u === "/api/conta/casa") return resp({ casa: { nome: "Casa", lat: -8.0611, lon: -34.8712 } });
      return resp({ lat: -8.06, lon: -34.87, fonte: "usuario", pais: { codigo: "BR", nome: "Brasil" } });
    }));
    render(<ProvedorLocalizacao><Lateral estado={estadoTeste()} aba="sec-00" eu={EU} /></ProvedorLocalizacao>);
    await act(async () => {});
    expect(urls.at(-1)).toBe("/api/local?lat=-8.0611&lon=-34.8712");           // casa, nao o ponto do navegador
    expect(screen.getByText(/sua casa \(o navegador não dá posição precisa\)/)).toBeTruthy();
    fireEvent.click(screen.getByText("Mudar"));
    expect(screen.queryByText("Estou em casa agora")).toBeNull();
    expect(screen.getByLabelText("Endereço da casa")).toBeTruthy();             // resta a busca
  });

  it("com GPS preciso, a posição do navegador continua valendo mesmo com casa cadastrada", async () => {
    comGps(25);
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(u);
      if (u === "/api/conta/casa") return resp({ casa: { nome: "Casa", lat: -8.0611, lon: -34.8712 } });
      return resp({ lat: -8.05, lon: -34.88, fonte: "usuario", pais: { codigo: "BR", nome: "Brasil" } });
    }));
    render(<ProvedorLocalizacao><Lateral estado={estadoTeste()} aba="sec-00" eu={EU} /></ProvedorLocalizacao>);
    await act(async () => {});
    expect(urls.at(-1)).toBe("/api/local?lat=-8.0500&lon=-34.8800");
    fireEvent.click(screen.getByText("Mudar"));
    expect(screen.getByText("Estou em casa agora")).toBeTruthy();
  });

  it("leitura de alta precisão com margem de km: diz que não tem GPS, e a busca do mapa leva o marcador ao endereço", async () => {
    comGps(60, 4200);
    const puts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit = {}) => {
      if (u === "/api/conta/casa" && o.method === "PUT") { const b = JSON.parse(String(o.body)); puts.push(b); return resp({ casa: b }); }
      if (u === "/api/conta/casa") return resp({ casa: null });
      if (u.startsWith("/api/buscar-lugar")) return resp({ lugares: [{ nome: "Rua das Flores, 100, Recife", lat: -8.0611, lon: -34.8712 }] });
      return resp({ lat: -8.05, lon: -34.88, fonte: "usuario", pais: { codigo: "BR", nome: "Brasil" } });
    }));
    render(<ProvedorLocalizacao><Lateral estado={estadoTeste()} aba="sec-00" eu={EU} /></ProvedorLocalizacao>);
    await act(async () => {});
    fireEvent.click(screen.getByText("Cadastrar minha casa"));
    await act(async () => { fireEvent.click(screen.getByText("Estou em casa agora")); });
    expect(screen.getByText(/não tem GPS.*±4,2 km/)).toBeTruthy();
    const busca = screen.getByLabelText("Levar o marcador até o endereço");
    fireEvent.change(busca, { target: { value: "Rua das Flores 100" } });
    await act(async () => { fireEvent.submit(busca.closest("form")!); });
    await act(async () => { fireEvent.click(screen.getByText("Rua das Flores, 100, Recife")); });
    expect(screen.queryByText(/não tem GPS/)).toBeNull();                       // a margem era da leitura antiga
    await act(async () => { fireEvent.click(screen.getByText("Salvar aqui")); });
    expect(puts).toEqual([{ nome: "Casa", lat: -8.0611, lon: -34.8712 }]);
  });

  it("sem GPS, o painel usa a casa da pessoa (e não o ponto do servidor)", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(u);
      if (u === "/api/conta/casa") return resp({ casa: { nome: "Casa", lat: -8.05, lon: -34.88 } });
      return resp({ lat: -8.05, lon: -34.88, fonte: "usuario", pais: { codigo: "BR", nome: "Brasil" } });
    }));
    render(<ProvedorLocalizacao><Lateral estado={estadoTeste()} aba="sec-00" eu={EU} /></ProvedorLocalizacao>);
    await act(async () => {});
    expect(urls).toContain("/api/local?lat=-8.0500&lon=-34.8800");             // ponto efetivo = casa
    expect(screen.getByText(/sua casa \(sem localização do navegador\)/)).toBeTruthy();
    fireEvent.click(screen.getByText("Ver"));
    await act(async () => {});
    expect(screen.getByText("Vendo sua casa")).toBeTruthy();
  });
});

describe("Lateral: navegação primeiro, local num cartão", () => {
  const monta = () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (u === "/api/conta/casa" ? resp({ casa: null })
      : resp({ lat: -3.7, lon: -38.5, fonte: "padrao", pais: { codigo: "BR", nome: "Brasil" } }))));
    return render(<ProvedorLocalizacao><Lateral estado={estadoTeste()} aba="sec-00" eu={EU} /></ProvedorLocalizacao>).container;
  };

  it("a navegação vem antes do local, e o Modo Rua é um botão neutro com seta", async () => {
    const c = monta();
    await act(async () => {});
    const filhos = [...c.querySelector(".lateral")!.children].map((e) => e.className.split(" ")[0]);
    expect(filhos.indexOf("itens")).toBeLessThan(filhos.indexOf("loc-cartao"));
    expect(filhos.indexOf("lateral-topo")).toBeLessThan(filhos.indexOf("itens"));
    expect(c.querySelector(".modo-rua")?.textContent).toMatch(/Modo Rua/);
    expect(c.textContent).not.toMatch(/[◎☰➜]/);                                           // sem glifos de texto: ícones SVG
  });

  it("posição aproximada (falta permitir o navegador): o cartão já vem aberto, com nome e origem no resumo", async () => {
    const c = monta();
    await act(async () => {});
    const cartao = c.querySelector<HTMLDetailsElement>(".loc-cartao")!;
    expect(cartao.open).toBe(true);
    expect(cartao.querySelector("summary .loc-cartao-nome")?.textContent).toBe("Brasil");
    expect(cartao.querySelector("summary .loc-cartao-origem")?.textContent).toBe("posição aproximada");
  });
});
