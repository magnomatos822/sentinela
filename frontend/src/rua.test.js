// Modo Rua (crise/public/rua/): contas no aparelho e tela montada so com texto.
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIAS, ORDEM } from "../../crise/public/rua/guias.js";
import { chegada, distanciaKm, escolherDiagnostico, guiasPara, linkSms, luz, minutosAPe, pontoCardeal, pontosEssenciais, rumo, textoSms } from "../../crise/public/rua/logica.js";
import { abrir, derivar, lerOverpass, render } from "../../crise/public/rua/rua.js";

const FORTALEZA = { lat: -3.72, lon: -38.54 };
const min = (ms) => Math.round(ms / 60000);

describe("Modo Rua: contas no aparelho", () => {
  it("distância, rumo e ponto cardeal", () => {
    expect(distanciaKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111.19, 1);
    expect(rumo({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(0, 5);
    expect(rumo({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(90, 5);
    expect(rumo({ lat: 0, lon: 0 }, { lat: -1, lon: -1 })).toBeCloseTo(225, 0);
    expect([0, 44, 46, 90, 180, 270, 359].map(pontoCardeal)).toEqual(["N", "NE", "NE", "L", "S", "O", "N"]);
  });

  it("pôr do sol calculado sem internet bate com o Open-Meteo (±3 min)", () => {
    // referencias do Open-Meteo para 12/11/2026, em UTC
    const casos = [[FORTALEZA, "2026-11-12T08:09Z", "2026-11-12T20:26Z"], [{ lat: 38.72, lon: -9.14 }, "2026-11-12T07:15Z", "2026-11-12T17:25Z"],
      [{ lat: -23.55, lon: -46.63 }, "2026-11-12T08:14Z", "2026-11-12T21:26Z"]];
    for (const [p, nascer, por] of casos) {
      const tarde = luz(p.lat, p.lon, Date.parse(nascer) + 3 * 3600_000);   // de dia: proximo por do sol
      expect(tarde.dia).toBe(true);
      expect(Math.abs(min(tarde.porMs - Date.parse(por)))).toBeLessThanOrEqual(3);
      const noite = luz(p.lat, p.lon, Date.parse(por) + 3600_000);           // 1 h depois: escuro desde o por do sol
      expect(noite.dia).toBe(false);
      expect(Math.abs(min(noite.porMs - Date.parse(por)))).toBeLessThanOrEqual(3);
    }
    expect(luz(89, 0, Date.parse("2026-12-21T12:00Z"))).toBeNull();          // noite polar
  });

  it("tempo a pé comparado com o pôr do sol", () => {
    expect(minutosAPe(4.5)).toBe(78);                                         // ruas nao sao retas: x 1,3
    const agora = Date.parse("2026-11-12T19:00Z");
    expect(chegada(3, { dia: true, porMs: agora + 90 * 60000 }, agora)).toBe("a pé: cerca de 52 min, chega 38 min antes de escurecer");
    expect(chegada(6, { dia: true, porMs: agora + 60 * 60000 }, agora)).toBe("a pé: cerca de 1 h 44, chega 44 min depois de escurecer");
    expect(chegada(1, { dia: false, porMs: agora - 60000 }, agora)).toBe("a pé: cerca de 17 min, já está escuro");
  });

  it("pontos: um de cada tipo primeiro, por distância", () => {
    const pts = [{ tipo: "farmacia", lat: -3.721, lon: -38.54 }, { tipo: "farmacia", lat: -3.722, lon: -38.54 },
      { tipo: "farmacia", lat: -3.723, lon: -38.54 }, { tipo: "policia", lat: -3.75, lon: -38.54 }];
    const r = pontosEssenciais(pts, FORTALEZA, 3);
    expect(r.map((p) => p.tipo)).toEqual(["farmacia", "farmacia", "policia"]);
    expect(r[2].km).toBeCloseTo(3.3, 1);
    expect(Math.round(r[2].graus)).toBe(180);
    // tipo raro a 15 km nao entra so por ser de outro tipo: a vaga fica com o mais perto
    const dup = pontosEssenciais([{ tipo: "hospital", nome: "H", lat: -3.73, lon: -38.54 }, { tipo: "hospital", nome: "H", lat: -3.7305, lon: -38.5405 }], FORTALEZA);
    expect(dup).toHaveLength(1);
    const longe = [...pts, { tipo: "terminal", lat: -3.86, lon: -38.54 }];
    expect(pontosEssenciais(longe, FORTALEZA, 4).map((p) => p.tipo)).toEqual(["farmacia", "farmacia", "farmacia", "policia"]);
  });

  it("guias pelo diagnóstico, anoitecer e falta de rede", () => {
    const agora = Date.parse("2026-11-12T19:00Z");
    expect(guiasPara({ guias: ["apagao"] }, { dia: true, porMs: agora + 30 * 60000 }, agora, true)).toEqual(["apagao", "anoitecer", "sem_sinal"]);
    expect(guiasPara(null, { dia: true, porMs: agora + 3 * 3600_000 }, agora)).toEqual([]);
    expect(ORDEM.every((k) => GUIAS[k].passos.length >= 3)).toBe(true);
  });

  it("SMS com posição de 4 casas e vários números", () => {
    const agora = Date.parse("2026-11-12T21:40Z");
    const t = textoSms("ajuda", { lat: -3.731234, lon: -38.526789 }, agora);
    expect(t).toBe("PRECISO DE AJUDA. Minha posição às 18:40: -3.7312,-38.5268 https://maps.google.com/?q=-3.7312,-38.5268");
    expect(textoSms("bem", null, agora)).toBe("Estou bem. (18:40, sem localização no momento)");
    expect(linkSms(["(85) 99999-0000", "+55 85 98888-1111"], "oi")).toBe("sms:85999990000,+5585988881111?&body=oi");
  });
});

describe("Modo Rua: tela", () => {
  const pacote = JSON.parse(readFileSync(`${process.cwd()}/src/teste/retrato-cifrado.json`, "utf-8"));

  it("abre o retrato com a chave derivada (a mesma de crise.js)", async () => {
    const chave = await derivar("senha-forte-123", pacote, webcrypto);
    expect((await abrir(pacote, chave, webcrypto)).lugar).toBe("Fortaleza (CE)");
    await expect(abrir({ v: 9 }, chave, webcrypto)).rejects.toThrow("formato desconhecido");
  });

  it("monta diagnóstico, luz, casa, pontos, SMS e guias só com texto", () => {
    const agora = Date.parse("2026-11-12T19:30Z");   // 16:30 em Fortaleza
    const r = {
      emergencia: [{ nome: "SAMU", numero: "192" }],
      rua: {
        gerado: "2026-11-12T19:20:00Z", casa: { lat: -3.7171, lon: -38.5359 },
        diagnostico: { situacao: "apagao_regional", frase: "Provável apagão regional.", guias: ["apagao"], fontes_fora: [],
          itens: [{ tipo: "energia", nivel: 2, texto: "Queda repentina de energia em Nordeste", fonte: "ONS", t: "2026-11-12T19:05:00Z" },
            { tipo: "noticia", nivel: 0, texto: "<img src=x onerror=alert(1)>", fonte: "imprensa", manchetes: ["<b>x</b>"] }] },
        pontos: { lista: [{ tipo: "policia", lat: -3.75, lon: -38.54, nome: "2º DP", h24: true, tel: "190" },
          { tipo: "hospital", lat: -3.74, lon: -38.53, nome: "IJF", h24: false, tel: null }] },
      },
    };
    const raiz = document.createElement("div");
    render({ r, pos: FORTALEZA, agora, online: false }, raiz);
    const titulos = [...raiz.querySelectorAll("h2")].map((h) => h.textContent);
    expect(titulos).toEqual(["O que está acontecendo", "Luz do dia", "Casa", "Perto de você", "Avisar", "O que fazer agora"]);
    expect(raiz.querySelector(".frase").textContent).toBe("Provável apagão regional.");
    expect(raiz.querySelector("section").className).toContain("n2");
    expect(raiz.textContent).toContain("Sem internet agora");
    expect(raiz.querySelector("img")).toBeNull();                                         // texto perigoso vira texto
    expect(raiz.textContent).toMatch(/Escurece em 5\d min/);                                  // por do sol 17:26
    expect(raiz.textContent).toMatch(/5\d\d m · NE/);                                     // casa ~560 m a nordeste
    expect([...raiz.querySelectorAll("ul.pontos li")].map((li) => li.textContent.trim())[0]).toMatch(/^↑ 2,5 km Hospital · IJF/);
    expect(raiz.querySelector("ul.pontos a").getAttribute("href")).toBe("tel:190");
    expect(raiz.querySelector("a.botao.perigo").getAttribute("href")).toMatch(/^sms:\?&body=PRECISO%20DE%20AJUDA/);
    const guias = [...raiz.querySelectorAll("details.guia")];
    expect(guias[0].querySelector("summary").textContent).toBe("Apagão");
    expect(guias[0].open).toBe(true);
    expect(guias.find((g) => g.querySelector("summary").textContent.startsWith("Sem internet")).open).toBe(true);
  });

  it("vigia na nuvem: usa o diagnóstico mais novo e diz de onde vem", () => {
    const casa = { gerado: "2026-11-13T09:00:00Z", diagnostico: { situacao: "normal", frase: "Nada.", itens: [], guias: [] } };
    const vigia = { gerado: "2026-11-13T11:37:00Z", diagnostico: { situacao: "apagao_regional", frase: "Provável apagão regional.", itens: [], guias: ["apagao"] } };
    expect(escolherDiagnostico(casa, vigia).origem).toBe("vigia");
    expect(escolherDiagnostico({ ...casa, gerado: "2026-11-13T12:00:00Z" }, vigia).origem).toBe("casa");
    expect(escolherDiagnostico(casa, null).origem).toBe("casa");
    expect(escolherDiagnostico({}, null)).toEqual({ d: null, gerado: null, origem: null });
    const raiz = document.createElement("div");
    render({ r: { rua: casa }, vigia, pos: null, agora: Date.parse("2026-11-13T11:50:00Z") }, raiz);
    expect(raiz.querySelector(".frase").textContent).toBe("Provável apagão regional.");
    expect(raiz.textContent).toContain("Vigia na nuvem de 08:37 (há 13 min)");
    expect(raiz.textContent).toContain("o Sentinela da casa parou de publicar (casa sem luz ou sem internet?). O diagnóstico acima vem do vigia na nuvem.");
    expect(raiz.querySelector("details.guia.destaque summary").textContent).toBe("Apagão");
  });

  it("lê pontos do Overpass (busca perto de você longe de casa)", () => {
    const l = lerOverpass({ elements: [{ lat: 1, lon: 2, tags: { amenity: "fuel", name: "Posto", opening_hours: "24/7" } },
      { center: { lat: 1, lon: 2 }, tags: { public_transport: "station" } }, { lat: 1, lon: 2, tags: { amenity: "bench" } }] });
    expect(l).toEqual([{ tipo: "posto", lat: 1, lon: 2, nome: "Posto", h24: true, tel: null },
      { tipo: "estacao", lat: 1, lon: 2, nome: null, h24: false, tel: null }]);
  });
});
