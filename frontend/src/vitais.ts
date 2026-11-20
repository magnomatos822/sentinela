// Linhas vitais (FEMA Community Lifelines), em posicao fixa: a situacao lida por funcao da cidade, nao por fonte.
// Junta o que os cards ja calcularam para a posicao (niveis dos setores, servicos essenciais, falhas de origem da cadeia).
// Nao inventa nivel: cada linha leva o pior sinal das suas fontes; sem fonte e dito, nunca vira verde.
import { raizes } from "./cascata";
import { INTERVALO_CARD, frescor, type Frescor } from "./frescor";
import type { NomeIcone } from "./icones";
import { servicosEmCrise, type LinhaServico } from "./servicos";
import type { Estado, Nivel } from "./tipos";
import type { Cards } from "./visao";

export interface LinhaVital {
  chave: string;
  titulo: string;
  icone: NomeIcone;
  nivel: Nivel;
  frase: string;
  card: string | null;      // card onde ver o detalhe
  fontes: string[];
  frescor: Frescor | null;  // o pior entre as fontes da linha
  semFonte?: boolean;       // nao existe fonte publica utilizavel (dito explicitamente)
}

/** Ordem fixa (memoria espacial: a mesma funcao sempre no mesmo lugar). */
export const LINHAS: { chave: string; titulo: string; icone: NomeIcone }[] = [
  { chave: "seguranca", titulo: "Segurança", icone: "escudo" },
  { chave: "alimento", titulo: "Alimento e abrigo", icone: "casa" },
  { chave: "saude", titulo: "Saúde", icone: "hospital" },
  { chave: "energia", titulo: "Energia", icone: "raio" },
  { chave: "comunicacoes", titulo: "Comunicações", icone: "sinal" },
  { chave: "transporte", titulo: "Transporte", icone: "onibus" },
  { chave: "agua", titulo: "Água", icone: "chuva" },
  { chave: "perigosos", titulo: "Produtos perigosos", icone: "atencao" },
];

const NIVEL_ESTADO: Record<string, Nivel> = { n0: 0, n1: 1, n2: 2, n3: 3, nx: null };
const ORDEM_FRESCOR = { sem: 0, vivo: 1, atrasado: 2, velho: 3 } as const;

interface Sinal { nivel: Nivel; frase: string; card: string | null; fonte: string; frescor?: Frescor | null }

/** O pior sinal (nivel mais alto); empate fica com o primeiro. Todos sem dados -> null. */
function pior(sinais: Sinal[]): Sinal | null {
  const com = sinais.filter((s) => s.nivel !== null);
  if (!com.length) return sinais[0] ?? null;
  return com.reduce((a, b) => ((b.nivel as number) > (a.nivel as number) ? b : a));
}

const deServico = (l: LinhaServico | undefined, card: string): Sinal | null =>
  l ? { nivel: NIVEL_ESTADO[l.estado], frase: `${l.servico}: ${l.texto}`, card: l.card ?? card, fonte: l.fonte } : null;

export function linhasVitais(estado: Estado, c: Cards, agora = Date.now()): LinhaVital[] {
  const setor = (k: string) => estado.setores.find((s) => s.chave === k);
  const doSetor = (k: string, fonte: string): Sinal | null => {
    const s = setor(k);
    const p = ({ avisos: c.avisos, riscos: c.riscos, saude: c.saude, clima: c.tempo, economia: c.economia } as Record<string, Cards[keyof Cards]>)[k];
    return s ? { nivel: s.nivel, frase: s.resumo, card: k, fonte,
      frescor: p ? frescor(p as never, INTERVALO_CARD[k] ?? 600_000, agora) : null } : null;
  };
  const serv = servicosEmCrise(c.infra?.dados ?? null, c.conectividade?.dados ?? null, c.saude?.dados ?? null);
  const s = (nome: string) => serv.find((l) => l.servico === nome);
  const fInfra = c.infra ? frescor(c.infra as never, INTERVALO_CARD.conectividade, agora) : null;
  const comInfra = (x: Sinal | null) => (x ? { ...x, frescor: fInfra } : null);
  const rs = raizes(c, agora);
  const raiz = (tipo: string, card: string, fonte: string): Sinal | null => {
    const r = rs.find((x) => x.tipo === tipo);
    return r ? { nivel: 1, frase: r.texto, card, fonte } : null;   // noticia nunca passa de Atencao
  };
  const quebra = c.economia?.dados?.safra?.culturas?.find((x) => x.quebra);

  const fontesDe: Record<string, (Sinal | null)[]> = {
    seguranca: [doSetor("avisos", "avisos oficiais"), doSetor("riscos", "riscos naturais"), raiz("desordem", "noticias", "notícias")],
    alimento: [comInfra(deServico(s("Preço dos alimentos"), "conectividade")),
      quebra ? { nivel: 1, frase: `Quebra de safra: ${quebra.nome.toLowerCase()} ${quebra.variacao_pct != null ? `${quebra.variacao_pct.toFixed(0)}%` : ""}`.trim(), card: "economia", fonte: "IBGE" } : null],
    saude: [doSetor("saude", "card Saúde"), deServico(s("Farmácia municipal (SUS)"), "saude")],
    energia: [comInfra(deServico(s("Energia elétrica"), "conectividade")), comInfra(deServico(s("Combustível"), "conectividade"))],
    comunicacoes: [deServico(s("Internet na sua região"), "conectividade"),
      setor("conectividade") && c.conectividade?.dados ? { nivel: c.conectividade.dados.nivel, frase: c.conectividade.dados.resumo ?? "rede do servidor", card: "conectividade", fonte: "rede do servidor" } : null],
    transporte: [comInfra(deServico(s("Vias e trânsito"), "conectividade")), raiz("transporte", "noticias", "notícias"),
      setor("voos") ? { nivel: setor("voos")!.nivel, frase: setor("voos")!.resumo, card: "voos", fonte: "tráfego aéreo" } : null],
    agua: [comInfra(deServico(s("Água (reservatórios)"), "conectividade"))],
  };

  return LINHAS.map((l) => {
    if (l.chave === "perigosos") {
      return { ...l, nivel: null, frase: "Sem fonte pública utilizável (vazamentos e acidentes químicos não têm dado aberto).",
        card: null, fontes: [], frescor: null, semFonte: true };
    }
    const sinais = (fontesDe[l.chave] ?? []).filter((x): x is Sinal => !!x);
    const p = pior(sinais);
    const fr = sinais.map((x) => x.frescor).filter((x): x is Frescor => !!x)
      .reduce<Frescor | null>((a, b) => (!a || ORDEM_FRESCOR[b.estado] > ORDEM_FRESCOR[a.estado] ? b : a), null);
    return { ...l, nivel: p?.nivel ?? null, frase: p?.frase ?? "Sem dados para este ponto.", card: p?.card ?? null,
      fontes: [...new Set(sinais.map((x) => x.fonte))], frescor: fr };
  });
}
