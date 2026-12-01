// Mapa de situacao (quadro operacional comum, como PDC DisasterAware e ArcGIS Crisis): um mapa so com as camadas dos
// cards, o radar de chuva das ultimas 2 h (animado) e, se ligados, aeronaves e navios ao vivo. A escolha fica no
// navegador. Camada ao vivo so consulta a fonte quando esta ligada e o mapa aberto.
import { Chip } from "@mui/material";
import L from "leaflet";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useAeronaves, useEmbarcacoes, useRadarChuva, type Periodico } from "../api";
import { MAPA_PERTO_KM, OPCOES_BALAO, QuadroPerto, balao, desenharAlagamentos, foraDoQuadro, desenharTempestade, desenharAvisos, desenharDesastres, desenharFogo, desenharSismos, desenharVias, desenharVoce } from "../camadas";
import { criarMapa, enquadrar, ll } from "../mapaBase";
import type { AeronaveVivo, Aviso, Embarcacao, Ponto, RadarChuva } from "../tipos";
import type { CamadaMotivo, Cards, FocoMapa } from "../visao";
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

/** Chips em grupos fixos: o que acontece agora, contexto/historico e ao vivo (consulta a cada 10-60 s). */
export const GRUPOS: { id: string; titulo: string; camadas: Camada[] }[] = [
  { id: "agora", titulo: "Agora", camadas: ["tempestade", "radar", "avisos", "fogo", "vias"] },
  { id: "contexto", titulo: "Contexto", camadas: ["alagou", "sismos", "desastres"] },
  { id: "vivo", titulo: "Ao vivo", camadas: ["aeronaves", "navios"] },
];
const POR_CHAVE = Object.fromEntries(CAMADAS.map((c) => [c.chave, c])) as Record<Camada, (typeof CAMADAS)[number]>;

type CamadaCard = Exclude<Camada, "radar" | "aeronaves" | "navios">;
/** Aviso perto: voce dentro, aviso por codigo de area (sem desenho nem distancia) ou a ate `raio` km. */
const avisoPerto = (x: Aviso, raio: number) =>
  x.atinge === true || (x.atinge == null && x.distancia_km == null) || (x.distancia_km != null && x.distancia_km <= raio);

/** Quantas ocorrencias cada camada de card tem a ate `raio` km (chip e titulo contam so o perto; o mapa desenha tudo e o
 *  que fica longe aparece em "Fora do quadro"). Camada vazia continua ligavel. */
export function contagem(c: Cards, raio = MAPA_PERTO_KM): Record<CamadaCard, number> {
  const a = c.avisos?.dados, r = c.riscos?.dados, v = c.infra?.dados?.vias, tp = c.tempestade?.dados, al = c.alagamentos?.dados;
  const ate = (km: number | null | undefined) => km != null && km <= raio;
  return {
    tempestade: tp?.cobertura && Array.isArray(tp.celulas) ? tp.celulas.filter((x) => ate(x.dist_km)).length : 0,
    alagou: al ? al.pontos.filter((x) => ate(x.km)).length + al.areas.filter((x) => ate(x.km)).length : 0,
    avisos: [...(a?.ativos ?? []), ...(a?.proximos ?? [])].filter((x) => avisoPerto(x, raio)).length,
    fogo: (r?.fogo?.incendios ?? []).filter((x) => ate(x.km)).length,
    sismos: (r?.sismos ?? []).filter((s) => s.horas <= SISMOS_H && s.lat != null && ate(s.km)).length,
    desastres: (r?.desastres?.perto ?? []).filter((d) => d.na_area || ate(d.km)).length,
    vias: v?.ativo ? (v.lista ?? []).filter((x) => ate(x.km)).length : 0,
  };
}

const NOMES: Record<Exclude<CamadaCard, "alagou">, [string, string]> = {
  tempestade: ["tempestade", "tempestades"], avisos: ["aviso oficial em vigor", "avisos oficiais em vigor"],
  fogo: ["incêndio", "incêndios"], vias: ["ocorrência nas vias", "ocorrências nas vias"],
  sismos: ["sismo", "sismos"], desastres: ["desastre (GDACS)", "desastres (GDACS)"],
};
const emLista = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);

/** Titulo do mapa: o que acontece agora a ate `raio` km, separado do historico (onde ja alagou). Aviso previsto fica de
 *  fora (nao e "agora"; esta em Alertas e acoes); radar, aeronaves e navios tambem. Conta mesmo camada desligada. */
export function resumoPerto(c: Cards, raio = MAPA_PERTO_KM): string {
  const n = contagem(c, raio);
  const emVigor = (c.avisos?.dados?.ativos ?? []).filter((x) => avisoPerto(x, raio)).length;
  const partes = (Object.keys(NOMES) as (keyof typeof NOMES)[])
    .map((k) => [k, k === "avisos" ? emVigor : n[k]] as const)
    .filter(([, q]) => q > 0)
    .map(([k, q]) => `${q} ${NOMES[k][q === 1 ? 0 : 1]}`);
  const agora = partes.length ? `${emLista(partes)} a até ${raio} km` : `nada a até ${raio} km de você agora`;
  const hist = n.alagou ? ` · ${n.alagou} ${n.alagou === 1 ? "local que já alagou" : "locais que já alagaram"} (histórico)` : "";
  return agora + hist;
}

/** Estado de uma camada ao vivo no chip: carregando, fora do ar (com a hora do ultimo dado bom) ou null (normal). */
export function estadoVivo(p: Periodico<unknown>, ligada: boolean): { texto: string; fora: boolean } | null {
  if (!ligada) return null;
  if (p.erro) return { texto: p.dados && p.ultimaResposta ? `fora do ar (dado de ${horaCurta(p.ultimaResposta)})` : "fora do ar", fora: true };
  return p.dados == null ? { texto: "carregando…", fora: false } : null;
}
const horaCurta = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** URL da peca de um quadro do radar (256 px, esquema de cor 2, suavizado, sem neve). */
export const urlRadar = (r: RadarChuva, caminho: string) => `${r.host}${caminho}/256/{z}/{x}/{y}/2/1_0.png`;
const horaQuadro = (t: number) => new Date(t * 1000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Quadro do "Ver no mapa" de uma camada: o anel de 25 km e os itens dela a ate 50 km (QuadroPerto filtra o resto).
 *  Aviso: null = quadro de sempre (voce esta dentro dele; nunca amplia por um aviso enorme), so o contorno em destaque. */
export function quadroDoFoco(c: Cards, centro: Ponto, camada: CamadaMotivo): QuadroPerto | null {
  if (camada === "avisos") return null;
  const q = new QuadroPerto(centro, ANEL_KM);
  const r = c.riscos?.dados;
  const pts: [number, number][] = camada === "tempestade" ? (c.tempestade?.dados?.celulas ?? []).map((x) => [x.lat, x.lon])
    : camada === "fogo" ? (r?.fogo?.incendios ?? []).map((x) => [x.lat, x.lon])
      : camada === "sismos" ? (r?.sismos ?? []).filter((s) => s.horas <= SISMOS_H && s.lat != null && s.lon != null).map((s) => [s.lat as number, s.lon as number])
        : camada === "desastres" ? (r?.desastres?.perto ?? []).filter((d) => d.lat != null && d.lon != null).map((d) => [d.lat as number, d.lon as number])
          : (c.infra?.dados?.vias?.lista ?? []).flatMap((o) => o.linha);
  pts.forEach((p) => q.extend(p));
  return q;
}

/** A camada tem algo desenhavel para o "Ver no mapa"? Aviso: precisa de contorno; o resto: algo no mapa (a qualquer distancia). */
export function temNoMapa(c: Cards, camada: CamadaMotivo, alvo?: string): boolean {
  if (camada === "avisos") return !!avisoDoFoco(c, alvo)?.poligonos.length;
  return contagem(c, Infinity)[camada] > 0;
}

const NOME_FOCO: Record<CamadaMotivo, string> = { avisos: "avisos oficiais", tempestade: "tempestades", fogo: "incêndios",
  sismos: "sismos (7 dias)", desastres: "desastres (GDACS)", vias: "ocorrências nas vias" };
const avisoDoFoco = (c: Cards, id?: string) => (id ? [...(c.avisos?.dados?.ativos ?? []), ...(c.avisos?.dados?.proximos ?? [])].find((x) => x.id === id) : undefined);

/** Linha acima do mapa dizendo o que o "Ver no mapa" mostra (anunciada pelo leitor de tela). */
export function textoFoco(c: Cards, foco: FocoMapa): string {
  if (foco.camada === "avisos") {
    const av = avisoDoFoco(c, foco.alvo);
    return av ? `Mostrando no mapa: ${av.evento || av.titulo} (contorno em destaque).` : "Mostrando no mapa: avisos oficiais.";
  }
  const q = contagem(c)[foco.camada];
  return q ? `Mostrando no mapa: ${q} ${NOMES[foco.camada][q === 1 ? 0 : 1]} a até ${MAPA_PERTO_KM} km.`
    : `Nada de ${NOME_FOCO[foco.camada]} a até ${MAPA_PERTO_KM} km; veja “Fora do quadro”, abaixo do mapa.`;
}

/** Fontes das camadas ligadas (na ordem dos chips): a do proprio dado onde ele traz; fixa so para o que nao traz
 *  (conferida no backend: ambiente.py FIRMS/USGS, riscos.py GDACS, infraestrutura.py TomTom, aeronaves.py, embarcacoes.py). */
export function fontesDoMapa(c: Cards, ligadas: Set<Camada>, radar: RadarChuva | null): { nome: string; texto: string }[] {
  const semDados = "sem dados agora";
  const a = c.avisos?.dados, tp = c.tempestade?.dados, al = c.alagamentos?.dados;
  const texto: Record<Camada, string> = {
    tempestade: tp?.fonte ?? semDados,
    alagou: al?.fontes?.length ? al.fontes.join("; ") : semDados,
    radar: `${radar?.fonte ? radar.fonte.replace(/^Radar:\s*/, "") : "RainViewer"}; últimas 2 h, só onde há radar, visão de região`,
    avisos: a ? `${a.fonte ?? "fonte oficial"}; "atinge" = seu ponto dentro do contorno oficial do aviso` : semDados,
    fogo: "NASA FIRMS (focos de calor por satélite)",
    sismos: "USGS, últimos 7 dias",
    desastres: "GDACS",
    vias: "TomTom Traffic Incidents",
    aeronaves: "redes ADS-B (adsb.lol e outras)",
    navios: "aisstream.io (AIS)",
  };
  return CAMADAS.filter((x) => ligadas.has(x.chave)).map((x) => ({ nome: x.nome, texto: texto[x.chave] }));
}

/** Endereco e nome do card de uma chave (o mesmo "Abrir card" da Visao geral); null = sem card. */
export type AbrirCard = (chave: string) => { href: string; nome: string } | null;
/** Card onde cada camada tem o detalhe (onde o bloco aparece no painel). */
export const CARD_DA_CAMADA: Record<Exclude<Camada, "radar">, string> = {
  avisos: "avisos", tempestade: "clima", fogo: "riscos", sismos: "riscos", desastres: "riscos", alagou: "riscos",
  vias: "conectividade", aeronaves: "voos", navios: "mar",
};

/** Acrescenta "Abrir card X" ao balao de cada camada do grupo, descendo em grupos internos. Sem HTML da API: so textContent. */
export function anexarCard(g: L.LayerGroup, card: { href: string; nome: string } | null) {
  if (!card) return;
  g.eachLayer((l) => {
    if (l instanceof L.LayerGroup) { anexarCard(l, card); return; }
    const c = l.getPopup()?.getContent();
    if (!(c instanceof HTMLElement) || c.querySelector(".balao-card")) return;
    const a = document.createElement("a");
    a.className = "balao-card";
    a.href = card.href;
    a.textContent = `Abrir card ${card.nome}`;
    c.appendChild(a);
  });
}

function Mapa({ cards, centro, casa, ligadas, radar, quadro, aeronaves, navios, foco, abrirCard }: {
  cards: Cards; centro: Ponto; casa: Ponto | null; ligadas: Set<Camada>; radar: RadarChuva | null; quadro: number;
  aeronaves: AeronaveVivo[]; navios: Embarcacao[]; foco: FocoMapa | null; abrirCard?: AbrirCard;
}) {
  // a funcao muda a cada render da Visao geral: fica numa ref para nao redesenhar (e reenquadrar) o mapa a toa
  const abrir = useRef(abrirCard);
  abrir.current = abrirCard;
  /** Desenha uma camada num subgrupo proprio e poe o link do card de origem nos baloes dela. */
  const camada = (g: L.LayerGroup, k: Exclude<Camada, "radar">, desenhar: (s: L.LayerGroup) => void) => {
    const s = L.layerGroup().addTo(g);
    desenhar(s);
    anexarCard(s, abrir.current?.(CARD_DA_CAMADA[k]) ?? null);
  };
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
    const des = r?.desastres, sis = r?.sismos, inc = r?.fogo?.incendios, vias = v?.ativo ? v.lista : null;
    if (ligadas.has("avisos") && a) camada(g, "avisos", (s) => desenharAvisos(s, a, limites));
    if (ligadas.has("desastres") && des) camada(g, "desastres", (s) => desenharDesastres(s, des.perto, limites));
    if (ligadas.has("sismos") && sis) camada(g, "sismos", (s) => desenharSismos(s, sis, limites, SISMOS_H));
    if (ligadas.has("fogo") && inc) camada(g, "fogo", (s) => desenharFogo(s, inc, limites));
    if (ligadas.has("vias") && vias) camada(g, "vias", (s) => desenharVias(s, vias));
    const tp = cards.tempestade?.dados;
    const al = cards.alagamentos?.dados;
    if (ligadas.has("alagou") && al) camada(g, "alagou", (s) => desenharAlagamentos(s, al));
    if (ligadas.has("tempestade") && tp?.cobertura && Array.isArray(tp.celulas)) camada(g, "tempestade", (s) => desenharTempestade(s, tp, limites));
    if (casa) limites.extend(ll(casa));
    // "Ver no mapa" de um aviso: o contorno daquele aviso em destaque (tinta neutra, por cima do resto)
    const av = foco?.camada === "avisos" ? avisoDoFoco(cards, foco.alvo) : undefined;
    for (const pol of av?.poligonos ?? []) {
      L.polygon(pol.map((anel) => anel.map(([lo, la]) => [la, lo] as [number, number])), { className: "foco-destaque", fill: false, interactive: false }).addTo(g);
    }
    desenharVoce(g, centro, casa);
    enquadrar(m, (foco && quadroDoFoco(cards, centro, foco.camada)) ?? limites, centro, 10);
  }, [cards, centro.lat, centro.lon, casa?.lat, casa?.lon, ligadas, foco?.n]); // eslint-disable-line -- centro e casa recriados a cada render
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
    if (ligadas.has("aeronaves")) camada(g, "aeronaves", (s) => { for (const x of aeronaves) {
      L.marker(ll(x), { icon: iconeAeronave(x), keyboard: false, zIndexOffset: x.emerg ? 1000 : 0 }).bindPopup(balaoAeronave(x), OPCOES_BALAO).addTo(s);
    } });
    if (ligadas.has("navios")) camada(g, "navios", (s) => { for (const n of navios) {
      L.marker([n.lat, n.lon], { icon: iconeNavio(n), title: nomeNavio(n), keyboard: false })
        .bindPopup(balao(nomeNavio(n), n.socorro ? `SINAL DE SOCORRO: ${n.socorro}` : "", n.parado ? "parado" : nos(n.sog), `${n.km.toFixed(1)} km`), OPCOES_BALAO).addTo(s);
    } });
  }, [aeronaves, navios, ligadas]); // eslint-disable-line -- camada() usa a ref do abrirCard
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
      <label className="vg-radar-rotulo">Hora do radar
        <input type="range" min={0} max={n - 1} value={quadro}
          onChange={(e) => { setTocando(false); setQuadro(Number(e.target.value)); }} />
      </label>
      <span className="vg-radar-hora">{`radar de ${horaQuadro(radar.quadros[quadro].t)}${quadro === n - 1 ? " (mais recente)" : ""}`}</span>
      {radar.velho && <span className="sub">fonte fora: últimos quadros guardados</span>}
    </div>
  );
}

/** Bloco recolhivel; fechado, o Leaflet nem e montado e nada ao vivo consulta. Com `poupar` (Visao geral no Normal), abre
 *  so com as camadas que ja vem dos cards: o radar comeca desligado (sem gravar a escolha) ate a pessoa ligar o chip. */
export function MapaSituacao({ cards, centro, casa = null, abertoInicial, poupar = false, foco = null, aoLimparFoco, abrirCard }: {
  cards: Cards; centro: Ponto | null; casa?: Ponto | null; abertoInicial: boolean; poupar?: boolean;
  foco?: FocoMapa | null; aoLimparFoco?: () => void;   // "Ver no mapa" (Alertas e acoes) e "Voltar ao quadro"
  abrirCard?: AbrirCard;                                 // link "Abrir card X" nos baloes
}) {
  const [aberto, setAberto] = useState(abertoInicial);
  // camadas ligadas pelo "Ver no mapa": valem ate recarregar ou ate a pessoa mexer no chip; nao sao gravadas
  const [forcadas, setForcadas] = useState<Set<Camada>>(() => new Set());
  const raiz = useRef<HTMLDetailsElement>(null);
  const linhaFoco = useRef<HTMLDivElement>(null);
  const focoFeito = useRef(0);
  useEffect(() => {
    if (!foco) return;
    setAberto(true);
    setForcadas((f) => (f.has(foco.camada) ? f : new Set([...f, foco.camada])));
  }, [foco?.n]); // eslint-disable-line -- so um novo pedido (n) reabre e liga
  // depois de abrir e desenhar: rola ate a linha do foco (sem animacao se o sistema pede menos movimento) e poe o foco nela
  useEffect(() => {
    if (!foco || !aberto || focoFeito.current === foco.n) return;
    focoFeito.current = foco.n;
    const reduzir = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const alvo = linhaFoco.current ?? raiz.current;
    alvo?.scrollIntoView?.({ block: "start", behavior: reduzir ? "auto" : "smooth" });
    linhaFoco.current?.focus({ preventScroll: true });
  });
  const [escolhidas, setLigadas] = useState<Set<Camada>>(lerCamadas);
  // tempestade a caminho liga "Já alagou" sozinha (sem gravar a escolha): onde a rua costuma encher
  const chegando = !!cards.tempestade?.dados?.celulas?.some((c) => c.chega);
  const [mexeuAlagou, setMexeuAlagou] = useState(false);   // desligou a mao: respeita
  const [mexeuRadar, setMexeuRadar] = useState(false);     // ligou a mao no Normal: respeita
  const ligadas = useMemo(() => {
    const s = new Set(escolhidas);
    if (chegando && !mexeuAlagou) s.add("alagou");
    if (poupar && !mexeuRadar) s.delete("radar");
    for (const k of forcadas) s.add(k);
    return s;
  }, [escolhidas, chegando, mexeuAlagou, poupar, mexeuRadar, forcadas]);
  const usar = (k: Camada) => aberto && !!centro && ligadas.has(k);
  // resposta fora do formato (servidor com problema) conta como "sem dados", nunca quebra a tela
  const pr = useRadarChuva(usar("radar"));
  const r = pr.dados;
  const radar = r && Array.isArray(r.quadros) ? r : null;
  const pa = useAeronaves(centro, RAIO_AEREO_KM, undefined, usar("aeronaves"));
  const a = pa.dados;
  const aereo = a && Array.isArray(a.ac) ? a : null;
  const pm = useEmbarcacoes(centro, undefined, usar("navios"));
  const m = pm.dados;
  const mar = m && Array.isArray(m.navios) ? m : null;
  const vivo: Partial<Record<Camada, ReturnType<typeof estadoVivo>>> = {
    radar: estadoVivo(pr, usar("radar")), aeronaves: estadoVivo(pa, usar("aeronaves")), navios: estadoVivo(pm, usar("navios")),
  };
  const uid = useId();
  // legenda aberta ao lado do mapa no computador; no celular fechada (o balao de cada simbolo tambem explica)
  const [legAberta] = useState(() => typeof matchMedia === "function" && matchMedia("(min-width:1024px)").matches);
  const [quadro, setQuadroBruto] = useState<number | null>(null);
  const ultimo = radar ? radar.quadros.length - 1 : 0;
  const q = quadro == null || quadro > ultimo ? ultimo : quadro;   // sem escolha: o mais recente
  const n = contagem(cards);                 // a ate 50 km: chips e titulo
  const tudo = contagem(cards, Infinity);    // tudo o que o mapa desenha: legenda
  const rc = cards.riscos?.dados;
  const temNivel = (ligadas.has("avisos") && tudo.avisos > 0) || (ligadas.has("desastres") && (rc?.desastres?.perto ?? []).some((d) => d.lat != null));
  const fora = centro ? foraDoQuadro({ centro, casa,
    avisos: ligadas.has("avisos") ? cards.avisos?.dados?.ativos ?? [] : [],
    desastres: ligadas.has("desastres") ? rc?.desastres?.perto ?? [] : [],
    sismos: ligadas.has("sismos") ? (rc?.sismos ?? []).filter((s) => s.horas <= SISMOS_H) : [],
    incendios: ligadas.has("fogo") ? rc?.fogo?.incendios ?? [] : [] }) : [];
  const alternar = (k: Camada) => {
    if (k === "alagou") setMexeuAlagou(true);
    if (k === "radar") setMexeuRadar(true);
    if (forcadas.has(k)) setForcadas((f) => new Set([...f].filter((x) => x !== k)));
    const novo = new Set(escolhidas);
    if (ligadas.has(k)) novo.delete(k); else novo.add(k);
    setLigadas(novo);
    try { localStorage.setItem(CHAVE, JSON.stringify([...novo])); } catch { /* sem armazenamento */ }
  };
  // contagem a ate 50 km (aeronaves ja vem nesse raio; navios filtrados aqui); zero vira "nenhum"
  const contar = (nome: string, q: number) => (q ? `${nome} ${q}` : `${nome}: nenhum`);
  const rotulo = (c: (typeof CAMADAS)[number]) => {
    const v = vivo[c.chave];
    if (v) return `${c.nome}: ${v.texto}`;
    if (c.chave === "aeronaves") return aereo && ligadas.has(c.chave) ? contar(c.nome, aereo.ac.length) : c.nome;
    if (c.chave === "navios") return mar && ligadas.has(c.chave) ? contar(c.nome, mar.navios.filter((x) => x.km <= MAPA_PERTO_KM).length) : c.nome;
    return c.chave === "radar" ? c.nome : contar(c.nome, n[c.chave]);
  };
  return (
    <details className="vg-situacao" ref={raiz} open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>{`Mapa de situação: ${resumoPerto(cards)}`}</summary>
      {aberto && (
        centro ? (
          <>
            <div className="vg-camadas" role="group" aria-label="Camadas do mapa">
              {GRUPOS.map((g) => (
                <div key={g.id} className="vg-cgrupo" role="group" aria-labelledby={`${uid}-${g.id}`}>
                  <span className="vg-cgrupo-tit" id={`${uid}-${g.id}`}>{g.titulo}</span>
                  <div className="vg-cgrupo-chips">
                    {g.camadas.map((k) => (
                      <Chip key={k} component="button" label={rotulo(POR_CHAVE[k])} aria-pressed={ligadas.has(k)}
                        aria-busy={vivo[k] && !vivo[k]!.fora ? true : undefined} className={vivo[k]?.fora ? "vg-chip-fora" : undefined}
                        color={ligadas.has(k) ? "primary" : "default"} variant={ligadas.has(k) ? "filled" : "outlined"}
                        onClick={() => alternar(k)} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {ligadas.has("radar") && radar && <ControleRadar radar={radar} quadro={q} setQuadro={setQuadroBruto} />}
            {/* tela larga: legenda ao lado do mapa; estreita: embaixo */}
            {foco && (
              <div className="vg-sit-foco" ref={linhaFoco} tabIndex={-1} role="status">
                <span>{textoFoco(cards, foco)}</span>
                {aoLimparFoco && <button type="button" className="vg-ciente" onClick={aoLimparFoco}>Voltar ao quadro</button>}
              </div>
            )}
            <div className="vg-sit-corpo">
              <Mapa cards={cards} centro={centro} casa={casa} ligadas={ligadas} radar={radar} quadro={q}
                aeronaves={aereo?.ac ?? []} navios={mar?.navios ?? []} foco={foco ?? null} abrirCard={abrirCard} />
              <details className="vg-sit-lado" open={legAberta}>
                <summary>Legenda</summary>
                <LegendaMapa itens={[
                  ...(temNivel ? LEGENDA.niveis : []),
                  ...(ligadas.has("avisos") && tudo.avisos ? [LEGENDA.avisoPrevisto] : []),
                  ...(ligadas.has("tempestade") && tudo.tempestade ? [LEGENDA.tempestade] : []),
                  ...(ligadas.has("alagou") && tudo.alagou ? [LEGENDA.alagou] : []),
                  ...(ligadas.has("radar") ? [LEGENDA.radar] : []),
                  ...(ligadas.has("fogo") ? [LEGENDA.incendio] : []), ...(ligadas.has("sismos") ? [LEGENDA.sismo] : []),
                  // um simbolo por tipo de evento do GDACS no mapa (terremoto, ciclone, inundacao...), sem repetir sismo e incendio
                  ...(ligadas.has("desastres") ? legendaGdacs((cards.riscos?.dados?.desastres?.perto ?? []).filter((d) => d.lat != null).map((d) => d.codigo),
                    [...(ligadas.has("fogo") ? ["fogo" as const] : []), ...(ligadas.has("sismos") ? ["sismo" as const] : [])]) : []),
                  ...(ligadas.has("vias") ? [LEGENDA.via] : []), LEGENDA.voce, ...(casa ? [LEGENDA.casa] : []),
                ]} nota={`Anel de ${ANEL_KM} km em volta de você; o quadro inclui o que está a até ${MAPA_PERTO_KM} km.`} />
              </details>
            </div>
            {fora.length > 0 && <ForaDoQuadro itens={fora} />}
            <details className="vg-sit-fontes">
              <summary>Fontes e método</summary>
              <ul>
                {fontesDoMapa(cards, ligadas, radar).map((f) => <li key={f.nome}><strong>{f.nome}:</strong> {f.texto}.</li>)}
              </ul>
              <p>{`Anel de ${ANEL_KM} km em volta de você; o quadro inclui o que está a até ${MAPA_PERTO_KM} km. Chips e título contam só o que está a até ${MAPA_PERTO_KM} km; o resto aparece em “Fora do quadro”. Camada ao vivo só consulta a fonte quando está ligada e com o mapa aberto.`}</p>
            </details>
          </>
        ) : <div className="amb-na">Sem posição para centrar o mapa: ative a localização ou escolha um lugar em “ver outro lugar”.</div>
      )}
    </details>
  );
}
