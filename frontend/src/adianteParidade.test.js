// Paridade: o motor do painel (frontend/src/adiante.ts) e o do Modo Rua (crise/public/rua/adiante.js) sao copias da
// mesma regra (o build do frontend nao enxerga crise/). Com a mesma entrada, tem de dar o mesmo resultado.
import { describe, expect, it } from "vitest";
import { adiante as adianteRua } from "../../crise/public/rua/adiante.js";
import { cenario } from "../../crise/public/rua/cenarios.js";
import { luz as luzRua, tempestadeDoPacote } from "../../crise/public/rua/logica.js";
import { adiante, entradaDoPacote, idaParaCasa } from "./adiante";

const H = 3_600_000;
const AGORA_R = Date.parse("2026-11-13T19:30:00Z");
const CASA = { lat: -3.7171, lon: -38.5359 };
const POS = { lat: -3.75, lon: -38.54 };
const iso = (ms) => new Date(ms).toISOString();
const prev = (m = () => ({})) => Array.from({ length: 13 }, (_, i) => ({
  t: iso(Date.parse("2026-11-13T19:00:00Z") + i * H), chuva: 0, chuva_prob: 10, rajada: 20, codigo: 2, temp: 29, sensacao: 31, ...m(i) }));
const D = ["2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"];
const dia = (d, x = {}) => ({ dia: d, condicao: "Nublado", codigo: 2, min: 24, max: 31, sensacao_max: 34, chuva: 0, chuva_prob: 10, rajada: 30, ...x });
const pacote = (x = {}) => ({
  rua: { casa: CASA, previsao: prev(), diagnostico: { situacao: "normal", itens: [], condicoes: [] } },
  tempo: { dias: D.map((d) => dia(d)) }, avisos: { fonte: "INMET", proximos: [] }, mar: null, infraestrutura: {}, saude: {}, ...x });

const CENARIOS = {
  "chuva + preamar + escuro + dengue": (() => {
    const r = pacote({ mar: { nivel: 0, motivos: [], mares: [{ t: "2026-11-13T22:10:00Z", tipo: "alta", altura: 2.9 }] },
      saude: { dengue: { nivel: "transmissão sustentada", nivel_n: 3, casos_est: 420, semana: "45/2026" } } });
    r.rua.previsao = prev((i) => (i === 2 || i === 3 ? { chuva: i === 2 ? 14 : 22 } : {}));
    return r;
  })(),
  "calor e vento com apagão": (() => {
    const r = pacote();
    r.rua.previsao = prev((i) => (i === 0 ? { sensacao: 43 } : i === 2 ? { chuva: 12, rajada: 95 } : {}));
    r.rua.diagnostico.condicoes = [{ tipo: "apagao_regional", nivel: 2 }];
    return r;
  })(),
  "aviso futuro, dias e tendências": (() => {
    const r = pacote({
      avisos: { fonte: "INMET", proximos: [{ evento: "Chuvas Intensas", severidade: "Perigo", grau: 2, inicio: "2026-11-14T12:00:00Z",
        fim: "2026-11-15T12:00:00Z", riscos: ["Alagamentos."], instrucoes: [] }] },
      mar: { nivel: 1, motivos: ["ondas de até 2.8 m"], mares: [] },
      infraestrutura: { energia: { armazenada_pct: 21 }, agua: { agregado_pct: 15 },
        combustivel: { lugar: "Fortaleza", semana: "s45", produtos: [{ nome: "Gasolina", variacao_pct: 12 }] } },
      saude: { farmacia: { variacao_pct: -25 }, dengue: { nivel: "epidemia", nivel_n: 4, casos_est: 900, semana: "45/2026" } } });
    r.tempo.dias[1] = dia(D[1], { sensacao_max: 43 });
    r.tempo.dias[3] = dia(D[3], { chuva: 60 });
    r.tempo.dias[4] = dia(D[4], { chuva: 55, codigo: 99 });
    return r;
  })(),
  "tempestade com raios chegando (observada há 5 min)": (() => {
    const r = pacote();
    const leste = 30 / (111.32 * Math.cos((POS.lat * Math.PI) / 180));
    r.rua.tempestade = { observado: iso(AGORA_R - 5 * 60_000), fonte: "GOES-19 GLM (NOAA)",
      celulas: [{ lat: POS.lat, lon: POS.lon + leste, raio_km: 6, vel_kmh: 30, rumo: 270, intensidade: "forte", salto: true }] };
    r.rua.previsao = prev((i) => (i === 1 ? { chuva: 25, rajada: 70, codigo: 95 } : {}));
    return r;
  })(),
};

/** O que importa comparar (sem funcoes nem a ordem interna das chaves). */
const resumo = (ad) => ({
  modo: ad.modo, janela: ad.janela?.id ?? null,
  sinais: ad.sinais.map((s) => ({ id: s.id, horizonte: s.horizonte, nivel: s.nivel, t: s.t, titulo: s.titulo, acao: s.acao, prazo: s.prazo ?? null,
    porque: s.porque, correlacoes: s.correlacoes, tarefas: s.tarefas.map((t) => t.id) })),
  tarefas: ad.tarefas.map((t) => [t.id, t.ate]), semana: ad.semana,
});

describe("adiante · paridade painel × Modo Rua", () => {
  for (const [nome, r] of Object.entries(CENARIOS)) {
    it(nome, () => {
      const luz = luzRua(POS.lat, POS.lon, AGORA_R);
      const cen = cenario({ diag: r.rua.diagnostico, agora: AGORA_R, pos: POS, casa: CASA, tempestade: tempestadeDoPacote(r) });
      const rua = adianteRua({ r, agora: AGORA_R, luz, pos: POS, casa: CASA, ctx: null, cen });
      const ativas = new Set(cen.condicoes.filter((c) => c.nivel >= 1).map((c) => c.tipo));
      const painel = adiante({ entrada: entradaDoPacote(r), agora: AGORA_R, luz, ida: idaParaCasa(POS, CASA), ativas,
        crise: !!(cen.principal && cen.nivel >= 1), pos: POS });
      // `card` (link do painel) so existe no painel; o resumo compara o resto
      expect(resumo(painel)).toEqual(resumo(rua));
      expect(painel.sinais.length).toBeGreaterThan(0);
    });
  }
});

