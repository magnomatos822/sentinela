import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Cinturao, Conectividade, Medida, Regional } from "../tipos";
import { ProvedorJanela } from "../janela";
import { GraficoLatencia, PainelConectividade, diagnostico, estadoRede } from "./PainelConectividade";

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
  cinturao: cint(),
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
    expect(diagnostico(med([1, 2]), reg("normal"))).toEqual({ texto: "Tudo normal: sua rede e a internet da região.", classe: "n0" });
    expect(diagnostico(med([null, null]), reg("normal")).texto).toBe("Problema local: sua conexão ou o provedor (a região está normal).");
    expect(diagnostico(med([null, null]), reg("normal")).classe).toBe("n2");
    expect(diagnostico(med([1, 2]), reg("queda"))).toEqual({
      texto: "Queda regional detectada pela IODA (Ceará): não é só a sua conexão.", classe: "n2" });
    expect(diagnostico(med([1, null, null]), reg(null, "IODA indisponível (TimeoutError)").slice(0, 1)).texto)
      .toBe("Sua conexão está com problema; a visão regional está indisponível para comparar.");
    expect(diagnostico(null, null).texto).toBe("Aguardando a primeira medida.");
    const comProblema = cint({ problemas: ["servidores da ETICE sem resposta"] });
    expect(diagnostico(med([1, 2]), reg("normal"), comProblema)).toEqual({
      texto: "Cinturão Digital (ETICE) com problema: servidores da ETICE sem resposta. Serviços do governo podem ser afetados.",
      classe: "n1" });
    // sua rede caida tem prioridade: o problema e local, nao do Cinturao
    expect(diagnostico(med([null, null]), reg("normal"), comProblema).texto).toMatch(/^Problema local/);
  });
});

describe("PainelConectividade", () => {
  it("mostra blocos, diagnostico, grafico e tabela", async () => {
    servir(dados());
    const { container } = render(<PainelConectividade detalhes={[]} />);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/conectividade", expect.anything());
    const vals = [...container.querySelectorAll(".bloco .val")].map((e) => e.textContent);
    expect(vals).toEqual(["ONLINE", "NORMAL", "R0 S0 G1", "NORMAL", "NORMAL"]);  // clima espacial entrou na infraestrutura
    expect(screen.getByText("GPS e rádio HF sem impacto esperado")).toBeTruthy();
    expect(screen.getByText("BGP visível 99% (318/320)")).toBeTruthy();
    expect(screen.getByText("servidores ETICE 15 ms")).toBeTruthy();
    expect(screen.getByText("trânsito: BR.Digital Telecom · ALOO TELECOM")).toBeTruthy();
    expect(screen.getByText("AS7738 V tal")).toBeTruthy();
    expect(screen.getByText("IP 200.149.62.217")).toBeTruthy();
    expect(screen.getByText("BGP 100% · sondagem ativa 99%")).toBeTruthy();
    expect(container.querySelector(".diagnostico")?.textContent).toBe("Tudo normal: sua rede e a internet da região.");
    expect(container.querySelectorAll(".tab-conect tbody tr")).toHaveLength(8); // 5 destinos + DNS + grupo + ETICE
    expect(container.querySelector(".tab-conect tr.grupo")?.textContent).toBe("Rede da ETICE (Cinturão Digital · AS28197)");
    expect(container.querySelector(".grafico path.linha")?.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+){11}$/);
    expect(container.querySelectorAll(".grafico rect.falha")).toHaveLength(1);
    expect(container.querySelectorAll(".mini-graf")).toHaveLength(4); // so quem tem historico (D0, D1, DNS, ETICE)
    expect(container.querySelector(".grafico .eixo-y:last-of-type")?.textContent).not.toBe("1000 ms"); // ETICE fora do eixo
  });

  it("queda regional e IODA indisponivel", async () => {
    servir(dados({ regional: [reg("queda")[0], { nome: "Brasil", estado: null, erro: "IODA indisponível (TimeoutError)", sinais: [] }] }));
    const { container } = render(<PainelConectividade detalhes={[]} />);
    await act(async () => {});
    const blocosEl = [...container.querySelectorAll(".bloco")];
    // ordem: sua rede, Cinturão Digital, clima espacial, Ceará, Brasil
    expect(blocosEl[3].className).toContain("n2");
    expect(blocosEl[3].querySelector(".val")?.textContent).toBe("QUEDA DETECTADA");
    expect(blocosEl[4].querySelector(".val")?.textContent).toBe("SEM DADOS");
    expect(screen.getByText("IODA indisponível (TimeoutError)")).toBeTruthy();
    expect(container.querySelector(".diagnostico")?.className).toContain("n2");
  });

  it("API fora: mostra a ultima coleta em texto", async () => {
    servir(null, 502);
    render(<PainelConectividade detalhes={[{ t: "Cloudflare DNS: 8 ms (perda 0%)", u: null }]} />);
    await act(async () => {});
    expect(screen.getByText("detalhe ao vivo indisponível (HTTP 502) · mostrando a última coleta")).toBeTruthy();
    expect(screen.getByText("Cloudflare DNS: 8 ms (perda 0%)")).toBeTruthy();
  });
});

describe("Cinturão Digital", () => {
  it("problema, transito perdido e fontes fora", async () => {
    servir(dados({ cinturao: cint({ problemas: ["prefixo visível em só 60% dos coletores BGP"], visibilidade: 60, vistos: 192,
      transito_perdido: ["ALOO TELECOM"], erro_ripe: null }) }));
    const { container } = render(<PainelConectividade detalhes={[]} />);
    await act(async () => {});
    const bloco = [...container.querySelectorAll(".bloco")][1];
    expect(bloco.className).toContain("n1");
    expect(bloco.querySelector(".val")?.textContent).toBe("COM PROBLEMA");
    expect(screen.getByText("deixou de usar: ALOO TELECOM")).toBeTruthy();
    expect(container.querySelector(".diagnostico")?.textContent).toMatch(/^Cinturão Digital \(ETICE\) com problema: prefixo visível/);
  });

  it("sem dados das fontes externas mostra SEM DADOS e o erro", async () => {
    servir(dados({ cinturao: cint({ estado: null, erro: "IODA indisponível (TimeoutError)", visibilidade: null, vistos: null,
      coletores: null, transito: [], erro_ripe: "RIPEstat indisponível (TimeoutError)" }) }));
    const { container } = render(<PainelConectividade detalhes={[]} />);
    await act(async () => {});
    const bloco = [...container.querySelectorAll(".bloco")][1];
    expect(bloco.querySelector(".val")?.textContent).toBe("SEM DADOS");
    expect(screen.getByText("IODA indisponível (TimeoutError) · RIPEstat indisponível (TimeoutError)")).toBeTruthy();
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
    render(<ProvedorJanela><PainelConectividade detalhes={[]} /></ProvedorJanela>);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith("/api/conectividade?horas=168", expect.anything());
    expect(screen.getByText("Latência mediana dos destinos · últimos 7 dias (blocos de 30 min)")).toBeTruthy();
    cleanup();
    localStorage.setItem("sentinela.janela", "agora");
    const { container } = render(<ProvedorJanela><PainelConectividade detalhes={[]} /></ProvedorJanela>);
    await act(async () => {});
    expect(container.querySelector(".grafico")).toBeNull();
    expect(container.querySelectorAll(".bloco")).toHaveLength(5);   // blocos e tabela continuam
  });
});
