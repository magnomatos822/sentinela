// Modo Rua (crise/public/rua/app.js) com pacote assinado: a senha abre e fixa a chave do servidor; pacote adulterado
// ou rebaixado para v3 depois disso nao abre e a pessoa le o motivo (nao "senha errada").
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { iniciar } from "../../crise/public/rua/app.js";
import { MSG_ASSINATURA, assinaturaFixada, fixarAssinatura } from "../../crise/public/rua/rua.js";

const arq = (pasta, n) => readFileSync(`${process.cwd()}/src/teste/${pasta}/${n}`);
const { id, assinatura } = JSON.parse(arq("v4", "servidor.json").toString());
const html = readFileSync(`${process.cwd()}/../crise/public/rua/index.html`, "utf-8");
const corpo = html.slice(html.indexOf("<body"), html.lastIndexOf("</body>")).replace(/^<body[^>]*>/, "").replace(/<script[\s\S]*?<\/script>/g, "");

function servir(arquivos) {
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const nome = String(url).split("/").pop();
    if (String(url).includes(`/u/${id}/`) && arquivos[nome]) return new Response(arquivos[nome]);
    return new Response("", { status: 404 });
  }));
}

async function abrirComSenha() {
  document.body.innerHTML = corpo;
  await iniciar(document);
  document.getElementById("senha").value = "senha-do-modo-rua";
  document.getElementById("entrar").dispatchEvent(new Event("submit"));
  await expect.poll(() => document.getElementById("msg").textContent !== "Abrindo…", { timeout: 8000 }).toBe(true);
}

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); document.body.innerHTML = ""; window.history.replaceState(null, "", "/"); });

describe("Modo Rua com pacote assinado", () => {
  it("a senha abre o pacote do Python e fixa a chave do servidor neste aparelho", async () => {
    window.history.replaceState(null, "", `/rua/?u=${id}`);
    servir({ "estado.bin": arq("v4", "estado.bin"), "pontos.bin": arq("v4", "pontos.bin"), "chave.json": arq("v4", "chave.json") });
    await abrirComSenha();
    expect(document.getElementById("msg").textContent).toBe("");
    expect(document.getElementById("app").hidden).toBe(false);
    expect(assinaturaFixada(id)).toBe(assinatura);
  });

  it("pacote adulterado: não abre e diz que a assinatura não confere", async () => {
    window.history.replaceState(null, "", `/rua/?u=${id}`);
    const e = Buffer.from(arq("v4", "estado.bin"));
    e[120] ^= 1;
    servir({ "estado.bin": e, "chave.json": arq("v4", "chave.json") });
    await abrirComSenha();
    expect(document.getElementById("msg").textContent).toBe(MSG_ASSINATURA);
    expect(document.getElementById("app").hidden).toBe(true);
  });

  it("rebaixado para v3 sem assinatura depois de fixada: não abre", async () => {
    window.history.replaceState(null, "", `/rua/?u=${id}`);
    fixarAssinatura(id, assinatura);
    servir({ "estado.bin": arq("v3", "estado.bin"), "chave.json": arq("v3", "chave.json") });
    await abrirComSenha();
    expect(document.getElementById("msg").textContent).toBe(MSG_ASSINATURA);
    expect(document.getElementById("app").hidden).toBe(true);
  });
});
