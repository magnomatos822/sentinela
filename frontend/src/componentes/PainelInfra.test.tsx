import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProvedorJanela } from "../janela";
import { infraCard, saudeCard } from "../teste/blocos";
import { PainelConectividade } from "./PainelConectividade";
import { BlocoAlimentos, BlocoCabos, BlocoCombustivel, BlocoGps, BlocoQuedas, BlocoRadar, BlocoServicos, BlocoVias, PainelInfra, dataHoraOns, duracao } from "./PainelInfra";
import { servicosEmCrise } from "../servicos";
import type { Combustivel, OcorrenciaVia, QuedaEnergia } from "../tipos";
import { waitFor } from "@testing-library/react";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const comb = (extra: Partial<Combustivel> = {}): Combustivel => ({ cobertura: true, escala: "municipio", lugar: "Fortaleza (CE)", semana: "2026-11-07",
  produtos: [
    { nome: "Gasolina comum", unidade: "R$/l", preco: 6.98, postos: 44, alerta: true, preco_antes: 6.98, variacao_pct: 0, semanas: 3, serie: [] },
    { nome: "Botijão de gás (13 kg)", unidade: "R$/13 kg", preco: 115.8, postos: 21, alerta: true, preco_antes: 104.5, variacao_pct: 10.8, semanas: 3, serie: [] },
    { nome: "Etanol", unidade: "R$/l", preco: 4.93, postos: 47, alerta: false, preco_antes: null, variacao_pct: null, semanas: null, serie: [] }], ...extra });
const alim = { cobertura: true, area: "Fortaleza (CE)", propria: true, acumulado_12m: 5.51,
  meses: [{ mes: "202609", nome: "setembro 2026", variacao: 0.4 }, { mes: "202610", nome: "outubro 2026", variacao: 0.95 }],
  ultimo: { mes: "202610", nome: "outubro 2026", variacao: 0.95 } };

describe("Combustível, alimentos e abastecimento", () => {
  it("combustível com alta marcada, estado quando o município não é pesquisado e fora do Brasil", () => {
    const { container } = render(<BlocoCombustivel c={comb()} />);
    const linhas = [...container.querySelectorAll(".tab-comb")].map((l) => l.textContent);
    expect([...container.querySelectorAll("thead th")].map((h) => h.textContent)).toEqual(["Produto", "Preço", "3 sem.", "Postos"]);
    expect(linhas).toEqual(["Gasolina comumR$ 6,980,0%44", "Botijão de gás (13 kg)R$ 115,80+10,8%21", "EtanolR$ 4,93—47"]);
    expect(container.querySelectorAll(".tab-comb")[1].querySelector(".var-queda")).toBeTruthy();
    cleanup();
    render(<BlocoCombustivel c={comb({ escala: "estado", lugar: "Pará" })} />);
    expect(screen.getByText(/^Pará \(seu município não é pesquisado: média do estado\)/)).toBeTruthy();
    cleanup();
    render(<BlocoCombustivel c={{ cobertura: false }} />);
    expect(screen.getByText("Fonte não cobre sua região: a ANP pesquisa só o Brasil.")).toBeTruthy();
  });

  it("alimentos com barras e quadro de serviços com as linhas novas", () => {
    const { container } = render(<BlocoAlimentos a={alim} />);
    expect(screen.getByText("+0,9%")).toBeTruthy();
    expect(container.querySelectorAll(".ipca-barras span").length).toBe(2);
    const l = servicosEmCrise(infraCard({ combustivel: comb(), alimentos: alim }), null, null);
    expect(l.find((x) => x.servico === "Combustível")).toMatchObject({ estado: "n1", texto: "botijão de gás (13 kg) +11% em 3 semanas: pressão no abastecimento" });
    expect(l.find((x) => x.servico === "Preço dos alimentos")?.texto).toBe("+0,95% em outubro 2026 · 5,5% em 12 meses (Fortaleza (CE))");
  });

  it("abastecimento perto: contagem, mais próximos e erro do OpenStreetMap", async () => {
    const resp = { raio_km: 3, erro: null, contagem: { supermercado: 46, farmacia: 78, posto: 57, hospital: 4 },
      proximos: { supermercado: [{ nome: "Mercado A", km: 0.6, lat: 0, lon: 0, horario: "Mo-Su 07:00-22:00" }], farmacia: [{ nome: null, km: 0.3, lat: 0, lon: 0, horario: null }] } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(resp), { status: 200 })));
    const { container } = render(<BlocoServicos centro={{ lat: -3.72, lon: -38.54 }} />);
    await waitFor(() => expect(container.querySelectorAll(".serv-cont .mar-val").length).toBe(4));
    expect([...container.querySelectorAll(".serv-cont .mar-val")].map((x) => x.textContent)).toEqual(["46", "78", "57", "4"]);
    expect([...container.querySelectorAll(".tab-estoque")].map((x) => x.textContent)).toEqual(
      ["Mercado AsupermercadoMo-Su 07:00-22:000,6 km", "Farmácia sem nomefarmáciahorário não cadastrado0,3 km"]);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...resp, contagem: {}, proximos: {}, erro: "OpenStreetMap indisponível (TimeoutError)" }), { status: 200 })));
    render(<BlocoServicos centro={{ lat: -3.72, lon: -38.54 }} />);
    await waitFor(() => expect(screen.getByText(/^OpenStreetMap indisponível \(TimeoutError\)\. O servidor público/)).toBeTruthy());
  });
});

describe("PainelInfra", () => {
  it("energia com gráfico e energia armazenada; água com agregado e medição antiga marcada", () => {
    const { container } = render(<ProvedorJanela><PainelInfra dados={infraCard()} erro={null} /></ProvedorJanela>);
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      ["Energia elétrica (ONS)", "Água: reservatórios (ANA)", "Combustível (ANP)", "Preço dos alimentos (IBGE)", "Vias e trânsito (TomTom)",
        "Abastecimento perto de você", "Fontes e método"]);
    expect(screen.getByText("97%")).toBeTruthy();
    expect(screen.getByText("Ceará: 3.823 MW verificados")).toBeTruthy();
    expect(screen.getByText("3.931 MW programados")).toBeTruthy();
    expect(screen.getByText(/^Carga \(MW\): 24 h atrás/)).toBeTruthy();
    expect(container.querySelector(".amb-txt b")?.textContent).toBe("60%");
    expect(screen.getByText(/−?-5,9 p\.p\. em 30 dias/)).toBeTruthy();
    expect(screen.getByText("57%")).toBeTruthy();
    const linhas = [...container.querySelectorAll(".tab-estoque")].map((l) => l.textContent);
    expect(linhas[0]).toBe("Pacoti61%-2,730 km380 hm³10/11/2026");
    expect(linhas[1]).toContain("15%—");                                      // sem medicao 30 dias antes
    expect(screen.getByText("do volume, 3 reservatório(s) a até 100 km · -3,2 p.p. em 30 dias")).toBeTruthy();
    expect(screen.getByText(/^Volume dos reservatórios perto \(%\): últimos 30 dias/)).toBeTruthy();
    expect(container.querySelectorAll(".tab-estoque")[1].querySelector(".var-queda")?.textContent).toBe("15%");
    expect(linhas[2]).toContain("antiga: 01/03/2025");
    expect(screen.getByText(/1 com medição antiga ficam fora/)).toBeTruthy();
  });

  it("queda, subsistema, ONS parado, cópia da ANA e fora do Brasil", () => {
    const b = infraCard();
    const d = infraCard({ nivel: 2, motivos: ["carga de energia (Nordeste) em 64% da programada, queda repentina: possível apagão regional (ONS)"],
      energia: { ...b.energia!, area: "NE", area_nome: "Nordeste", uf: "PE", por_subsistema: true, queda: 2, razao_pct: 64, parado: true, atraso_h: 3 },
      agua: { ...b.agua!, copia_de: "2026-11-10T12:00:00+00:00" } });
    const { container } = render(<ProvedorJanela><PainelInfra dados={d} erro={null} /></ProvedorJanela>);
    expect(container.querySelector(".diagnostico")?.className).toContain("n2");
    expect(container.querySelector(".saude-nivel")?.textContent).toBe("Queda repentina");
    expect(screen.getByText("O ONS não publica série da sua UF (PE): mostra o subsistema Nordeste.")).toBeTruthy();
    expect(screen.getByText("ONS sem atualizar há 3 h.")).toBeTruthy();
    expect(screen.getByText(/^A ANA não respondeu agora: mostrando a última série guardada/)).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><PainelInfra dados={infraCard({ energia: { cobertura: false }, agua: { cobertura: false } })} erro={null} /></ProvedorJanela>);
    expect(screen.getAllByText("Fonte não cobre sua região: ONS e ANA cobrem só o Brasil.").length).toBe(2);
    cleanup();
    render(<ProvedorJanela><PainelInfra dados={infraCard({ energia: null, erros: { energia: "indisponível (TimeoutError)" } })} erro={null} /></ProvedorJanela>);
    expect(screen.getByText("Fonte indisponível (TimeoutError)")).toBeTruthy();
  });

  it("água: fora da rede com fonte diz quais sistemas ficaram sem dado; reservatório sem resposta é contado", () => {
    const b = infraCard();
    render(<ProvedorJanela><PainelInfra dados={infraCard({ agua: { ...b.agua!, total: 0, reservatorios: [], agregado_pct: null, serie: [] } })} erro={null} /></ProvedorJanela>);
    expect(screen.getByText("Nenhum reservatório do monitoramento da ANA (Nordeste e semiárido) a até 100 km. "
      + "Usinas do SIN e Sistema Cantareira estão sem fonte aberta da ANA funcionando desde novembro de 2026.")).toBeTruthy();
    cleanup();
    render(<ProvedorJanela><PainelInfra dados={infraCard({ agua: { ...b.agua!, falhas: 2 } })} erro={null} /></ProvedorJanela>);
    expect(screen.getByText("2 reservatório(s) sem resposta da ANA agora e sem cópia guardada.")).toBeTruthy();
  });

  it("card de conectividade abre com os serviços essenciais e link para o card de origem", () => {
    const { container } = render(<ProvedorJanela>
      <PainelConectividade dados={null} erro={null} detalhes={[]} infra={infraCard()} saude={saudeCard()} ancora={(k) => (k === "saude" ? "#sec-05" : null)} />
    </ProvedorJanela>);
    const itens = [...container.querySelectorAll(".saude-hoje li")];
    expect(itens.map((l) => l.querySelector("b")?.textContent)).toEqual(["Energia elétrica", "Água (reservatórios)", "Internet na sua região", "Farmácia municipal (SUS)"]);
    expect(itens[3].querySelector("a")?.getAttribute("href")).toBe("#sec-05");
    expect(itens[2].className).toContain("nx");                      // sem medida de conectividade ainda
    expect(screen.getByText("Internet")).toBeTruthy();
  });
});

const oc = (extra: Partial<OcorrenciaVia>): OcorrenciaVia => ({ tipo: "via interditada", categoria: 8, descricao: "Encerrado/a", de: "Rua A", para: "Rua B",
  vias: [], atraso_s: null, gravidade: 4, inicio: null, horas: 1, nova: true, dois_sentidos: true, km: 0.7, linha: [[-3.72, -38.53], [-3.721, -38.531]], ...extra });

describe("Vias e trânsito", () => {
  it("interdições novas, alagamento em destaque, congestionamento só no mapa e sem chave", () => {
    const v = { ativo: true, raio_km: 10, total: 4, interdicoes_novas: 1, alagamentos: 1,
      por_tipo: { "via interditada": 2, alagamento: 1, congestionamento: 1 },
      lista: [oc({ tipo: "alagamento", categoria: 11, de: "Av Beira Mar", para: "Rua Z", nova: false, dois_sentidos: false, km: 2 }),
        oc({}), oc({ de: "Obra G", para: "Obra H", nova: false, horas: 480, dois_sentidos: false, km: 3 }),
        oc({ tipo: "congestionamento", categoria: 6, de: "Av X", para: "Av Y", nova: false, km: 0.3 })] };
    const { container } = render(<BlocoVias v={v} centro={{ lat: -3.72, lon: -38.54 }} />);
    expect(container.querySelector(".aqi-num")?.className).toContain("var-baixa");                 // alagamento pesa
    const linhas = [...container.querySelectorAll(".tab-emb")].map((l) => l.textContent);
    expect(linhas).toEqual(["alagamentoAv Beira Mar → Rua Zhá 1 h2,0 km", "via interditada (nova)Rua A → Rua Bdois sentidos, há 1 h0,7 km",
      "via interditadaObra G → Obra Hhá 20 dias3,0 km"]);                                           // congestionamento fica so no mapa
    expect(container.querySelector(".mapa-emb")?.getAttribute("aria-label")).toBe("Mapa de trânsito: 4 ocorrência(s) a até 10 km");
    const l = servicosEmCrise(infraCard({ vias: v }), null, null).find((x) => x.servico === "Vias e trânsito");
    expect(l).toMatchObject({ estado: "n1", texto: "1 alagamento(s) · 1 interdição(ões) nova(s) em 6 h · 2 interditada(s) no total a até 10 km" });
    cleanup();
    render(<BlocoVias v={{ ativo: false }} centro={{ lat: 0, lon: 0 }} />);
    expect(screen.getByText("Fonte não configurada nesta instalação.")).toBeTruthy(); // sem chave nem .env na tela
  });
});

describe("Quedas de internet (Cloudflare Radar)", () => {
  const agora = Date.parse("2026-11-13T19:30:00Z");
  const g = Array.from({ length: 6 }, (_, i) => ({ t: new Date(agora - (6 - i) * 3600_000).toISOString(), v: 0.8, normal: 0.82 }));
  it("estado normal, operadoras e a sua internet em destaque", () => {
    render(<ProvedorJanela><BlocoRadar agora={agora} r={{ ativo: true, cobertura: true, estado: "Ceará", limiar: 0.7, horas: 2,
      estado_trafego: { razao: 0.97, horas_abaixo: 0, queda: false, desde: null, ultima_hora: g[5].t, pior_7d: 0.96, grafico: g },
      operadoras: [{ asn: 28126, nome: "BRISANET SERVICOS DE TELECOMUNICACOES S.A", fatia: 20.6, casa: true, razao: 0.5, queda: true, horas_abaixo: 2, pior_7d: 0.5 },
        { asn: 26599, nome: "TELEFÔNICA BRASIL S.A", fatia: 4.8, casa: false, razao: 1.01, queda: false, horas_abaixo: 0, pior_7d: 0.9 }],
      alertas: [{ tipo: "queda", inicio: "2026-11-13T17:00:00Z", fim: null, ativa: true, causa: "POWER_OUTAGE", sua_operadora: true }] }} /></ProvedorJanela>);
    expect(screen.getByText("97%")).toBeTruthy();
    expect(screen.getByText(/^Brisanet .* \(sua internet\)$/)).toBeTruthy();
    expect(screen.getByText("queda há 2 h")).toBeTruthy();
    expect(screen.getByText(/Queda confirmada \(corte de energia\), desde .*, ativa/)).toBeTruthy();
    expect(screen.getByText(/Atenção com tráfego ≤ 70% do normal por 2 h/)).toBeTruthy();
  });
  it("sem token e fora de cobertura", () => {
    render(<BlocoRadar agora={agora} r={{ ativo: false }} />);
    expect(screen.getByText("Inativo: este servidor não tem o token do Cloudflare Radar.")).toBeTruthy();
    cleanup();
    render(<BlocoRadar agora={agora} r={{ ativo: true, cobertura: false }} />);
    expect(screen.getByText(/Fonte não cobre sua região/)).toBeTruthy();
  });
});

describe("Quedas de energia registradas (ONS)", () => {
  const ev = (extra: Partial<QuedaEnergia>): QuedaEnergia => ({ cod: "1/2026", inicio: "2026-11-09T22:52", ufs: ["CE"], mw: 54, mw_uf: 54,
    minutos: 55, mwh: 49.5, agentes: ["ENEL CEARÁ"], rede_basica: false, ...extra });

  it("formata data sem converter fuso e duração", () => {
    expect(dataHoraOns("2026-11-26T16:35")).toBe("26/11/2026 16:35");
    expect([duracao(0), duracao(17), duracao(60), duracao(236)]).toEqual(["< 1 min", "17 min", "1 h", "3 h 56"]);
  });

  it("estado com falha em vários estados, região e país fechados, cópia e fora do Brasil", () => {
    const { container } = render(<BlocoQuedas q={{ cobertura: true, uf: "CE", uf_nome: "Ceará", subsistema: "Nordeste",
      ultimo_registro: "2026-11-26T16:35", copia_de: null, dias: { estado: 365, regiao: 90, pais: 365 }, n_12m: 2, media_anterior: 12.2, anos_media: 5,
      estado: [ev({}), ev({ cod: "2/2026", inicio: "2026-10-30T09:48", ufs: ["CE", "RN"], mw: 34.8, mw_uf: 22.8, minutos: 17,
        agentes: ["ENEL CEARÁ", "NEOENERGIA COSERN"] })], estado_total: 2,
      maiores: [ev({ cod: "0176/2026", inicio: "2025-10-14T00:32", ufs: ["AC", "AL", "AM", "BA", "CE", "SP", "RJ"], mw: 8187, mw_uf: 1000, minutos: 120 })],
      regiao: [ev({ cod: "3/2026", ufs: ["BA"], mw_uf: null, agentes: ["NEOENERGIA COELBA"] })], regiao_total: 1,
      pais: [ev({ cod: "7080/2026", inicio: "2026-11-26T16:35", ufs: ["AM", "PA", "RR"], mw: 2193.5, mw_uf: null, minutos: 236, na_regiao: false })], pais_total: 1 }} />);
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText(/média de 12,2 por ano em 5 anos antes/)).toBeTruthy();
    expect(screen.getByText(/Registro do ONS até 26\/11\/2026 16:35/)).toBeTruthy();
    const linhas = [...container.querySelectorAll(".tab-queda")].map((l) => l.textContent);
    expect(linhas[0]).toBe("09/11/2026 22:52CE54 MW55 minEnel Ceará");
    expect(linhas[1]).toBe("30/10/2026 09:48CE, RN23 MW de 35 MW17 minEnel Ceará, Neoenergia Cosern");
    expect(linhas).toContain("14/10/2025 00:32" + "7 estados1.000 MW de 8.187 MW2 hEnel Ceará");
    expect(linhas).toContain("26/11/2026 16:35AM, PA, RR2.194 MW3 h 56Enel Ceará");
    const resumos = [...container.querySelectorAll("details.vg-mais > summary")].map((s) => s.textContent);
    expect(resumos).toEqual(["Maiores quedas em Ceará nos últimos 5 anos", "Na região Nordeste (90 dias, sem atingir Ceará): 1",
      "Falhas que atingiram vários estados no Brasil (12 meses, fora Ceará): 1"]);
    expect(container.querySelector("details[open]")).toBeNull();          // contexto fechado: não ganha cor nem abre
    cleanup();
    render(<BlocoQuedas q={{ cobertura: true, uf: "CE", uf_nome: "Ceará", subsistema: "Nordeste", n_12m: 0, estado: [], regiao: [], pais: [],
      copia_de: "2026-11-27T10:00:00Z" }} />);
    expect(screen.getByText("Nenhuma queda registrada em Ceará nos últimos 12 meses.")).toBeTruthy();
    expect(screen.getByText(/O ONS está fora do ar: mostrando a cópia/)).toBeTruthy();
    cleanup();
    render(<BlocoQuedas q={{ cobertura: false }} />);
    expect(screen.getByText(/Fonte não cobre sua região/)).toBeTruthy();
  });

  it("queda no estado no último dia: bloco com selo de Atenção, aberto, e motivo com link", () => {
    const motivo = "queda de energia de 54 MW em Ceará em 26/11 16:35 (registro do ONS, publicado no dia seguinte)";
    const { container } = render(<ProvedorJanela><PainelInfra erro={null} dados={infraCard({
      quedas: { cobertura: true, uf: "CE", uf_nome: "Ceará", subsistema: "Nordeste", n_12m: 1, estado: [ev({})], recentes: [ev({})], atencao_h: 48, regiao: [], pais: [] },
      nivel: 1, motivos: [motivo], niveis: { quedas: 1 }, motivos_bloco: [{ bloco: "quedas", nivel: 1, texto: motivo }] })} /></ProvedorJanela>);
    const bloco = container.querySelector("#bloco-infra-quedas") as HTMLDetailsElement;
    expect(bloco.open).toBe(true);
    expect(bloco.classList.contains("bloco-anormal")).toBe(true);
    expect(bloco.querySelector(".bloco-selo")?.textContent).toMatch(/Atenção/);
    expect(container.textContent?.toLowerCase()).toContain("queda de energia de 54 mw em ceará em 26/11 16:35");
    expect(screen.getByText(/deixa o card em Atenção por 24 h depois de publicada \(início nas últimas 48 h\)/)).toBeTruthy();
  });

  const gps = { avioes: 13, bons: 10, ruins: 3, ignorados: 1, pct: 15.4, nivel: 2 as const, faixa: "alta" as const, raio_km: 100,
    lista: [{ km: 12, alt: 35000, nacp: 0, id: "TAM3054" }], fontes: ["adsb.lol", "adsb.fi"], falhas: [] };

  it("GPS: porcentagem e faixa do GPSJam, aviões afetados e selo pelo nível do backend", () => {
    const { container } = render(<ProvedorJanela><PainelInfra dados={{ ...infraCard(), gps, niveis: { gps: 2 } }} erro={null} /></ProvedorJanela>);
    const bloco = container.querySelector("#bloco-infra-gps")!;
    expect(bloco.querySelector("summary")?.textContent).toContain("Interferência de GPS (aviões, ADS-B)");
    expect(bloco.classList.contains("bloco-anormal")).toBe(true);
    expect(bloco.querySelector(".aqi-num")?.textContent).toBe("15,4%");
    expect(screen.getByText("Interferência alta")).toBeTruthy();
    expect(screen.getByText("TAM3054: 12 km, 10.668 m, precisão 0 (normal ≥ 8)")).toBeTruthy();
    cleanup();
    render(<BlocoGps g={{ ...gps, avioes: 1, ruins: 0, bons: 1, pct: null, nivel: null, faixa: null, lista: [] }} />);
    expect(screen.getByText("Menos de 2 aviões com ADS-B a até 100 km agora: não dá para avaliar.")).toBeTruthy();
  });

  it("cabos: países ligados em português, ano, previsto e aviso quando a internet cai", () => {
    const c = { raio_km: 300, no_raio: true, em_operacao: 2, pontos: [{ id: "fortaleza-brazil", nome: "Fortaleza, Brazil", pais: "Brazil", km: 4,
      cabos: [{ id: "x", nome: "Cabo X", ano: 2028, planejado: true, paises: [], nacional: true },
        { id: "ellalink", nome: "EllaLink", ano: 2021, planejado: false, paises: ["Cape Verde", "Portugal"], nacional: false }] }] };
    render(<BlocoCabos c={c} quedaInternet />);
    expect(screen.getByText("Fortaleza, Brazil · 4 km")).toBeTruthy();
    expect(screen.getByText("EllaLink (2021): liga a Cabo Verde, Portugal")).toBeTruthy();
    expect(screen.getByText("Cabo X (previsto para 2028): só dentro do país")).toBeTruthy();
    expect(screen.getByText(/^Há queda de tráfego de internet na região agora/)).toBeTruthy();
    cleanup();
    const { container } = render(<ProvedorJanela><PainelInfra dados={{ ...infraCard(), cabos: c }} erro={null} /></ProvedorJanela>);
    expect(container.querySelector("#bloco-infra-cabos")?.classList.contains("bloco-anormal")).toBe(false);   // contexto: sem selo
  });
});
