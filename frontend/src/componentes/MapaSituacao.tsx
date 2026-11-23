// Mapa de situacao (quadro operacional comum, como PDC DisasterAware e ArcGIS Crisis): um mapa so com as camadas dos
// cards, o radar de chuva das ultimas 2 h (animado) e, se ligados, aeronaves e navios ao vivo. A escolha fica no
// navegador. Camada ao vivo so consulta a fonte quando esta ligada e o mapa aberto.
import { Chip } from "@mui/material";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAeronaves, useEmbarcacoes, useRadarChuva } from "../api";
import { MAPA_PERTO_KM, OPCOES_BALAO, QuadroPerto, balao, desenharAlagamentos, foraDoQuadro, desenharTempestade, desenharAvisos, desenharDesastres, desenharFogo, desenharSismos, desenharVias, desenharVoce } from "../camadas";
import { criarMapa, enquadrar, ll } from "../mapaBase";
import type { AeronaveVivo, Embarcacao, Ponto, RadarChuva } from "../tipos";
import type { Cards } from "../visao";
import { icone as iconeNavio, nomeNavio, nos } from "./Embarcacoes";
import { ForaDoQuadro, LEGENDA, LegendaMapa, legendaGdacs } from "./LegendaMapa";
import { balao as balaoAeronave, iconeAeronave } from "./MapaAereo";

export type Camada = "tempestade" | "alagou" | "radar" | "avisos" | "fogo" | "sismos" | "desastres" | "vias" | "aeronaves" | "navios";
export const CAMADAS: { chave: Camada; nome: string; aoVivo?: boolean }[] = [
  { chave: "tempestade", nome: "Raios e tempestades", aoVivo: true }, { chave: "alagou", nome: "Já alagou" }, { chave: "radar", nome: "Radar de chuva", aoVivo: true }, { chave: "avisos", nome: "Avisos oficiais" }, { chave: "fogo", nome: "Incêndios" },
  { chave: "sismos", nome: "Sismos (7 dias)" }, { chave: "desastres", nome: "Desastres (GDACS)" }, { chave: "vias", nome: "Vias e alagamentos" },
  { chave: "aeronaves", nome: "Aeronaves", aoVivo: true }, { chave: "navios", nome: "Navios (AIS)", aoVivo: true },
];
/** Ligadas na primeira vez: tudo menos aeronaves e navios (consultam a cada 10-60 s). */
export const PADRAO: Camada[] = ["tempestade", "radar", "avisos", "fogo", "sismos", "desastres", "vias"];
const CHAVE = "sentinela:camadas";
const ANEL_KM = 25;
const SISMOS_H = 7 * 24;
const RAIO_AEREO_KM = 50;
const PASSO_ANIMACAO_MS = 700;

export function lerCamadas(): Set<Camada> {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || "null");
    if (Array.isArray(v)) return new Set(v.filter((x) => CAMADAS.some((c) => c.chave === x)));
  } catch { /* sem armazenamento */ }
  return new Set(PADRAO);
}

/** Quantas ocorrencias cada camada de card tem (o chip mostra; camada vazia continua ligavel). */
export function contagem(c: Cards): Record<Exclude<Camada, "radar" | "aeronaves" | "navios">, number> {
  const a = c.avisos?.dados, r = c.riscos?.dados, v = c.infra?.dados?.vias, tp = c.tempestade?.dados, al = c.alagamentos?.dados;
  return {
    tempestade: tp?.cobertura && Array.isArray(tp.celulas) ? tp.celulas.length : 0,
    alagou: al ? al.pontos.length + al.areas.length : 0,
    avisos: (a?.ativos.length ?? 0) + (a?.proximos.length ?? 0),
    fogo: r?.fogo?.incendios?.length ?? 0,
    sismos: (r?.sismos ?? []).filter((s) => s.horas <= SISMOS_H && s.lat != null).length,
    desastres: r?.desastres?.perto.length ?? 0,
    vias: v?.ativo ? (v.lista ?? []).length : 0,
  };
}

/** URL da peca de um quadro do radar (256 px, esquema de cor 2, suavizado, sem neve). */
export const urlRadar = (r: RadarChuva, caminho: string) => `${r.host}${caminho}/256/{z}/{x}/{y}/2/1_0.png`;
const horaQuadro = (t: number) => new Date(t * 1000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function Mapa({ cards, centro, casa, ligadas, radar, quadro, aeronaves, navios }: {
  cards: Cards; centro: Ponto; casa: Ponto | null; ligadas: Set<Camada>; radar: RadarChuva | null; quadro: number;
  aeronaves: AeronaveVivo[]; navios: Embarcacao[];
}) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const grupo = useRef<L.LayerGroup | null>(null);
  const vivos = useRef<L.LayerGroup | null>(null);
  const camadaRadar = useRef<L.TileLayer | null>(null);
  useEffect(() => {
    const m = criarMapa(div.current!);
    grupo.current = L.layerGroup().addTo(m);
    vivos.current = L.layerGroup().addTo(m);
    mapa.current = m;
    return () => { m.remove(); mapa.current = null; camadaRadar.current = null; };
  }, []);
  // camadas dos cards: redesenha quando os dados ou a escolha mudam
  useEffect(() => {
    const m = mapa.current, g = grupo.current;
    if (!m || !g) return;
    g.clearLayers();
    // sempre no lugar, no anel de 25 km; so o que esta a ate 50 km amplia o quadro (o resto: foraDoQuadro, abaixo do mapa)
    const limites = new QuadroPerto(centro, ANEL_KM);
    L.circle(ll(centro), { radius: ANEL_KM * 1000, className: "anel-risco anel-situacao", interactive: false }).addTo(g);
    const a = cards.avisos?.dados, r = cards.riscos?.dados, v = cards.infra?.dados?.vias;
    if (ligadas.has("avisos") && a) desenharAvisos(g, a, limites);
    if (ligadas.has("desastres") && r?.desastres) desenharDesastres(g, r.desastres.perto, limites);
    if (ligadas.has("sismos") && r?.sismos) desenharSismos(g, r.sismos, limites, SISMOS_H);
    if (ligadas.has("fogo") && r?.fogo?.incendios) desenharFogo(g, r.fogo.incendios, limites);
    if (ligadas.has("vias") && v?.ativo && v.lista) desenharVias(g, v.lista);
    const tp = cards.tempestade?.dados;
    const al = cards.alagamentos?.dados;
    if (ligadas.has("alagou") && al) desenharAlagamentos(g, al);
    if (ligadas.has("tempestade") && tp?.cobertura && Array.isArray(tp.celulas)) desenharTempestade(g, tp, limites);
    if (casa) limites.extend(ll(casa));
    desenharVoce(g, centro, casa);
    enquadrar(m, limites, centro, 10);
  }, [cards, centro.lat, centro.lon, casa?.lat, casa?.lon, ligadas]); // eslint-disable-line -- centro e casa recriados a cada render
  // radar: uma camada so, a URL troca com o quadro (animacao sem recriar a camada)
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    const q = radar?.host && ligadas.has("radar") ? radar.quadros[quadro] : null;
    if (!q) { camadaRadar.current?.remove(); camadaRadar.current = null; return; }
    const url = urlRadar(radar!, q.caminho);
    if (camadaRadar.current) camadaRadar.current.setUrl(url, false);
    else {
      camadaRadar.current = L.tileLayer(url, { maxNativeZoom: radar!.zoom_max, maxZoom: 16, opacity: 0.62, className: "camada-radar",
        attribution: '<a href="https://www.rainviewer.com/" target="_blank" rel="noopener noreferrer">RainViewer</a>' }).addTo(m);
    }
  }, [radar, quadro, ligadas]);
  // aeronaves e navios ao vivo: grupo proprio (atualiza a cada 10-60 s sem mexer no resto)
  useEffect(() => {
    const g = vivos.current;
    if (!g) return;
    g.clearLayers();
    if (ligadas.has("aeronaves")) for (const x of aeronaves) {
      L.marker(ll(x), { icon: iconeAeronave(x), keyboard: false, zIndexOffset: x.emerg ? 1000 : 0 }).bindPopup(balaoAeronave(x), OPCOES_BALAO).addTo(g);
    }
    if (ligadas.has("navios")) for (const n of navios) {
      L.marker([n.lat, n.lon], { icon: iconeNavio(n), title: nomeNavio(n), keyboard: false })
        .bindPopup(balao(nomeNavio(n), n.socorro ? `SINAL DE SOCORRO: ${n.socorro}` : "", n.parado ? "parado" : nos(n.sog), `${n.km.toFixed(1)} km`), OPCOES_BALAO).addTo(g);
    }
  }, [aeronaves, navios, ligadas]);
  return <div className="mapa mapa-situacao" ref={div} role="region" aria-label={`Mapa de situação: ${ligadas.size} camada(s) ligada(s)`} />;
}

/** Controle do radar: quadro mostrado, animacao das ultimas 2 h e de quando e o dado. */
function ControleRadar({ radar, quadro, setQuadro }: { radar: RadarChuva; quadro: number; setQuadro: (q: number) => void }) {
  const [tocando, setTocando] = useState(false);
  const n = radar.quadros.length;
  useEffect(() => {
    if (!tocando || n < 2) return;
    const t = setInterval(() => setQuadro((quadro + 1) % n), PASSO_ANIMACAO_MS);
    return () => clearInterval(t);
  }, [tocando, quadro, n, setQuadro]);
  if (!n) return <div className="vg-radar sub">Radar de chuva sem quadros agora (a fonte só cobre onde há radar).</div>;
  return (
    <div className="vg-radar">
      <button type="button" className="vg-ciente" aria-pressed={tocando} onClick={() => setTocando(!tocando)}>{tocando ? "Pausar" : "Animar 2 h"}</button>
      <input type="range" min={0} max={n - 1} value={quadro} aria-label="Quadro do radar"
        onChange={(e) => { setTocando(false); setQuadro(Number(e.target.value)); }} />
      <span className="vg-radar-hora">{`radar de ${horaQuadro(radar.quadros[quadro].t)}${quadro === n - 1 ? " (mais recente)" : ""}`}</span>
      {radar.velho && <span className="sub">fonte fora: últimos quadros guardados</span>}
    </div>
  );
}

/** Bloco recolhivel: aberto em atencao/crise, recolhido no normal; fechado, o Leaflet nem e montado e nada ao vivo consulta. */
export function MapaSituacao({ cards, centro, casa = null, abertoInicial }: { cards: Cards; centro: Ponto | null; casa?: Ponto | null; abertoInicial: boolean }) {
  const [aberto, setAberto] = useState(abertoInicial);
  const [escolhidas, setLigadas] = useState<Set<Camada>>(lerCamadas);
  // tempestade a caminho liga "Já alagou" sozinha (sem gravar a escolha): onde a rua costuma encher
  const chegando = !!cards.tempestade?.dados?.celulas?.some((c) => c.chega);
  const [mexeuAlagou, setMexeuAlagou] = useState(false);   // desligou a mao: respeita
  const ligadas = useMemo(() => (chegando && !mexeuAlagou && !escolhidas.has("alagou") ? new Set([...escolhidas, "alagou" as Camada]) : escolhidas), [escolhidas, chegando, mexeuAlagou]);
  const usar = (k: Camada) => aberto && !!centro && ligadas.has(k);
  // resposta fora do formato (servidor com problema) conta como "sem dados", nunca quebra a tela
  const r = useRadarChuva(usar("radar")).dados;
  const radar = r && Array.isArray(r.quadros) ? r : null;
  const a = useAeronaves(centro, RAIO_AEREO_KM, undefined, usar("aeronaves")).dados;
  const aereo = a && Array.isArray(a.ac) ? a : null;
  const m = useEmbarcacoes(centro, undefined, usar("navios")).dados;
  const mar = m && Array.isArray(m.navios) ? m : null;
  const [quadro, setQuadroBruto] = useState<number | null>(null);
  const ultimo = radar ? radar.quadros.length - 1 : 0;
  const q = quadro == null || quadro > ultimo ? ultimo : quadro;   // sem escolha: o mais recente
  const n = contagem(cards);
  const rc = cards.riscos?.dados;
  const fora = centro ? foraDoQuadro({ centro, casa,
    avisos: ligadas.has("avisos") ? cards.avisos?.dados?.ativos ?? [] : [],
    desastres: ligadas.has("desastres") ? rc?.desastres?.perto ?? [] : [],
    sismos: ligadas.has("sismos") ? (rc?.sismos ?? []).filter((s) => s.horas <= SISMOS_H) : [],
    incendios: ligadas.has("fogo") ? rc?.fogo?.incendios ?? [] : [] }) : [];
  const alternar = (k: Camada) => {
    if (k === "alagou") setMexeuAlagou(true);
    const novo = new Set(escolhidas);
    if (ligadas.has(k)) novo.delete(k); else novo.add(k);
    setLigadas(novo);
    try { localStorage.setItem(CHAVE, JSON.stringify([...novo])); } catch { /* sem armazenamento */ }
  };
  const rotulo = (c: (typeof CAMADAS)[number]) =>
    c.chave === "aeronaves" ? `${c.nome}${aereo && ligadas.has(c.chave) ? ` ${aereo.ac.length}` : ""}`
      : c.chave === "navios" ? `${c.nome}${mar && ligadas.has(c.chave) ? ` ${mar.navios.length}` : ""}`
        : c.chave === "radar" ? c.nome : `${c.nome} ${n[c.chave]}`;
  const total = Object.values(n).reduce((s, x) => s + x, 0);
  return (
    <details className="vg-situacao" open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>{`Mapa de situação${total ? `: ${total} ocorrência(s)` : ""}`}</summary>
      {aberto && (
        centro ? (
          <>
            <div className="vg-camadas" role="group" aria-label="Camadas do mapa">
              {CAMADAS.map((c) => (
                <Chip key={c.chave} component="button" label={rotulo(c)} aria-pressed={ligadas.has(c.chave)}
                  color={ligadas.has(c.chave) ? "primary" : "default"} variant={ligadas.has(c.chave) ? "filled" : "outlined"}
                  onClick={() => alternar(c.chave)} />
              ))}
            </div>
            {ligadas.has("radar") && radar && <ControleRadar radar={radar} quadro={q} setQuadro={setQuadroBruto} />}
            <Mapa cards={cards} centro={centro} casa={casa} ligadas={ligadas} radar={radar} quadro={q}
              aeronaves={aereo?.ac ?? []} navios={mar?.navios ?? []} />
            <LegendaMapa itens={[
              ...(ligadas.has("avisos") || ligadas.has("desastres") ? LEGENDA.niveis : []),
              ...(ligadas.has("avisos") && n.avisos ? [LEGENDA.avisoPrevisto] : []),
              ...(ligadas.has("tempestade") && n.tempestade ? [LEGENDA.tempestade] : []),
              ...(ligadas.has("alagou") && n.alagou ? [LEGENDA.alagou] : []),
              ...(ligadas.has("radar") ? [LEGENDA.radar] : []),
              ...(ligadas.has("fogo") ? [LEGENDA.incendio] : []), ...(ligadas.has("sismos") ? [LEGENDA.sismo] : []),
              // um simbolo por tipo de evento do GDACS no mapa (terremoto, ciclone, inundacao...), sem repetir sismo e incendio
              ...(ligadas.has("desastres") ? legendaGdacs((cards.riscos?.dados?.desastres?.perto ?? []).filter((d) => d.lat != null).map((d) => d.codigo),
                [...(ligadas.has("fogo") ? ["fogo" as const] : []), ...(ligadas.has("sismos") ? ["sismo" as const] : [])]) : []),
              ...(ligadas.has("vias") ? [LEGENDA.via] : []), LEGENDA.voce, ...(casa ? [LEGENDA.casa] : []),
            ]} nota={`Anel de ${ANEL_KM} km em volta de você; o quadro inclui o que está a até ${MAPA_PERTO_KM} km.${ligadas.has("radar") ? " Radar: últimas 2 h, só onde há radar, visão de região (RainViewer)." : ""}`} />
            {fora.length > 0 && <ForaDoQuadro itens={fora} />}
          </>
        ) : <div className="amb-na">Sem posição para centrar o mapa.</div>
      )}
    </details>
  );
}
