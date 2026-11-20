// Legenda padrao dos mapas: o mesmo simbolo quer dizer a mesma coisa em todos (formas de nivel iguais aos selos).
// So entram os itens das camadas que estao no mapa.
import { IconeNivel } from "../icones";
import type { Nivel } from "../tipos";

export type ItemLegenda =
  | { tipo: "nivel"; nivel: Exclude<Nivel, null>; texto: string }
  | { tipo: "simbolo"; classe: string; texto: string };

export const LEGENDA = {
  niveis: [
    { tipo: "nivel", nivel: 1, texto: "Atenção" }, { tipo: "nivel", nivel: 2, texto: "Alerta" }, { tipo: "nivel", nivel: 3, texto: "Perigo" },
  ] as ItemLegenda[],
  tempestade: { tipo: "simbolo", classe: "l-tempestade", texto: "tempestade (área, trilha e próxima 1 h; tracejada = sem raios, pela nuvem)" } as ItemLegenda,
  alagou: { tipo: "simbolo", classe: "l-alagou", texto: "já alagou (maior = mais vezes; área oficial hachurada)" } as ItemLegenda,
  radar: { tipo: "simbolo", classe: "l-radar", texto: "chuva no radar (fraca → forte)" } as ItemLegenda,
  incendio: { tipo: "simbolo", classe: "l-incendio", texto: "incêndio (24 h; cor pela potência)" } as ItemLegenda,
  sismo: { tipo: "simbolo", classe: "l-sismo", texto: "sismo (tamanho pela magnitude)" } as ItemLegenda,
  via: { tipo: "simbolo", classe: "l-via-leg", texto: "via interditada ou alagada" } as ItemLegenda,
  avisoPrevisto: { tipo: "simbolo", classe: "l-aviso-futuro", texto: "aviso previsto (tracejado)" } as ItemLegenda,
  voce: { tipo: "simbolo", classe: "l-voce", texto: "você" } as ItemLegenda,
  casa: { tipo: "simbolo", classe: "l-casa", texto: "sua casa" } as ItemLegenda,
};

export function LegendaMapa({ itens, nota }: { itens: ItemLegenda[]; nota?: string }) {
  return (
    <div className="leg-mapa" aria-label="Legenda do mapa">
      {itens.map((i) => (
        <span key={i.texto} className="leg-item">
          {i.tipo === "nivel" ? <span className={`leg-nivel n${i.nivel}`}><IconeNivel nivel={i.nivel} /></span> : <i className={`leg-simbolo ${i.classe}`} />}
          {i.texto}
        </span>
      ))}
      {nota && <span className="leg-nota">{nota}</span>}
    </div>
  );
}
