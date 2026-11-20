// Visao geral "adiante": o que vem pela frente para a sua posicao (frontend/src/adiante.ts). Prepare-se (a janela: o que
// fazer antes e ate quando), lista de preparo, o que vem a seguir numa crise, vantagem de hoje e os 7 dias.
// Deduzido nunca muda o nivel: o selo "Prepare-se" usa a cor do acento, nao a de Atencao.
import { Checkbox, Chip, Paper } from "@mui/material";
import { useState } from "react";
import { diaLocal, duracao, gravarFeito, hora, lerFeito, rotuloDia, type Adiante, type DiaSemana, type Sinal, type TarefaAdiante } from "../adiante";
import { cls, type Nivel } from "../tipos";

type Ancora = (k: string) => string | null;

function Porque({ s }: { s: Sinal }) {
  if (!s.porque.length) return null;
  return (
    <details className="vg-porque">
      <summary>{s.correlacoes > 0 ? `Por quê? ${s.correlacoes + 1} fontes cruzadas` : "Por quê?"}</summary>
      <ul>{s.porque.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </details>
  );
}

/** A janela: o primeiro risco previsto que pede acao, com o prazo e o porque. */
export function PrepareSe({ ad, agora, ancora }: { ad: Adiante; agora: number; ancora: Ancora }) {
  const j = ad.janela;
  if (!j) return null;
  const link = ancora(j.card);
  const outros = ad.sinais.filter((s) => s !== j && s.nivel >= 1 && s.horizonte !== "tendencia" && s.t != null && s.t - agora <= 48 * 3_600_000);
  return (
    <Paper component="section" className="vg-prep" aria-label="Prepare-se">
      <div className="vg-cab">
        <Chip className="vg-prep-selo" color="primary" label="Prepare-se" />
        <span className="vg-meta"><span>Previsão, não falha medida: o nível só sobe quando a fonte confirmar</span></span>
      </div>
      <h3 className="vg-prep-tit">{j.titulo}</h3>
      <p className="vg-prep-acao">{j.acao}</p>
      {j.prazo != null && j.prazo > agora && <p className="vg-prep-prazo">{`Você tem ${duracao((j.prazo - agora) / 60_000)}, até ${hora(j.prazo)}.`}</p>}
      <Porque s={j} />
      {outros.length > 0 && (
        <ul className="vg-prep-outros">
          {outros.slice(0, 3).map((s) => (
            <li key={s.id} className={cls(s.nivel as Nivel)}>{s.titulo}{s.correlacoes > 0 && <Chip className="vg-cruzado" label="cruzado" />}</li>
          ))}
        </ul>
      )}
      {link && <a className="vg-prep-link" href={link}>{`Abrir ${j.fonte === "Open-Meteo" ? "a previsão" : "o card"}`}</a>}
    </Paper>
  );
}

/** Tarefas para marcar; ficam so neste navegador (7 dias). Feitas vao para o fim. */
export function ListaPreparo({ tarefas, titulo, agora, ancora, max, classe = "" }: {
  tarefas: TarefaAdiante[]; titulo: string; agora: number; ancora: Ancora; max: number; classe?: string;
}) {
  const [feito, setFeito] = useState<Record<string, number>>(() => lerFeito(agora));
  if (!tarefas.length) return null;
  const alternar = (id: string) => {
    const novo = { ...feito };
    if (novo[id]) delete novo[id]; else novo[id] = Date.now();
    setFeito(novo);
    gravarFeito(novo);
  };
  const lista = tarefas.slice(0, max).map((t, i) => ({ t, i }))
    .sort((a, b) => (feito[a.t.id] ? 1 : 0) - (feito[b.t.id] ? 1 : 0) || a.i - b.i).map((x) => x.t);
  const prazo = (t: TarefaAdiante) => (!t.ate || t.ate <= agora ? "" : t.horizonte === "dias" ? ` · antes de ${rotuloDia(diaLocal(t.ate), agora)}` : ` · até ${hora(t.ate)}`);
  return (
    <Paper component="section" className={`vg-preparo ${classe}`} aria-label={titulo}>
      <h3 className="amb-tit">{titulo}</h3>
      <ul className="vg-tarefas">
        {lista.map((t) => {
          const link = ancora(t.card);
          return (
            <li key={t.id} className={feito[t.id] ? "vg-tarefa feita" : "vg-tarefa"}>
              <Checkbox checked={!!feito[t.id]} onChange={() => alternar(t.id)} slotProps={{ input: { "aria-label": t.texto } }} />
              <span className="vg-tarefa-txt">
                <span className="vg-tarefa-o-que">{t.texto}</span>
                <span className="vg-meta"><span>{`${t.de}${prazo(t)}`}</span>{link && <a href={link}>Abrir</a>}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="vg-meta"><span>Marcar como feito fica só neste navegador.</span></div>
    </Paper>
  );
}

export function SinalCartao({ s, ancora }: { s: Sinal; ancora: Ancora }) {
  const link = ancora(s.card);
  return (
    <li className={`vg-sinal ${cls(s.nivel as Nivel)}`}>
      <span className="vg-sinal-cab"><b>{s.titulo}</b>{s.correlacoes > 0 && <Chip className="vg-cruzado" label="cruzado" />}</span>
      <span className="vg-sinal-acao">{s.acao}</span>
      <span className="vg-meta"><span>{`Fonte: ${s.fonte}`}</span>{link && <a href={link}>Abrir</a>}</span>
      <Porque s={s} />
    </li>
  );
}

/** Numa crise real: o que ela costuma trazer nas proximas horas. */
export function ASeguir({ lista, ancora }: { lista: Sinal[]; ancora: Ancora }) {
  if (!lista.length) return null;
  return (
    <Paper component="section" className="vg-a-seguir" aria-label="O que vem a seguir">
      <h3 className="amb-tit">O que vem a seguir</h3>
      <ul className="vg-sinais">{lista.slice(0, 4).map((s) => <SinalCartao key={s.id} s={s} ancora={ancora} />)}</ul>
    </Paper>
  );
}

/** Dia normal: ate 3 tarefas das tendencias e, recolhido, o que esta mudando devagar. */
export function Vantagem({ ad, agora, ancora }: { ad: Adiante; agora: number; ancora: Ancora }) {
  const tend = ad.sinais.filter((s) => s.horizonte === "tendencia");
  if (!ad.tarefas.length) return null;
  return (
    <div className="vg-vantagem">
      <ListaPreparo tarefas={ad.tarefas} titulo="Vantagem de hoje" agora={agora} ancora={ancora} max={3} classe="vantagem" />
      {tend.length > 0 && (
        <details className="vg-mais">
          <summary>{`O que está mudando devagar (${tend.length})`}</summary>
          <ul className="vg-sinais">{tend.map((s) => <SinalCartao key={s.id} s={s} ancora={ancora} />)}</ul>
        </details>
      )}
    </div>
  );
}

/** Os 7 dias: dia com risco ganha a cor e o que traz escrito (a cor nunca e a unica pista). */
export function Semana({ dias, ancora }: { dias: DiaSemana[]; ancora: Ancora }) {
  if (!dias.length) return null;
  const link = ancora("clima");
  return (
    <Paper component="section" className="vg-semana" aria-label="Próximos 7 dias">
      <div className="vg-cab"><h3 className="amb-tit">Próximos 7 dias</h3>{link && <a className="vg-meta" href={link}>Abrir a previsão</a>}</div>
      <div className="vg-semana-dias">
        {dias.map((d) => (
          <div key={d.dia} className={`vg-sem-dia ${cls(d.nivel as Nivel)}`}
            aria-label={`${d.rotulo}: ${d.condicao ?? ""}, máxima ${d.max ?? "—"}, mínima ${d.min ?? "—"}, chuva ${d.chuva ?? "—"} mm${d.riscos.length ? `; ${d.riscos.join(", ")}` : ""}`}>
            <span className="vg-sem-rot">{d.rotulo}</span>
            <span className="vg-sem-temp">{`${d.max != null ? Math.round(d.max) : "—"}° / ${d.min != null ? Math.round(d.min) : "—"}°`}</span>
            <span className="vg-sem-chuva">{d.chuva != null ? `${Math.round(d.chuva)} mm` : "—"}</span>
            {d.riscos.length > 0 && <span className="vg-sem-risco">{d.riscos.join(", ")}</span>}
          </div>
        ))}
      </div>
    </Paper>
  );
}
