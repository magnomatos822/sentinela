// U4: pacote por pessoa com chave publica. Interoperabilidade Python (backend/app/pacotes.py) <-> navegador
// (crise/public/cofre.js) e a geracao da chave no painel (src/modoRua.tsx).
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { abrir, abrirChaveV3, cabecalho } from "../../crise/public/cofre.js";
import { idPessoal } from "../../crise/public/rua/app.js";
import { abrirTudo, pacotesRetrato } from "../../crise/public/rua/rua.js";
import { gerarChave } from "./modoRua";

const C = webcrypto;
const bin = (n) => { const b = readFileSync(`${process.cwd()}/src/teste/v3/${n}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const chaveJson = JSON.parse(readFileSync(`${process.cwd()}/src/teste/v3/chave.json`, "utf-8"));

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, "", "/"); });

describe("pacote v3 (chave pública por pessoa)", () => {
  it("o celular abre o que o servidor (Python) cifrou, só com a senha certa", async () => {
    const estado = bin("estado.bin");
    expect(cabecalho(estado).v).toBe(3);
    const chave = await abrirChaveV3(chaveJson, "senha-do-modo-rua", C);
    const r = await abrirTudo({ estado, pontos: bin("pontos.bin") }, chave, C);
    expect(r.lugar).toBe("Recife (PE)");
    expect(r.rua.pontos.lista[0].nome).toBe("H");
    await expect(abrirChaveV3(chaveJson, "senha-errada-123", C)).rejects.toThrow();
    await expect(abrirChaveV3({ v: 2 }, "x", C)).rejects.toThrow("formato desconhecido");
  });

  it("a chave gerada no painel abre com a senha (e não com outra) e tem o formato que o servidor valida", async () => {
    const g = await gerarChave("minha senha forte", 1000, C);
    const pub = Uint8Array.from(atob(g.chave_publica), (x) => x.charCodeAt(0));
    expect(pub.length).toBe(65);
    expect(pub[0]).toBe(4);                                                    // P-256 nao comprimida
    expect(atob(g.sal).length).toBe(16);
    const json = { v: 3, kdf: "PBKDF2-SHA256", iter: g.iter, sal: g.sal, privada: g.privada, publica: g.chave_publica };
    const priv = await abrirChaveV3(json, "minha senha forte", C);
    expect(priv.type).toBe("private");
    expect(priv.extractable).toBe(false);                                      // nem a pagina consegue exportar
    await expect(abrirChaveV3(json, "outra senha qualquer", C)).rejects.toThrow();
    await expect(abrir(bin("estado.bin"), priv, C)).rejects.toThrow();         // chave de outra pessoa nao abre
  });

  it("Modo Rua: ?u= fica no aparelho, sai do endereço e busca a pasta pessoal", async () => {
    window.history.replaceState(null, "", "/rua/?u=abcDEF123456#perto");
    expect(idPessoal()).toBe("abcDEF123456");
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("#perto");
    expect(idPessoal()).toBe("abcDEF123456");                                  // da proxima vez, sem o parametro
    window.history.replaceState(null, "", "/rua/?u=../../x");
    expect(idPessoal()).toBe("abcDEF123456");                                  // id invalido e ignorado
    const pedidos = [];
    const f = async (u) => { pedidos.push(u); return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8), json: async () => ({ v: 3 }) }; };
    const p = await pacotesRetrato(f, "abcDEF123456");
    expect(pedidos.sort()).toEqual(["../u/abcDEF123456/chave.json", "../u/abcDEF123456/estado.bin", "../u/abcDEF123456/pontos.bin"]);
    expect(p.chave).toEqual({ v: 3 });
  });
});

