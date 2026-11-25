// Noticias para a posicao do usuario (GET /api/noticias): sua cidade, seu pais e sinais de crise no mundo.
// Informativo: o card fica VERDE. Categoria e selo neutro com a palavra: cor fica reservada ao estado.
import { Chip } from "@mui/material";
import { useState } from "react";
import type { Detalhe, Noticia, NoticiasCard } from "../tipos";
import { Bloco, Reserva } from "./blocosAmbiente";

export const CATEGORIAS: Record<string, string> = {
  conflito: "conflito/segurança", saude: "saúde/epidemia", clima: "clima/desastre", infraestrutura: "infraestrutura",
  abastecimento: "abastecimento", ciber: "ciber", social: "agitação social", transporte: "transporte parado",
  desordem: "ataques/desordem", protesto_violento: "protesto violento",
};
/** Na lista da cidade, ataques/desordem e protesto violento vem primeiro (o resto mantem a ordem da fonte). */
export const PRIMEIRO_NA_CIDADE = ["desordem", "protesto_violento"];
export const ordenarCidade = (itens: Noticia[]) => [...itens].sort((a, b) =>
  Number(b.categorias.some((c) => PRIMEIRO_NA_CIDADE.includes(c))) - Number(a.categorias.some((c) => PRIMEIRO_NA_CIDADE.includes(c))));
const ORDEM = Object.keys(CATEGORIAS);

/** "há 25 min", "há 3 h", "há 2 dias" (relativo a `agora`). */
export function ha(iso: string | null, agora: number): string {
  if (!iso) return "sem data";
  const min = Math.max(0, Math.round((agora - Date.parse(iso)) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `há ${h} h` : `há ${Math.round(h / 24)} dias`;
}

function Chips({ cats }: { cats: string[] }) {
  return <>{cats.map((c) => <Chip key={c} className={`not-chip cat-n-${c}`} label={CATEGORIAS[c] ?? c} />)}</>;
}

function Item({ n, agora }: { n: Noticia; agora: number }) {
  const link = n.link && /^https?:\/\//i.test(n.link) ? n.link : null;
  return (
    <li className={`not-item${n.categorias.length ? " crise" : ""}`}>
      <div className="not-tit">
        <Chips cats={n.categorias} />
        {link ? <a href={link} target="_blank" rel="noopener noreferrer">{n.titulo}</a> : n.titulo}
      </div>
      <div className="not-meta vg-meta">
        <span>{n.fonte}</span><span>{ha(n.data, agora)}</span>
        {n.fontes.length > 1 && <span>{`Também em ${n.fontes.length - 1} veículo(s): ${n.fontes.slice(1).join(", ")}`}</span>}
        {n.idioma !== "pt" && <span>{n.idioma.toUpperCase()}</span>}
      </div>
    </li>
  );
}

function Lista({ itens, agora, filtro, vazio, max = 10 }: { itens: Noticia[]; agora: number; filtro: string | null; vazio: string; max?: number }) {
  const lista = filtro ? itens.filter((i) => i.categorias.includes(filtro)) : itens;
  if (!lista.length) return <div className="amb-na">{filtro ? `Nada de ${CATEGORIAS[filtro]} aqui.` : vazio}</div>;
  return (
    <>
      <ul className="not-lista">{lista.slice(0, max).map((n, i) => <Item key={`${n.link ?? n.titulo}-${i}`} n={n} agora={agora} />)}</ul>
      {lista.length > max && (
        <details className="amb-mais">
          <summary className="fraco">{`Mais ${lista.length - max} notícia(s)`}</summary>
          <ul className="not-lista">{lista.slice(max).map((n, i) => <Item key={`${n.link ?? n.titulo}-m${i}`} n={n} agora={agora} />)}</ul>
        </details>
      )}
    </>
  );
}

const horaBloco = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const diaBloco = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");

/** Noticias da cidade com sinal de crise por bloco de 6 h nas ultimas 48 h (so a cidade cobre as 48 h por igual). */
export function LinhaCrise({ linha }: { linha: NoticiasCard["linha"] }) {
  const teto = Math.max(1, ...linha.map((b) => b.crise));
  const total = linha.reduce((s, b) => s + b.crise, 0);
  return (
    <div className="barras-dia">
      <div className="grafico-tit">Sua cidade: notícias com sinal de crise, em blocos de 6 h, nas últimas 48 h</div>
      <div className="barras" role="img" aria-label={`Notícias da sua cidade com sinal de crise: ${total} em 48 h`}>
        {linha.map((b, i) => (
          <span key={b.t} title={`${diaBloco(b.t)} ${horaBloco(b.t)}: ${b.crise} manchete(s)`} className={i === linha.length - 1 ? "hoje" : undefined}>
            <i style={{ height: `${b.crise ? Math.max(6, (b.crise / teto) * 100) : 0}%` }} />
            <small>{i % 2 === 0 ? `${diaBloco(b.t)} ${horaBloco(b.t).slice(0, 2)}h` : ""}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

export function PainelNoticias({ dados, erro, detalhes }: { dados: NoticiasCard | null; erro: string | null; detalhes: Detalhe[] }) {
  const [filtro, setFiltro] = useState<string | null>(null);
  if (!dados) return <Reserva erro={erro} detalhes={detalhes} oque="notícias" />;
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  const cats = ORDEM.filter((c) => dados.por_categoria[c]);
  const { cidade: c, pais: p, mundo: m } = dados;
  return (
    <div className="ambiente noticias">
      {cats.length > 0 && (
        <div className="not-filtros" role="group" aria-label="Filtrar por categoria">
          <Chip component="button" className={filtro === null ? "ativo" : undefined} aria-pressed={filtro === null} onClick={() => setFiltro(null)}
            label="todas" color={filtro === null ? "primary" : "default"} variant={filtro === null ? "filled" : "outlined"} />
          {cats.map((k) => (
            <Chip key={k} component="button" className={`cat-n-${k}${filtro === k ? " ativo" : ""}`} aria-pressed={filtro === k}
              onClick={() => setFiltro(filtro === k ? null : k)} label={`${CATEGORIAS[k]} ${dados.por_categoria[k]}`}
              color={filtro === k ? "primary" : "default"} variant={filtro === k ? "filled" : "outlined"} />
          ))}
        </div>
      )}
      {dados.linha.length > 0 && <LinhaCrise linha={dados.linha} />}
      <div className="amb-grade">
        <Bloco titulo={c?.lugar ? `Sua cidade: notícias que citam ${c.lugar}` : "Sua cidade"} erro={e.cidade} classe="largo">
          {c && (c.cobertura
            ? <Lista itens={ordenarCidade(c.itens)} agora={agora} filtro={filtro} vazio={`Nenhuma notícia citando ${c.lugar} nas últimas 48 h.`} />
            : <div className="amb-na">Sem cidade ou estado identificado para este ponto.</div>)}
          {c?.escala === "estado" && <div className="fraco">Fora do Brasil a busca usa o estado/província (sem malha de municípios).</div>}
        </Bloco>
        <Bloco titulo={m ? "Mundo: sinais de crise" : "Mundo"} erro={e.mundo} classe="largo">
          {m && <Lista itens={m.itens} agora={agora} filtro={filtro} vazio="Nenhuma manchete com sinal de crise nos feeds internacionais." max={8} />}
          {m && m.falhas.length > 0 && <div className="fraco">{`Sem resposta: ${m.falhas.join(", ")}`}</div>}
        </Bloco>
        <Bloco titulo={p?.pais ? `${p.pais}: manchetes` : "Seu país"} erro={e.pais} classe="largo">
          {p && (p.cobertura
            ? <Lista itens={p.itens} agora={agora} filtro={filtro} vazio="Sem manchetes da edição do seu país." max={8} />
            : <div className="amb-na">Sem país identificado para este ponto (alto-mar?).</div>)}
        </Bloco>
        <Bloco titulo="Fontes e método" classe="largo" fechado>
        <div className="sub">
        Sua cidade e seu país pelo Google News (edição do seu país); mundo pelos feeds de BBC, Guardian, Al Jazeera, NYT, DW,
        France 24 e Folha. Categorias por palavras-chave (podem errar); a mesma história em vários veículos aparece uma vez.
        Últimas 48 h (limite dos feeds). Informativo: notícias não mudam o nível do painel.
        </div>
        </Bloco>
      </div>
    </div>
  );
}
