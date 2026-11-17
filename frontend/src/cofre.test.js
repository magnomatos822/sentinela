// Fase T: decifragem v2 (gzip + AES-GCM, binario) e v1 no aparelho, estado + pontos separados, reserva v1.
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { abrir, baixar, cabecalho, derivar } from "../../crise/public/cofre.js";
import { decifrar } from "../../crise/public/crise.js";
import { abrirTudo, pacotesRetrato } from "../../crise/public/rua/rua.js";

const bin = (n) => { const b = readFileSync(`${process.cwd()}/src/teste/${n}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const v1 = JSON.parse(readFileSync(`${process.cwd()}/src/teste/retrato-cifrado.json`, "utf-8"));
const SENHA = "senha-forte-123";

describe("cofre (v1 e v2)", () => {
  it("lê o cabeçalho v2 e o v1", () => {
    const h = cabecalho(bin("estado-v2.bin"));
    expect([h.v, h.iter, h.sal]).toEqual([2, 1000, "AAECAwQFBgcICQoLDA0ODw=="]);
    expect(cabecalho(v1).v).toBe(1);
    expect(() => cabecalho(new Uint8Array([1, 2, 3]).buffer)).toThrow("formato desconhecido");
    expect(() => cabecalho({ v: 9 })).toThrow("formato desconhecido");
  });

  it("decifra e descomprime o v2 do backend; a mesma chave abre estado e pontos", async () => {
    const estado = bin("estado-v2.bin"), pontos = bin("pontos-v2.bin");
    const chave = await derivar(SENHA, estado, webcrypto);
    const r = await abrirTudo({ estado, pontos }, chave, webcrypto);
    expect(r.lugar).toBe("Fortaleza (CE)");
    expect(r.rua.pontos.lista[0].nome).toBe("2º DP");                       // pontos aplicados sobre o estado
    expect((await abrirTudo({ estado, pontos: new ArrayBuffer(40) }, chave, webcrypto)).rua.pontos).toBeUndefined();  // pontos ruins: segue
    await expect(abrir(estado, await derivar("senha-errada-123", estado, webcrypto), webcrypto)).rejects.toThrow();
    expect((await decifrar(estado, SENHA, webcrypto)).lugar).toBe("Fortaleza (CE)");   // pagina de crise tambem le v2
    expect((await decifrar(v1, SENHA, webcrypto)).lugar).toBe("Fortaleza (CE)");      // e ainda le v1
  });

  it("baixa v2 com revalidação e cai para o v1 se não houver .bin", async () => {
    const pedidos = [];
    const resp = (corpo, ok = true) => ({ ok, status: ok ? 200 : 404, arrayBuffer: async () => corpo, json: async () => corpo });
    const so_v1 = async (u, o) => { pedidos.push([u, o.cache]); return u.endsWith("retrato.json") ? resp(v1) : resp(null, false); };
    const p = await pacotesRetrato(so_v1);
    expect(p).toEqual({ estado: v1, pontos: null });
    expect(pedidos).toEqual([["../estado.bin", "no-cache"], ["../retrato.json", "no-cache"]]);   // no-cache = 304 se nada mudou
    const com_v2 = async (u) => resp(u.endsWith("estado.bin") ? "E" : "P");
    expect(await pacotesRetrato(com_v2)).toEqual({ estado: "E", pontos: "P" });
    await expect(baixar("../", "x.bin", async () => resp(null, false))).rejects.toThrow("HTTP 404");
    await expect(baixar("../", "x.bin", async () => resp(null, false))).rejects.toMatchObject({ status: 404 });  // o app classifica pelo status
  });
});
