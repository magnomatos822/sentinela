// U4: pagina "Meu Modo Rua" do painel (src/modoRua.tsx): a chave nasce no navegador; a senha nunca sai dele.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaginaModoRua, ativarSePreciso } from "./modoRua";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("página Meu Modo Rua", () => {
  const resp = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { "Content-Type": "application/json" } });

  it("cria a chave no navegador e envia só a pública e a privada cifrada", async () => {
    let corpo: Record<string, unknown> | null = null;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit = {}) => {
      if (o.method === "PUT") { corpo = JSON.parse(String(o.body)); return resp({ configurado: true, id_publico: "abcDEF123456", pacote_pronto: false }); }
      return resp({ configurado: false, id_publico: null, endereco: "https://sentinela-crise.web.app" });
    }));
    render(<PaginaModoRua temCasa />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Senha da conta"), { target: { value: "curta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ativar meu Modo Rua" })); });
    expect(screen.getByRole("status").textContent).toBe("a senha da conta precisa de pelo menos 10 caracteres");
    fireEvent.change(screen.getByLabelText("Senha da conta"), { target: { value: "senha boa e longa" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ativar meu Modo Rua" })); });
    await vi.waitFor(() => expect(corpo).not.toBeNull(), { timeout: 15000 });
    expect(Object.keys(corpo!).sort()).toEqual(["chave_publica", "iter", "privada", "sal"]);
    expect(corpo!.iter).toBe(600000);
    expect(JSON.stringify(corpo)).not.toContain("senha boa e longa");          // a senha nunca sai do navegador
    expect(document.querySelector(".pessoas-link code")?.textContent).toBe("https://sentinela-crise.web.app/rua/?u=abcDEF123456");
  }, 20000);

  it("reutiliza a senha recebida do login sem pedir uma segunda senha", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit = {}) => {
      if (o.method === "PUT") return resp({ configurado: true, id_publico: "abcDEF123456", pacote_pronto: false });
      return resp({ configurado: false, id_publico: null, endereco: "https://sentinela-crise.web.app" });
    }));
    render(<PaginaModoRua temCasa senhaConta="senha da conta" />);
    await act(async () => {});
    expect(screen.queryByLabelText("Senha da conta")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ativar meu Modo Rua" })); });
    await vi.waitFor(() => expect(screen.getByText(/Pronto/)).toBeTruthy(), { timeout: 15000 });
  }, 20000);

  it("ativarSePreciso: cria no login quando falta e nao toca no que ja existe", async () => {
    const pedidos: [string, string][] = [];
    let corpo: Record<string, unknown> | null = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit = {}) => {
      pedidos.push([o.method || "GET", u]);
      if ((o.method || "GET") === "GET") return resp({ configurado: false });
      corpo = JSON.parse(String(o.body));
      return resp({ configurado: true, id_publico: "abc123" });
    }));
    await ativarSePreciso("senha-da-conta-1");
    expect(pedidos).toEqual([["GET", "/api/conta/modo-rua"], ["PUT", "/api/conta/modo-rua"]]);
    expect(Object.keys(corpo!).sort()).toEqual(["chave_publica", "iter", "privada", "sal"]);

    pedidos.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit = {}) => {
      pedidos.push([o.method || "GET", u]);
      return resp({ configurado: true, id_publico: "abc123" });
    }));
    await ativarSePreciso("senha-da-conta-1");
    expect(pedidos).toEqual([["GET", "/api/conta/modo-rua"]]);   // ja configurado: nao recria

    await expect(ativarSePreciso("senha-da-conta-1", async () => { throw new Error("fora"); })).resolves.toBeUndefined();  // falha nao vira erro
  }, 20000);
});
