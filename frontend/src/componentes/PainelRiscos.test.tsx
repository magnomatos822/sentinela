import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { chuvaCemaden, riscosCard } from "../teste/blocos";
import type { Incendio } from "../tipos";
import { contarPorDia } from "./BarrasDia";
import { balao, raioSismo } from "./MapaRiscos";
import { diaHoraNumerico, profundidade } from "../formato";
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
    expect(container.querySelector(".diagnostico")?.className).toContain("n3");
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      ["Desastres perto de você (GDACS)", "Sismos", "Rios e cheias", "Sem ocorrência", "Fontes e método"]); // GDACS vermelho, sismo M4.8 a 40 km, rio 3,2x
    expect(container.querySelector(".mapa-riscos")?.getAttribute("aria-label")).toBe("Mapa de riscos naturais: 2 ocorrência(s) perto de você");
    expect(container.querySelector(".desastre-lin")?.textContent).toBe("VERMELHOSecavocê está na áreaBrazil");
    expect(container.querySelector(".desastre-lin .vg-estado, .desastre-lin .MuiChip-colorError")).toBeTruthy();
    expect(screen.getByText(/^No mundo: 1 alerta\(s\) laranja\/vermelho de eventos repentinos/)).toBeTruthy();
    const links = [...container.querySelectorAll(".desastre-lin a")].map((a) => a.getAttribute("href"));
    expect(links).not.toContain("javascript:alert(1)");                       // link perigoso vira texto
    expect(screen.getByText("1 nas últimas 24 h")).toBeTruthy();
    expect(screen.getByText("1 em 7 dias")).toBeTruthy();
    expect(screen.getByText("Pico previsto 420,0 m³/s em 12/11 (3,2× a mediana)")).toBeTruthy();
    expect([...container.querySelectorAll(".vazios-lista li")].map((l) => l.textContent)).toEqual(["Incêndios (fonte não configurada nesta instalação)"]);
    expect(screen.getByText(/Anéis: sismos 300 km; GDACS 500 km$/)).toBeTruthy();   // sem FIRMS, sem o anel de 25 km
  });

  it("incêndios agrupados com potência; nada perto vira uma linha só", () => {
    const base = riscosCard();
    localStorage.setItem("sentinela.janela", "7d");
    const { container } = render(<ProvedorJanela><PainelRiscos dados={riscosCard({ rios: { ...base.rios!, relevante: false }, sismos: [],
      desastres: { ...base.desastres!, perto: [], mundo: [], mundo_total: 0 }, fogo: fogoAtivo([inc(8.4, 3, 12.5), inc(22.1)]),
      motivos: ["incêndio a 8 km (3 foco(s), 24 h)"], nivel: 1 })} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(["Incêndios", "Sem ocorrência", "Fontes e método"]);
    expect(screen.getByText("2 incêndio(s) a até 25 km nas últimas 24 h (4 foco(s) de satélite)")).toBeTruthy();
    expect(screen.getByText("Mais perto a 8,4 km")).toBeTruthy();                                      // vírgula decimal (pt-BR)
    const itens = [...container.querySelectorAll(".fogo-lin")].map((l) => [l.classList.contains("recente"), l.textContent]);
    expect(itens).toEqual([[true, "8,4 km312,5 MWnominal"], [false, "22,1 km13,2 MWnominal"]]);
    expect(screen.getByText("Focos por dia (UTC): 7 dias")).toBeTruthy();
    expect([...container.querySelectorAll(".vazios-lista li")].map((l) => l.textContent)).toEqual(
      ["Alertas GDACS a até 500 km", "Sismos ≥ M2.5 a até 300 km em 30 dias", "Rios (nenhum rio relevante perto)"]);
    expect(container.querySelector(".mapa-riscos-caixa")?.textContent).toContain("incêndios 25 km");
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
    expect([2.5, 4.8, 7.1].map(raioSismo)).toEqual([4, 10, 16]);
  });

  it("vulcões da semana: bloco fechado só com contexto, sem nível; sem vulcão vira linha em Sem ocorrência", () => {
    const vulcoes = { perto: [{ nome: "Fuego", pais: "Guatemala", km: 45, lat: 14.47, lon: -90.88, periodo: "12 November-18 November 2026",
      status: "Atividade eruptiva contínua", link: "https://volcano.si.edu/volcano.cfm?vn=342090" }], total: 24, atualizado: new Date().toISOString() };
    const { container } = render(<ProvedorJanela><PainelRiscos dados={riscosCard({ vulcoes })} erro={null} detalhes={[]} /></ProvedorJanela>);
    const bloco = [...container.querySelectorAll<HTMLDetailsElement>("details.amb-bloco")].find((d) => d.textContent?.startsWith("Vulcões com atividade"))!;
    expect(bloco.open).toBe(false);
    expect(bloco.className).not.toContain("bloco-anormal");
    expect(bloco.textContent).toContain("Fuego");
    expect(bloco.textContent).toContain("Atividade eruptiva contínua");
    expect(bloco.textContent).toContain("até 7 dias");
    expect(semOcorrencia(riscosCard({ vulcoes: { ...vulcoes, perto: [] } }))).toContain("vulcões com atividade na semana a até 500 km");
    expect(semOcorrencia(riscosCard({ vulcoes: null, erros: { vulcoes: "indisponível (OSError)" } })).some((v) => v.startsWith("vulcões"))).toBe(false);
  });

  it("profundidade do sismo com a classe; sem dado, nada", () => {
    expect([10, 69, 70, 300, 301].map(profundidade)).toEqual(
      ["prof. 10 km (raso)", "prof. 69 km (raso)", "prof. 70 km (intermediário)", "prof. 300 km (intermediário)", "prof. 301 km (profundo)"]);
    expect([null, undefined].map(profundidade)).toEqual(["", ""]);
  });

  it("tabela de sismos mostra a hora local e a profundidade", () => {
    const { container } = render(<ProvedorJanela><PainelRiscos dados={riscosCard()} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(container.textContent).toContain("prof. 35 km (raso)");
    expect(container.textContent).toContain(diaHoraNumerico("2026-11-10T09:00:00Z"));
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
    expect(screen.getByText("em 24 h, o maior acumulado entre 3 estação(ões) ativa(s) em Fortaleza")).toBeTruthy();
    expect(screen.getByText("Em 72 h: até 80 mm.")).toBeTruthy();
    expect([...container.querySelectorAll(".tab-chuva .tab-nome")].map((x) => x.textContent)).toEqual(["João XXIII", "Vila Pery"]);  // seca fica de fora
    expect(container.querySelectorAll(".tab-chuva")[0].textContent).toBe(`João XXIII3,06580${new Date(Date.parse("2026-11-10T15:00:00Z")).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`);
    const vazios = (c: Parameters<typeof chuvaCemaden>[0]) => semOcorrencia(riscosCard({ chuva: chuvaCemaden(c) })).filter((v) => v.startsWith("chuva"));
    expect(vazios({ max_24h: 0, max_72h: 0 })).toEqual(["chuva nas 3 estações do Cemaden do seu município em 72 h"]);
    expect(vazios({ ativas: 0, max_24h: null, max_72h: null })).toEqual(["chuva observada (as 12 estações do Cemaden no seu município estão sem leitura recente)"]);
    expect(vazios({ estacoes: 0, ativas: 0 })).toEqual(["chuva observada (nenhuma estação do Cemaden no seu município)"]);
    expect(semOcorrencia(riscosCard({ chuva: { cobertura: false } }))).toContain("chuva observada (Cemaden: só cobre o Brasil)");
  });
});
