// Falhas em cadeia na Visao geral: a falha de origem medida, as correlacoes e o que ela costuma provocar,
// agrupado por criticidade (Vida e seguranca primeiro). Efeito deduzido nunca muda o nivel: aparece como "Provavel".
import { Alert, AlertTitle, Button, Chip, Paper } from "@mui/material";
import { useState } from "react";
import { FAIXAS, type Cadeia, type Efeito, type Horizonte, type Modo, type Raiz } from "../cascata";

const POR_FAIXA = { normal: 3, atencao: 3, crise: 2 } as const; // alem disso, um botao mostra o resto (em crise, a tela fica curta)

const hm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
/** Hora, com o dia da semana quando nao e hoje. */
function hora(t: number, agora: number) {
  const mesmoDia = new Date(t).toDateString() === new Date(agora).toDateString();
  return mesmoDia ? hm(t) : `${new Date(t).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")} ${hm(t)}`;
}

/** "45 min", "2 h", "2 h 10" */
export function duracao(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** Texto do horizonte: horario quando conhecido; prazos depois da queda viram contagem regressiva. */
export function quando(h: Horizonte, agora: number) {
  if (h.t == null) return h.rotulo;
  if (h.rotulo === "ao anoitecer" || h.rotulo === "na hora da chuva") return `${h.rotulo}, ${hora(h.t, agora)}`;
  return h.t > agora ? `${h.rotulo}: faltam ~${duracao(h.t - agora)} (${hora(h.t, agora)})` : `${h.rotulo}: prazo passou às ${hora(h.t, agora)}`;
}

function Origem({ r, agora, ancora }: { r: Raiz; agora: number; ancora: (k: string) => string | null }) {
  const link = ancora(r.card);
  const desde = r.inicio != null && r.inicio < agora
    ? r.tipo === "energia" ? `Há ~${duracao(agora - r.inicio)} (estimado pela série do ONS)` : `Desde ${hora(r.inicio, agora)}`
    : null;
  return (
    <li className="vg-origem">
      <span><b>Origem:</b> {r.texto}</span>
      <span className="vg-meta">
        <span>{`Fonte: ${r.fonte}`}</span>{desde && <span>{desde}</span>}{link && <a href={link}>Abrir card</a>}
      </span>
    </li>
  );
}

function ItemEfeito({ e, agora, ancora }: { e: Efeito; agora: number; ancora: (k: string) => string | null }) {
  const link = ancora(e.card);
  const conf = e.estado === "confirmado";
  return (
    <li className={`vg-ef ${conf ? "n1" : "nx"}`}>
      <div className="vg-ef-lin">
        <Chip className="vg-estado" label={conf ? "Confirmado" : "Provável"} color={conf ? "warning" : "default"} />
        <span className="vg-ef-txt">{e.texto}</span>
        <span className="vg-quando-ef">{quando(e.horizonte, agora)}</span>
      </div>
      <div className="vg-ef-acao">{e.acao}</div>
      <span className="vg-meta"><span>{`Base: ${e.base}`}</span>{link && <a href={link}>Abrir card</a>}</span>
    </li>
  );
}

function Faixa({ titulo, chave, lista, agora, ancora, mostrar }: {
  titulo: string; chave: string; lista: Efeito[]; agora: number; ancora: (k: string) => string | null; mostrar: number;
}) {
  const [aberto, setAberto] = useState(false);
  const item = (e: Efeito) => <ItemEfeito key={e.id} e={e} agora={agora} ancora={ancora} />;
  const resto = lista.slice(mostrar);
  return (
    <div className={`vg-faixa vg-faixa-${chave}`} aria-label={titulo}>
      <h4>{titulo}</h4>
      <ul>{lista.slice(0, mostrar).map(item)}</ul>
      {resto.length > 0 && (
        <>
          <ul hidden={!aberto}>{resto.map(item)}</ul>
          <Button size="small" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
            {aberto ? "Mostrar menos" : `Mostrar mais ${resto.length} efeito(s)`}
          </Button>
        </>
      )}
    </div>
  );
}

const NOTA = "Efeitos deduzidos não mudam o nível. Ficam como “Provável” até outra fonte confirmar; a base de cada um é um estudo ou aviso oficial.";

export function FalhasEmCadeia({ cadeia, modo, agora, ancora }: {
  cadeia: Cadeia; modo: Modo; agora: number; ancora: (k: string) => string | null;
}) {
  if (!cadeia.raizes.length) {
    return <div className="vg-cadeia-vazia" aria-label="Falhas em cadeia">Nenhuma falha em cadeia detectada nas fontes monitoradas.</div>;
  }
  return (
    <Paper component="section" className={`vg-cadeia${modo === "crise" ? " crise" : ""}`} aria-label="Falhas em cadeia">
      <div className="vg-cab"><h3 className="amb-tit">Falhas em cadeia</h3></div>
      <ul className="vg-origens">
        {cadeia.raizes.map((r) => <Origem key={r.tipo} r={r} agora={agora} ancora={ancora} />)}
      </ul>
      {cadeia.correlacoes.length > 0 && (
        <Alert severity="warning" icon={false} className="vg-correl" aria-label="Falhas correlacionadas">
          <AlertTitle>Falhas correlacionadas</AlertTitle>
          <ul>{cadeia.correlacoes.map((k) => <li key={k.raizes.join("+")}>{k.texto}</li>)}</ul>
        </Alert>
      )}
      {FAIXAS.map((f) => {
        const lista = cadeia.efeitos.filter((e) => e.faixa === f.chave);
        return lista.length ? <Faixa key={f.chave} titulo={f.titulo} chave={f.chave} lista={lista} agora={agora} ancora={ancora} mostrar={POR_FAIXA[modo]} /> : null;
      })}
      {modo === "crise" ? (
        <details className="vg-cadeia-nota"><summary>Como ler</summary>{NOTA}</details>
      ) : <p className="vg-cadeia-nota">{NOTA}</p>}
    </Paper>
  );
}
