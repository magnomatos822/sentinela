import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { deEconomia } from "../nivelLocal";
import type { EconomiaCard, ItemCesta } from "../tipos";
import { Orcamento, PainelEconomia } from "./PainelEconomia";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const item = (codigo: string, nome: string, a12: number, a3: number, categoria: string | null = null): ItemCesta =>
  ({ codigo, nome, categoria, mes: 0.5, acum_12m: a12, acum_3m: a3, brasil_12m: a12 - 2 });
const itens = [item("7171", "Alimentação no domicílio", 5.5, 1.2, "mercado"), item("7212", "Tomate", 70, 20.6), item("7173", "Arroz", 4, 3.5),
  item("7482", "Gás de botijão", 10, 2, "gas"), item("7485", "Energia elétrica", -2, 0, "energia"), item("7657", "Gasolina", 8, 1, "combustivel")];

const card = (extra: Partial<EconomiaCard> = {}): EconomiaCard => ({
  lat: -3.72, lon: -38.54, janela: "24h", nivel: 1, erros: {}, atualizado: "2026-11-12T15:00:00Z",
  motivos: ["falhas de pagamento relatadas por 22 veículos em 24 h (Pix, Caixa)", "quebra de safra: arroz -11% frente ao ano passado (IBGE)"],
  mundo: { fao: { ultimo: { mes: "2026-10", indice: 133.9 }, variacao_12m: { indice: 5.9, oleos: 17.6, cereais: 12.5, carnes: 0.4, lacteos: -16.9, acucar: 28.9 },
    serie: [{ mes: "2025-10", indice: 126.4 }, { mes: "2026-10", indice: 133.9 }] }, cambio: { moeda: "BRL", valor: 5.62, data: "2026-11-12", variacao_30d: 12, serie: [] }, pais: "Brasil" },
  safra: { cobertura: true, referencia: "202609", comparado_com: "202512", estoques_conab: "Estoques reguladores da CONAB: sem dado público estruturado.",
    culturas: [{ nome: "Arroz", basica: true, toneladas: 10_632_000, toneladas_antes: 12e6, variacao_pct: -11.4, quebra: true },
      { nome: "Soja", basica: false, toneladas: 158e6, toneladas_antes: 150e6, variacao_pct: 5.4, quebra: false }] },
  macro: { cobertura: true, selic: 13.75, ipca_12m: 4.63, ipca_12m_mes: "10/2026", focus_ipca: { "2026": 5.22, "2027": 4.99 },
    dolar: { valor: 5.61, data: "2026-11-12", variacao_dia: 0.97, variacao_30d: 11.1, serie: [{ t: "a", v: 5 }, { t: "b", v: 5.61 }] } },
  cesta: { cobertura: true, area: "Fortaleza (CE)", propria: true, itens, mais_subiram: [itens[1], itens[2]], aceleraram: [itens[1], itens[2]] },
  pagamentos: { brasil: true, internet: "normal", energia: "normal",
    status: [{ nome: "Cielo", indicador: "none", descricao: "All Systems Operational", conta: true, erro: null },
      { nome: "Cloudflare (bancos e lojas)", indicador: "minor", descricao: "Partially Degraded Service", conta: false, erro: null }],
    relatos: { veiculos: 22, noticias: 23, citadas: [["Pix", 20], ["Caixa", 18]], itens: [{ titulo: "Caixa apresenta instabilidade no Pix", fonte: "G1", data: null, link: "https://g1/x" }] } },
  cadeia: { elos: [{ camada: "mundo", titulo: "El Niño", valor: "+2.46", detalhe: "muito forte", estado: 1 },
    { camada: "país", titulo: "Safra de básicos (IBGE)", valor: "-11%", detalhe: "arroz, pior entre os básicos", estado: 2 },
    { camada: "cidade", titulo: "Sua cesta (Fortaleza (CE))", valor: "+70%", detalhe: "tomate em 12 meses", estado: 1 },
    { camada: "casa", titulo: "Conseguir pagar (Pix e cartão)", valor: "atenção", detalhe: "falhas relatadas", estado: 1 }], risco_alta: ["arroz", "tomate"] },
  recomendacoes: [{ texto: "Tenha dinheiro em espécie para 3 a 7 dias de compras essenciais.", fonte: "status das maquininhas e imprensa", nivel: 1 }],
  ...extra,
});

describe("PainelEconomia", () => {
  it("cadeia do mundo à casa, recomendações, pagamentos e cesta", () => {
    const { container } = render(<PainelEconomia dados={card()} erro={null} detalhes={[]} />);
    expect([...container.querySelectorAll(".eco-camada .rot")].map((x) => x.textContent)).toEqual(["mundo", "país", "cidade", "casa"]);
    expect(container.querySelectorAll(".eco-elo.n2").length).toBe(1);
    expect(screen.getByText(/arroz, tomate\./)).toBeTruthy();
    expect(screen.getByText("Tenha dinheiro em espécie para 3 a 7 dias de compras essenciais.")).toBeTruthy();
    expect(screen.getByText(/informativo \(vive com manutenções regionais\)/)).toBeTruthy();
    expect(container.querySelector(".eco-relatos .aqi-num")?.className).toContain("var-baixa");
    expect([...container.querySelectorAll(".eco-relatos .not-chip")].map((x) => x.textContent)).toEqual(["Pix 20", "Caixa 18"]);
    const cesta = [...container.querySelectorAll(".tab-comb")].map((l) => l.textContent);
    expect(cesta).toContain("Tomate+70,0%+20,6%+68,0%");
    expect(container.querySelector(".tab-comb .var-queda")?.textContent).toBe("+70,0%");
    expect(screen.getByText("quebra")).toBeTruthy();
    expect(deEconomia(card())).toEqual({ nivel: 1, resumo: "Dólar R$ 5.61 (+0.97% no dia) · tomate +70% em 12 meses · pagamentos com alerta" });
  });

  it("orçamento da casa: calcula o impacto e guarda só no navegador", () => {
    const { container } = render(<Orcamento itens={itens} />);
    expect(screen.getByText(/^Digite quanto sua casa gasta/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Gasto mensal com Mercado"), { target: { value: "1500" } });
    fireEvent.change(screen.getByLabelText("Gasto mensal com Gás de botijão"), { target: { value: "110" } });
    const extraMercado = 1500 - 1500 / 1.055, extraGas = 110 - 110 / 1.1;
    expect(container.querySelector(".amb-txt b")?.textContent).toBe(`+R$ ${(extraMercado + extraGas).toFixed(2).replace(".", ",")}/mês`);
    expect(JSON.parse(localStorage.getItem("sentinela:orcamento")!)).toEqual({ mercado: 1500, gas: 110 });
    cleanup();
    render(<Orcamento itens={itens} />);                                            // volta com os valores do navegador
    expect((screen.getByLabelText("Gasto mensal com Mercado") as HTMLInputElement).value).toBe("1500");
  });

  it("fora do Brasil: cesta e safra dizem que não cobrem", () => {
    render(<PainelEconomia dados={card({ safra: { cobertura: false }, macro: { cobertura: false }, cesta: { cobertura: false },
      cadeia: { elos: [], risco_alta: [] }, recomendacoes: [] })} erro={null} detalhes={[]} />);
    expect(screen.getByText("Fonte não cobre sua região: o IPCA é só do Brasil.")).toBeTruthy();
    expect(screen.getAllByText("Fonte não cobre sua região (só Brasil).").length).toBe(2);
  });
});
