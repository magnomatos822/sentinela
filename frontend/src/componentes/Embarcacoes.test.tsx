import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { urlEmbarcacoes } from "../api";
import type { Embarcacao, Embarcacoes } from "../tipos";
import { BlocoEmbarcacoes, ListaEmbarcacoes, situacao } from "./Embarcacoes";

const navio = (extra: Partial<Embarcacao>): Embarcacao => ({
  mmsi: "710000001", nome: "MSC TESTE", categoria: "carga", tipo: 71, lat: -23.99, lon: -46.3, km: 1.1, sog: 12.3, rumo: 200,
  parado: false, status: "navegando (motor)", destino: "BRSSZ", quando: "2026-11-11T23:03:19+00:00", idade_min: 1, socorro: null, ...extra,
});
const dados = (extra: Partial<Embarcacoes> = {}): Embarcacoes => ({
  ativo: true, raio_km: 30, conectado: true, erro: null, minutos_coletando: 12, total: 3,
  por_categoria: { carga: 1, desconhecido: 1, recreio: 1 },
  navios: [navio({ mmsi: "970123456", nome: null, categoria: null, tipo: null, socorro: "AIS-SART (busca e salvamento)", status: "SINAL DE SOCORRO", sog: 0, parado: true, destino: null }),
    navio({}),
    navio({ mmsi: "710000003", nome: "<img src=x onerror=alert(1)>", categoria: "recreio", parado: true, sog: 0, status: null, destino: null, km: 4.2 })],
  ...extra,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Embarcações", () => {
  it("situação: sem chave, coletando, sem receptor e fonte com erro", () => {
    expect(situacao({ ativo: false, raio_km: 30, navios: [] })).toBe("Inativo: defina AISSTREAM_KEY no .env (chave gratuita em aisstream.io).");
    expect(situacao(dados({ navios: [], minutos_coletando: 2 }))).toBe("Coletando há 2 min: embarcações paradas só transmitem a cada ~3 min.");
    expect(situacao(dados({ navios: [], minutos_coletando: 12 }))).toMatch(/^Nenhuma embarcação recebida em 12 min a até 30 km\. Provavelmente nenhum receptor AIS/);
    expect(situacao(dados({ conectado: false, erro: "aisstream: Api Key Is Not Valid" }))).toBe("Fonte aisstream: Api Key Is Not Valid.");
    expect(situacao(dados())).toBeNull();
  });

  it("lista: socorro primeiro e em destaque, tipo escrito, nome perigoso vira texto", () => {
    const { container } = render(<ListaEmbarcacoes dados={dados()} />);
    const linhas = [...container.querySelectorAll(".tab-emb")];
    expect(linhas[0].className).toContain("emb-socorro");
    expect(linhas[0].textContent).toBe("MMSI 970123456SOCORRO: AIS-SART (busca e salvamento)parado · SINAL DE SOCORRO1,1 km");
    expect(linhas[1].textContent).toBe("MSC TESTEcarga12,3 nós · navegando (motor) · → BRSSZ1,1 km");
    expect(linhas[2].querySelector(".tab-nome")?.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("embarcação(ões) a até 30 km · 1 em movimento")).toBeTruthy();
    expect([...container.querySelectorAll(".emb-legenda span")].map((s) => s.textContent)).toEqual(
      ["carga (1)", "tipo ainda desconhecido (1)", "recreio (1)", "▲ em movimento (aponta o rumo) · ● parado"]);
  });

  it("bloco busca a rota com o ponto, desenha o mapa e o aviso quando não há receptor", async () => {
    const pedidos: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => { pedidos.push(u); return new Response(JSON.stringify(dados()), { status: 200 }); }));
    const { container } = render(<BlocoEmbarcacoes centro={{ lat: -23.98, lon: -46.3 }} />);
    await waitFor(() => expect(container.querySelector(".mapa-emb")?.getAttribute("aria-label")).toBe("Mapa de embarcações: 3 a até 30 km"));
    expect(pedidos[0]).toBe(urlEmbarcacoes({ lat: -23.98, lon: -46.3 }));
    await waitFor(() => expect(container.querySelectorAll(".emb-icone").length).toBe(3));   // marcadores chegam depois do mapa
    expect(container.querySelector(".emb-icone.socorro")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(dados({ navios: [], total: 0, por_categoria: {} })), { status: 200 })));
    const r = render(<BlocoEmbarcacoes centro={{ lat: -3.72, lon: -38.5 }} />);
    await waitFor(() => expect(screen.getByText(/^Nenhuma embarcação recebida em 12 min/)).toBeTruthy());
    expect(r.container.querySelector(".mapa-emb")).toBeNull();
  });
});
