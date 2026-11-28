import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { urlConectividade, useConectividade } from "../api";
import type { Cinturao, Conectividade, Detalhe, Medida, Ponto, Regional } from "../tipos";
import { ProvedorJanela, useJanela } from "../janela";
import { GraficoLatencia, PainelConectividade, diagnostico, estadoRede, previsaoG, rotuloEspaco } from "./PainelConectividade";

const agora = "2026-11-10T19:30:00-03:00";
const med = (ms: (number | null)[], dnsOk = 2, perda = 0): Medida => ({
  ts: agora,
  destinos: ms.map((v, i) => ({ nome: `D${i}`, ms: v, perda: v === null ? 100 : perda, erro: v === null ? "TimeoutError" : null })),
  etice: [{ nome: "ETICE DNS intsrv007", ms: 15, perda: 0, erro: null }],
  dns: { ok: dnsOk, total: 2, ms: 10, falhas: dnsOk < 2 ? ["www.gov.br"] : [] },
});
const reg = (ceara: Regional["estado"], erro: string | null = null): Regional[] => [
  { nome: "Ceará", estado: ceara, erro, sinais: erro ? [] : [{ chave: "bgp", nome: "BGP", estado: ceara ?? "normal", pct: 100 },
    { chave: "ping-slash24", nome: "sondagem ativa", estado: ceara ?? "normal", pct: ceara === "queda" ? 18 : 99 }] },
  { nome: "Brasil", estado: "normal", erro: null, sinais: [] },
];

const cint = (extra: Partial<Cinturao> = {}): Cinturao => ({
  nome: "Cinturão Digital", estado: "normal", erro: null, sinais: [], visibilidade: 99, vistos: 318, coletores: 320,
  prefixos: 2, transito: [{ asn: 14840, nome: "BR.Digital Telecom" }, { asn: 61568, nome: "ALOO TELECOM" }],
  transito_perdido: [], erro_ripe: null, problemas: [], ...extra,
});

const blocos = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(agora) - (n - i) * 300_000).toISOString());
const dados = (extra: Partial<Conectividade> = {}): Conectividade => ({
  agora: med([8, 48, 68, 52, 76]),
  regional: reg("normal"),
  regional_em: "2026-11-10T19:15:00-03:00",
  pais: { codigo: "BR", nome: "Brasil" },
  regiao: { codigo: "BR-CE", nome: "Ceará" },
  regiao_ioda: true,
  cinturao_cobre: true,
  cinturao: cint(),
  nivel: 0,
  resumo: "5/5 destinos · perda 0% · Ceará normal",
  espaco: { r: 0, s: 0, g: 1, kp: 4.3, nivel: 0, impacto: null },
  ip: { ip: "200.149.62.217", provedor: "AS7738 V tal", cidade: "Fortaleza" },
  historico: {
    bloco_min: 5, desde: new Date(Date.parse(agora) - 86_400_000).toISOString(),
    destinos: {
      D0: blocos(12).map((t, i) => ({ t, ms: 8 + i, perda: i === 5 ? 33 : 0 })),
      D1: blocos(12).map((t) => ({ t, ms: 50, perda: 0 })),
      "ETICE DNS intsrv007": blocos(12).map((t) => ({ t, ms: 900, perda: 100 })), // nao entra na media nem nas falhas
      DNS: blocos(12).map((t) => ({ t, ms: 12, perda: 0 })),
    },
  },
  ...extra,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Como o App usa o painel: busca (com a janela e o ponto) e entrega os dados. */
function Conectado({ detalhes = [], ponto = null }: { detalhes?: Detalhe[]; ponto?: Ponto | null }) {
  const { janela } = useJanela();
  const { dados, erro } = useConectividade(janela === "7d" ? 168 : 24, ponto);
  return <PainelConectividade dados={dados} erro={erro} detalhes={detalhes} />;
}

const servir = (d: Conectividade | null, status = 200) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(d ? JSON.stringify(d) : "", { status })));

describe("estado da rede e diagnostico", () => {
  it("classifica a sua rede", () => {
    expect(estadoRede(med([1, 2, 3]))).toBe("online");
    expect(estadoRede(med([null, null]))).toBe("offline");
    expect(estadoRede(med([1, null, null]))).toBe("instavel");
    expect(estadoRede(med([1, 2], 1))).toBe("instavel");
    expect(estadoRede(med([1, 2], 2, 33))).toBe("instavel");
  });
  it("separa problema local de regional", () => {
    expect(diagnostico(med([1, 2]), reg("normal"))).toEqual({ texto: "Tudo normal: a rede do servidor e a internet da sua região.", classe: "n0" });
    expect(diagnostico(med([null, null]), reg("normal")).texto).toBe("Problema local: a rede do servidor ou o provedor dele (a sua região está normal).");
    expect(diagnostico(med([null, null]), reg("normal")).classe).toBe("n3");
    expect(diagnostico(med([1, 2]), reg("queda"))).toEqual({
      texto: "Queda regional detectada pela IODA (Ceará): afeta a internet da sua região.", classe: "n3" });
    expect(diagnostico(med([1, null, null]), reg(null, "IODA indisponível (TimeoutError)").slice(0, 1)).texto)
      .toBe("A rede do servidor está com problema; a visão regional está indisponível para comparar.");
    expect(diagnostico(null, null).texto).toBe("Aguardando a primeira medida.");
    const comProblema = cint({ problemas: ["servidores da ETICE sem resposta"] });
    expect(diagnostico(med([1, 2]), reg("normal"), comProblema)).toEqual({
      texto: "Cinturão Digital (ETICE) com problema: servidores da ETICE sem resposta. Serviços do governo podem ser afetados.",
      classe: "n1" });
    // rede do servidor caida tem prioridade: o problema e local, nao do Cinturao
    expect(diagnostico(med([null, null]), reg("normal"), comProblema).texto).toMatch(/^Problema local/);
  });
});

describe("clima espacial", () => {
  const e = { r: 0, s: 0, g: 1, kp: 4.67, nivel: 0 as const, impacto: null };
  it("tempestade em curso aparece por extenso, com ou sem efeito no ponto", () => {
    expect(rotuloEspaco(e)).toBe("Tempestade G1, sem efeito aqui");
    expect(rotuloEspaco({ ...e, efeito_g: true, nivel: 1 })).toBe("Tempestade G1");
    expect(rotuloEspaco({ ...e, g: 0, r: 2 })).toBe("R2 S0 G0");
    expect(rotuloEspaco({ ...e, g: 0 })).toBe("Calmo");
  });
  it("previsao da NOAA so com os dias de tempestade", () => {
    expect(previsaoG({ ...e, previsao_g: [{ data: "2026-11-28", g: 1 }, { data: "2026-11-29", g: 2 }, { data: "2026-11-30", g: 0 }] }))
      .toBe("Previsão da NOAA: G1 em 28/11, G2 em 29/11.");
    expect(previsaoG({ ...e, previsao_g: [{ data: "2026-11-30", g: 0 }] })).toBeNull();
    expect(previsaoG(e)).toBeNull();
  });
});

describe("PainelConectividade", () => {
  it("mostra blocos, diagnostico, grafico e tabela", async () => {
    servir(dados());
    const { container } = render(<Conectado />);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/conectividade", expect.anything());
    // uma linha por fonte, estado num selo com a palavra
    const vals = [...container.querySelectorAll(".bloco-fonte .vg-estado")].map((e) => e.textContent);
    expect(vals).toEqual(["Online", "Normal", "Tempestade G1, sem efeito aqui", "Normal", "Normal"]);
    expect(screen.getByText("GPS e rádio HF sem impacto esperado.")).toBeTruthy();
    expect(screen.getByText("Rádio HF R0, radiação S0, geomagnética G1 (menor)")).toBeTruthy();
    expect(screen.getByText("Índice Kp 4,3")).toBeTruthy();
    expect(screen.getByText("BGP visível 99% (318 de 320)")).toBeTruthy();
    expect(screen.getByText("Servidores ETICE 15 ms")).toBeTruthy();
    expect(screen.getByText("BR.Digital Telecom; ALOO TELECOM")).toBeTruthy();       // operadoras de transito, recolhidas
    expect(screen.getByText("AS7738 V tal")).toBeTruthy();
    expect(screen.getByText("IP 200.149.62.217")).toBeTruthy();
    expect(screen.getByText("BGP 100% do normal")).toBeTruthy();
    expect(container.querySelector(".diagnostico")?.textContent).toBe("Tudo normal: a rede do servidor e a internet da sua região.");
    expect(container.querySelectorAll(".tab-conect tbody tr")).toHaveLength(8); // 5 destinos + DNS + grupo + ETICE
    expect(container.querySelector(".tab-conect tr.grupo")?.textContent).toBe("Rede da ETICE (Cinturão Digital, AS28197)");
    expect(container.querySelector(".grafico path.linha")?.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+){11}$/);
    expect(container.querySelectorAll(".grafico rect.falha")).toHaveLength(1);
    expect(container.querySelectorAll(".mini-graf")).toHaveLength(4); // so quem tem historico (D0, D1, DNS, ETICE)
    expect(container.querySelector(".grafico .eixo-y:last-of-type")?.textContent).not.toBe("1000 ms"); // ETICE fora do eixo
  });

  it("queda regional e IODA indisponivel", async () => {
    servir(dados({ regional: [reg("queda")[0], { nome: "Brasil", estado: null, erro: "IODA indisponível (TimeoutError)", sinais: [] }] }));
    const { container } = render(<Conectado />);
    await act(async () => {});
    const linhas = [...container.querySelectorAll(".bloco-fonte")];
    // ordem: sua rede, Cinturão Digital, clima espacial, Ceará, Brasil
    expect(linhas[3].querySelector(".vg-estado")?.className).toContain("MuiChip-colorError");
    expect(linhas[3].querySelector(".vg-estado")?.textContent).toBe("Queda detectada");
    expect(linhas[4].querySelector(".vg-estado")?.textContent).toBe("Sem dados");
    expect(screen.getByText("IODA indisponível (TimeoutError)")).toBeTruthy();
    expect(container.querySelector(".diagnostico")?.className).toContain("n3");
  });

  it("API fora: mostra a ultima coleta em texto", async () => {
    servir(null, 502);
    render(<Conectado detalhes={[{ t: "Cloudflare DNS: 8 ms (perda 0%)", u: null }]} />);
    await act(async () => {});
    expect(screen.getByText("Detalhe ao vivo indisponível (HTTP 502): mostrando a última coleta.")).toBeTruthy();
    expect(screen.getByText("Cloudflare DNS: 8 ms (perda 0%)")).toBeTruthy();
  });
});

describe("conectividade pela posição do usuário", () => {
  it("fora do Ceará: sem Cinturão nem servidores da ETICE; estado sem IODA mostra o país", async () => {
    servir(dados({ regiao: { codigo: "PT-11", nome: "Lisboa" }, pais: { codigo: "PT", nome: "Portugal" }, regiao_ioda: false,
      cinturao_cobre: false, cinturao: null, agora: { ...med([8, 48]), etice: [] },
      regional: [{ nome: "Portugal", estado: "normal", erro: null, sinais: [] }] }));
    const { container } = render(<Conectado ponto={{ lat: 38.7223, lon: -9.1393 }} />);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/conectividade?lat=38.7223&lon=-9.1393", expect.anything());
    expect([...container.querySelectorAll(".bloco-fonte th")].map((e) => e.textContent))
      .toEqual(["Rede do servidor", "Clima espacial (NOAA)", "Portugal (IODA)"]);
    expect(container.querySelector(".tab-conect tr.grupo")).toBeNull();
    expect(screen.getByText("A IODA não tem dados por estado/província para Lisboa; a visão regional mostra o país.")).toBeTruthy();
    expect(screen.getByText(/a visão regional \(IODA\) é a da sua posição \(Lisboa, Portugal\)\./)).toBeTruthy();
  });

  it("url com horas e ponto", () => {
    expect(urlConectividade(24, null)).toBe("/api/conectividade");
    expect(urlConectividade(168, { lat: -3.71712, lon: -38.5 })).toBe("/api/conectividade?horas=168&lat=-3.7171&lon=-38.5000");
  });
});

describe("Cinturão Digital", () => {
  it("problema, transito perdido e fontes fora", async () => {
    servir(dados({ cinturao: cint({ problemas: ["prefixo visível em só 60% dos coletores BGP"], visibilidade: 60, vistos: 192,
      transito_perdido: ["ALOO TELECOM"], erro_ripe: null }) }));
    const { container } = render(<Conectado />);
    await act(async () => {});
    const linha = [...container.querySelectorAll(".bloco-fonte")][1];
    expect(linha.querySelector(".vg-estado")?.className).toContain("MuiChip-colorWarning");
    expect(linha.querySelector(".vg-estado")?.textContent).toBe("Com problema");
    expect(screen.getByText("Deixou de usar: ALOO TELECOM.")).toBeTruthy();
    expect(container.querySelector(".diagnostico")?.textContent).toMatch(/^Cinturão Digital \(ETICE\) com problema: prefixo visível/);
  });

  it("sem dados das fontes externas mostra Sem dados e o erro", async () => {
    servir(dados({ cinturao: cint({ estado: null, erro: "IODA indisponível (TimeoutError)", visibilidade: null, vistos: null,
      coletores: null, transito: [], erro_ripe: "RIPEstat indisponível (TimeoutError)" }) }));
    const { container } = render(<Conectado />);
    await act(async () => {});
    const linha = [...container.querySelectorAll(".bloco-fonte")][1];
    expect(linha.querySelector(".vg-estado")?.textContent).toBe("Sem dados");
    expect(screen.getByText("IODA indisponível (TimeoutError); RIPEstat indisponível (TimeoutError)")).toBeTruthy();
  });
});

describe("GraficoLatencia", () => {
  it("tooltip ao passar o mouse mostra horario, latencia e falhas", () => {
    const desde = Date.parse("2026-11-10T12:00:00Z");
    const serie = [{ t: desde, ms: 40, falhas: [] }, { t: desde + 300_000, ms: 60, falhas: ["BBC (Europa)"] }];
    const { container } = render(<GraficoLatencia serie={serie} desde={desde} ate={desde + 600_000} blocoMin={5} />);
    const alvo = container.querySelector("rect.alvo")!;
    alvo.getBoundingClientRect = () => ({ left: 0, width: 600, top: 0, height: 180, right: 600, bottom: 180, x: 0, y: 0, toJSON() {} });
    fireEvent.pointerMove(alvo, { clientX: 300 });
    const dica = screen.getByRole("status");
    expect(dica.textContent).toBe("09:05–09:1060 ms (mediana)✕ falha: BBC (Europa)");
    fireEvent.pointerLeave(alvo);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("conectividade com janela", () => {
  afterEach(() => localStorage.clear());
  it("7 dias pede 168 h; Agora esconde o gráfico de latência", async () => {
    servir(dados());
    localStorage.setItem("sentinela.janela", "7d");
    render(<ProvedorJanela><Conectado /></ProvedorJanela>);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/conectividade?horas=168", expect.anything());
    expect(screen.getByText("Latência mediana dos destinos: últimos 7 dias (blocos de 30 min)")).toBeTruthy();
    cleanup();
    localStorage.setItem("sentinela.janela", "agora");
    const { container } = render(<ProvedorJanela><Conectado /></ProvedorJanela>);
    await act(async () => {});
    expect(container.querySelector(".grafico")).toBeNull();
    expect(container.querySelectorAll(".bloco-fonte")).toHaveLength(5);   // fontes e tabela continuam
  });
});
