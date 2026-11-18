import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { chuvaCemaden, riscosCard } from "../teste/blocos";
import type { Incendio } from "../tipos";
import { contarPorDia } from "./BarrasDia";
import { balao, classeFogo, raioSismo } from "./MapaRiscos";
import { PainelRiscos, semOcorrencia } from "./PainelRiscos";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const inc = (km: number, focos = 1, frp: number | null = 3.2): Incendio => ({ km, lat: -3.9, lon: -38.4, focos, frp, confianca: "nominal" });
const fogoAtivo = (incendios: Incendio[]) => ({
  ativo: true, focos: incendios.reduce((s, i) => s + i.focos, 0), mais_perto_km: incendios[0]?.km ?? null, lista: [], incendios,
  satelites: ["VIIRS NOAA-21", "VIIRS NOAA-20"], ultima_deteccao: "2026-11-10T17:20:00+00:00",
  por_dia: [{ dia: "2026-11-09", focos: 2 }, { dia: "2026-11-10", focos: incendios.length }],
});

describe("PainelRiscos", () => {
  it("desastres perto e no mundo, mapa, sismos e rios; incêndio inativo vai para a linha de sem ocorrência", () => {
    const { container } = render(<PainelRiscos dados={riscosCard()} erro={null} detalhes={[]} />);
    expect(container.querySelector(".diagnostico")?.className).toContain("n2");
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      ["Desastres perto de você (GDACS)", "Sismos", "Rios e cheias"]);
    expect(container.querySelector(".mapa-riscos")?.getAttribute("aria-label")).toBe("Mapa de riscos naturais: 2 ocorrência(s) perto de você");
    expect(container.querySelector("li.risco-vermelho")?.textContent).toBe("VERMELHO · Seca · você está na área · Brazil · GDACS");
    expect(screen.getByText(/^No mundo: 1 alerta\(s\) laranja\/vermelho de eventos repentinos/)).toBeTruthy();
    const links = [...container.querySelectorAll(".amb-lista a")].map((a) => a.getAttribute("href"));
    expect(links).not.toContain("javascript:alert(1)");                       // link perigoso vira texto
    expect(screen.getByText("1 nas últimas 24 h · 1 em 7 dias (≥ M2.5, até 300 km)")).toBeTruthy();
    expect(screen.getByText(/Pico previsto 420\.0 m³\/s em 12\/11 · 3\.2× a mediana/)).toBeTruthy();
    expect(container.querySelector(".amb-vazios")?.textContent).toBe("Sem ocorrência: incêndios (fonte não configurada nesta instalação)");
    expect(screen.getByText(/anéis: 300 km sismos · 500 km GDACS$/)).toBeTruthy();   // sem FIRMS, sem o anel de 25 km
  });

  it("incêndios agrupados com potência; nada perto vira uma linha só", () => {
    const base = riscosCard();
    localStorage.setItem("sentinela.janela", "7d");
    const { container } = render(<ProvedorJanela><PainelRiscos dados={riscosCard({ rios: { ...base.rios!, relevante: false }, sismos: [],
      desastres: { ...base.desastres!, perto: [], mundo: [], mundo_total: 0 }, fogo: fogoAtivo([inc(8.4, 3, 12.5), inc(22.1)]),
      motivos: ["incêndio a 8 km (3 foco(s), 24 h)"], nivel: 1 })} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(["Incêndios"]);
    expect(screen.getByText("2 incêndio(s) a até 25 km nas últimas 24 h (4 foco(s) de satélite) · mais perto a 8.4 km")).toBeTruthy();
    const itens = [...container.querySelectorAll(".amb-lista li")].map((l) => [l.className, l.textContent]);
    expect(itens).toEqual([["recente", "8.4 km · 3 foco(s) · 12.5 MW · confiança nominal"], ["", "22.1 km · 1 foco(s) · 3.2 MW · confiança nominal"]]);
    expect(screen.getByText("Focos por dia (UTC) · 7 dias")).toBeTruthy();
    expect(container.querySelector(".amb-vazios")?.textContent).toBe(
      "Sem ocorrência: alertas GDACS a até 500 km · sismos ≥ M2.5 a até 300 km em 30 dias · rios (nenhum rio relevante perto)");
    expect(container.querySelector(".mapa-riscos-caixa")?.textContent).toContain("25 km incêndios");
  });

  it("fonte com erro continua em bloco; reserva quando a API falha", () => {
    const { container } = render(<PainelRiscos dados={riscosCard({ sismos: null, erros: { sismos: "indisponível (TimeoutError)" } })} erro={null} detalhes={[]} />);
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toContain("Sismos · fonte indisponível");
    const sismos = [...container.querySelectorAll<HTMLDetailsElement>("details.amb-bloco")].find((d) => d.textContent?.startsWith("Sismos"))!;
    expect(sismos.open).toBe(false);                                                      // fonte fora: bloco recolhido, só o título
    expect(container.querySelector<HTMLDetailsElement>("details.amb-bloco")!.open).toBe(true); // os demais abertos
    expect(screen.getByText("Fonte indisponível (TimeoutError)")).toBeTruthy();
    cleanup();
    render(<PainelRiscos dados={null} erro="HTTP 502" detalhes={[{ t: "1 sismo", u: null }]} />);
    expect(screen.getByText("riscos naturais para sua localização indisponível (HTTP 502) · mostrando a última coleta")).toBeTruthy();
  });

  it("sem ocorrência: fora da rede de rios e incêndios zerados na semana", () => {
    const r = riscosCard({ rios: null, fogo: { ...fogoAtivo([]), por_dia: [{ dia: "2026-11-10", focos: 0 }] } });
    expect(semOcorrencia(r)).toEqual(["incêndios a até 25 km em 7 dias", "rios (fora da rede do modelo)"]);
  });
});

describe("mapa de riscos", () => {
  it("cor do incêndio pela potência e raio do sismo pela magnitude", () => {
    expect([null, 3, 50, 250].map(classeFogo)).toEqual(["fogo-1", "fogo-1", "fogo-2", "fogo-3"]);
    expect([2.5, 4.8, 7.1].map(raioSismo)).toEqual([4, 10, 16]);
  });

  it("balão com texto vindo da API não vira HTML", () => {
    const b = balao("Sismo M4.8", "<img src=x onerror=alert(1)>", "");
    expect(b.querySelector("img")).toBeNull();
    expect(b.textContent).toBe("Sismo M4.8<img src=x onerror=alert(1)>");
    expect(b.children).toHaveLength(2);                                   // linha vazia nao vira elemento
  });
});

describe("contagem por dia", () => {
  it("conta pela data local, terminando hoje, com zeros", () => {
    const agora = Date.parse("2026-11-10T15:00:00Z"); // 12:00 em UTC-3
    const dias = contarPorDia(["2026-11-10T02:00:00Z", "2026-11-09T12:00:00Z", "2026-11-09T13:00:00Z", "2026-10-01T00:00:00Z"], 3, agora);
    expect(dias).toEqual([{ dia: "2026-11-08", valor: 0 }, { dia: "2026-11-09", valor: 3 }, { dia: "2026-11-10", valor: 0 }]);
  });

  it("chuva do Cemaden: bloco com as estações que choveram; sem chuva, fora do Brasil ou sem estação vira linha", () => {
    const { container } = render(<ProvedorJanela><PainelRiscos dados={riscosCard({ chuva: chuvaCemaden() })} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toContain("Chuva observada (Cemaden)");
    expect(screen.getByText("65 mm")).toBeTruthy();
    expect(screen.getByText("em 24 h · maior acumulado entre 3 estação(ões) ativa(s) em Fortaleza")).toBeTruthy();
    expect(screen.getByText("Em 72 h: até 80 mm.")).toBeTruthy();
    expect([...container.querySelectorAll(".tab-chuva .tab-nome")].map((x) => x.textContent)).toEqual(["João XXIII", "Vila Pery"]);  // seca fica de fora
    expect(container.querySelectorAll(".tab-chuva")[1].textContent).toBe(`João XXIII3,06580${new Date(Date.parse("2026-11-10T15:00:00Z")).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`);
    const vazios = (c: Parameters<typeof chuvaCemaden>[0]) => semOcorrencia(riscosCard({ chuva: chuvaCemaden(c) })).filter((v) => v.startsWith("chuva"));
    expect(vazios({ max_24h: 0, max_72h: 0 })).toEqual(["chuva nas 3 estações do Cemaden do seu município em 72 h"]);
    expect(vazios({ ativas: 0, max_24h: null, max_72h: null })).toEqual(["chuva observada (as 12 estações do Cemaden no seu município estão sem leitura recente)"]);
    expect(vazios({ estacoes: 0, ativas: 0 })).toEqual(["chuva observada (nenhuma estação do Cemaden no seu município)"]);
    expect(semOcorrencia(riscosCard({ chuva: { cobertura: false } }))).toContain("chuva observada (Cemaden: só cobre o Brasil)");
  });
});
