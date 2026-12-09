import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProvedorJanela } from "../janela";
import { saudeCard } from "../teste/blocos";
import { posicaoAqi } from "./blocosAmbiente";
import { BlocoMpox, BlocoSrag, nomeProprio, PainelSaude } from "./PainelSaude";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const ancora = (chave: string) => ({ clima: "#sec-02", riscos: "#sec-04" })[chave] ?? null;

describe("PainelSaude", () => {
  it("recomendações por grupo com link para o card de origem, e blocos integrados", () => {
    const { container } = render(<PainelSaude dados={saudeCard()} erro={null} detalhes={[]} ancora={ancora} />);
    expect(container.querySelector(".porque-cab .vg-estado")?.textContent).toBe("Atenção");
    expect([...container.querySelectorAll(".porque-lista li")].map((li) => li.textContent)).toEqual(["Surto recente no seu país (OMS): Dengue - Brazil"]);
    const grupos = [...container.querySelectorAll(".saude-grupos > div")];
    expect(grupos.map((g) => g.querySelector(".rot")?.textContent)).toEqual(
      ["Todos", "Grupos sensíveis (crianças, idosos, gestantes, doença respiratória ou cardíaca)"]);
    const recs = [...grupos[0].querySelectorAll("li.rec")];
    expect(recs[0].className).toBe("rec vg-motivo n1");
    expect(recs[1].textContent).toBe("Calor moderado: beba água ao longo do dia e evite sol e esforço das 10h às 16h.Fonte: Open-MeteoAbrir Tempo");
    expect(recs[1].querySelector("a")?.getAttribute("href")).toBe("#sec-02");
    expect(recs[0].querySelector("a")).toBeNull();                                   // recomendacao do proprio card: sem link
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      // posicao fixa (ISA-101): nada muda de lugar com a gravidade; o anormal so ganha selo (teste abaixo)
      ["Hoje para sua saúde", "Qualidade do ar", "Calor e frio", "Doenças por mosquito", "Vírus respiratórios",
        "Medicamentos na rede municipal (SUS)", "Surtos de doenças (OMS)", "Fontes e método"]);
    const metaMed = [...container.querySelectorAll(".vg-meta")].find((x) => x.textContent?.includes("unidade(s) reportando"));
    expect([...metaMed!.children].map((x) => x.textContent)).toEqual(["Fortaleza", "Posição de 08/11 (há 3 dia(s))", "7 unidade(s) reportando",
      "1 parada(s)", "420 produtos em estoque (-16% desde 18/10)"]);
    expect(metaMed!.querySelector(".var-baixa")?.textContent).toBe(" (-16% desde 18/10)");
    const estoque = [...container.querySelectorAll(".tab-estoque")].map((l) => [l.getAttribute("title"), l.textContent, l.querySelector(".var-queda")?.textContent ?? null]);
    expect(estoque).toEqual([["AF", "Farmácia básica120-25%5 lote(s)", "-25%"],
      ["ODONTO", "Odontologia200+5%—", null], ["JUD", "Demandas judiciais100sem comparação ainda7 lote(s)", null]]);
    expect(screen.getByText("Sensação máxima 35 °C (10/11)")).toBeTruthy();
    expect(screen.getByText("Noite mais quente: mínima de 25 °C (11/11)")).toBeTruthy();
    expect(screen.getByText("detalhes em Tempo").getAttribute("href")).toBe("#sec-02");
    expect(screen.getByText("Semana epidemiológica 44/2026")).toBeTruthy();
    const linhas = [...container.querySelectorAll(".tab-lin:not(.tab-estoque)")].map((l) => l.textContent);
    expect(linhas).toEqual(["Dengue" + "Baixo" + "91" + "3.5/100 mil" + "0.89",
      "Chikungunya" + "Atenção" + "7" + "0.3/100 mil" + "1.10"]);
    expect(container.querySelector(".saude-nivel.id-2")?.textContent).toBe("Atenção");
    expect(screen.getByText("Zika: sem dados do InfoDengue para o município.")).toBeTruthy();
    expect(screen.getByText("Influenza em 2.3% dos testes (semana 43/2026)")).toBeTruthy();
    expect(screen.getByText("Tendência: estável")).toBeTruthy();
    expect(screen.getByText("VSR: 107 caso(s)")).toBeTruthy();
    expect([...container.querySelectorAll(".grafico-tit")].map((t) => t.textContent)).toEqual([
      "AQI (EUA) · 24 h atrás até 24 h à frente", "Dengue: casos estimados por semana, últimas 12 semanas",   // ordem fixa dos blocos
      "Influenza: % de testes positivos, Brasil", "Produtos em estoque na rede municipal: posições guardadas"]);
    expect(screen.getByText(/pólen: o modelo só cobre a Europa\. Orientação geral de saúde pública/)).toBeTruthy();
  });

  it("fora do Brasil, sem recomendações, fumaça e janela Agora sem gráficos", () => {
    localStorage.setItem("sentinela.janela", "agora");
    const dados = saudeCard({ recomendacoes: [], motivos: [], nivel: 0,
      mosquitos: { cobertura: false, municipio: null, doencas: [], sem_dados: [] },
      respiratorios: { cobertura: false, pais: "Portugal", semanas: [], tendencia: null, ultima: null },
      medicamentos: { ...saudeCard().medicamentos!, cobertura: false, municipio: null, reporta: false },
      fumaca: { provavel: true, incendio_km: 6.1, pm25: 48 } });
    const { container } = render(<ProvedorJanela><PainelSaude dados={dados} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.getByText("Sem alertas de saúde para hoje.")).toBeTruthy();
    expect(screen.getByText("Fonte (InfoDengue) não cobre sua região: só municípios do Brasil.")).toBeTruthy();
    expect(screen.getByText("A FluNet (OMS) não tem dados recentes para Portugal.")).toBeTruthy();
    expect(screen.getByText("Fonte (BNAFAR/Hórus) não cobre sua região: só municípios do Brasil.")).toBeTruthy();
    expect(screen.getByText("Fumaça provável: incêndio a 6 km e PM2.5 48 µg/m³.")).toBeTruthy();
    expect(container.querySelector(".serie")).toBeNull();
    expect(screen.queryByText("detalhes em Tempo")).toBeNull();                       // sem ancora (fora do App): sem link
  });

  it("programas além dos 8 maiores ficam num resumo expansível; nome do município em caixa normal", () => {
    const base = saudeCard().medicamentos!;
    const programas = Array.from({ length: 11 }, (_, i) => ({ sigla: `P${i}`, nome: `Prog ${i}`, produtos: 20 - i, lotes: 1, vencendo_30d: 0, produtos_antes: null, variacao_pct: i === 9 ? -50 : null }));
    const { container } = render(<PainelSaude dados={saudeCard({ medicamentos: { ...base, programas, municipio: { codigo: "2304400", nome: "SAO GONCALO DO AMARANTE" } } })} erro={null} detalhes={[]} />);
    expect(container.querySelectorAll(".tab-estoque")).toHaveLength(8);
    expect(container.querySelector(".amb-mais summary")?.textContent).toBe("Mais 3 programas menores (33 produtos)");
    expect(container.querySelector(".amb-mais div")?.textContent).toBe("Prog 8: 12; Prog 9: 11 (-50%); Prog 10: 10");
    expect(screen.getByText("Sao Goncalo do Amarante")).toBeTruthy();
    expect(nomeProprio("FORTALEZA")).toBe("Fortaleza");
  });

  it("município que parou de reportar estoque", () => {
    const med = { ...saudeCard().medicamentos!, reporta: false, posicao: "2026-09-01", dias_desde_posicao: 71 };
    render(<PainelSaude dados={saudeCard({ medicamentos: med })} erro={null} detalhes={[]} />);
    expect(screen.getByText("Fortaleza: última posição de estoque enviada há 71 dias (01/09); o município não está reportando ao BNAFAR.")).toBeTruthy();
  });

  it("pólen, fonte fora e reserva quando a API falha", () => {
    const base = saudeCard();
    render(<PainelSaude dados={saudeCard({ ar: { ...base.ar!, polen: [{ nome: "Bétula", valor: 12 }] }, surtos: null,
      erros: { surtos: "indisponível (HTTPError)" } })} erro={null} detalhes={[]} />);
    expect(screen.getByText("12 grãos/m³")).toBeTruthy();
    expect(screen.getByText("Fonte indisponível (HTTPError)")).toBeTruthy();
    expect(screen.queryByText(/pólen: o modelo só cobre a Europa/)).toBeNull();
    cleanup();
    render(<PainelSaude dados={null} erro="HTTP 502" detalhes={[{ t: "PM2.5 10 µg/m³", u: null }]} />);
    expect(screen.getByText("saúde para sua localização indisponível (HTTP 502) · mostrando a última coleta")).toBeTruthy();
  });

  it("posição do AQI na escala de segmentos iguais", () => {
    expect(posicaoAqi(0)).toBe(0);
    expect(posicaoAqi(50)).toBeCloseTo(1 / 6, 5);
    expect(posicaoAqi(125)).toBeCloseTo((2 + 24 / 49) / 6, 5);
    expect(posicaoAqi(900)).toBe(1);
  });

  it("posição fixa com um bloco anormal: selo no título, aberto, e o motivo leva ao bloco", () => {
    const titulos = (c: HTMLElement) => [...c.querySelectorAll(".amb-bloco > summary")].map((t) => t.firstChild?.textContent);
    const normal = render(<PainelSaude dados={saudeCard()} erro={null} detalhes={[]} ancora={ancora} />);
    const ordem = titulos(normal.container);
    cleanup();
    const dados = saudeCard({ nivel: 2, motivos: ["surto recente no seu país (OMS): Dengue - Brazil"], niveis: { surtos: 2, ar: 0 },
      motivos_bloco: [{ bloco: "surtos", nivel: 2, texto: "surto recente no seu país (OMS): Dengue - Brazil" }] });
    const { container } = render(<PainelSaude dados={dados} erro={null} detalhes={[]} ancora={ancora} />);
    expect(titulos(container)).toEqual(ordem);                                      // mesma ordem com o bloco em Alerta
    const surtos = container.querySelector<HTMLDetailsElement>("#bloco-saude-surtos")!;
    expect(surtos.open).toBe(true);                                                  // era fechado; anormal abre sozinho
    expect(surtos.classList.contains("bloco-anormal") && surtos.classList.contains("n2")).toBe(true);
    expect(surtos.querySelector("summary .bloco-selo")?.textContent).toBe("Alerta");
    expect(container.querySelector("#bloco-saude-ar summary .bloco-selo")).toBeNull();   // normal: sem selo
    const ver = container.querySelector<HTMLAnchorElement>(".porque-lista li a.porque-ver")!;
    expect(ver.getAttribute("href")).toBe("#bloco-saude-surtos");
    surtos.open = false;
    fireEvent.click(ver);
    expect(surtos.open).toBe(true);                                                  // "ver" abre o bloco, sem trocar o hash
    expect(window.location.hash).not.toBe("#bloco-saude-surtos");
  });
});

describe("Mpox no país (OMS)", () => {
  const agora = Date.parse("2026-11-27T12:00:00Z");
  const br = { cobertura: true, pais: "Brasil", sem_registro: false, cadencia: "semanal" as const, atraso_dias: 32,
    ultimo: { data: "2026-10-26", casos: 108, mortes: 1 }, recentes: 452, anteriores: 120, compara_dias: 91, total_casos: 15670, total_mortes: 19,
    serie: [{ t: "2026-10-19", casos: 85, mortes: 0 }, { t: "2026-10-26", casos: 108, mortes: 1 }] };

  it("casos em 3 meses, comparação, último dado, total, gráfico e atraso", () => {
    const { container } = render(<ProvedorJanela><BlocoMpox x={br} agora={agora} /></ProvedorJanela>);
    expect(container.querySelector(".aqi-num")?.textContent).toBe("452");
    expect(screen.getByText("caso(s) confirmado(s) em Brasil nos últimos 3 meses de dados")).toBeTruthy();
    expect(screen.getByText("3 meses anteriores: 120 (+277%)")).toBeTruthy();
    expect(screen.getByText("Último dado: semana de 26/10/2026, 108 caso(s) e 1 morte(s)")).toBeTruthy();
    expect(screen.getByText("Desde 2022: 15.670 casos, 19 mortes")).toBeTruthy();
    expect(screen.getByText(/publica por semana e o último dado tem 32 dias\./)).toBeTruthy();
    expect(screen.getByText("Informativo: não muda o nível do card.")).toBeTruthy();
    expect(screen.getByText(/Mpox: casos confirmados por semana, Brasil/)).toBeTruthy();
  });

  it("mensal sem comparação, sem registro e sem país", () => {
    render(<ProvedorJanela><BlocoMpox agora={agora} x={{ ...br, pais: "Portugal", cadencia: "mensal", anteriores: null,
      ultimo: { data: "2026-10-15", casos: 0, mortes: 0 }, serie: [] }} /></ProvedorJanela>);
    expect(screen.getByText("Último dado: mês de 15/10/2026, 0 caso(s)")).toBeTruthy();
    expect(screen.queryByText(/meses anteriores/)).toBeNull();
    cleanup();
    render(<ProvedorJanela><BlocoMpox agora={agora} x={{ cobertura: true, pais: "Islândia", sem_registro: true }} /></ProvedorJanela>);
    expect(screen.getByText("A OMS não tem registro de casos de mpox em Islândia.")).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><BlocoMpox agora={agora} x={{ cobertura: false, pais: null }} /></ProvedorJanela>);
    expect(screen.getByText("País não identificado para este ponto.")).toBeTruthy();
  });

  const ce = { uf: "CE", uf_nome: "Ceará", ate: "2026-09-09", atraso_dias: 79, confirmados_12m: 12, provaveis_12m: 1, obitos_12m: 0,
    recentes: 1, anteriores: 4, compara_dias: 91, municipio: { nome: "Fortaleza", casos_12m: 9 },
    serie: [{ t: "2026-08-31", casos: 1 }, { t: "2026-09-07", casos: 0 }] };

  it("estado e município pelo Sinan no topo, com a data da publicação, e o país pela OMS abaixo", () => {
    const { container } = render(<ProvedorJanela><PainelSaude dados={{ ...saudeCard(), mpox: { ...br, estado: ce } }} erro={null} detalhes={[]} /></ProvedorJanela>);
    const bloco = container.querySelector("#bloco-saude-mpox")!;
    expect(bloco.querySelector("summary")?.textContent).toBe("Mpox no seu estado e no país");
    expect([...bloco.querySelectorAll(".aqi-num")].map((n) => n.textContent)).toEqual(["13", "452"]);   // estado antes do país
    expect(screen.getByText("caso(s) em Ceará em 12 meses (12 confirmado(s), 1 provável(is))")).toBeTruthy();
    expect(screen.getByText("Fortaleza: 9")).toBeTruthy();
    expect(screen.getByText("Últimos 3 meses: 1; 3 anteriores: 4 (-75%)")).toBeTruthy();
    expect(screen.getByText(/^Notificações até 09\/09\/2026 \(há 79 dias\): o Ministério republica sem data fixa/)).toBeTruthy();
    expect(screen.getByText("Brasil (OMS)")).toBeTruthy();
    expect(screen.queryByText(/óbito\(s\) por mpox/)).toBeNull();
  });

  it("Sinan fora ou OMS fora: só a parte que caiu some, dito no lugar", () => {
    render(<ProvedorJanela><BlocoMpox agora={agora} x={{ ...br, estado: null, erro_estado: "e-SUS Sinan indisponível (TimeoutError)" }} /></ProvedorJanela>);
    expect(screen.getByText("Casos no seu estado: e-SUS Sinan indisponível (TimeoutError).")).toBeTruthy();
    expect(screen.getByText("452")).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><BlocoMpox agora={agora} x={{ cobertura: true, pais: "Brasil", erro_pais: "OMS indisponível (TimeoutError)",
      estado: { ...ce, obitos_12m: 1 } }} /></ProvedorJanela>);
    expect(screen.getByText("Casos no país: OMS indisponível (TimeoutError).")).toBeTruthy();
    expect(screen.getByText("1 óbito(s) por mpox")).toBeTruthy();
  });

  it("entra no card na posição fixa, depois dos vírus respiratórios, sem selo", () => {
    const { container } = render(<ProvedorJanela><PainelSaude dados={{ ...saudeCard(), mpox: br }} erro={null} detalhes={[]} /></ProvedorJanela>);
    const titulos = [...container.querySelectorAll(".amb-bloco > summary")].map((s) => s.textContent);
    expect(titulos.indexOf("Mpox no país (OMS)")).toBe(titulos.indexOf("Vírus respiratórios") + 1);
    expect(container.querySelector("#bloco-saude-mpox")?.classList.contains("bloco-anormal")).toBe(false);
  });

  const soma = (casos: number, uti: number, obitos: number) => ({ casos, uti, obitos, influenza: 1, covid: 2, vsr: 0 });
  const semanas = ["2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29"].map((t, i) => ({ t, municipio: 20 - i, uf: 100 - i, completa: i < 3 }));
  const srag = { cobertura: true, municipio: { codigo: "230440", nome: "Fortaleza" }, uf: "CE", uf_nome: "Ceará", pendente: false,
    publicado: "2026-11-30", ate: "2026-11-29", atraso_dias: 8, semanas,
    recentes: { semanas: 3, desde: "2026-11-01", municipio: soma(57, 20, 1), uf: soma(297, 90, 7) } };

  it("SRAG: município e estado, sem as semanas que ainda chegam, com a data da publicação", () => {
    const { container } = render(<ProvedorJanela><PainelSaude dados={{ ...saudeCard(), srag }} erro={null} detalhes={[]} /></ProvedorJanela>);
    const bloco = container.querySelector("#bloco-saude-srag")!;
    expect(bloco.querySelector("summary")?.textContent).toBe("Síndrome respiratória grave (SRAG)");
    expect(bloco.classList.contains("bloco-anormal")).toBe(false);                   // informativo: sem selo
    expect(bloco.querySelector(".aqi-num")?.textContent).toBe("57");
    expect(screen.getByText("caso(s) de SRAG em Fortaleza nas 3 últimas semanas completas (desde 01/11/2026)")).toBeTruthy();
    expect(screen.getByText("Ceará: 297 caso(s) · 90 em UTI · 7 óbito(s) · influenza 1, covid 2, VSR 0")).toBeTruthy();
    expect(screen.getByText(/^Notificações até 29\/11\/2026, publicadas em 30\/11\/2026 \(há 8 dias.*As 2 semanas mais recentes/)).toBeTruthy();
    const titulos = [...container.querySelectorAll(".amb-bloco > summary")].map((s) => s.textContent);
    expect(titulos.indexOf("Síndrome respiratória grave (SRAG)")).toBe(titulos.indexOf("Vírus respiratórios") + 1);
  });

  it("SRAG lendo o arquivo, fora do Brasil e com a fonte fora", () => {
    render(<ProvedorJanela><BlocoSrag agora={agora} x={{ cobertura: true, pendente: true, semanas: [] }} /></ProvedorJanela>);
    expect(screen.getByText(/^Lendo o banco do SIVEP-Gripe/)).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><BlocoSrag agora={agora} x={{ cobertura: false }} /></ProvedorJanela>);
    expect(screen.getByText("Fonte (SIVEP-Gripe) não cobre sua região: só municípios do Brasil.")).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><PainelSaude dados={{ ...saudeCard(), srag: null, erros: { srag: "indisponível (TimeoutError)" } }} erro={null} detalhes={[]} /></ProvedorJanela>);
    expect(screen.getByText(/indisponível \(TimeoutError\)/)).toBeTruthy();
  });
});
