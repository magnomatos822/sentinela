import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { riscosCard, saudeCard } from "../teste/blocos";
import type { CalorOficial, Municipal } from "../tipos";
import { fontes } from "../visao";
import { BlocoEstacaoMunicipal, BlocoOcorrencias, EscalaProtocolo } from "./Observatorio";
import { PainelRiscos } from "./PainelRiscos";
import { PainelSaude } from "./PainelSaude";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const calor = (extra: Partial<CalorOficial> = {}): CalorOficial => ({
  cobertura: true, nivel: 3, nivel_nome: "Alerta", situacao: "Resposta mantida desde 31/10.",
  acao: "Reduza atividades ao ar livre.", aviso: "Não espere o alerta subir para se cuidar.",
  estacao: { nome: "Benfica", km: 0.2, agora: 30.9, agora_nivel: 3, dia_max: 40.2, dia_nivel: 3 },
  max_dia: { valor: 40.9, estacao: "Dom Lustosa", hora: "12:10", nivel: 3 },
  ranking: [{ nome: "Dom Lustosa", agora: 30.5, agora_nivel: 3, dia_max: 40.9, dia_nivel: 4 }],
  serie: [{ data: "2026-11-11", cidade: 40.5, estacao: 39.9 }, { data: "2026-11-12", cidade: 40.9, estacao: 40.2 }],
  fonte: "Prefeitura de Fortaleza (Protocolo de Calor e Saúde)", link: "https://observatorio.exemplo/painel-de-calor", ...extra,
});

describe("Observatório municipal", () => {
  it("escala do protocolo marca o nível vigente com texto, não só cor", () => {
    const { container } = render(<EscalaProtocolo nivel={4} />);
    const ativo = container.querySelector("li.ativo")!;
    expect(ativo.textContent).toBe("4Emergência");
    expect(ativo.getAttribute("aria-current")).toBe("step");
    expect(container.querySelectorAll("li")).toHaveLength(5);
  });

  it("card Saúde mostra o protocolo dentro da cobertura e nada fora dela", () => {
    const dentro = render(<ProvedorJanela><PainelSaude dados={saudeCard({ calor_oficial: calor() })} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.getByText("Protocolo municipal de calor")).toBeTruthy();
    expect(document.querySelector(".saude-nivel.prot-txt-3")?.textContent).toBe("Alerta");
    expect(screen.getByText("Estação mais perto: Benfica (0,2 km)")).toBeTruthy();
    expect(screen.getByText("Agora 30,9 °C")).toBeTruthy();
    expect(screen.getByText("Máxima de hoje 40,2 °C")).toBeTruthy();
    expect(screen.getByText(/Maior da cidade hoje: 40,9 °C em Dom Lustosa às 12:10/)).toBeTruthy();
    expect(screen.getByText(/esta previsão é referência/)).toBeTruthy();
    expect(dentro.container.querySelector("a[href='https://observatorio.exemplo/painel-de-calor']")).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><PainelSaude dados={saudeCard({ calor_oficial: { cobertura: false } })} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.queryByText("Protocolo municipal de calor")).toBeNull();
    cleanup();
    render(<ProvedorJanela><PainelSaude dados={saudeCard({ calor_oficial: null, erros: { calor_oficial: "indisponível (ConnectionError)" } })} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.getByText("Fonte indisponível (ConnectionError)")).toBeTruthy();
  });

  it("estação municipal observada e falha da fonte", () => {
    const m: Municipal = { cobertura: true, ativas: 11, fonte: "Observatório", link: "https://observatorio.exemplo/estacoes",
      estacao: { id: "9281", nome: "Benfica", temp: 28.3, min: 27.1, max: 31.2, sensacao: 30.9, umidade: 77, vento_kmh: 2.4, vento_de: "O",
        rajada_kmh: 37, chuva_hoje: 0, chuva_mes: 1.2, chuva_24h: 0, uv: 0, uv_categoria: "Baixo", pressao: 1011, km: 0.2,
        leitura: "2026-11-12T21:16:17+00:00", idade_min: 10 } };
    render(<BlocoEstacaoMunicipal m={m} />);
    expect(screen.getByText("28,3 °C")).toBeTruthy();
    expect(screen.getByText("2,4 km/h de O (rajada máx. 37)")).toBeTruthy();
    expect(screen.getByText("0,0 mm em 24 h; 1,2 mm no mês")).toBeTruthy();
    cleanup();
    render(<BlocoEstacaoMunicipal m={{ cobertura: true, erro: "indisponível (TimeoutError)" }} />);
    expect(screen.getByText("Fonte indisponível (TimeoutError)")).toBeTruthy();
  });

  it("ocorrências: mês atual destacado e atraso da base explícito", () => {
    const meses = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"]
      .map((mes, i) => ({ mes, chuva_media: 100, ocorrencias_media: i === 2 ? 230 : 100 }));
    const { container } = render(<BlocoOcorrencias o={{ cobertura: true, total: 15517, periodo: [2017, 2026], meses,
      mes: { ...meses[10], posicao: 5 }, pico: meses[2], ultimo_registro: "27/10/2026",
      comparacao: { de: "01/01", ate: "27/10", anos: ["2026", "2025"], chamados: [863, 1550] } }} />);
    expect(container.querySelector(".obs-barra.atual")?.textContent).toBe("Nov");
    expect(screen.getByText(/Nov: em média 100 chamados por mês \(5º mês mais movimentado do ano\); o pico é Mar, com 230\./)).toBeTruthy();
    expect(screen.getByText("01/01 a 27/10: 863 chamados em 2026 × 1550 em 2025.")).toBeTruthy();
    expect(screen.getByText(/último registro na base: 27\/10\/2026 \(a base tem atraso\)/)).toBeTruthy();
  });

  it("card Riscos: blocos municipais só na cobertura", () => {
    const r = riscosCard({ chuva_municipal: { cobertura: true, max_24h: 72, estacao_max: "Messejana",
      lista: [{ nome: "Messejana", km: 3.1, mm_24h: 72, mm_hoje: 40, mm_mes: 80, leitura: "2026-11-12T21:10:00+00:00" }] },
      recursos: { cobertura: true, total: 235, por_status: [{ chave: "dia", rotulo: "Em dia", n: 124 }, { chave: "atrasada", rotulo: "Prazo vencido", n: 48 }],
        atrasados: [], atrasados_prioridade: 20 }, ocorrencias: { cobertura: false } });
    const { container } = render(<ProvedorJanela><PainelRiscos dados={r} erro={null} detalhes={[]} /></ProvedorJanela>);
    const titulos = [...container.querySelectorAll(".amb-tit")].map((t) => t.textContent);
    expect(titulos).toContain("Chuva nas estações municipais");
    expect(titulos).toContain("Limpeza de canais e lagoas");
    expect(titulos).not.toContain("Defesa Civil: chamados por mês (histórico)");
    expect(container.querySelector(".aqi-num.var-baixa")?.textContent).toBe("72,0 mm");
    expect(screen.getByText(/235 canais e lagoas: 124 com limpeza em dia, 48 com prazo vencido \(20 prioritários\)/)).toBeTruthy();
  });

  it("fontes municipais só contam onde cobrem o ponto", () => {
    const p = <T,>(dados: T) => ({ dados, erro: null, ultimaResposta: new Date() });
    const fora = fontes({ saude: p(saudeCard({ calor_oficial: { cobertura: false } })) } as never);
    const dentro = fontes({ saude: p(saudeCard({ calor_oficial: null, erros: { calor_oficial: "indisponível (X)" } })) } as never);
    expect(dentro.total).toBe(fora.total + 1);
    expect(dentro.fora).toContain("protocolo de calor (prefeitura)");
    expect(fora.fora).not.toContain("protocolo de calor (prefeitura)");
  });
});
