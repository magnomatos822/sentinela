// Decifragem no aparelho (fase T), compartilhada pela pagina de crise e pelo Modo Rua.
// v2 (binario, backend/app/crise.py: cifrar_v2): "SNT2" | iteracoes uint32 BE | sal 16 | iv 12 | AES-GCM(gzip(JSON)).
// v1 (JSON com base64): mantido para o kit do pendrive e para a transicao.
import { normalizarEscala } from "./escala.js";
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const paraB64 = (u8) => btoa(String.fromCharCode(...u8));
const MAGICO = [83, 78, 84, 50]; // "SNT2"
const MAGICO3 = [83, 78, 84, 51]; // "SNT3": pacote por pessoa, chave publica (backend/app/pacotes.py)
const MAGICO4 = [83, 78, 84, 52]; // "SNT4": SNT3 + assinatura ECDSA P-256 do servidor (64 bytes r||s no fim)
const INFO3 = new TextEncoder().encode("sentinela-v3");
const INFO4 = new TextEncoder().encode("sentinela-v4-assinatura\0");
/** AAD da privada cifrada: prende a ela a chave publica do servidor (sem a senha, ninguem troca a chave em chave.json). */
export const AAD_ASSINATURA = "sentinela-v4-chave-do-servidor:";
const juntar = (...partes) => { const s = new Uint8Array(partes.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of partes) { s.set(p, i); i += p.length; } return s; };
export const aadAssinatura = (publicaServidor) => juntar(new TextEncoder().encode(AAD_ASSINATURA), publicaServidor);

/** Pacote sem assinatura ou com assinatura que nao confere com a chave do servidor que a pessoa conhece. */
export class ErroAssinatura extends Error {}
// instanceof falha entre "realms" (iframe, worker, testes): confere pela etiqueta interna
export const eBinario = (x) => Object.prototype.toString.call(x) === "[object ArrayBuffer]" || ArrayBuffer.isView(x);

/** Cabecalho {v, iter, sal (base64, chave do IndexedDB), iv, dados} de um pacote v1 (objeto) ou v2 (ArrayBuffer). */
export function cabecalho(pacote) {
  if (eBinario(pacote)) {
    const u8 = ArrayBuffer.isView(pacote) ? new Uint8Array(pacote.buffer, pacote.byteOffset, pacote.byteLength) : new Uint8Array(pacote);
    if (u8.length > 81 && MAGICO3.every((b, i) => u8[i] === b)) return { v: 3, epub: u8.slice(4, 69), iv: u8.slice(69, 81), dados: u8.slice(81) };
    if (u8.length > 81 + 64 && MAGICO4.every((b, i) => u8[i] === b)) {
      const fim = u8.length - 64;
      return { v: 4, epub: u8.slice(4, 69), iv: u8.slice(69, 81), dados: u8.slice(81, fim), corpo: u8.slice(0, fim), sig: u8.slice(fim) };
    }
    if (u8.length < 37 || MAGICO.some((b, i) => u8[i] !== b)) throw new Error("formato desconhecido");
    const iter = new DataView(u8.buffer, u8.byteOffset + 4, 4).getUint32(0);
    return { v: 2, iter, salBytes: u8.slice(8, 24), sal: paraB64(u8.slice(8, 24)), iv: u8.slice(24, 36), dados: u8.slice(36) };
  }
  if (!pacote || pacote.v !== 1 || pacote.kdf !== "PBKDF2-SHA256") throw new Error("formato desconhecido");
  return { v: 1, iter: pacote.iter, salBytes: b64(pacote.sal), sal: pacote.sal, iv: b64(pacote.iv), dados: b64(pacote.dados) };
}

/** Chave AES-GCM derivada da senha (PBKDF2-SHA256), nao exportavel: nem a pagina consegue le-la. */
export async function derivar(senha, pacote, c = globalThis.crypto) {
  const h = cabecalho(pacote);
  const base = await c.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
  return c.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: h.salBytes, iterations: h.iter },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

async function descomprimir(u8) {
  if (typeof DecompressionStream === "undefined") throw new Error("navegador antigo: atualize para abrir os dados");
  const fluxo = new Response(u8).body.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** v3/v4: chave privada ECDH da pessoa, aberta com a senha da conta a partir de chave.json (nao exportavel), e a chave
 * publica do servidor que assina os pacotes (base64) — autenticada pela senha: com "assinatura" em chave.json, ela e a
 * AAD da privada, entao trocada a decifragem falha. Sem "assinatura" (conta ainda nao migrada): null. */
export async function abrirChaveV4(chaveJson, senha, c = globalThis.crypto) {
  if (!chaveJson || chaveJson.v !== 3 || chaveJson.kdf !== "PBKDF2-SHA256") throw new Error("formato desconhecido");
  const base = await c.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
  const k = await c.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(chaveJson.sal), iterations: chaveJson.iter },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const emb = b64(chaveJson.privada);
  const assinatura = typeof chaveJson.assinatura === "string" ? chaveJson.assinatura : null;
  const params = { name: "AES-GCM", iv: emb.slice(0, 12), ...(assinatura ? { additionalData: aadAssinatura(b64(assinatura)) } : {}) };
  const pkcs8 = await c.subtle.decrypt(params, k, emb.slice(12));
  const privada = await c.subtle.importKey("pkcs8", pkcs8, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  return { privada, assinatura };
}

export async function abrirChaveV3(chaveJson, senha, c = globalThis.crypto) {
  return (await abrirChaveV4(chaveJson, senha, c)).privada;
}

/** Confere que o pacote (estado.bin/pontos.bin da pasta `id`) veio do servidor dono de `assinatura` (base64 da publica
 * P-256). Sem assinatura (SNT3) ou nao confere: ErroAssinatura. */
export async function conferir(pacote, assinatura, id, nome, c = globalThis.crypto) {
  const h = cabecalho(pacote);
  if (h.v !== 4) throw new ErroAssinatura("pacote sem assinatura");
  const pub = await c.subtle.importKey("raw", b64(assinatura), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const enc = new TextEncoder();
  const msg = juntar(INFO4, enc.encode(id), new Uint8Array([0]), enc.encode(nome), new Uint8Array([0]), h.corpo);
  if (!(await c.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, h.sig, msg))) throw new ErroAssinatura("assinatura não confere");
  return true;
}

async function chaveV3(h, privada, c) {
  const epub = await c.subtle.importKey("raw", h.epub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const segredo = await c.subtle.deriveBits({ name: "ECDH", public: epub }, privada, 256);
  const hkdf = await c.subtle.importKey("raw", segredo, "HKDF", false, ["deriveKey"]);
  return c.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: h.epub, info: INFO3 }, hkdf, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

/** Abre v1 ou v2 (chave AES derivada da senha) ou v3 (chave privada ECDH da pessoa). */
export async function abrir(pacote, chave, c = globalThis.crypto) {
  const h = cabecalho(pacote);
  const aes = h.v >= 3 ? await chaveV3(h, chave, c) : chave;   // v4: mesma cifra do v3 (a assinatura e `conferir`)
  const claro = new Uint8Array(await c.subtle.decrypt({ name: "AES-GCM", iv: h.iv }, aes, h.dados));
  const texto = new TextDecoder().decode(h.v >= 2 ? await descomprimir(claro) : claro);
  return normalizarEscala(JSON.parse(texto));   // pacote antigo (escala de 3): 2 = vermelho vira 3
}

/** Baixa um arquivo de dados: v2 (.bin) primeiro; sem ele, o v1 (retrato.json). `cache: "no-cache"` revalida pelo
 * ETag: sem mudanca, o servidor responde 304 (sem corpo) e o navegador usa a copia que ja tem.
 * Falha leva `.status` para quem chama distinguir sessao expirada (401) de nao publicado (404). */
export async function baixar(base, nome, fetch_ = globalThis.fetch) {
  const r = await fetch_(`${base}${nome}`, { cache: "no-cache" });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return nome.endsWith(".bin") ? r.arrayBuffer() : r.json();
}
