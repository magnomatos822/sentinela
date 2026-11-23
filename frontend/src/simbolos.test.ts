// Paleta de simbolos dos mapas de risco: o simbolo diz o que e, a forma do nivel (so GDACS) diz quao grave.
import L from "leaflet";
import { describe, expect, it } from "vitest";
import { desenharDesastres, desenharFogo, desenharSismos, iconeRisco } from "./camadas";
import { legendaGdacs } from "./componentes/LegendaMapa";
import { SIMBOLO, SIMBOLO_GDACS, simboloGdacs } from "./simbolos";
import type { Desastre, Incendio, SismosBloco } from "./tipos";

const html = (i: L.DivIcon) => i.options.html as HTMLElement;
const icones = (g: L.LayerGroup) => g.getLayers().map((m) => (m as L.Marker).options.icon as L.DivIcon);
const limites = () => L.latLng(-3.72, -38.54).toBounds(50_000);

describe("paleta de símbolos", () => {
  it("um símbolo diferente por tipo, e código desconhecido cai no genérico", () => {
    expect(new Set(Object.values(SIMBOLO)).size).toBe(Object.keys(SIMBOLO).length);
    expect(SIMBOLO_GDACS).toEqual({ EQ: "sismo", TC: "ciclone", FL: "inundacao", VO: "vulcao", DR: "seca", WF: "fogo", TS: "tsunami" });
    expect([simboloGdacs("XX"), simboloGdacs(undefined), simboloGdacs("TC")]).toEqual(["generico", "generico", "ciclone"]);
  });

  it("marcador: símbolo, selo de nível só quando dado, rótulo como texto (nunca HTML)", () => {
    const sem = html(iconeRisco("sismo"));
    expect(sem.querySelector("svg.simbolo path")?.getAttribute("d")).toBe(SIMBOLO.sismo);
    expect(sem.querySelector(".selo-nivel")).toBeNull();
    const com = html(iconeRisco("ciclone", { nivel: 3, rotulo: "<b>x</b>" }));
    expect(com.querySelector(".selo-nivel")?.className).toBe("selo-nivel n3");
    expect(com.querySelector(".rotulo-risco")?.textContent).toBe("<b>x</b>");    // texto puro
    expect(com.querySelector(".rotulo-risco b")).toBeNull();
    expect(html(iconeRisco("fogo", { nivel: 0 })).querySelector(".selo-nivel")).toBeNull();
  });
});

describe("camadas com a paleta", () => {
  it("GDACS: símbolo do tipo e selo da gravidade oficial", () => {
    const g = L.layerGroup();
    const d = (codigo: string, grau: number): Desastre => ({ titulo: "x", codigo, tipo: "x", alerta: "LARANJA", grau, km: 120, na_area: false,
      seu_pais: true, pais: "Brasil", link: null, data: null, lat: -4, lon: -38 });
    desenharDesastres(g, [d("TC", 2), d("FL", 1), d("ZZ", 0)], limites());
    const ic = icones(g);
    expect(ic.map((i) => i.options.className)).toEqual(["icone-risco risco-ciclone", "icone-risco risco-inundacao", "icone-risco risco-generico"]);
    expect(ic.map((i) => html(i).querySelector(".selo-nivel")?.className ?? null)).toEqual(["selo-nivel n3", "selo-nivel n2", null]);
  });

  it("sismo com rótulo da magnitude e tamanho pela magnitude; incêndio sem depender de cor", () => {
    const g = L.layerGroup();
    const s = (mag: number, horas: number) => ({ mag, lugar: "x", km: 40, lat: -4, lon: -38, quando: "", horas, link: null }) as SismosBloco[number];
    desenharSismos(g, [s(4.8, 3), s(2.5, 100)], limites());
    const [forte, fraco] = icones(g);
    expect(html(forte).querySelector(".rotulo-risco")?.textContent).toBe("M4,8");
    expect(forte.options.className).toBe("icone-risco risco-sismo recente");
    expect((forte.options.iconSize as L.PointTuple)[0]).toBeGreaterThan((fraco.options.iconSize as L.PointTuple)[0]);
    const f = L.layerGroup();
    const inc = (focos: number, frp: number): Incendio => ({ km: 8, lat: -3.9, lon: -38.4, focos, frp, confianca: "nominal" });
    desenharFogo(f, [inc(1, 250), inc(6, 3)], limites());
    const [potente, muitos] = icones(f);
    expect([potente.options.className, muitos.options.className]).toEqual(["icone-risco risco-fogo", "icone-risco risco-fogo"]);   // sem cor por potência
    expect((muitos.options.iconSize as L.PointTuple)[0]).toBeGreaterThan((potente.options.iconSize as L.PointTuple)[0]);   // tamanho = focos
  });

  it("legenda: um item por tipo do GDACS presente, sem repetir sismo e incêndio", () => {
    expect(legendaGdacs(["TC", "EQ", "TC", "WF", "ZZ"], ["sismo", "fogo"]).map((i) => i.texto)).toEqual(["ciclone", "outro evento"]);
    expect(legendaGdacs([])).toEqual([]);
  });
});
