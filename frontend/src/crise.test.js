// Pagina de crise (crise/public/crise.js): decifra o formato do backend (app/crise.py) e renderiza so com texto.
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decifrar, idade, iniciar, render } from "../../crise/public/crise.js";

const pacote = JSON.parse(readFileSync(`${process.cwd()}/src/teste/retrato-cifrado.json`, "utf-8"));

describe("página de crise", () => {
  it("decifra o pacote do backend e recusa senha errada", async () => {
    const r = await decifrar(pacote, "senha-forte-123", webcrypto);
    expect(r.lugar).toBe("Fortaleza (CE)");
    await expect(decifrar(pacote, "senha-errada-123", webcrypto)).rejects.toThrow();
    await expect(decifrar({ v: 9 }, "x", webcrypto)).rejects.toThrow("formato desconhecido");
  });

  it("renderiza com texto puro, telefones e aviso de dado velho", async () => {
    const r = await decifrar(pacote, "senha-forte-123", webcrypto);
    const raiz = document.createElement("div");
    render(r, raiz, Date.parse("2026-11-12T18:00:00Z"));                   // 3 h depois de gerado
    expect(raiz.querySelector(".cab h1").textContent).toBe("Fortaleza (CE)");
    expect(raiz.querySelector(".cab .alerta").textContent).toMatch(/há 3 h\): o Sentinela da casa parou de publicar/);
    expect(raiz.querySelector("ul.tel a").getAttribute("href")).toBe("tel:192");
    expect(raiz.querySelector("img")).toBeNull();                              // nome perigoso vira texto
    expect([...raiz.querySelectorAll("a")].some((a) => a.textContent.startsWith("<img src=x"))).toBe(true);
    expect([...raiz.querySelectorAll("a[href^='geo:']")].length).toBe(1);
    expect(raiz.textContent).toContain("Energia (Ceará): 101% da carga programada");
    expect(raiz.textContent).toContain("Fonte indisponível (TimeoutError) quando o retrato foi gerado.");
    expect(idade("2026-11-12T17:30:00Z", Date.parse("2026-11-12T18:00:00Z"))).toBe("há 30 min");
  });

  it("kit do pendrive: usa o retrato embutido (window.RETRATO) sem tentar baixar retrato.json", async () => {
    document.body.innerHTML = '<form id="entrar"><input id="senha"><p id="msg"></p></form><div id="retrato" hidden></div>';
    window.RETRATO = pacote;
    const pedidos = [];
    await iniciar(document, (u) => { pedidos.push(u); return Promise.reject(new Error("offline")); });
    expect(pedidos).toEqual([]);
    expect(document.getElementById("msg").textContent).toBe("");
    delete window.RETRATO;
    await iniciar(document, () => Promise.reject(new Error("offline")));
    expect(document.getElementById("msg").textContent).toMatch(/^Não foi possível carregar o retrato/);
  });

  it("seção com dado inesperado não derruba as outras nem vira 'senha incorreta'", async () => {
    const r = await decifrar(pacote, "senha-forte-123", webcrypto);
    const estranho = { ...r, gerado: undefined, tempo: { nivel: 0, agora: null, dias: null }, noticias: { lugar: "x" } };
    const raiz = document.createElement("div");
    render(estranho, raiz);
    expect(raiz.querySelector("ul.tel a").getAttribute("href")).toBe("tel:192");   // telefones continuam
    expect(raiz.textContent).toContain("Não consegui mostrar tempo: dados em formato inesperado.");
    expect(raiz.textContent).toContain("Não consegui mostrar notícias: dados em formato inesperado.");
    expect(raiz.textContent).toContain("Energia (Ceará)");                         // depois do tempo, segue
    expect(raiz.textContent).toContain("hora desconhecida");

    document.body.innerHTML = '<form id="entrar"><input id="senha"><p id="msg"></p></form><div id="retrato" hidden></div>';
    window.RETRATO = pacote;
    await iniciar(document, () => Promise.reject(new Error("offline")));
    delete window.RETRATO;
    document.getElementById("senha").value = "senha-forte-123";
    document.getElementById("entrar").dispatchEvent(new Event("submit"));
    await expect.poll(() => document.getElementById("retrato").hidden, { timeout: 5000 }).toBe(false);
    expect(document.getElementById("msg").textContent).toBe("");
  });
});
