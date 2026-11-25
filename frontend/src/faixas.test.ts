// Faixa de numeros de destaque por card (faixas.ts): valores, formatacao pt-BR, "—" quando falta, nivel so quando o backend da,
// frase de cobertura e ausencia de faixa em Noticias e Trafego aereo.
import { describe, expect, it } from "vitest";
import { SEM_COBERTURA, faixaDoSetor, type DadosDaFaixa } from "./faixas";
import { aviso, avisos } from "./teste/avisos";
import { infraCard, riscosCard, saudeCard } from "./teste/blocos";
import { marCosta } from "./teste/mar";
import { tempoCard } from "./teste/tempo";
import type { Conectividade, EconomiaCard, TempoCard } from "./tipos";

const pec = (f: ReturnType<typeof faixaDoSetor>, rotulo: string) => f!.numeros.find((n) => n.rotulo === rotulo)!;
const rotulos = (f: ReturnType<typeof faixaDoSetor>) => f!.numeros.map((n) => n.rotulo);

describe("faixa de números por card", () => {
  it("sem dado ainda ou card sem faixa: nada", () => {
    expect(faixaDoSetor("clima", {})).toBeNull();
    expect(faixaDoSetor("noticias", { tempo: tempoCard() })).toBeNull();
    expect(faixaDoSetor("voos", { tempo: tempoCard() })).toBeNull();
    expect(faixaDoSetor("inexistente", {})).toBeNull();
  });

  it("alertas oficiais: só os que atingem o ponto contam; o nível do card vai só no primeiro número, e só se há aviso", () => {
    const d: DadosDaFaixa = { avisos: avisos({ ativos: [aviso({ id: "a" }), aviso({ id: "b", atinge: false }), aviso({ id: "c", atinge: null })],
      proximos: [aviso({ id: "d" }), aviso({ id: "e", atinge: false })], longe_no_pais: 9, nivel: 2 }) };
    const f = faixaDoSetor("avisos", d);
    expect(rotulos(f)).toEqual(["Atingem você", "Previstos para você", "No país, longe de você"]);
    expect([pec(f, "Atingem você").valor, pec(f, "Previstos para você").valor, pec(f, "No país, longe de você").valor]).toEqual(["1", "1", "9"]);
    expect(pec(f, "Atingem você").nivel).toBe(2);
    expect(pec(f, "Previstos para você").nivel).toBeUndefined();
    const nenhum = faixaDoSetor("avisos", { avisos: avisos({ ativos: [], nivel: 0 }) });
    expect(pec(nenhum, "Atingem você").nivel).toBeUndefined();
    expect(faixaDoSetor("avisos", { avisos: avisos({ cobertura: false, ativos: [] }) })).toEqual({ numeros: [], aviso: SEM_COBERTURA });
  });

  it("tempo: só o que o cabeçalho do card não mostra (chuva, UV, máxima de hoje); sem temperatura, sensação nem vento", () => {
    const t = tempoCard();
    const f = faixaDoSetor("clima", { tempo: t });
    expect(rotulos(f)).toEqual(["Chance de chuva", "Chuva prevista", "UV máximo", "Máxima de hoje"]);
    for (const repetido of ["Temperatura", "Sensação", "Vento"]) expect(rotulos(f)).not.toContain(repetido);   // ja estao em tempo-agora / mar-agora
    expect(pec(f, "Chance de chuva")).toMatchObject({ valor: "60", unidade: "%" });                   // o fixture tem 60% nas horas finais
    expect(pec(f, "Chuva prevista")).toMatchObject({ valor: "2,5", unidade: "mm", detalhe: "soma das próximas 24 h" });   // 2,5 mm a +16 h
    expect(pec(f, "UV máximo")).toMatchObject({ valor: "11", detalhe: "Extremo" });
    expect(pec(f, "Máxima de hoje")).toMatchObject({ valor: "31", unidade: "°C", detalhe: "mínima de 24 °C" });
    expect(f!.numeros.every((n) => n.nivel === undefined)).toBe(true);                                // o nivel do Tempo e do card inteiro
    // sem previsao nas proximas 24 h: "—", sem unidade
    const sem = faixaDoSetor("clima", { tempo: tempoCard({ serie: t.serie.map((p) => ({ ...p, chuva_prob: null, chuva: null })) }) });
    expect(pec(sem, "Chance de chuva")).toMatchObject({ valor: "—", unidade: undefined });
    expect(pec(sem, "Chuva prevista")).toMatchObject({ valor: "—", unidade: undefined });
    // sem UV e sem dias: "—" nessas pecas, o resto segue
    const parcial = faixaDoSetor("clima", { tempo: tempoCard({ uv: null, dias: [] }) });
    expect(pec(parcial, "UV máximo").valor).toBe("—");
    expect(pec(parcial, "Máxima de hoje")).toMatchObject({ valor: "—", unidade: undefined, detalhe: undefined });
    expect(faixaDoSetor("clima", { tempo: tempoCard({ agora: null as unknown as TempoCard["agora"] }) })).toBeNull();
  });

  it("mar: só no litoral; maré agora e a próxima maré (tipo, hora e altura), sem repetir onda nem amplitude da tela", () => {
    const m = marCosta();
    const f = faixaDoSetor("mar", { mar: m });
    expect(rotulos(f)).toEqual(["Maré agora", "Próxima maré"]);
    for (const repetido of ["Onda", "Amplitude de hoje"]) expect(rotulos(f)).not.toContain(repetido);   // ja estao em mar-agora e "Mare de hoje"
    expect(pec(f, "Maré agora").unidade).toBe("m");
    expect(pec(f, "Próxima maré").valor).toMatch(/^\d\d:\d\d$/);
    expect(pec(f, "Próxima maré").detalhe).toBe("Preamar, +1,11 m");                                    // proximas_mares[0] do fixture
    expect(pec(faixaDoSetor("mar", { mar: marCosta({ proximas_mares: [{ t: "2026-11-10T22:42:00-03:00", altura: -0.98, tipo: "baixa" }] }) }), "Próxima maré").detalhe).toBe("Baixa-mar, -0,98 m");
    expect(pec(faixaDoSetor("mar", { mar: marCosta({ proximas_mares: [] }) }), "Próxima maré")).toMatchObject({ valor: "—", detalhe: undefined });
    expect(faixaDoSetor("mar", { mar: marCosta({ litoral: false }) })).toBeNull();
  });

  it("riscos: contagens, com o nível de cada bloco vindo do backend (niveis) e neutro quando não há", () => {
    const sem = faixaDoSetor("riscos", { riscos: riscosCard() });
    expect(rotulos(sem)).toEqual(["Sismos em 24 h", "Incêndios a até 25 km", "Alertas GDACS perto"]);
    expect(pec(sem, "Sismos em 24 h")).toMatchObject({ valor: "1", detalhe: "maior M4,8" });       // sismo M4.8 ha 6 h no fixture
    expect(pec(sem, "Alertas GDACS perto").valor).toBe("1");                                      // seca vermelha na area
    expect(sem!.numeros.every((n) => n.nivel === undefined)).toBe(true);
    const com = faixaDoSetor("riscos", { riscos: riscosCard({ niveis: { sismos: 1, fogo: 0, desastres: 3 } }) });
    expect([pec(com, "Sismos em 24 h").nivel, pec(com, "Incêndios a até 25 km").nivel, pec(com, "Alertas GDACS perto").nivel]).toEqual([1, 0, 3]);
    // fonte de incendio nao configurada: "—" e o motivo; fonte de sismos fora: "—"
    const fora = faixaDoSetor("riscos", { riscos: riscosCard({ sismos: null }) });
    expect(pec(fora, "Sismos em 24 h").valor).toBe("—");
    expect(pec(faixaDoSetor("riscos", { riscos: riscosCard({ fogo: null }) }), "Incêndios a até 25 km")).toMatchObject({ valor: "—", detalhe: "fonte não configurada" });
  });

  it("saúde: AQI, sensação máxima e dengue (nível nominal da fonte), cada um com o nível do bloco", () => {
    const s = saudeCard({ niveis: { ar: 1, calor: 2, mosquitos: 0 } });
    const f = faixaDoSetor("saude", { saude: s });
    expect(rotulos(f)).toEqual(["Qualidade do ar", "Sensação máxima", "Dengue"]);
    expect(pec(f, "Qualidade do ar")).toMatchObject({ valor: "53", unidade: "AQI", nivel: 1 });
    expect(pec(f, "Sensação máxima")).toMatchObject({ valor: "35", unidade: "°C", nivel: 2, detalhe: "calor moderado" });
    expect(pec(f, "Dengue")).toMatchObject({ valor: "baixo", nivel: 0, detalhe: "91 casos estimados por semana" });
    const fora = faixaDoSetor("saude", { saude: saudeCard({ mosquitos: { cobertura: false, municipio: null, doencas: [], sem_dados: [] } }) });
    expect(pec(fora, "Dengue")).toMatchObject({ valor: "—", detalhe: SEM_COBERTURA });
  });

  it("conectividade e infra: destinos X/Y, energia, reservatórios e gasolina; fora da cobertura diz a frase", () => {
    const c = { agora: { ts: "x", dns: { ok: 1, total: 1, ms: 5, falhas: [] }, etice: [],
      destinos: [{ nome: "A", ms: 20, perda: 0, erro: null }, { nome: "B", ms: null, perda: 100, erro: "timeout" }, { nome: "C", ms: 30, perda: 0, erro: null }] } } as unknown as Conectividade;
    const infra = infraCard({ niveis: { energia: 0, agua: 1, combustivel: 2 },
      combustivel: { cobertura: true, produtos: [{ nome: "Diesel", unidade: "R$/l", preco: 6.1, postos: 9, alerta: false, preco_antes: null, variacao_pct: null, semanas: null, serie: [] },
        { nome: "Gasolina comum", unidade: "R$/l", preco: 6.42, postos: 12, alerta: false, preco_antes: 6.3, variacao_pct: 1.9, semanas: 1, serie: [] }] } });
    const f = faixaDoSetor("conectividade", { conectividade: c, infra });
    expect(rotulos(f)).toEqual(["Destinos respondendo", "Energia vs. programado", "Reservatórios", "Gasolina"]);
    expect(pec(f, "Destinos respondendo").valor).toBe("2/3");
    expect(pec(f, "Energia vs. programado")).toMatchObject({ valor: "97", unidade: "%", nivel: 0, detalhe: "Ceará" });
    expect(pec(f, "Reservatórios")).toMatchObject({ valor: "57", unidade: "%", nivel: 1, detalhe: "PACOTI" });
    expect(pec(f, "Gasolina")).toMatchObject({ prefixo: "R$", valor: "6,42", detalhe: "+1,9% na semana", nivel: 2 });
    const fora = faixaDoSetor("conectividade", { conectividade: c, infra: infraCard({ energia: { cobertura: false }, agua: { cobertura: false } }) });
    expect(pec(fora, "Energia vs. programado")).toMatchObject({ valor: "—", detalhe: SEM_COBERTURA });
    expect(faixaDoSetor("conectividade", {})).toBeNull();
  });

  it("economia: dólar com variação do dia, Selic e IPCA 12 meses; só Brasil", () => {
    const e = (macro: EconomiaCard["macro"]) => ({ macro }) as unknown as EconomiaCard;
    const f = faixaDoSetor("economia", { economia: e({ cobertura: true, selic: 14.5, ipca_12m: 4.46, ipca_12m_mes: "out/2026",
      dolar: { valor: 5.86, data: "2026-11-25", variacao_dia: -1.9, variacao_30d: 2, serie: [] } }) });
    expect(rotulos(f)).toEqual(["Dólar", "Selic", "IPCA em 12 meses"]);
    expect(pec(f, "Dólar")).toMatchObject({ prefixo: "R$", valor: "5,86", detalhe: "-1,90% no dia" });
    expect(pec(f, "Selic")).toMatchObject({ valor: "14,50", unidade: "%" });
    expect(pec(f, "IPCA em 12 meses")).toMatchObject({ valor: "4,46", detalhe: "out/2026" });
    expect(faixaDoSetor("economia", { economia: e({ cobertura: false }) })).toEqual({ numeros: [], aviso: SEM_COBERTURA });
    expect(faixaDoSetor("economia", { economia: e(null) })).toBeNull();
  });

  it("todos os números vazios: uma linha só no lugar de vários '—'", () => {
    const f = faixaDoSetor("saude", { saude: saudeCard({ ar: null, calor: null, mosquitos: null }) });
    expect(f).toEqual({ numeros: [], aviso: "Sem dados no momento." });
  });
});
