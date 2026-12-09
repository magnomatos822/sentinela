import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { MesClima, Tendencias } from "../tipos";
import { BlocoAtlantico, BlocoClima, BlocoEnso, TendenciasVisao, itensTendencia, rotMes } from "./Tendencias";

afterEach(cleanup);

const mes = (m: string, chuva: number, normal: number, extra: Partial<MesClima> = {}): MesClima => ({
  mes: m, chuva, chuva_normal: normal, pct: normal >= 30 ? Math.round((100 * chuva) / normal) : null, seco: normal < 30,
  temp: 28, temp_normal: 27, anomalia: 1, parcial: false, dias: 30, ...extra });

const tend = (extra: Partial<Tendencias> = {}): Tendencias => ({
  lat: -3.72, lon: -38.54, janela: "24h", nivel: 0, motivos: [], erros: {}, atualizado: "2026-11-12T15:00:00Z",
  clima: { meses: [mes("2026-03", 180, 209), mes("2026-04", 368, 251), mes("2026-09", 28, 5), mes("2026-11", 8, 9, { parcial: true, pct: null })],
    chuva_3m_mm: 70, normal_3m_mm: 20, chuva_3m_pct: null, estacao_seca_3m: true, fonte: "ERA5" },
  enso: { atual: { periodo: "ASO 2026", anom: 2.46 }, fase: "El Niño", intensidade: "muito forte",
    serie: [{ periodo: "ASO 2025", anom: -0.6 }, { periodo: "JAS 2026", anom: 2.16 }, { periodo: "ASO 2026", anom: 2.46 }],
    impacto: "Nordeste: chuva abaixo do normal, principalmente no norte da região na quadra chuvosa (fev–mai); risco de seca." },
  dengue: { cobertura: true, serie: [{ t: "2026-10-25", casos: 93 }, { t: "2026-11-01", casos: 91 }] },
  energia: { cobertura: true, subsistema: "Nordeste", serie: [{ t: "2024-11-12", pct: 50 }, { t: "2026-11-11", pct: 59.8 }] },
  alimentos: { cobertura: true, area: "Fortaleza (CE)", propria: true, serie: [{ mes: "2026-09", variacao: 0.4 }, { mes: "2026-10", variacao: 0.95 }], acumulado_12m: 5.5 },
  guardadas: { cobertura: true, desde: "2026-11-12", series: { gasolina: [{ t: "2026-11-12", v: 6.98 }] } },
  ...extra,
});

describe("tendências", () => {
  it("clima: estação seca sem porcentagem enganosa, barras com normal e tabela", () => {
    const { container } = render(<BlocoClima t={tend()} />);
    expect(screen.getByText(/^Últimos 3 meses: estação seca \(70 mm; normal 20 mm\)/)).toBeTruthy();
    expect(container.querySelectorAll("rect.chuva-barra").length).toBe(4);
    expect(container.querySelectorAll("rect.chuva-barra.parcial").length).toBe(1);
    expect(container.querySelectorAll("line.chuva-normal").length).toBe(4);
    const titulos = [...container.querySelectorAll("g > title")].map((t) => t.textContent);
    expect(titulos).toContain("abr/26: 368 mm · normal 251 mm (147%)");
    expect(titulos).toContain("set/26: 28 mm · normal 5 mm (estação seca)");
    expect([...container.querySelectorAll(".tab-comb")].map((l) => l.textContent)[3]).toBe("nov/26 (parcial)8 mmseco+1,0 °C");
    expect(rotMes("2024-12")).toBe("dez/24");
  });

  it("clima chuvoso mostra a porcentagem; El Niño com fase, barras e efeito regional", () => {
    render(<BlocoClima t={tend({ clima: { ...tend().clima!, chuva_3m_pct: 45, chuva_3m_mm: 300, normal_3m_mm: 660, estacao_seca_3m: false } })} />);
    expect(screen.getByText("45% da chuva normal").className).toBe("var-queda");
    cleanup();
    const { container } = render(<BlocoEnso e={tend().enso!} />);
    expect(container.querySelector(".aqi-num")?.textContent).toBe("+2,46");
    expect(container.querySelector(".saude-nivel")?.textContent).toBe("El Niño muito forte");
    expect([...container.querySelectorAll(".enso-barras i")].map((i) => i.className)).toEqual(["enso-nina", "enso-nino", "enso-nino"]);
    expect(screen.getByText(/^Efeito típico: Nordeste: chuva abaixo do normal/)).toBeTruthy();
  });

  it("Atlântico tropical: gradiente com sinal, lado mais quente e efeito da região, sem cor de estado", () => {
    const m = (mes: string, tna: number, tsa: number) => ({ mes, tna, tsa, gradiente: Math.round((tna - tsa) * 100) / 100 });
    const serie = [m("2026-07", 0.43, 0.12), m("2026-08", 0.1, 0.42), m("2026-09", 0.64, 0.57)];
    const { container } = render(<BlocoAtlantico a={{ atual: serie[2], serie, impacto: "Nordeste: na quadra chuvosa (fev–mai)…" }} />);
    expect(container.querySelector(".aqi-num")?.textContent).toBe("+0,07 °C");
    expect(screen.getByText("Norte mais quente que o Sul")).toBeTruthy();
    expect(screen.getByText("Norte (TNA) +0,64 °C · Sul (TSA) +0,57 °C em relação à normal 1991–2020.")).toBeTruthy();
    expect([...container.querySelectorAll(".enso-barras i")].map((i) => (i as HTMLElement).style.top ? "baixo" : "cima")).toEqual(["cima", "baixo", "cima"]);
    expect(container.querySelector(".enso-barras span")?.getAttribute("title")).toBe("jul/26: TNA +0,43 · TSA +0,12 · gradiente +0,31 °C");
    expect(screen.getByText(/^Efeito típico: Nordeste/)).toBeTruthy();
  });

  it("pequenos múltiplos da visão geral, com link ao card e 'coletando' na série nova", () => {
    const itens = itensTendencia(tend());
    expect(itens.map((i) => [i.nome, i.valor])).toEqual([
      ["Chuva × normal", "seca"], ["El Niño / La Niña", "+2,46"], ["Energia armazenada", "60%"], ["Dengue", "91"],
      ["Preço dos alimentos", "+5,5%"], ["Reservatórios", "—"], ["Gasolina", "R$ 6,98"]]);
    expect(itens[2].detalhe).toBe("Nordeste · +9,8 p.p. em 2 anos");
    const { container } = render(<TendenciasVisao t={tend()} ancora={(k) => `#${k}`} />);
    expect(container.querySelectorAll(".vg-tend-item").length).toBe(7);
    expect(container.querySelector(".vg-tend-item")?.getAttribute("href")).toBe("#clima");
    expect(screen.getAllByText("coletando…").length).toBe(2);
    const chuva = container.querySelector(".vg-tend-item .faisca")!;                 // mais chuva que o normal = azul
    expect([...chuva.querySelectorAll("rect")].map((r) => r.getAttribute("class"))).toEqual(["faisca-barra", "anom-fria", "anom-fria"]);                       // gasolina e reservatorios com 1 ponto ou nenhum
    cleanup();
    const fora = render(<TendenciasVisao t={tend({ dengue: { cobertura: false }, energia: { cobertura: false }, alimentos: { cobertura: false },
      guardadas: { cobertura: false } })} ancora={() => null} />);
    expect(fora.container.querySelectorAll(".vg-tend-item").length).toBe(2);       // fora do Brasil: clima e ENSO
  });
});
