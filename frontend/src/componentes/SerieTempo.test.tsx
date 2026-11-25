// SerieTempo: curva monotonica propria (sem biblioteca), area, ponto no "agora", pontos no cursor e teclado.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import css from "../tema.css?raw";
import { SerieTempo, curvaMonotona, yNaLinha, type Serie } from "./SerieTempo";

afterEach(cleanup);
const H = 3_600_000;
const T0 = Date.UTC(2026, 10, 25, 12, 0);
const pts = (vs: (number | null)[]) => vs.map((v, i) => ({ t: T0 + i * H, v }));
const serie = (nome: string, classe: string, vs: (number | null)[]): Serie => ({ nome, classe, pontos: pts(vs) });

/** Le o caminho: [ponto inicial, [c1, c2, destino] por segmento]. */
function ler(d: string) {
  const [ini, ...resto] = d.split("C");
  const [mx, my] = ini.slice(1).split(" ").map(Number);
  const segs = resto.map((r) => { const n = r.split(" ").map(Number); return [[n[0], n[1]], [n[2], n[3]], [n[4], n[5]]]; });
  return { inicio: [mx, my], segs };
}

describe("curvaMonotona", () => {
  const P = (ys: number[]) => ys.map((y, i) => ({ x: i * 30, y }));

  it("poucos pontos: 0 e 1 só o início, 2 uma reta; sem pontos, vazio", () => {
    expect(curvaMonotona([])).toBe("");
    expect(curvaMonotona(P([5]))).toBe("M0.0 5.0");
    expect(curvaMonotona(P([5, 9]))).toBe("M0.0 5.0L30.0 9.0");
  });

  it("passa por todos os pontos, com um segmento C por intervalo", () => {
    const { inicio, segs } = ler(curvaMonotona(P([10, 4, 8, 2, 7])));
    expect(inicio).toEqual([0, 10]);
    expect(segs).toHaveLength(4);
    expect(segs.map((s) => s[2])).toEqual([[30, 4], [60, 8], [90, 2], [120, 7]]);
  });

  it("não inventa pico nem vale: pico e vale locais têm tangente zero e nada passa do valor vizinho", () => {
    const ys = [10, 40, 10, 40, 10];                         // zigue-zague
    const { segs } = ler(curvaMonotona(P(ys)));
    segs.forEach((s, i) => {
      const [lo, hi] = [Math.min(ys[i], ys[i + 1]), Math.max(ys[i], ys[i + 1])];
      expect(s[0][1]).toBeGreaterThanOrEqual(lo - 0.05); expect(s[0][1]).toBeLessThanOrEqual(hi + 0.05);
      expect(s[1][1]).toBeGreaterThanOrEqual(lo - 0.05); expect(s[1][1]).toBeLessThanOrEqual(hi + 0.05);
    });
  });

  it("trecho plano continua plano (chuva 0 mm não vira ondinha)", () => {
    const { segs } = ler(curvaMonotona(P([0, 0, 0, 12, 0])));
    expect(segs[0][0][1]).toBe(0); expect(segs[0][1][1]).toBe(0);
    expect(segs[1][0][1]).toBe(0); expect(segs[1][1][1]).toBe(0);
  });
});

describe("yNaLinha (ponto sobre a curva)", () => {
  const r = [0, 30, 60, 90].map((x, i) => ({ x, y: [10, 4, 8, 2][i] }));
  it("nos pontos dá o valor do ponto; fora do trecho, null", () => {
    for (const p of r) { expect(yNaLinha(r, p.x, true)).toBeCloseTo(p.y, 6); expect(yNaLinha(r, p.x, false)).toBeCloseTo(p.y, 6); }
    expect(yNaLinha(r, -1, true)).toBeNull(); expect(yNaLinha(r, 91, true)).toBeNull(); expect(yNaLinha([r[0]], 0, true)).toBeNull();
  });
  it("reta: interpolação linear; curva: entre os dois vizinhos (monotônica)", () => {
    expect(yNaLinha(r, 15, false)).toBeCloseTo(7, 6);
    const v = yNaLinha(r, 15, true)!;
    expect(v).toBeGreaterThanOrEqual(4); expect(v).toBeLessThanOrEqual(10);
  });
  it("coincide com a cúbica que o caminho desenha (mesmas tangentes)", () => {
    const { segs } = ler(curvaMonotona(r));
    const [p0, c1, c2, p1] = [[0, 10], ...segs[0]];
    const u = 0.5, v = 1 - u;
    const bez = (a: number, b: number, c: number, d: number) => v ** 3 * a + 3 * v * v * u * b + 3 * v * u * u * c + u ** 3 * d;
    expect(bez(p0[1], c1[1], c2[1], p1[1])).toBeCloseTo(yNaLinha(r, bez(p0[0], c1[0], c2[0], p1[0]), true)!, 1);
  });
});

describe("SerieTempo (componente)", () => {
  const agora = T0 + 5 * H + 20 * 60_000;                      // 17:20: entre dois pontos
  const duas = [serie("Temperatura", "s-principal", [29, 30, 33, 36, 35, 34, 31, 29]), serie("Sensação", "s-secundaria", [31, 33, 36, 40, 38, 36, 33, 31])];
  const monta = (extra: Partial<Parameters<typeof SerieTempo>[0]> = {}) =>
    render(<SerieTempo titulo="Temperatura (°C)" series={duas} agora={agora} unidade="°C" {...extra} />).container;

  it("área só na primeira série, linhas recortadas no 'agora' e ponto 'agora' em cada série", () => {
    const c = monta();
    expect(c.querySelectorAll("path.area")).toHaveLength(2);                       // passado + previsao da primeira serie
    expect(c.querySelectorAll("g.s-secundaria path.area")).toHaveLength(0);
    expect(c.querySelectorAll("path.passado:not(.area), path.previsao:not(.area)")).toHaveLength(4);   // 2 series x 2
    expect(c.querySelectorAll("clipPath")).toHaveLength(2);
    expect(c.querySelectorAll(".agora-ponto")).toHaveLength(2);
    // passado e previsao sao a mesma curva (juncao lisa)
    const [pas, pre] = [c.querySelector("path.passado:not(.area)")!, c.querySelector("path.previsao:not(.area)")!];
    expect(pas.getAttribute("d")).toBe(pre.getAttribute("d"));
    expect(pas.getAttribute("pathLength")).toBe("1");
  });

  it("curva por padrão; suave={false} volta à linha reta", () => {
    expect(monta().querySelector("path.passado:not(.area)")?.getAttribute("d")).toContain("C");
    cleanup();
    expect(monta({ suave: false }).querySelector("path.passado:not(.area)")?.getAttribute("d")).not.toContain("C");
  });

  it("ids de gradiente e recorte são únicos por gráfico", () => {
    const { container } = render(<><SerieTempo titulo="A" series={duas} agora={agora} unidade="°C" /><SerieTempo titulo="B" series={duas} agora={agora} unidade="°C" /></>);
    const ids = [...container.querySelectorAll("defs [id]")].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(6);
  });

  it("buraco (v null) quebra o trecho e o ponto 'agora' só aparece sobre a linha", () => {
    const c = monta({ series: [serie("T", "s-principal", [29, 30, null, null, null, null, 31, 29])] });
    expect((c.querySelector("path.passado:not(.area)")?.getAttribute("d") ?? "").match(/M/g)).toHaveLength(2);
    expect(c.querySelectorAll(".agora-ponto")).toHaveLength(0);                    // 17:20 cai dentro do buraco
  });

  it("teclado: foca o grupo, anuncia o valor mais perto de agora, setas andam e Esc fecha; cursor com um ponto por série", () => {
    const c = monta();
    const svg = c.querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("group");
    expect(svg.getAttribute("tabindex")).toBe("0");
    expect(svg.getAttribute("aria-label")).toContain("Use as setas");
    expect(c.querySelector(".dica")).toBeNull();
    act(() => svg.focus());
    const dica = () => c.querySelector(".dica")!.textContent ?? "";
    expect(dica()).toContain("14:00");                                                          // instante mais perto de 17:20 UTC (12:00 UTC + 5 h)
    expect(dica()).toContain("Temperatura: 34.0 °C");
    expect(c.querySelectorAll(".ponto-foco")).toHaveLength(2);
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    expect(dica()).toContain("Temperatura: 31.0 °C");                                           // proximo instante
    fireEvent.keyDown(svg, { key: "End" });
    expect(dica()).toContain("16:00");
    fireEvent.keyDown(svg, { key: "ArrowRight" });                                               // no fim: fica
    expect(dica()).toContain("16:00");
    fireEvent.keyDown(svg, { key: "Home" });
    expect(dica()).toContain("09:00");
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    expect(c.querySelector(".dica")).toBeTruthy();
    fireEvent.keyDown(svg, { key: "Escape" });
    expect(c.querySelector(".dica")).toBeNull();
    expect(c.querySelectorAll(".ponto-foco")).toHaveLength(0);
  });

  it("perder o foco fecha o tooltip; sem dados continua mostrando só o texto", () => {
    const c = monta();
    const svg = c.querySelector("svg")!;
    act(() => svg.focus());
    expect(c.querySelector(".dica")).toBeTruthy();
    act(() => svg.blur());
    expect(c.querySelector(".dica")).toBeNull();
    cleanup();
    const vazio = monta({ series: [serie("T", "s-principal", [null, null])], semDados: "Sem ondas aqui." });
    expect(vazio.textContent).toContain("Sem ondas aqui.");
    expect(vazio.querySelector("svg")).toBeNull();
  });
});

describe("movimento do gráfico no CSS", () => {
  it("a linha se desenha uma vez e volta ao estilo normal (backwards): sem dasharray no estado base, nada some com 'reduzir movimento'", () => {
    expect(css).toMatch(/@keyframes desenha\{from\{stroke-dasharray:1;stroke-dashoffset:1\}to\{stroke-dasharray:1;stroke-dashoffset:0\}\}/);
    expect(css).toMatch(/\.serie path\.passado:not\(\.area\),\.serie path\.previsao:not\(\.area\)\{animation:desenha \.7s ease-out backwards\}/);
    expect(css).toMatch(/\.serie path\.area\{animation:aparece \.7s ease-out backwards\}/);
    expect(css).not.toMatch(/\.serie path\.(passado|previsao)[^{]*\{[^}]*stroke-dasharray/);   // so a animacao mexe no dasharray
  });
});
