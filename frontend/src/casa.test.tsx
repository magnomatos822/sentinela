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
    expect(pedidos.find(([m]) => m === "PUT")).toEqual(["PUT", "/api/conta/casa", { nome: "Casa da Maria", lat: -8.12, lon: -34.9 }]);
    expect(document.querySelector(".loc-casa-nome")?.textContent).toBe("Casa da Maria");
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
