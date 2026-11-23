// Procedimento por alarme (guias do Modo Rua) e STATUS (ECAM).
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Cadeia, Raiz, TipoRaiz } from "./cascata";
import { Procedimentos, lerPassos } from "./componentes/Status";
import { GUIAS } from "./guias";
import { procedimentos, statusDaTela } from "./status";
import { infraCard, saudeCard } from "./teste/blocos";
import { estadoTeste } from "./teste/dados";
import type { Cards } from "./visao";

const AGORA = Date.parse("2026-11-10T15:00:00Z");
const p = <T,>(dados: T | null, erro: string | null = null) => ({ dados, erro, ultimaResposta: null });
const raiz = (tipo: TipoRaiz): Raiz => ({ tipo, texto: `raiz ${tipo}`, fonte: "x", card: "conectividade", inicio: null, sinais: 1 });
const cadeia = (tipos: TipoRaiz[], efeitos: Cadeia["efeitos"] = []): Cadeia => ({ raizes: tipos.map(raiz), efeitos, correlacoes: [] });

describe("procedimento por alarme", () => {
  const c: Cards = {};
  const chaves = (cd: Cadeia, cards: Cards = c) => procedimentos(cd, cards).map((x) => x.chave);
  it("cada falha medida pede o seu guia; sem falha, nenhum", () => {
    expect(chaves(cadeia([]))).toEqual([]);
    expect(chaves(cadeia(["energia", "internet"]))).toEqual(["apagao"]);   // internet junto: o apagao ja cobre
    expect(chaves(cadeia(["internet"]))).toEqual(["sem_sinal"]);
    expect(chaves(cadeia(["chuva", "transporte"]))).toEqual(["chuva", "transporte"]);
    expect(chaves(cadeia(["desordem"]))).toEqual(["desordem", "protesto"]);   // a raiz junta desordem e protesto violento
    const pr = procedimentos(cadeia(["energia"]), c)[0];
    expect(pr).toMatchObject({ titulo: "Apagão", motivo: "raiz energia", card: "conectividade" });
  });
  it("calor forte ou protocolo municipal pede Calor; fumaça provável pede Incêndio", () => {
    const quente = { saude: p(saudeCard({ calor: { ...saudeCard().calor!, risco: 2, categoria: "forte" } as never })) } as Cards;
    expect(procedimentos(cadeia([]), quente)).toMatchObject([{ chave: "calor", motivo: "Calor forte" }]);
    const proto = { saude: p(saudeCard({ calor_oficial: { cobertura: true, nivel: 4, nivel_nome: "Emergência" } })) } as Cards;
    expect(procedimentos(cadeia([]), proto)).toMatchObject([{ chave: "calor", motivo: "Protocolo municipal de calor: Emergência" }]);
    const fraco = { saude: p(saudeCard({ calor_oficial: { cobertura: true, nivel: 2, nivel_nome: "Alerta" } })) } as Cards;
    expect(chaves(cadeia([]), fraco)).toEqual([]);
    const fumaca = { saude: p(saudeCard({ fumaca: { provavel: true, incendio_km: 12.4, pm25: 80 } })) } as Cards;
    expect(procedimentos(cadeia([]), fumaca)).toMatchObject([{ chave: "incendio", motivo: "Fumaça provável: incêndio a 12 km" }]);
  });
});

describe("STATUS", () => {
  afterEach(() => localStorage.clear());
  const ef = (texto: string, estado: "confirmado" | "provavel") =>
    ({ id: texto, raiz: "energia", faixa: "servicos", evidencia: "fraca", base: "", texto, acao: "", estado, horizonte: { rotulo: "agora", t: null, ordem: 0 }, card: "x" }) as Cadeia["efeitos"][number];
  it("serviço em crise, fonte sem resposta e limitações sem repetir", () => {
    const e = infraCard().energia!;
    const c = { infra: p(infraCard({ energia: { ...e, queda: 2, razao_pct: 60 } })), tempo: p(null, "tempo esgotado") } as Cards;
    const s = statusDaTela(cadeia(["energia"], [ef("Pix e cartão podem falhar.", "provavel"), ef("Pix e cartão podem falhar.", "provavel"),
      ef("Antenas com bateria por horas.", "confirmado")]), c, estadoTeste(), AGORA);
    expect(s.fora[0]).toMatchObject({ classe: "n2" });
    expect(s.fora[0].texto).toMatch(/^Energia elétrica: carga em 60% da programada/);
    expect(s.fora.some((i) => i.texto.startsWith("Fonte sem resposta: "))).toBe(true);
    expect(s.limitacoes).toEqual([{ texto: "Antenas com bateria por horas.", estado: "confirmado" }, { texto: "Pix e cartão podem falhar.", estado: "provavel" }]);   // confirmada primeiro
    expect(s.fontesOk).toBeLessThan(s.fontesTotal);
  });
  it("passos marcados valem só para o dia", () => {
    localStorage.setItem("sentinela:passos", JSON.stringify({ "2026-11-10|apagao|0": 1, "2026-11-09|apagao|1": 1 }));
    expect(Object.keys(lerPassos(AGORA))).toEqual(["2026-11-10|apagao|0"]);
    localStorage.setItem("sentinela:passos", "{quebrado");
    expect(lerPassos(AGORA)).toEqual({});
  });

  it("marcar um passo grava no navegador e conta no resumo", () => {
    const lista = procedimentos(cadeia(["energia"]), {});
    const { container } = render(createElement(Procedimentos, { lista, agora: Date.now() }));
    expect(container.querySelector(".vg-proc-item summary .vg-meta")?.textContent).toMatch(/^0 de 8 passos/);
    fireEvent.click(screen.getByRole("checkbox", { name: GUIAS.apagao.passos[0] }));
    expect(container.querySelector(".vg-proc-item summary .vg-meta")?.textContent).toMatch(/^1 de 8 passos/);
    expect(Object.keys(lerPassos())).toHaveLength(1);
    cleanup();
  });
});
