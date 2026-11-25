// Mapa de riscos naturais: voce no centro, aneis de alcance de cada fonte, sismos, incendios e alertas do GDACS.
import L from "leaflet";
import { useEffect, useRef } from "react";
import { QuadroPerto, desenharDesastres, desenharFogo, desenharSismos, desenharVoce, desenharVulcoes, foraDoQuadro } from "../camadas";
import { ForaDoQuadro, LEGENDA, LegendaMapa, legendaGdacs } from "./LegendaMapa";
import { criarMapa, enquadrar, ll } from "../mapaBase";
import type { RiscosCard } from "../tipos";

export const ANEIS = [
  { km: 25, nome: "incêndios", classe: "anel-fogo" },
  { km: 300, nome: "sismos", classe: "anel-sismo" },
  { km: 500, nome: "GDACS", classe: "anel-gdacs" },
] as const;

// desenhos em camadas.ts (os mesmos do mapa de situacao); reexportados para quem ja importava daqui
export { balao, raioSismo } from "../camadas";

export function MapaRiscos({ dados }: { dados: RiscosCard }) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const camada = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const m = criarMapa(div.current!);
    camada.current = L.layerGroup().addTo(m);
    mapa.current = m;
    return () => {
      m.remove();
      mapa.current = null;
    };
  }, []);

  useEffect(() => {
    const m = mapa.current;
    const g = camada.current;
    if (!m || !g) return;
    g.clearLayers();
    const voce = { lat: dados.lat, lon: dados.lon };
    // sempre no lugar, no anel de 25 km; so o que esta a ate 50 km amplia o quadro (o resto: foraDoQuadro, abaixo do mapa)
    const limites = new QuadroPerto(voce, 25);
    for (const a of ANEIS) {
      if (a.nome === "incêndios" && !dados.fogo?.ativo) continue;
      L.circle(ll(voce), { radius: a.km * 1000, className: `anel-risco ${a.classe}`, interactive: false }).addTo(g);
    }
    desenharDesastres(g, dados.desastres?.perto ?? [], limites);
    desenharSismos(g, dados.sismos ?? [], limites);
    desenharFogo(g, dados.fogo?.incendios ?? [], limites);
    desenharVulcoes(g, dados.vulcoes?.perto ?? [], limites);
    desenharVoce(g, voce);
    enquadrar(m, limites, voce, 9);
  }, [dados]);

  const fora = foraDoQuadro({ centro: { lat: dados.lat, lon: dados.lon }, desastres: dados.desastres?.perto ?? [], sismos: dados.sismos ?? [],
    incendios: dados.fogo?.incendios ?? [], vulcoes: dados.vulcoes?.perto ?? [] });
  const n = (dados.sismos?.length ?? 0) + (dados.fogo?.incendios?.length ?? 0) + (dados.desastres?.perto.length ?? 0) + (dados.vulcoes?.perto.length ?? 0);
  return (
    <div className="mapa-riscos-caixa">
      <div className="mapa mapa-riscos" ref={div} role="region" aria-label={`Mapa de riscos naturais: ${n} ocorrência(s) perto de você`} />
      <LegendaMapa itens={[
        // o simbolo diz o que e; a forma no canto (so GDACS), quao grave
        ...legendaGdacs((dados.desastres?.perto ?? []).filter((d) => d.lat != null).map((d) => d.codigo), ["sismo", ...(dados.fogo?.ativo ? ["fogo" as const] : []), ...(dados.vulcoes?.perto.length ? ["vulcao" as const] : [])]),
        ...((dados.desastres?.perto.length ?? 0) ? LEGENDA.niveis.slice(1) : []), LEGENDA.sismo,
        ...(dados.fogo?.ativo ? [LEGENDA.incendio] : []), ...(dados.vulcoes?.perto.length ? [LEGENDA.vulcao] : []), LEGENDA.voce]}
        nota={`GDACS: o símbolo diz o tipo e a forma no canto, a gravidade (losango = Alerta, octógono = Perigo). Anéis: ${ANEIS.filter((a) => a.nome !== "incêndios" || dados.fogo?.ativo).map((a) => `${a.nome} ${a.km} km`).join("; ")}`} />
      {fora.length > 0 && <ForaDoQuadro itens={fora} />}
    </div>
  );
}
