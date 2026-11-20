// Decifragem no aparelho (fase T), compartilhada pela pagina de crise e pelo Modo Rua.
// v2 (binario, backend/app/crise.py: cifrar_v2): "SNT2" | iteracoes uint32 BE | sal 16 | iv 12 | AES-GCM(gzip(JSON)).
// v1 (JSON com base64): mantido para o kit do pendrive e para a transicao.
import { normalizarEscala } from "./escala.js";
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const paraB64 = (u8) => btoa(String.fromCharCode(...u8));
const MAGICO = [83, 78, 84, 50]; // "SNT2"
const MAGICO3 = [83, 78, 84, 51]; // "SNT3": pacote por pessoa, chave publica (backend/app/pacotes.py)
const INFO3 = new TextEncoder().encode("sentinela-v3");
// instanceof falha entre "realms" (iframe, worker, testes): confere pela etiqueta interna
export const eBinario = (x) => Object.prototype.toString.call(x) === "[object ArrayBuffer]" || ArrayBuffer.isView(x);

/** Cabecalho {v, iter, sal (base64, chave do IndexedDB), iv, dados} de um pacote v1 (objeto) ou v2 (ArrayBuffer). */
export function cabecalho(pacote) {
  if (eBinario(pacote)) {
    const u8 = ArrayBuffer.isView(pacote) ? new Uint8Array(pacote.buffer, pacote.byteOffset, pacote.byteLength) : new Uint8Array(pacote);
    if (u8.length > 81 && MAGICO3.every((b, i) => u8[i] === b)) return { v: 3, epub: u8.slice(4, 69), iv: u8.slice(69, 81), dados: u8.slice(81) };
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

/** v3: chave privada ECDH da pessoa, aberta com a senha da conta a partir de chave.json (nao exportavel). */
export async function abrirChaveV3(chaveJson, senha, c = globalThis.crypto) {
  if (!chaveJson || chaveJson.v !== 3 || chaveJson.kdf !== "PBKDF2-SHA256") throw new Error("formato desconhecido");
  const base = await c.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
  const k = await c.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(chaveJson.sal), iterations: chaveJson.iter },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const emb = b64(chaveJson.privada);
  const pkcs8 = await c.subtle.decrypt({ name: "AES-GCM", iv: emb.slice(0, 12) }, k, emb.slice(12));
  return c.subtle.importKey("pkcs8", pkcs8, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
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
  const aes = h.v === 3 ? await chaveV3(h, chave, c) : chave;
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
