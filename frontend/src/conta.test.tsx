// Contas (U1) no painel: barreira de login, entrar, convite, Pessoas e sessao que acaba.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { AceitarConvite, EVENTO_SESSAO, Entrar, PaginaAlertas, Pessoas } from "./conta";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const resp = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

describe("contas no painel", () => {
  it("sem sessão mostra a tela de entrar e não consulta os cards", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => { urls.push(u); return resp({ detail: "entre com sua conta" }, 401); }));
    render(<App />);
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "Entrar" })).toBeTruthy();
    expect(urls).toEqual(["/api/conta/eu"]);                                  // nada de /api/estado antes do login
  });

  it("entrar: erro do servidor aparece e a senha é limpa", async () => {
    const corpos: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit) => { corpos.push(JSON.parse(String(o.body))); return resp({ detail: "login ou senha incorretos" }, 401); }));
    const entrou = vi.fn();
    render(<Entrar onEntrou={entrou} />);
    fireEvent.change(screen.getByLabelText("Login"), { target: { value: "maria" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "errada-errada" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Entrar" })); });
    expect(corpos).toEqual([{ login: "maria", senha: "errada-errada" }]);
    expect(screen.getByRole("alert").textContent).toBe("login ou senha incorretos");
    expect((screen.getByLabelText("Senha") as HTMLInputElement).value).toBe("");
    expect(entrou).not.toHaveBeenCalled();
  });

  it("convite: confere, valida as senhas e cria a conta", async () => {
    const pedidos: [string, string][] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit = {}) => {
      pedidos.push([o.method || "GET", u]);
      if ((o.method || "GET") === "GET") return u.includes("modo-rua") ? resp({ configurado: true }) : resp({ valido: true, admin: false });
      return resp({ id: 2, login: "maria", nome: "Maria", admin: false });
    }));
    const entrou = vi.fn();
    render(<AceitarConvite token="tok_abcdefghij" onEntrou={entrou} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Maria" } });
    fireEvent.change(screen.getByLabelText("Login"), { target: { value: "Maria" } });
    expect((screen.getByLabelText("Login") as HTMLInputElement).value).toBe("maria");   // minusculas
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha-muito-forte" } });
    fireEvent.change(screen.getByLabelText("Repita a senha"), { target: { value: "outra-coisa" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Criar conta" })); });
    expect(screen.getByRole("alert").textContent).toBe("as senhas não conferem");
    fireEvent.change(screen.getByLabelText("Repita a senha"), { target: { value: "senha-muito-forte" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Criar conta" })); });
    // o GET extra confere se o Modo Rua ja existe (ja configurado: nao recria)
    expect(pedidos).toEqual([["GET", "/api/conta/convite/tok_abcdefghij"], ["POST", "/api/conta/convite/tok_abcdefghij"],
      ["GET", "/api/conta/modo-rua"]]);
    expect(entrou).toHaveBeenCalledWith({ id: 2, login: "maria", nome: "Maria", admin: false }, "senha-muito-forte");
  });

  it("entrar: ativa o Modo Rua com a senha do login, sem pedir de novo", async () => {
    const pedidos: [string, string][] = [];
    let corpo: Record<string, unknown> | null = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit = {}) => {
      pedidos.push([o.method || "GET", u]);
      if (u === "/api/conta/entrar") return resp({ id: 1, login: "maria", nome: "Maria", admin: false });
      if ((o.method || "GET") === "GET") return resp({ configurado: false });
      corpo = JSON.parse(String(o.body));
      return resp({ configurado: true, id_publico: "abc123" });
    }));
    const entrou = vi.fn();
    render(<Entrar onEntrou={entrou} />);
    fireEvent.change(screen.getByLabelText("Login"), { target: { value: "maria" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "senha-muito-forte" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Entrar" })); });
    expect(entrou).toHaveBeenCalledWith({ id: 1, login: "maria", nome: "Maria", admin: false }, "senha-muito-forte");
    await vi.waitFor(() => expect(corpo).not.toBeNull(), { timeout: 15000 });
    expect(Object.keys(corpo!).sort()).toEqual(["chave_publica", "iter", "privada", "sal"]);   // chave cifrada, senha nao viaja
    expect(pedidos).toContainEqual(["PUT", "/api/conta/modo-rua"]);
  }, 20000);

  it("convite vencido explica o que fazer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => resp({ valido: false, admin: false })));
    render(<AceitarConvite token="tok_abcdefghij" onEntrou={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText(/Este convite não vale mais/)).toBeTruthy();
  });

  it("Pessoas: membros, convidar com link e sem remover a si mesmo", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit = {}) => {
      if (u === "/api/conta/usuarios") return resp({ usuarios: [{ id: 1, login: "magno", nome: "Magno", admin: true, criado: "2026-11-13T12:00:00Z" },
        { id: 2, login: "maria", nome: "Maria", admin: false, criado: "2026-11-13T13:00:00Z" }] });
      if (u === "/api/conta/convites" && o.method === "POST") return resp({ id: 9, admin: false, criado: "2026-11-13T14:00:00Z", expira: "2026-11-20T14:00:00Z", link: "https://x.ts.net/convite/abc" });
      return resp({ convites: [] });
    }));
    render(<Pessoas eu={{ id: 1, login: "magno", nome: "Magno", admin: true }} />);
    await act(async () => {});
    const linhas = [...document.querySelectorAll(".pessoas-lista li")];
    expect(linhas).toHaveLength(2);
    expect(linhas[0].querySelector("button")).toBeNull();                      // nao remove a si mesmo
    expect(linhas[1].textContent).toMatch(/^Maria · maria · desde 13\/11\/2026Remover$/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Convidar alguém" })); });
    expect(document.querySelector(".pessoas-link code")?.textContent).toBe("https://x.ts.net/convite/abc");
    expect(screen.getByText(/vale até 20\/11\/2026, uso único/)).toBeTruthy();
  });

  it("sessão que acaba (401 numa consulta) volta para a tela de entrar", async () => {
    let logado = true;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (u === "/api/conta/eu") return logado ? resp({ id: 1, login: "maria", nome: "Maria", admin: false }) : resp({}, 401);
      return resp({}, logado ? 503 : 401);
    }));
    render(<App />);
    await act(async () => {});
    expect(screen.queryByRole("heading", { name: "Entrar" })).toBeNull();
    logado = false;
    await act(async () => { window.dispatchEvent(new CustomEvent(EVENTO_SESSAO)); });
    expect(screen.getByRole("heading", { name: "Entrar" })).toBeTruthy();
  });

  it("alertas: ativar, ver o tópico para assinar, mínimo e teste", async () => {
    const corpos: unknown[] = [];
    let estado = { ativo: false, topico: null as string | null, nivel_min: 1, link: null as string | null };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit = {}) => {
      if (o.method === "POST") {
        const b = JSON.parse(String(o.body)); corpos.push(b);
        if (b.acao === "ativar") estado = { ativo: true, topico: "sentinela-abc", nivel_min: 1, link: "https://ntfy.sh/sentinela-abc" };
        if (b.acao === "minimo") estado = { ...estado, nivel_min: b.nivel_min };
        return resp(b.acao === "teste" ? { ...estado, teste: true } : estado);
      }
      return resp(estado);
    }));
    render(<PaginaAlertas temCasa={false} />);
    await act(async () => {});
    expect(screen.getByText(/Cadastre sua casa/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ativar alertas" })); });
    expect(document.querySelector(".pessoas-link code")?.textContent).toBe("sentinela-abc");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Só perigo" })); });
    expect(screen.getByRole("button", { name: "Só perigo" }).getAttribute("aria-pressed")).toBe("true");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviar um teste" })); });
    expect(screen.getByRole("status").textContent).toBe("Teste enviado: confira o celular.");
    expect(corpos).toEqual([{ acao: "ativar" }, { acao: "minimo", nivel_min: 3 }, { acao: "teste" }]);   // Perigo = 3 na escala de 4
  });
});
