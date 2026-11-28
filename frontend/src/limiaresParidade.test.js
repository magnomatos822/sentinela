// Limiares do Modo Rua copiados do backend (crise/public/rua/adiante.js `LIM`, viagem.js `LIMIAR`): o JS do celular nao
// le o config.py, entao este teste le o arquivo e falha quando um lado muda sem o outro.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIM } from "../../crise/public/rua/adiante.js";
import { LIMIAR as VIAGEM } from "../../crise/public/rua/viagem.js";

const CONFIG = readFileSync(`${process.cwd()}/../backend/app/config.py`, "utf8");   // como os outros testes (cwd = frontend)
const numeros = (s) => s.split(",").map((x) => x.trim()).filter((x) => x && x !== "None").map(Number);

/** Constante de modulo: numero ou tupla de numeros. */
function constante(nome) {
  const m = CONFIG.match(new RegExp(`^${nome}\\s*=\\s*(\\([^)]*\\)|[-\\d.]+)`, "m"));
  if (!m) throw new Error(`${nome} nao esta no config.py`);
  return m[1].startsWith("(") ? numeros(m[1].slice(1, -1)) : Number(m[1]);
}

/** Entrada do dicionario LIMIAR (tupla). */
function limiar(chave) {
  const m = CONFIG.match(new RegExp(`"${chave}":\\s*\\(([^)]*)\\)`));
  if (!m) throw new Error(`LIMIAR["${chave}"] nao esta no config.py`);
  return numeros(m[1]);
}

describe("limiares do Modo Rua = config.py", () => {
  it("adiante.js (LIM)", () => {
    expect(LIM.chuvaMmH).toBe(constante("RUA_CHUVA_FORTE_MMH"));
    expect(LIM.chuvaDia).toEqual(limiar("chuva_dia_mm"));
    expect(LIM.rajada).toEqual(limiar("rajada_kmh"));
    expect(LIM.sensacao).toEqual(limiar("sensacao_c"));
    expect(LIM.granizo).toEqual(constante("TEMPO_GRANIZO"));
    expect(LIM.combustivelPct).toBe(constante("ANP_ALTA_PCT"));
    expect(LIM.aguaPct).toBe(constante("ANA_VOLUME_BAIXO_PCT"));
    expect(LIM.earPct).toBe(constante("ONS_EAR_BAIXA_PCT"));
    expect(LIM.farmaciaPct).toBe(-constante("SAUDE_ESTOQUE_QUEDA_PCT"));
    expect(LIM.dengue).toBe(constante("SAUDE_INFODENGUE")[1]);   // transmissao sustentada
  });

  it("viagem.js (LIMIAR)", () => {
    expect(VIAGEM.chuva_mmh).toBe(constante("RUA_CHUVA_FORTE_MMH"));
    expect(VIAGEM.rajada_kmh).toBe(limiar("rajada_kmh")[0]);
    expect(VIAGEM.sensacao_c).toEqual(limiar("sensacao_c"));
    expect(VIAGEM.uv_alto).toBe(constante("SAUDE_UV_RECOMENDA"));
  });
});
