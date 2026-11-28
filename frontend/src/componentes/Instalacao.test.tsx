import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaginaInstalacao, mostrar, mudancas, type CampoInstalacao } from "./Instalacao";

const campo = (x: Partial<CampoInstalacao>): CampoInstalacao => ({
  chave: "RADAR_KM", rotulo: "Raio do radar de aeronaves (km)", ajuda: "Raio padrão.", tipo: "numero", inteiro: false,
  minimo: 5, maximo: 150, padrao: 50, em_uso: 50, salvo: null, atualizado: null, por: null, pendente: false, ...x });
const resposta = (campos: CampoInstalacao[]) => ({ campos, pendente: campos.some((c) => c.pendente) });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Instalação", () => {
  it("só manda o que mudou em relação ao que vale depois de reiniciar", () => {
    const campos = [campo({}), campo({ chave: "CASA_LAT", padrao: -3.7171, salvo: -5.1 }), campo({ chave: "NTFY_TOPIC", tipo: "texto", padrao: "" })];
    expect(mostrar(-3.7171)).toBe("-3,7171");
    expect(mudancas(campos, { RADAR_KM: "50", CASA_LAT: "-5,1", NTFY_TOPIC: "" })).toEqual({});
    expect(mudancas(campos, { RADAR_KM: " 80 ", CASA_LAT: "-5,1", NTFY_TOPIC: "meu-topico" })).toEqual({ RADAR_KM: "80", NTFY_TOPIC: "meu-topico" });
  });

  it("mostra os campos, salva só a mudança e oferece aplicar quando há pendência", async () => {
    const pedidos: { url: string; metodo: string; corpo: unknown }[] = [];
    const fetchFalso = vi.fn(async (url: string, op: RequestInit = {}) => {
      pedidos.push({ url, metodo: op.method || "GET", corpo: op.body ? JSON.parse(String(op.body)) : null });
      const corpo = op.method === "PUT"
        ? resposta([campo({ salvo: 80, por: "admin", atualizado: "2026-11-28T22:00:00Z", pendente: true })])
        : resposta([campo({})]);
      return { ok: true, status: 200, json: async () => corpo } as Response;
    });
    vi.stubGlobal("fetch", fetchFalso);
    render(<PaginaInstalacao />);
    await act(async () => {});
    const entrada = screen.getByLabelText("Raio do radar de aeronaves (km)") as HTMLInputElement;
    expect(entrada.value).toBe("50");
    expect(screen.getByText("Padrão: 50")).toBeTruthy();
    expect(screen.queryByText(/Aplicar agora/)).toBeNull();                  // nada pendente
    fireEvent.change(entrada, { target: { value: "80" } });
    await act(async () => { fireEvent.click(screen.getByText("Salvar")); });
    expect(pedidos.at(-1)).toEqual({ url: "/api/instalacao", metodo: "PUT", corpo: { valores: { RADAR_KM: "80" } } });
    expect(screen.getByRole("status").textContent).toBe("Salvo. Passa a valer quando o backend reiniciar.");
    expect(screen.getByText("Aplicar agora (reinicia o backend)")).toBeTruthy();
    expect(screen.getByText(/em uso agora: 50/)).toBeTruthy();
    expect(screen.getByText("Voltar ao padrão")).toBeTruthy();
  });

  it("erro do servidor aparece sem perder o formulário", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, op: RequestInit = {}) => (op.method === "PUT"
      ? { ok: false, status: 422, json: async () => ({ detail: "Raio do radar de aeronaves (km): entre 5 e 150" }) }
      : { ok: true, status: 200, json: async () => resposta([campo({})]) }) as Response));
    render(<PaginaInstalacao />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Raio do radar de aeronaves (km)"), { target: { value: "1" } });
    await act(async () => { fireEvent.click(screen.getByText("Salvar")); });
    expect(screen.getByRole("alert").textContent).toBe("Raio do radar de aeronaves (km): entre 5 e 150");
    expect((screen.getByLabelText("Raio do radar de aeronaves (km)") as HTMLInputElement).value).toBe("1");
  });
});
