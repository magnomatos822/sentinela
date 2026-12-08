// Pacote v4: o servidor (backend/app/pacotes.py) assina; o celular (crise/public/cofre.js) confere com a chave do
// servidor que a senha autentica (AAD da privada em chave.json); o painel (src/modoRua.tsx) gera e migra o envelope.
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AAD_ASSINATURA, ErroAssinatura, abrirChaveV4, cabecalho, conferir } from "../../crise/public/cofre.js";
import { abrirTudo, assinaturaExigida, assinaturaFixada, fixarAssinatura } from "../../crise/public/rua/rua.js";
import { AAD_ASSINATURA as AAD_PAINEL, ativarSePreciso, gerarChave, renovarAssinatura } from "./modoRua";

const C = webcrypto;
const arq = (pasta, n) => { const b = readFileSync(`${process.cwd()}/src/teste/${pasta}/${n}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (pasta, n) => JSON.parse(readFileSync(`${process.cwd()}/src/teste/${pasta}/${n}`, "utf-8"));
const chaveJson = json("v4", "chave.json");
const { id, assinatura } = json("v4", "servidor.json");
const SENHA = "senha-do-modo-rua";
const pacotes = () => ({ estado: arq("v4", "estado.bin"), pontos: arq("v4", "pontos.bin"), u: id });
const outraChave = async () => {
  const par = await C.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return btoa(String.fromCharCode(...new Uint8Array(await C.subtle.exportKey("raw", par.publicKey))));
};

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe("pacote v4 (assinado pelo servidor)", () => {
  it("o celular confere a assinatura do Python e abre; a chave do servidor vem autenticada pela senha", async () => {
    expect(cabecalho(pacotes().estado).v).toBe(4);
    const aberta = await abrirChaveV4(chaveJson, SENHA, C);
    expect(aberta.assinatura).toBe(assinatura);
    const r = await abrirTudo(pacotes(), aberta.privada, C, aberta.assinatura);
    expect(r.lugar).toBe("Recife (PE)");
    expect(r.rua.pontos.lista[0].nome).toBe("H");
  });

  it("byte trocado, pasta de outra pessoa, estado no lugar de pontos ou outra chave: não abre", async () => {
    const { privada } = await abrirChaveV4(chaveJson, SENHA, C);
    const e = new Uint8Array(arq("v4", "estado.bin"));
    e[100] ^= 1;
    await expect(abrirTudo({ ...pacotes(), estado: e.buffer }, privada, C, assinatura)).rejects.toBeInstanceOf(ErroAssinatura);
    await expect(abrirTudo({ ...pacotes(), u: "OutraPessoa1" }, privada, C, assinatura)).rejects.toBeInstanceOf(ErroAssinatura);
    await expect(conferir(arq("v4", "estado.bin"), assinatura, id, "pontos.bin", C)).rejects.toBeInstanceOf(ErroAssinatura);
    await expect(abrirTudo(pacotes(), privada, C, await outraChave())).rejects.toBeInstanceOf(ErroAssinatura);
    const semPontos = await abrirTudo({ ...pacotes(), pontos: arq("v4", "estado.bin") }, privada, C, assinatura);
    expect(semPontos.rua.pontos).toBeUndefined();                              // pontos sem assinatura certa ficam de fora
  });

  it("trocar a chave do servidor em chave.json faz a senha certa não abrir (AAD)", async () => {
    await expect(abrirChaveV4({ ...chaveJson, assinatura: await outraChave() }, SENHA, C)).rejects.toThrow();
    const { assinatura: _, ...semAssinatura } = chaveJson;
    await expect(abrirChaveV4(semAssinatura, SENHA, C)).rejects.toThrow();     // nem tirando o campo
  });

  it("depois de conferida, o aparelho exige a assinatura: pacote v3 ou chave.json sem ela não driblam", async () => {
    const { privada } = await abrirChaveV4(chaveJson, SENHA, C);
    expect(assinaturaExigida(id, chaveJson)).toBe(assinatura);                 // primeiro uso: a de chave.json
    expect(assinaturaExigida(id, { v: 3 })).toBeNull();                        // conta antiga, nada fixado: v3 segue
    fixarAssinatura(id, assinatura);
    expect(assinaturaFixada(id)).toBe(assinatura);
    expect(assinaturaExigida(id, { v: 3 })).toBe(assinatura);                  // fixada vale mais que chave.json
    const v3 = { estado: arq("v3", "estado.bin"), u: id };
    await expect(abrirTudo(v3, privada, C, assinaturaExigida(id, { v: 3 }))).rejects.toBeInstanceOf(ErroAssinatura);
    expect(assinaturaFixada("OutraPessoa1")).toBeNull();                       // por pasta
  });

  it("painel: a chave gerada já sai presa à chave do servidor, com a mesma AAD do celular", async () => {
    expect(AAD_PAINEL).toBe(AAD_ASSINATURA);
    const g = await gerarChave("minha senha forte", 1000, C, assinatura);
    expect(g.assinatura).toBe(assinatura);
    const cj = { v: 3, kdf: "PBKDF2-SHA256", iter: g.iter, sal: g.sal, privada: g.privada, publica: g.chave_publica, assinatura: g.assinatura };
    expect((await abrirChaveV4(cj, "minha senha forte", C)).assinatura).toBe(assinatura);
    await expect(abrirChaveV4({ ...cj, assinatura: await outraChave() }, "minha senha forte", C)).rejects.toThrow();
  });

  it("painel: conta antiga é migrada no login com o mesmo par de chaves", async () => {
    const antiga = await gerarChave("minha senha forte", 1000, C);             // sem AAD (antes da assinatura)
    const cjAntiga = { v: 3, kdf: "PBKDF2-SHA256", iter: antiga.iter, sal: antiga.sal, privada: antiga.privada, publica: antiga.chave_publica };
    const nova = await renovarAssinatura("minha senha forte", cjAntiga, assinatura, 1000, C);
    expect(nova.chave_publica).toBe(antiga.chave_publica);
    expect(nova.assinatura).toBe(assinatura);
    const cj = { ...cjAntiga, privada: nova.privada, sal: nova.sal, iter: nova.iter, assinatura };
    expect((await abrirChaveV4(cj, "minha senha forte", C)).assinatura).toBe(assinatura);

    const pedidos = [];
    const f = vi.fn(async (url, op = {}) => {
      pedidos.push([op.method || "GET", url, op.body && JSON.parse(op.body)]);
      if (url === "/api/conta/modo-rua" && !op.method) return new Response(JSON.stringify({ configurado: true, id_publico: id, assinatura, assinada: false }));
      if (url === `/api/pacote/${id}/chave.json`) return new Response(JSON.stringify(cjAntiga));
      return new Response("{}");
    });
    await ativarSePreciso("minha senha forte", f, 1000);
    const put = pedidos.find(([m]) => m === "PUT");
    expect(put[2]).toMatchObject({ chave_publica: antiga.chave_publica, assinatura });
    pedidos.length = 0;
    f.mockImplementationOnce(async () => new Response(JSON.stringify({ configurado: true, id_publico: id, assinatura, assinada: true })));
    await ativarSePreciso("minha senha forte", f, 1000);
    expect(f).toHaveBeenCalledTimes(4);                                        // já assinada: só a consulta
  });
});
