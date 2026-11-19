import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { deNoticias, resumoNoticias } from "../nivelLocal";
import type { Noticia, NoticiasCard } from "../tipos";
import { PainelNoticias, ha } from "./PainelNoticias";

const AGORA = Date.parse("2026-11-12T15:00:00Z");
const n = (titulo: string, cats: string[], extra: Partial<Noticia> = {}): Noticia => ({
  titulo, fonte: "G1", fontes: ["G1"], link: "https://g1.globo.com/x", data: new Date(AGORA - 2 * 3_600_000).toISOString(), idioma: "pt", categorias: cats, ...extra,
});
const card = (extra: Partial<NoticiasCard> = {}): NoticiasCard => ({
  lat: -3.72, lon: -38.54, janela: "24h", nivel: 0, motivos: [], erros: {}, atualizado: new Date(AGORA).toISOString(),
  cidade: { cobertura: true, lugar: "Fortaleza (CE)", escala: "municipio", itens: [
    n("Mais de 90 bairros de Fortaleza têm abastecimento de água suspenso", ["infraestrutura"]),
    n("Ceará registra chuva; Fortaleza tem alagamento", ["clima"], { fonte: "O POVO", fontes: ["O POVO"] }),
    n("Complexo Cultural é inaugurado em Fortaleza", [], { link: "javascript:alert(1)" })] },
  pais: { cobertura: true, pais: "Brasil", itens: [n("Inflação sobe 0,14% em outubro", [], { fonte: "CNN Brasil", fontes: ["CNN Brasil"] })] },
  mundo: { falhas: ["DW (TimeoutError)"], itens: [n("Millions join Spain's general strike", ["social"], { fonte: "BBC World", fontes: ["BBC World", "DW", "The Guardian"], idioma: "en" })] },
  linha: Array.from({ length: 8 }, (_, i) => ({ t: new Date(AGORA - (8 - i) * 6 * 3_600_000).toISOString(), crise: i === 7 ? 3 : i % 2 })),
  por_categoria: { infraestrutura: 1, clima: 1, social: 1 },
  ...extra,
});

afterEach(cleanup);

describe("PainelNoticias", () => {
  it("seções, chips com texto, várias fontes, idioma e link perigoso como texto", () => {
    const { container } = render(<PainelNoticias dados={card()} erro={null} detalhes={[]} />);
    expect([...container.querySelectorAll(".amb-tit")].map((t) => t.textContent)).toEqual(
      ["Sua cidade: notícias que citam Fortaleza (CE)", "Mundo: sinais de crise", "Brasil: manchetes", "Fontes e método"]);
    const itens = [...container.querySelectorAll(".not-item")];
    expect(itens[0].querySelector(".not-chip")?.textContent).toBe("infraestrutura");
    expect([...itens[0].querySelector(".not-meta")!.children].map((x) => x.textContent)).toEqual(["G1", "há 2 h"]);
    expect(itens[0].querySelector(".not-chip")?.className).toContain("MuiChip-colorDefault");  // categoria neutra: cor so para estado
    expect(itens[2].className).not.toContain("crise");
    expect(itens[2].querySelector("a")).toBeNull();                                   // javascript: nao vira link
    expect(screen.getByText("Também em 2 veículo(s): DW, The Guardian")).toBeTruthy();
    expect(screen.getByText("EN")).toBeTruthy();
    expect(screen.getByText("Sem resposta: DW (TimeoutError)")).toBeTruthy();
    expect(container.querySelector(".barras")?.getAttribute("aria-label")).toBe("Notícias da sua cidade com sinal de crise: 6 em 48 h");
  });

  it("filtro por categoria vale para todas as seções", () => {
    const { container } = render(<PainelNoticias dados={card()} erro={null} detalhes={[]} />);
    expect([...container.querySelectorAll(".not-filtros button")].map((b) => b.textContent)).toEqual(
      ["todas", "clima/desastre 1", "infraestrutura 1", "agitação social 1"]);
    fireEvent.click(screen.getByText("clima/desastre 1"));
    expect([...container.querySelectorAll(".not-item .not-tit")].map((t) => t.textContent)).toEqual(["clima/desastreCeará registra chuva; Fortaleza tem alagamento"]);
    expect(screen.getAllByText("Nada de clima/desastre aqui.").length).toBe(2);       // mundo e pais sem clima
    fireEvent.click(screen.getByText("todas"));
    expect(container.querySelectorAll(".not-item").length).toBe(5);
  });

  it("fora do Brasil, sem cobertura e fonte com erro; resumo e nível informativo", () => {
    render(<PainelNoticias dados={card({ cidade: { cobertura: true, lugar: "Lisboa", escala: "estado", itens: [] }, mundo: null,
      erros: { mundo: "indisponível (RuntimeError)" } })} erro={null} detalhes={[]} />);
    expect(screen.getByText("Nenhuma notícia citando Lisboa nas últimas 48 h.")).toBeTruthy();
    expect(screen.getByText(/^Fora do Brasil a busca usa o estado/)).toBeTruthy();
    expect(screen.getByText("Fonte indisponível (RuntimeError)")).toBeTruthy();
    expect(resumoNoticias(card())).toBe("Fortaleza (CE): 3 notícia(s), 2 com sinal de crise · mundo: 1 sinal(is) de crise");
    expect(deNoticias(card())).toEqual({ nivel: 0, resumo: "Fortaleza (CE): 3 notícia(s), 2 com sinal de crise · mundo: 1 sinal(is) de crise" });
    expect([ha(null, AGORA), ha(new Date(AGORA - 25 * 60_000).toISOString(), AGORA), ha(new Date(AGORA - 50 * 3_600_000).toISOString(), AGORA)])
      .toEqual(["sem data", "há 25 min", "há 2 dias"]);
  });
});

describe("ataques/desordem e protesto violento na cidade", () => {
  it("chips próprios e essas manchetes primeiro na lista da cidade; o resto mantém a ordem", async () => {
    const { CATEGORIAS, ordenarCidade } = await import("./PainelNoticias");
    expect(CATEGORIAS.desordem).toBe("ataques/desordem");
    expect(CATEGORIAS.protesto_violento).toBe("protesto violento");
    const n = (titulo: string, categorias: string[]) => ({ titulo, categorias, fonte: "G1", fontes: ["G1"], data: null, link: null, idioma: "pt" });
    const lista = [n("Feira de livros", []), n("Chuva forte", ["clima"]), n("Ônibus incendiados", ["desordem"]), n("Quebra-quebra", ["protesto_violento"])];
    expect(ordenarCidade(lista as never).map((x) => x.titulo)).toEqual(["Ônibus incendiados", "Quebra-quebra", "Feira de livros", "Chuva forte"]);
  });
});
