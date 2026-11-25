// Resumo no topo da Visao geral: o ponto de leitura unico. Tres celulas, sempre no mesmo lugar em qualquer fase (a fase so
// muda a enfase das colunas, fase.ts): o NIVEL (forma e palavra), o POR QUE (ate tres motivos: o mais grave e, no mesmo
// nivel, o que e novo antes do que ja teve ciencia) e o PROXIMO (o primeiro evento das 48 h que nao repete a manchete e a
// primeira acao). So le o que o painel ja calcula: nenhuma regra de nivel aqui (AGENTS.md). A lista completa e o "Ciente"
// dos alarmes ficam no Briefing (ciencia.ts); a barra do topo tem o status e o prazo.
import { alarmes, mesmoAlerta, ordenar, useVersaoCiencia, type Alarme } from "../ciencia";
import { duracao, type TarefaAdiante } from "../adiante";
import { IconeNivel } from "../icones";
import { ROTULO, cls, type Estado, type Nivel } from "../tipos";
import { diaHora, type Evento, type Motivo } from "../visao";

/** Quantos motivos o resumo mostra (o principal, grande, e os outros, compactos). */
export const MOTIVOS_NO_RESUMO = 3;

/** O motivo mais grave; no mesmo nivel, o novo antes do ciente; depois a ordem de origem. */
export function motivoPrincipal(lista: Motivo[], lugar = "minha"): Alarme | null {
  return ordenar(alarmes(lista, lugar))[0] ?? null;
}

/** Rola ate a lista completa de motivos (Briefing) e leva o foco para ela; sem animar com "reduzir movimento". */
function irParaMotivos() {
  const el = document.getElementById("vg-briefing");
  if (!el) return;
  const reduzir = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduzir ? "auto" : "smooth", block: "start" });
  el.focus({ preventScroll: true });
}

export function Resumo({ estado, motivos, lugar = "minha", eventos, acao, nAcoes, agora, ancora }: {
  estado: Estado; motivos: Motivo[]; lugar?: string; eventos: Evento[]; acao: TarefaAdiante | null; nAcoes: number; agora: number;
  ancora: (chave: string) => string | null;
}) {
  useVersaoCiencia();   // quem da ciencia (aqui, no Briefing ou na barra) muda a escolha
  const lista = ordenar(alarmes(motivos, lugar));
  const mostrados = lista.slice(0, MOTIVOS_NO_RESUMO);
  const [topo, ...outros] = mostrados;
  const restam = lista.length - mostrados.length;
  const nome = (k: string) => estado.setores.find((s) => s.chave === k)?.titulo ?? k;
  const linkTopo = topo ? ancora(topo.card) : null;
  const linkAcao = acao ? ancora(acao.card) : null;
  // o proximo evento (menor hora) que nao e o mesmo alerta de um motivo ja mostrado
  const evento = eventos.filter((e) => !mostrados.some((m) => mesmoAlerta(e, m))).reduce<Evento | null>((m, e) => (!m || e.ini < m.ini ? e : m), null);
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
            <p className="vg-res-manchete">
              {topo.estado === "novo" && <span className="vg-novo">novo</span>}
              {topo.texto}
            </p>
            <span className="vg-meta">
              <span>{`Fonte: ${topo.fonte}`}</span>
              {linkTopo && <a href={linkTopo}>{`Abrir ${nome(topo.card)}`}</a>}
            </span>
            {outros.length > 0 && (
              <ul className="vg-res-outros" aria-label="Outros motivos">
                {outros.map((m) => (
                  <li key={m.id} className={`vg-res-outro ${m.estado}`}>
                    <IconeNivel nivel={m.nivel as Nivel} />
                    <span>
                      {m.estado === "novo" && <span className="vg-novo">novo</span>}
                      {m.texto}
                      {ancora(m.card) && <a href={ancora(m.card)!}>{`Abrir ${nome(m.card)}`}</a>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {restam > 0 && <button type="button" className="vg-res-mais" onClick={irParaMotivos}>{`+${restam} motivo(s): ver todos`}</button>}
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
        ) : <p className="vg-res-item vg-res-vazio">Nada mais previsto nas próximas 48 h.</p>}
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
