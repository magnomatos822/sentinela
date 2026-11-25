// Barra de status fixa no topo (no lugar da faixa de ameaca): o que um operador olha primeiro, sempre visivel.
// Nivel geral com forma, fase da operacao (fase.ts), alarmes novos, contagem do Prepare-se, lugar e hora, fontes respondendo e conexao.
import { useEffect, useState } from "react";
import { adiante, entradaDosCards, idaParaCasa, luzDosCards, duracao, hora } from "../adiante";
import { cadeias, modoVisao } from "../cascata";
import { lerDiario } from "../ciencia";
import { RECUPERACAO_H, ROTULO_FASE, faseOperacao, type Fase } from "../fase";
import { terminadas } from "../planos";
import { Icone } from "../icones";
import { cls, type Estado, type Ponto } from "../tipos";
import { fontes, validos, type Cards } from "../visao";
import { EstadoChip } from "./Estado";

/** Relogio da barra: re-renderiza a cada 30 s (hora local e contagem do prazo). */
export function useAgora(passoMs = 30_000) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), passoMs);
    return () => clearInterval(t);
  }, [passoMs]);
  return agora;
}

export function BarraStatus({ estado, cards = {}, lugar, lugarChave = "minha", pos = null, casa = null, offline = false, novos = 0, agora: agoraFixo }: {
  estado: Estado; cards?: Cards; lugar: string; lugarChave?: string; pos?: Ponto | null; casa?: Ponto | null; offline?: boolean; novos?: number; agora?: number;
}) {
  const relogio = useAgora();
  const agora = agoraFixo ?? relogio;
  const c = validos(cards);
  const f = fontes(c);
  const fora = estado.setores.filter((s) => (s.nivel ?? 0) > 0).sort((a, b) => (b.nivel ?? 0) - (a.nivel ?? 0));
  // Prepare-se: so quando nao ha Perigo medido (ai a tela ja esta em crise)
  const ad = (estado.geral ?? 0) < 3
    ? adiante({ entrada: entradaDosCards(c), agora, luz: luzDosCards(c, agora), ida: idaParaCasa(pos, casa) }) : null;
  const j = ad?.janela;
  // fase da operacao (faixa mestre): o mesmo calculo da Visao geral (fase.ts)
  const fase = faseOperacao({ geral: estado.geral, modo: modoVisao(estado, cadeias(c, agora)), preparar: ad?.modo === "preparar",
    diario: lerDiario(lugarChave, agora), agora, terminou: terminadas(lugarChave, agora, RECUPERACAO_H).length > 0 });
  // tempestade com raios a caminho (observada) vem antes do Prepare-se (previsao)
  const tp = c.tempestade?.dados;
  const cel = tp?.cobertura ? tp.celulas.find((x) => x.chega) : null;
  const passos = Object.keys(ROTULO_FASE) as Fase[];   // normal > preparacao > resposta > recuperacao: o atual vem cheio
  const temAviso = novos > 0 || !!cel || !!j || offline;
  return (
    <div className={`geral barra-status ${cls(estado.geral)}`} role="status">
      <div className="bs-principal">
        <EstadoChip nivel={estado.geral} grande />
        <span className={`bs-fase fase-${fase}`} title="Fase da operação: muda a ênfase da tela, nunca a posição das seções">
          <span className="bs-passos" aria-hidden="true">{passos.map((p) => <i key={p} className={p === fase ? "atual" : ""} />)}</span>
          {`Fase: ${ROTULO_FASE[fase]}`}
        </span>
        <span className="geral-resumo">
          {fora.length ? `${fora.length} fora do normal: ${fora.map((s) => s.titulo).join(", ")}` : "Todos os domínios dentro do normal"}
        </span>
        <span className="bs-meta">
          <span className="bs-lugar"><Icone nome="local" />{`${lugar} · ${hora(agora)}`}</span>
          <span className={`bs-fontes ${f.fora.length ? "n1" : ""}`} title={f.fora.length ? `Fora do ar: ${f.fora.join(", ")}` : undefined}>
            {`${f.ok}/${f.total} fontes`}
          </span>
        </span>
      </div>
      {temAviso && (
        <div className="bs-avisos">
          {novos > 0 && <a className="bs-novos" href="#sec-00">{`${novos} novo(s)`}</a>}
          {cel && (
            <a className={`bs-tempestade ${cls(tp!.nivel)}`} title={tp!.motivos[0]}
              href={`#${(estado.setores.find((s) => s.chave === "clima")?.codigo ?? "sec-00").toLowerCase()}`}>
              <Icone nome="raio" />
              {cel.eta_min ? `Tempestade: chega em ~${cel.eta_min} min` : "Tempestade sobre você"}
            </a>
          )}
          {j && !cel && (
            <span className="bs-prep" title={j.acao}>
              <Icone nome="relogio" />
              {j.prazo != null && j.prazo > agora ? `${j.titulo} · ${duracao((j.prazo - agora) / 60_000)} para agir` : j.titulo}
            </span>
          )}
          {offline && <span className="bs-offline n1"><Icone nome="sinal" />sem conexão</span>}
        </div>
      )}
    </div>
  );
}
