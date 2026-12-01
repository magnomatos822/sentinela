import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodico } from "./api";
import type { Conectividade } from "./tipos";
import { Copias, VisaoGeral } from "./componentes/VisaoGeral";
import { avisos, aviso } from "./teste/avisos";
import { infraCard, riscosCard, saudeCard } from "./teste/blocos";
import { estadoTeste } from "./teste/dados";
import { marCosta } from "./teste/mar";
import { tempoCard } from "./teste/tempo";
import { posicoes } from "./teste/cabine";
import { acoes, dominios, eventos48h, fontes, gravarVistos, lerVistos, motivos, mudancas, validos, type Cards } from "./visao";

const AGORA = Date.parse("2026-11-10T15:00:00Z");
const p = <T,>(dados: T | null, erro: string | null = null): Periodico<T> => ({ dados, erro, ultimaResposta: null });
const hist = (ponto = { lat: -3.7171, lon: -38.5359 }) => ({ inicio: "2026-11-03T12:00:00-03:00", bloco_h: 3, blocos: 4, ponto,
  niveis: { saude: [0, 1, 1, null], clima: [0, 0, 0, 0] } });

function cards(extra: Partial<Cards> = {}): Cards {
  return { avisos: p(avisos()), tempo: p(tempoCard()), saude: p(saudeCard()), riscos: p(riscosCard()), mar: p(marCosta()),
    infra: p(infraCard()), ...extra };
}

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(hist()), { status: 200 }))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("visão geral: lógica", () => {
  it("motivo ganha camada do mapa só por ligação exata (id do aviso, card de origem ou bloco do backend)", () => {
    const c = {
      avisos: p(avisos()),
      tempestade: p({ cobertura: true, nivel: 2, motivos: ["tempestade a 8 km, chegando"], fonte: "GOES-19 GLM", celulas: [] }),
      riscos: p({ nivel: 1, motivos: ["2 incêndios a 10 km", "rio subindo", "sismo M4,8 a 40 km"], erros: {},
        motivos_bloco: [{ bloco: "fogo", nivel: 1, texto: "2 incêndios a 10 km" }, { bloco: "rios", nivel: 1, texto: "rio subindo" }] }),
      infra: p({ nivel: 1, motivos: ["via interditada a 3 km"], erros: {}, motivos_bloco: [{ bloco: "vias", nivel: 1, texto: "via interditada a 3 km" }] }),
      saude: p({ nivel: 1, motivos: ["dengue em alta"], erros: {} }),
    } as unknown as Cards;
    const m = motivos({ ...estadoTeste(), setores: [] }, c);
    const por = (t: string) => m.find((x) => x.texto === t)!;
    expect(por("Acumulado de Chuva (Perigo Potencial) na sua localização")).toMatchObject({ camada: "avisos", alvo: "a1" });
    expect(por("Tempestade a 8 km, chegando").camada).toBe("tempestade");
    expect(por("2 incêndios a 10 km").camada).toBe("fogo");
    expect(por("Via interditada a 3 km").camada).toBe("vias");
    expect(por("Rio subindo").camada).toBeUndefined();            // bloco sem camada no mapa
    expect(por("Sismo M4,8 a 40 km").camada).toBeUndefined();     // texto fora de motivos_bloco: sem adivinhar pelo texto
    expect(por("Dengue em alta").camada).toBeUndefined();
  });

  it("Ver no mapa de um aviso leva o foco à linha do mapa de situação", async () => {
    const { container } = render(<VisaoGeral estado={estadoTeste()} cards={cards()} ponto={{ lat: -3.72, lon: -38.54 }} />);
    const botao = container.querySelector<HTMLButtonElement>(".vg-avisos .vg-vermapa")!;
    expect(botao.textContent).toBe("Ver no mapa");
    expect(container.querySelector(".vg-brief .vg-vermapa")?.textContent).toBe("Ver no mapa");   // o motivo do aviso também
    await act(async () => { fireEvent.click(botao); });
    const linha = container.querySelector(".vg-sit-foco")!;
    expect(linha.textContent).toMatch(/^Mostrando no mapa: Acumulado de Chuva \(contorno em destaque\)\./);
    expect(document.activeElement).toBe(linha);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Voltar ao quadro" })); });
    expect(container.querySelector(".vg-sit-foco")).toBeNull();
  });

  it("motivos de todos os cards, do mais grave; ações do dia", () => {
    const m = motivos(estadoTeste(), cards());
    expect(m[0]).toMatchObject({ nivel: 3, card: "riscos" });
    expect(m.map((x) => x.card)).toEqual(expect.arrayContaining(["avisos", "clima", "saude", "riscos"]));
    expect(m.find((x) => x.card === "avisos")?.texto).toBe("Acumulado de Chuva (Perigo Potencial) na sua localização");
    expect(motivos({ ...estadoTeste(), setores: [] }, {})).toEqual([]);
    const crise = infraCard({ agua: { ...infraCard().agua!, agregado_pct: 17 } });
    const a = acoes(cards({ infra: p(crise) }));
    expect(a[0].texto).toBe("Água (reservatórios): 17% do volume a até 100 km: risco de racionamento");
    expect(a.length).toBeLessThanOrEqual(3);
  });

  it("próximas 48 h: rajadas, calor, ressaca, aviso com fim e maior preamar", () => {
    const t = tempoCard();
    t.serie = t.serie.map((h, k) => (k === 30 || k === 31 ? { ...h, rajada: 95 } : h));
    const s = saudeCard();
    const ev = eventos48h(cards({ tempo: p(t), saude: p({ ...s, calor: { ...s.calor!, risco: 2, categoria: "alto", dia_sensacao: "2026-11-11" } }),
      avisos: p(avisos({ ativos: [aviso({ fim: "2026-11-11T09:00:00-03:00" })] })) }), AGORA);
    const rot = ev.map((e) => e.rotulo);
    expect(rot).toEqual(expect.arrayContaining(["Aviso de Acumulado de Chuva", "Rajadas", "Calor alto"]));
    expect(ev.find((e) => e.rotulo.startsWith("Aviso"))?.detalhe).toBe("INMET, Perigo Potencial, até qua 09:00"); // sem "·" encadeado
    const raj = ev.find((e) => e.rotulo === "Rajadas")!;
    expect(raj).toMatchObject({ nivel: 2, detalhe: "até 95 km/h", card: "clima" });
    expect(raj.fim! - raj.ini).toBe(3_600_000);                                    // duas horas seguidas = um evento
    expect(ev.find((e) => e.rotulo.startsWith("Aviso"))?.fim).toBe(Date.parse("2026-11-11T09:00:00-03:00"));
    expect(ev.map((e) => e.ini)).toEqual([...ev.map((e) => e.ini)].sort((a, b) => a - b));
    expect(eventos48h({}, AGORA)).toEqual([]);
  });

  it("matriz ordenada pela atenção, com energia amarela por reservatório baixo", () => {
    const e = infraCard().energia!;
    const d = dominios(estadoTeste(), cards({ infra: p(infraCard({ energia: { ...e, ear: { ...e.ear!, pct: 22 } } })) }));
    const niveis = d.map((x) => (x.nivel === null ? -1 : x.nivel));
    expect(niveis).toEqual([...niveis].sort((a, b) => b - a));
    const en = d.find((x) => x.nome === "Energia elétrica")!;
    expect(en).toMatchObject({ nivel: 1, valor: "97%" });
    expect(en.detalhe).toBe("da carga programada (Ceará) · reservatórios 22% (▼5,9 p.p. em 30 dias)");
    const sa = d.find((x) => x.nome === "Saúde")!;
    expect([sa.valor, sa.detalhe]).toEqual(["dengue baixo", "Rt 0,89 · calor moderado"]);
    expect(d.find((x) => x.nome === "Qualidade do ar")?.valor).toBe("53");
  });

  it("saúde das fontes e resposta malformada", () => {
    const s = saudeCard({ erros: { mosquitos: "indisponível (TimeoutError)" } });
    const f = fontes(cards({ saude: p(s), conectividade: p<Conectividade>(null, "HTTP 502") }));
    expect(f.fora).toEqual(["conectividade", "InfoDengue"]);
    expect(f.ok).toBe(f.total - 2);
    const v = validos({ saude: p({} as never), tempo: p(tempoCard()) });
    expect(v.saude?.dados).toBeNull() ;
    expect(v.tempo?.dados).not.toBeNull();
  });

  it("desde a última visita", () => {
    const e = estadoTeste();
    gravarVistos({ ...e, setores: e.setores.map((s) => (s.chave === "saude" ? { ...s, nivel: 0 } : s)) }, AGORA - 3_600_000);
    const ant = lerVistos()!;
    expect(ant.ts).toBe(AGORA - 3_600_000);
    const m = mudancas(ant, { ...e, setores: e.setores.map((s) => (s.chave === "saude" ? { ...s, nivel: 1 } : s)) });
    expect(m).toEqual([{ chave: "saude", titulo: e.setores.find((s) => s.chave === "saude")!.titulo, de: 0, para: 1 }]);
    expect(mudancas(null, e)).toEqual([]);
  });
});

describe("visão geral: tela", () => {
  it("briefing: vários avisos oficiais ficam soltos (nada de grupo fechado), ordenados por nível, e o grupo menor mostra o pior item", () => {
    const quatro = ["Baixa Umidade", "Onda de Calor", "Declínio de Umidade", "Vendaval"].map((evento, i) =>
      aviso({ id: `a${i}`, evento, grau: i === 3 ? 2 : 1, severidade: i === 3 ? "Perigo" : "Perigo Potencial" }));
    const tempo = tempoCard({ nivel: 1, motivos: ["rajada de 60 km/h", "chuva forte às 21:00", "calor de 38 °C"] });   // 3 do mesmo card, nivel 1
    const { container } = render(<VisaoGeral estado={estadoTeste()} cards={cards({ avisos: p(avisos({ ativos: quatro, nivel: 2 })), tempo: p(tempo) })} ponto={null} />);
    const brief = container.querySelector(".vg-brief")!;
    const linhas = [...brief.querySelectorAll(":scope > .vg-motivos > .vg-motivo")];
    // os quatro avisos sao linhas soltas, nao `details`; o de Perigo (nivel 3) vem antes dos de Atencao
    const avs = linhas.filter((l) => l.querySelector(".vg-motivo-lin")?.textContent?.match(/na sua localização/));
    expect(avs).toHaveLength(4);
    expect(avs.every((l) => !l.classList.contains("vg-grupo"))).toBe(true);
    expect(avs[0].textContent).toContain("Vendaval");                        // Alerta antes dos de Atencao
    const ordem = linhas.map((l) => l.classList.contains("n3") ? 3 : l.classList.contains("n2") ? 2 : 1);
    expect(ordem).toEqual([...ordem].sort((x, y) => y - x));                  // do mais grave ao menos, na lista toda
    // o grupo (3 do card Tempo) fica fechado e a linha mostra o primeiro item, nao um titulo generico
    const grupo = brief.querySelector(".vg-grupo summary")!;
    expect(grupo.textContent).toMatch(/Tempo: .+ · \+2 parecido\(s\)$/);
    expect(grupo.textContent).not.toMatch(/3 motivos/);
  });

  it("briefing: o corte de linhas nunca esconde aviso oficial (8 avisos aparecem todos)", () => {
    const oito = Array.from({ length: 8 }, (_, i) => aviso({ id: `a${i}`, evento: `Evento ${i}`, grau: 1 }));
    const { container } = render(<VisaoGeral estado={estadoTeste()} cards={cards({ avisos: p(avisos({ ativos: oito })) })} ponto={null} />);
    const brief = container.querySelector(".vg-brief")!;
    expect(brief.querySelectorAll(".vg-motivo-lin")).toBeTruthy();
    for (let i = 0; i < 8; i++) expect(brief.textContent).toContain(`Evento ${i} (Perigo Potencial) na sua localização`);
  });

  it("entrada animada só na primeira abertura da sessão", () => {
    sessionStorage.clear();
    const um = render(<VisaoGeral estado={estadoTeste()} cards={cards()} ponto={null} />).container;
    expect(um.querySelector(".visao")?.className).toContain("entrada");
    cleanup();
    const dois = render(<VisaoGeral estado={estadoTeste()} cards={cards()} ponto={null} />).container;   // voltou de outro contexto
    expect(dois.querySelector(".visao")?.className).not.toContain("entrada");
  });

  it("resumo no topo, entre o título e a cabine, no Normal e na crise (posição fixa; só a enfase muda)", () => {
    for (const geral of [0, 3] as const) {
      const { container } = render(<VisaoGeral estado={{ ...estadoTeste(), geral }} cards={cards()} ponto={null} />);
      const filhos = [...container.querySelector(".visao")!.children].map((n) => n.tagName === "H2" ? "h2" : n.className.split(" ")[0]);
      expect(filhos.slice(0, 3)).toEqual(["h2", "vg-resumo", "vg-cabine"]);
      expect(container.querySelector(".vg-resumo .vg-res-palavra")?.textContent).toBe(geral === 0 ? "Normal" : "Perigo");
      cleanup();
    }
  });


  it("briefing, matriz com histórico perto do ponto de coleta e fontes", async () => {
    const e = estadoTeste();
    gravarVistos({ ...e, setores: e.setores.map((s) => ({ ...s, nivel: 0 })) }, Date.now() - 2 * 3_600_000);
    const { container } = render(<VisaoGeral estado={e} cards={cards()} ponto={null} />);
    expect(container.querySelector(".vg-brief .amb-tit")?.textContent).toBe("Motivos do nível");
    expect(container.querySelector(".vg-brief .vg-cab .vg-estado")?.textContent).toBe(e.geral === 1 ? "Atenção" : e.geral === 2 ? "Perigo" : "Normal");
    expect(container.querySelector(".vg-brief a")?.getAttribute("href")).toMatch(/^#sec-\d\d$/);
    expect(screen.getByText(/^Desde sua última visita/)).toBeTruthy();
    expect(container.querySelector(".vg-fontes")?.textContent).toMatch(/fontes respondendo/);
    await waitFor(() => expect(container.querySelectorAll(".vg-tira").length).toBe(2));
    expect(container.querySelector(".vg-dom a")?.getAttribute("href")).toMatch(/^#sec-\d\d$/);
    // cabine: tres colunas fixas e, embaixo, matriz, fontes; tendencias e copias so em "ver mais" (recolhido, por ultimo)
    const pos = posicoes(container);
    expect(pos.colunas).toEqual(["vg-col-alertas", "vg-col-agora", "vg-col-vem"]);
    expect(pos.agora[0]).toBe("vg-cards");   // linhas vitais sempre no topo da coluna Agora
    expect(pos.alertas.at(-1)).toBe("vg-status");   // STATUS (ECAM) sempre no fim de Alertas e acoes
    expect(pos.baixo.slice(0, 3)).toEqual(["vg-situacao", "vg-planos", "vg-matriz"]);   // mapa e planos sempre logo abaixo da cabine
    const mais = container.querySelector<HTMLDetailsElement>(".vg-mais");
    if (mais) {
      expect(mais.open).toBe(false);
      expect(pos.baixo.at(-1)).toBe("vg-mais");
    }
  });

  it("longe do ponto de coleta o histórico some com aviso", async () => {
    const { container } = render(<VisaoGeral estado={estadoTeste()} cards={cards()} ponto={{ lat: 38.72, lon: -9.14 }} />);
    await waitFor(() => expect(screen.getByText(/Histórico de 7 dias oculto/)).toBeTruthy());
    expect(container.querySelector(".vg-tira")).toBeNull();
  });
});

describe("visão geral: falhas em cadeia e modos da tela", () => {
  const H = 3_600_000;
  // posicao fixa em qualquer fase (cabine, fase.ts): so a coluna em foco muda; secoes opcionais aparecem no proprio lugar
  const FIXAS = { agora: ["vg-cards"], vem: ["vg-48", "vg-semana"] };
  function energiaEmQueda() {
    const e = infraCard().energia!;
    const serie = Array.from({ length: 13 }, (_, i) => {
      const t = AGORA - (12 - i) * 0.5 * H;
      return { t: new Date(t).toISOString(), verificada: t >= AGORA - 2 * H ? 2340 : 3800, programada: 3900 };
    });
    return { ...e, queda: 2, razao_pct: 60, serie };
  }
  const ioda = p({ regional: [{ nome: "Ceará", estado: "queda", erro: null, sinais: [] }], nivel: 1,
    historico: { bloco_min: 15, desde: new Date(AGORA).toISOString(), destinos: {} } } as unknown as Conectividade);
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AGORA); });
  afterEach(() => vi.useRealTimers());

  it("normal: layout de sempre e uma linha dizendo que não há falha em cadeia", () => {
    const { container } = render(<VisaoGeral estado={{ ...estadoTeste(), geral: 0 }} cards={cards({ avisos: p(avisos({ ativos: [] })) })} ponto={null} />);
    expect(container.querySelector(".visao")?.getAttribute("data-modo")).toBe("normal");
    const pos = posicoes(container);
    expect(pos).toMatchObject({ alertas: ["vg-avisos", "vg-brief", "vg-preparo", "vg-cadeia-vazia", "vg-status"], ...FIXAS, foco: null });
    expect(pos.baixo.slice(0, 3)).toEqual(["vg-situacao", "vg-planos", "vg-matriz"]);   // mapa e planos sempre logo abaixo da cabine
    // sem falha: nenhum procedimento e Status numa linha so
    expect(container.querySelector(".vg-proc")).toBeNull();
    expect(container.querySelector<HTMLDetailsElement>(".vg-planos")?.open).toBe(false);   // no Normal, biblioteca fechada
    expect(container.querySelector(".vg-status.ok .vg-fontes")?.textContent).toMatch(/^Todas as \d+ fontes respondendo; nenhum serviço fora\.$/);
    expect(container.querySelector(".visao")?.getAttribute("data-fase")).toBe("normal");
    expect(screen.getByText("Nenhuma falha em cadeia detectada nas fontes monitoradas.")).toBeTruthy();
  });

  it("atenção: aviso do INMET vira origem, cadeia logo abaixo do briefing e matriz só com o que está fora do normal", () => {
    const { container } = render(<VisaoGeral estado={estadoTeste()} cards={cards()} ponto={null} />);
    expect(container.querySelector(".visao")?.getAttribute("data-modo")).toBe("atencao");
    const pos = posicoes(container);
    expect(pos).toMatchObject({ alertas: ["vg-avisos", "vg-brief", "vg-preparo", "vg-proc", "vg-cadeia", "vg-status"], ...FIXAS, foco: "vg-col-alertas" });
    expect(pos.baixo.slice(0, 3)).toEqual(["vg-situacao", "vg-planos", "vg-matriz"]);   // mapa e planos sempre logo abaixo da cabine
    expect(container.querySelector(".visao")?.getAttribute("data-fase")).toBe("resposta");
    expect([...container.querySelectorAll(".vg-proc-tit")].map((x) => x.textContent)).toEqual(["Procedimento: Chuva forte e alagamento"]);
    expect(container.querySelector(".vg-col.foco .vg-col-foco")?.textContent).toBe("em foco · Resposta");
    expect(container.querySelector(".vg-origem")?.textContent).toContain("Aviso do INMET: Acumulado de Chuva (Perigo Potencial)");
    expect(container.querySelector(".vg-ef .vg-estado")?.textContent).toBe("Provável");
    expect(container.querySelector(".vg-matriz .amb-tit")?.textContent).toBe("Domínios fora do normal");
    expect(container.querySelector(".vg-mostrar")?.textContent).toMatch(/^Mostrar os \d+ normais ou sem dados$/);
    expect(container.querySelector<HTMLElement>(".vg-normais")?.hidden).toBe(true);
  });

  it("crise: energia e internet juntas põem a cadeia no topo, com correlação, ações de Vida e o resto compacto", () => {
    const c = cards({ avisos: p(avisos({ ativos: [] })), infra: p(infraCard({ energia: energiaEmQueda() })), conectividade: ioda });
    const { container } = render(<VisaoGeral estado={{ ...estadoTeste(), geral: 0 }} cards={c} ponto={null} />);
    expect(container.querySelector(".visao")?.getAttribute("data-modo")).toBe("crise");
    // mesma posicao do modo normal: a crise so poe o foco em Alertas e acoes
    const pos = posicoes(container);
    expect(pos).toMatchObject({ alertas: ["vg-avisos", "vg-brief", "vg-preparo", "vg-proc", "vg-cadeia", "vg-status"], ...FIXAS, foco: "vg-col-alertas" });
    expect(pos.baixo.slice(0, 3)).toEqual(["vg-situacao", "vg-planos", "vg-matriz"]);   // mapa e planos sempre logo abaixo da cabine
    // procedimento de Apagao (energia caiu; a internet junto nao pede o de "sem internet"), fechado ate abrir
    expect([...container.querySelectorAll(".vg-proc-tit")].map((x) => x.textContent)).toEqual(["Procedimento: Apagão"]);
    expect(container.querySelector<HTMLDetailsElement>(".vg-proc-item")?.open).toBe(false);
    // plano de Apagao aberto, primeiro, na etapa Agir (os mesmos passos do procedimento)
    const plano = container.querySelector<HTMLDetailsElement>(".vg-planos-lista > .vg-plano")!;
    expect(plano.classList.contains("plano-apagao") && plano.open).toBe(true);
    expect(plano.querySelector(".vg-plano-etapas .ativa")?.textContent).toBe("Agir");
    expect(plano.querySelector(".vg-plano-agora")?.textContent).toBe("acontecendo agora");
    // STATUS: energia fora e as limitacoes da cadeia, sem repetir
    expect(container.querySelector(".vg-status-fora")?.textContent).toMatch(/Energia elétrica: carga em 60% da programada/);
    const lim = [...container.querySelectorAll(".vg-status-lim li")].map((li) => li.textContent);
    expect(lim[0]).toMatch(/Confirmado$/);                       // confirmada primeiro
    expect(lim).toHaveLength(5);                                  // resumo: o resto esta na cadeia, acima
    expect(new Set(lim).size).toBe(lim.length);
    expect(container.querySelector(".vg-status")?.textContent).toMatch(/Mais \d+ em Falhas em cadeia, acima\./);
    expect(screen.getByText("Energia e internet caíram juntas na região: apagão regional provável.")).toBeTruthy();
    expect(container.querySelector(".vg-origem")?.textContent).toContain("Há ~2 h (estimado pela série do ONS)");
    // faixas na ordem de criticidade; Vida primeiro
    expect([...container.querySelectorAll(".vg-faixa h4")].map((h) => h.textContent))
      .toEqual(["Vida e segurança", "Comunicação e serviços", "Mobilidade", "Comida e abastecimento"]);
    expect(container.querySelector(".vg-ef.n1 .vg-estado")?.textContent).toBe("Confirmado");   // celular: internet caiu
    expect(screen.getByText(/^4 h após a queda: faltam ~2 h/)).toBeTruthy();                    // geladeira
    // as acoes de Vida ficam na cadeia e nao se repetem em "O que fazer"
    expect(screen.getAllByText(/^Confira a bateria do aparelho/)).toHaveLength(1);
    expect([...container.querySelectorAll(".vg-acoes li")].some((li) => li.textContent?.includes("Confira a bateria"))).toBe(false);
    // em crise: 2 efeitos por faixa a mostra (o resto atras do botao) e a nota recolhida em "Como ler"
    expect(container.querySelectorAll(".vg-faixa-vida > ul:not([hidden]) > li")).toHaveLength(2);
    expect(container.querySelector<HTMLDetailsElement>("details.vg-cadeia-nota")?.open).toBe(false);
    expect([...container.querySelectorAll(".vg-lista-ev li")].every((li) => !li.textContent?.includes("·"))).toBe(true);
    expect(container.querySelector(".vg-lista-ev")?.classList.contains("visivel")).toBe(true);
    expect(container.querySelector(".vg-trilha")).toBeNull();
    expect(container.querySelector(".vg-matriz .amb-tit")?.textContent).toBe("Domínios fora do normal");   // no lugar, so o anormal
    // a cadeia nao muda o nivel exibido
    expect(container.querySelector(".vg-brief .vg-cab .vg-estado")?.textContent).toBe("Normal");
  });
});

describe("cópias de segurança", () => {
  it("HD em dia, Drive não configurado e HD desconectado", () => {
    const hd = { estado: "ok", mensagem: "", externo: true, marca: true, ultima_copia: "2026-11-12T15:00:00Z", bancos: {} };
    const { container } = render(<Copias b={{ hd, drive: { estado: "nao_configurado", mensagem: "", ultimo_ok: null, ultima_tentativa: null } }} />);
    const itens = [...container.querySelectorAll(".vg-copias > span:not(.fraco)")];
    expect(itens[0].className).toBe("n0");
    expect(itens[0].textContent).toMatch(/^HD externo \d\d\/\d\d/);
    expect(itens[1].textContent).toBe("Google Drive não configurado (sh backup/configurar-drive.sh)");
    cleanup();
    render(<Copias b={{ hd: { ...hd, estado: "sem_hd", mensagem: "HD externo desconectado ou sem a marca SENTINELA_REPLICA" },
      drive: { estado: "sem_hd", mensagem: "marca ausente", ultimo_ok: "2026-11-12T14:00:00Z", ultima_tentativa: null } }} />);
    expect(screen.getByText("HD externo: HD externo desconectado ou sem a marca SENTINELA_REPLICA").className).toBe("n3");
    expect(screen.getByText(/^Google Drive: marca ausente · último envio/)).toBeTruthy();
  });
});
