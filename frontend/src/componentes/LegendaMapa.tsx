// Legenda padrao dos mapas: o mesmo simbolo quer dizer a mesma coisa em todos (formas de nivel iguais aos selos).
// So entram os itens das camadas que estao no mapa.
import { IconeNivel } from "../icones";
import { NOME_SIMBOLO, SIMBOLO, simboloGdacs, type NomeSimbolo } from "../simbolos";
import type { Nivel } from "../tipos";

export type ItemLegenda =
  | { tipo: "nivel"; nivel: Exclude<Nivel, null>; texto: string }
  | { tipo: "simbolo"; classe: string; texto: string }
  | { tipo: "risco"; simbolo: NomeSimbolo; texto: string };   // a mesma paleta de simbolos do mapa (simbolos.ts)

export const LEGENDA = {
  niveis: [
    { tipo: "nivel", nivel: 1, texto: "Atenção" }, { tipo: "nivel", nivel: 2, texto: "Alerta" }, { tipo: "nivel", nivel: 3, texto: "Perigo" },
  ] as ItemLegenda[],
  tempestade: { tipo: "simbolo", classe: "l-tempestade", texto: "tempestade (área, trilha e próxima 1 h; tracejada = sem raios, pela nuvem)" } as ItemLegenda,
  alagou: { tipo: "simbolo", classe: "l-alagou", texto: "já alagou (maior = mais vezes; área oficial hachurada)" } as ItemLegenda,
  radar: { tipo: "simbolo", classe: "l-radar", texto: "chuva no radar (fraca → forte)" } as ItemLegenda,
  incendio: { tipo: "risco", simbolo: "fogo", texto: "incêndio (24 h; maior = mais focos)" } as ItemLegenda,
  sismo: { tipo: "risco", simbolo: "sismo", texto: "sismo (maior = mais forte; M = magnitude)" } as ItemLegenda,
  vulcao: { tipo: "risco", simbolo: "vulcao", texto: "vulcão com atividade na semana (relatório Smithsonian/USGS)" } as ItemLegenda,
  via: { tipo: "simbolo", classe: "l-via-leg", texto: "via interditada ou alagada" } as ItemLegenda,
  avisoPrevisto: { tipo: "simbolo", classe: "l-aviso-futuro", texto: "aviso previsto (tracejado)" } as ItemLegenda,
  voce: { tipo: "simbolo", classe: "l-voce", texto: "você" } as ItemLegenda,
  casa: { tipo: "simbolo", classe: "l-casa", texto: "sua casa" } as ItemLegenda,
};

/** Um item de legenda por tipo de evento do GDACS presente no mapa (sem repetir; o sismo e o incendio ja tem o seu). */
export function legendaGdacs(codigos: (string | undefined | null)[], jaTem: NomeSimbolo[] = []): ItemLegenda[] {
  const vistos = new Set<NomeSimbolo>(jaTem);
  const saida: ItemLegenda[] = [];
  for (const c of codigos) {
    const s = simboloGdacs(c);
    if (vistos.has(s)) continue;
    vistos.add(s);
    saida.push({ tipo: "risco", simbolo: s, texto: NOME_SIMBOLO[s] });
  }
  return saida;
}

/** O que esta desenhado mas fora do quadro inicial (mais de MAPA_PERTO_KM do lugar): nada some sem aviso. */
export function ForaDoQuadro({ itens }: { itens: string[] }) {
  return (
    <div className="mapa-fora" role="note">
      {`Fora do quadro: ${itens.join(" · ")}. Afaste o zoom para ver.`}
    </div>
  );
}

export function LegendaMapa({ itens, nota }: { itens: ItemLegenda[]; nota?: string }) {
  return (
    <div className="leg-mapa" aria-label="Legenda do mapa">
      {itens.map((i) => (
        <span key={i.texto} className="leg-item">
          {i.tipo === "nivel" ? <span className={`leg-nivel n${i.nivel}`}><IconeNivel nivel={i.nivel} /></span>
            : i.tipo === "risco" ? (
              <span className="leg-risco"><svg viewBox="0 0 24 24" className="simbolo" aria-hidden="true"><path d={SIMBOLO[i.simbolo]} /></svg></span>
            ) : <i className={`leg-simbolo ${i.classe}`} />}
          {i.texto}
        </span>
      ))}
      {nota && <span className="leg-nota">{nota}</span>}
    </div>
  );
}
