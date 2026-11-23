// Posicao de cada secao da Visao geral em cabine (fase.ts): colunas fixas e o que fica embaixo.
const nome = (n: Element) => n.className.split(" ").find((k) => k.startsWith("vg-")) ?? n.tagName.toLowerCase();

export function posicoes(c: HTMLElement) {
  const col = (k: string) => [...c.querySelectorAll(`.vg-col-${k} > :not(.vg-col-tit)`)].map(nome);
  return {
    colunas: [...c.querySelectorAll(".vg-cabine > .vg-col")].map((n) => n.className.split(" ")[1]),
    alertas: col("alertas"), agora: col("agora"), vem: col("vem"),
    baixo: [...c.querySelectorAll(".visao > :not(h2):not(.vg-cabine)")].map(nome),
    foco: c.querySelector(".vg-col.foco")?.className.split(" ")[1] ?? null,
  };
}
