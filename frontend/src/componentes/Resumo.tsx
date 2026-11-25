// Resumo no topo da Visao geral: o ponto de leitura unico. Tres celulas, sempre no mesmo lugar em qualquer fase (a fase so
// muda a enfase das colunas, fase.ts): o NIVEL (forma e palavra grandes), o POR QUE (o motivo mais grave) e o PROXIMO (o
// primeiro evento das 48 h e a primeira acao). So le o que o painel ja calcula: nenhuma regra de nivel aqui (AGENTS.md).
// A lista completa de motivos e o "Ciente" dos alarmes ficam no Briefing (ciencia.ts); a barra do topo tem o status.
import { duracao } from "../adiante";
import { IconeNivel } from "../icones";
import { ROTULO, cls, type Estado, type Nivel } from "../tipos";
import { diaHora, type Evento, type Motivo } from "../visao";
import type { TarefaAdiante } from "../adiante";

/** O motivo mais grave (empate: o primeiro, que ja vem na ordem dos contextos). */
export function motivoPrincipal(lista: Motivo[]): Motivo | null {
  return lista.reduce<Motivo | null>((m, x) => (!m || x.nivel > m.nivel ? x : m), null);
}

export function Resumo({ estado, motivos, evento, acao, nAcoes, agora, ancora }: {
  estado: Estado; motivos: Motivo[]; evento: Evento | null; acao: TarefaAdiante | null; nAcoes: number; agora: number;
  ancora: (chave: string) => string | null;
}) {
  const topo = motivoPrincipal(motivos);
  const nome = (k: string) => estado.setores.find((s) => s.chave === k)?.titulo ?? k;
  const linkTopo = topo ? ancora(topo.card) : null;
  const linkAcao = acao ? ancora(acao.card) : null;
  const min = evento ? (evento.ini - agora) / 60_000 : 0;
  return (
    <section className={`vg-resumo ${cls(estado.geral)}`} aria-label="Resumo da situação">
      <div className="vg-res-nivel">
        <IconeNivel nivel={estado.geral} className="vg-res-forma" />
        <span className="vg-res-palavra">{ROTULO[String(estado.geral)]}</span>
      </div>
      <div className="vg-res-porque">
        <h3 className="vg-res-rot">Por quê</h3>
        {topo ? (
          <>
            <p className="vg-res-manchete">{topo.texto}</p>
            <span className="vg-meta">
              <span>{`Fonte: ${topo.fonte}`}</span>
              {linkTopo && <a href={linkTopo}>{`Abrir ${nome(topo.card)}`}</a>}
              {motivos.length > 1 && <span>{`+${motivos.length - 1} motivo(s)`}</span>}
            </span>
          </>
        ) : <p className="vg-res-manchete">{`Nada fora do normal nos ${estado.setores.length} domínios monitorados.`}</p>}
      </div>
      <div className="vg-res-proximo">
        <h3 className="vg-res-rot">Próximo</h3>
        {evento ? (
          <p className="vg-res-item">
            <IconeNivel nivel={evento.nivel as Nivel} />
            <span>{`${evento.rotulo}, ${diaHora(evento.ini)}${min > 0 ? ` (em ${duracao(min)})` : " (agora)"}`}</span>
          </p>
        ) : <p className="vg-res-item vg-res-vazio">Nada relevante previsto nas próximas 48 h.</p>}
        {acao ? (
          <p className="vg-res-item vg-res-acao">
            <span>{acao.texto}</span>
            <span className="vg-meta">
              <span>{acao.de}</span>
              {linkAcao && <a href={linkAcao}>{`Abrir ${nome(acao.card)}`}</a>}
              {nAcoes > 1 && <span>{`+${nAcoes - 1} ação(ões)`}</span>}
            </span>
          </p>
        ) : <p className="vg-res-item vg-res-vazio">Nenhuma ação pedida agora.</p>}
      </div>
    </section>
  );
}
