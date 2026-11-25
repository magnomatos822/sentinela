// Camadas de mapa compartilhadas: os cards (Riscos, Avisos, Vias) e o mapa de situacao da Visao geral desenham com as
// mesmas funcoes. Cada uma recebe o grupo do Leaflet e os limites a enquadrar, e devolve se desenhou algo relevante.
// Nada vindo da API vira HTML: baloes so com textContent (mapaBase.el).
import L from "leaflet";
import { corSegura } from "./avisos";
import { D, FORMA_NIVEL } from "./icones";
import { SIMBOLO, simboloGdacs, type NomeSimbolo } from "./simbolos";
import { distKm } from "./geo";
import { el, ll } from "./mapaBase";
import { diaHoraNumerico, profundidade } from "./formato";
import { nivelAviso } from "./tipos";
import type { Alagamentos, Aviso, Avisos, Desastre, Incendio, OcorrenciaVia, Ponto, SismosBloco, Tempestade, Vulcao } from "./tipos";

type Sismo = SismosBloco[number];

export const OPCOES_BALAO = { className: "balao-hud", closeButton: false } as const;

/** Marcador com a forma do nivel (circulo, triangulo, losango, octogono), a mesma dos selos: nunca so cor no mapa. */
export function iconeNivel(nivel: number | null, tamanho = 22): L.DivIcon {
  const raiz = el("div", "marca-nivel");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(tamanho));
  svg.setAttribute("height", String(tamanho));
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", D[FORMA_NIVEL[String(nivel)]]);
  svg.appendChild(p);
  raiz.appendChild(svg);
  return L.divIcon({ className: `icone-nivel n${nivel ?? "x"}`, html: raiz, iconSize: [tamanho, tamanho], iconAnchor: [tamanho / 2, tamanho / 2] });
}

function svgCaminho(d: string, tamanho: number, classe: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(tamanho));
  svg.setAttribute("height", String(tamanho));
  svg.setAttribute("class", classe);
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", d);
  svg.appendChild(p);
  return svg;
}

/** Marcador de risco: o simbolo diz o que e (simbolos.ts); `nivel` >= 1 poe no canto o selo com a forma do nivel (so
 *  quando a fonte da o nivel daquela ocorrencia, como o GDACS); `rotulo` (ex.: "M4,8") fica ao lado, para ler sem
 *  clicar. Tudo por DOM e textContent: nada da API vira HTML. */
export function iconeRisco(simbolo: NomeSimbolo, { tamanho = 26, nivel = null, rotulo, recente = false }: {
  tamanho?: number; nivel?: number | null; rotulo?: string; recente?: boolean;
} = {}): L.DivIcon {
  const raiz = el("div", "marca-risco");
  raiz.style.width = raiz.style.height = `${tamanho}px`;
  raiz.appendChild(svgCaminho(SIMBOLO[simbolo], Math.round(tamanho * 0.68), "simbolo"));
  if (nivel != null && nivel >= 1) {
    const selo = el("span", `selo-nivel n${nivel}`);
    selo.appendChild(svgCaminho(D[FORMA_NIVEL[String(nivel)]], 13, "forma"));
    raiz.appendChild(selo);
  }
  if (rotulo) raiz.appendChild(el("span", "rotulo-risco", rotulo));
  return L.divIcon({ className: `icone-risco risco-${simbolo}${recente ? " recente" : ""}`, html: raiz,
    iconSize: [tamanho, tamanho], iconAnchor: [tamanho / 2, tamanho / 2] });
}

// --- enquadramento: sempre no lugar, ampliando so para o que esta perto -------------------------------------------------
/** Ate onde o mapa amplia o quadro para incluir uma ocorrencia (o dobro do anel de 25 km). Mais longe continua desenhado
 *  (aparece ao afastar o zoom) e entra em `foraDoQuadro`. */
export const MAPA_PERTO_KM = 50;

const LIMITE_KM = (centro: Ponto, p: L.LatLng) => distKm(centro, { lat: p.lat, lon: p.lng });

/** Limites do mapa que comecam no anel em volta do lugar e so aceitam o que esta a ate `raioKm` dele: um aviso do
 *  tamanho de meio estado (voce esta dentro), um desastre a 400 km ou a casa em outra cidade nao tiram o lugar do centro.
 *  As funcoes de desenho continuam chamando `limites.extend(...)`; quem filtra e este objeto. */
export class QuadroPerto extends L.LatLngBounds {
  constructor(readonly centro: Ponto, anelKm: number, readonly raioKm = MAPA_PERTO_KM) {
    const b = L.latLng(centro.lat, centro.lon).toBounds(2 * anelKm * 1000);
    super(b.getSouthWest(), b.getNorthEast());
  }

  extend(obj: L.LatLngExpression | L.LatLngBoundsExpression): this {
    // o construtor do Leaflet chama extend com as pontas do anel antes de `centro` existir: essas entram sem filtro
    if (!this.centro) return super.extend(obj as L.LatLngExpression);
    const caixa = obj instanceof L.LatLngBounds ? obj
      : Array.isArray(obj) && Array.isArray(obj[0]) ? L.latLngBounds(obj as L.LatLngExpression[]) : null;
    if (caixa) {
      if (LIMITE_KM(this.centro, caixa.getSouthWest()) <= this.raioKm && LIMITE_KM(this.centro, caixa.getNorthEast()) <= this.raioKm) super.extend(caixa);
      return this;
    }
    const p = L.latLng(obj as L.LatLngExpression);
    if (LIMITE_KM(this.centro, p) <= this.raioKm) super.extend(p);
    return this;
  }
}

/** Distancia (km) do ponto mais longe de um poligono de aviso ([lon, lat]) ate o centro. */
function alcanceKm(centro: Ponto, poligonos: number[][][][]) {
  let max = 0;
  for (const pol of poligonos) for (const anel of pol) for (const [lon, lat] of anel) max = Math.max(max, distKm(centro, { lat, lon }));
  return max;
}

/** O que ficou fora do quadro (desenhado, mas so aparece afastando o zoom), em frases curtas para a linha abaixo do mapa. */
export function foraDoQuadro({ centro, raioKm = MAPA_PERTO_KM, avisos = [], desastres = [], sismos = [], incendios = [], vulcoes = [], casa = null }: {
  centro: Ponto; raioKm?: number; avisos?: Aviso[]; desastres?: Desastre[]; sismos?: Sismo[]; incendios?: Incendio[]; vulcoes?: Vulcao[]; casa?: Ponto | null;
}): string[] {
  const saida: string[] = [];
  for (const a of avisos) {
    if (a.atinge && a.poligonos.length && alcanceKm(centro, a.poligonos) > raioKm) {
      saida.push(`você está dentro de um aviso de ${(a.evento || a.titulo).toLowerCase()} que cobre uma área maior que o mapa`);
    }
  }
  for (const d of desastres) if (d.lat != null && d.km > raioKm) saida.push(`${d.tipo} (GDACS) a ${Math.round(d.km)} km`);
  const sLonge = sismos.filter((s) => s.lat != null && s.km > raioKm);
  if (sLonge.length) saida.push(sLonge.length === 1 ? `sismo M${sLonge[0].mag.toFixed(1).replace(".", ",")} a ${Math.round(sLonge[0].km)} km` : `${sLonge.length} sismos a mais de ${raioKm} km`);
  for (const v of vulcoes) if (v.km > raioKm) saida.push(`vulcão ${v.nome} a ${Math.round(v.km)} km`);
  const fLonge = incendios.filter((i) => i.km > raioKm).length;
  if (fLonge) saida.push(`${fLonge} incêndio(s) a mais de ${raioKm} km`);
  if (casa) {
    const km = distKm(centro, casa);
    if (km > raioKm) saida.push(`sua casa, a ${Math.round(km)} km`);
  }
  return [...new Set(saida)];
}

/** Balao com texto seguro: nada da API vira HTML. */
export function balao(titulo: string, ...linhas: string[]) {
  const b = el("div", "balao");
  b.appendChild(el("strong", "", titulo));
  linhas.filter(Boolean).forEach((t) => b.appendChild(el("div", "", t)));
  return b;
}

/** Classe do incendio pela potencia radiativa (MW): sem dado / ate 10 / ate 100 / acima. */
/** Raio (px) do sismo pela magnitude. */
export const raioSismo = (mag: number) => Math.round(3 + Math.max(0, mag - 2) * 2.5);
export const classeVia = (o: OcorrenciaVia) =>
  o.categoria === 11 ? "via-alag" : o.categoria === 8 ? (o.nova ? "via-nova" : "via-antiga") : o.categoria === 1 ? "via-acid" : o.categoria === 6 ? "via-cong" : "via-outra";

/** Avisos ativos (cheios) e previstos (tracejados); os que atingem o ponto entram no enquadramento. */
export function desenharAvisos(g: L.LayerGroup, dados: Pick<Avisos, "ativos" | "proximos">, limites: L.LatLngBounds): boolean {
  let algumAtinge = false;
  const desenhar = (a: Aviso, futuro: boolean) => {
    for (const poligono of a.poligonos) {
      const aneis = poligono.map((anel) => anel.map(([lon, lat]) => [lat, lon] as L.LatLngTuple));
      const p = L.polygon(aneis, {
        color: corSegura(a), weight: a.atinge ? 2.5 : 1.5, fillOpacity: futuro ? 0.06 : a.atinge ? 0.3 : 0.16,
        dashArray: futuro ? "5 6" : undefined, className: `av-poligono${futuro ? " futuro" : ""}`,
      });
      const b = el("div", "balao");
      b.appendChild(el("strong", "", a.evento || a.titulo));
      b.appendChild(el("div", "", `${a.severidade}${futuro ? " · previsto" : ""}`));
      if (a.area) b.appendChild(el("div", "", a.area));
      p.bindPopup(b, OPCOES_BALAO).addTo(g);
      if (a.atinge) {
        limites.extend(p.getBounds());
        algumAtinge = true;
        if (!futuro) L.marker(p.getBounds().getCenter(), { icon: iconeNivel(nivelAviso(a.grau), 20), interactive: false, keyboard: false }).addTo(g);
      }
    }
  };
  dados.proximos.forEach((a) => desenhar(a, true));
  dados.ativos.forEach((a) => desenhar(a, false));
  return algumAtinge;
}

/** Desastres do GDACS: area (so laranja/vermelho: a verde cobre regioes inteiras e polui) e ponto; perto entra no quadro. */
export function desenharDesastres(g: L.LayerGroup, perto: Desastre[], limites: L.LatLngBounds, raioKm = 500): boolean {
  let algum = false;
  for (const d of perto) {
    if (d.caixa && d.grau >= 1) {
      const [o, l, s, n] = d.caixa;
      L.rectangle([[s, o], [n, l]], { className: `gdacs-area g${d.grau}`, interactive: false }).addTo(g);
    }
    if (d.lat != null && d.lon != null) {
      const nivel = d.grau >= 2 ? 3 : d.grau === 1 ? 2 : 0;   // cores do GDACS na escala do painel
      // o simbolo diz o tipo (terremoto, ciclone, inundacao...); o selo no canto, a gravidade oficial do GDACS
      L.marker([d.lat, d.lon], { icon: iconeRisco(simboloGdacs(d.codigo), { tamanho: 30, nivel }), title: `${d.tipo} · ${d.alerta}`, keyboard: false })
        .bindPopup(balao(`${d.tipo} · ${d.alerta}`, d.na_area ? "você está na área" : `a ${d.km} km`, d.pais ?? ""), OPCOES_BALAO).addTo(g);
      if (d.km <= raioKm) { limites.extend([d.lat, d.lon]); algum = true; }
    }
  }
  return algum;
}

export function desenharSismos(g: L.LayerGroup, sismos: Sismo[], limites: L.LatLngBounds, soRecentesH: number | null = null): boolean {
  let algum = false;
  for (const s of sismos) {
    if (s.lat == null || s.lon == null || (soRecentesH != null && s.horas > soRecentesH)) continue;
    const quando = s.horas < 48 ? `há ${s.horas.toFixed(0)} h` : `há ${(s.horas / 24).toFixed(0)} dias`;
    // simbolo de sismografo; o tamanho segue a magnitude e o rotulo "M4,8" le-se sem clicar
    const mag = s.mag.toFixed(1).replace(".", ",");
    L.marker([s.lat, s.lon], { icon: iconeRisco("sismo", { tamanho: 14 + 2 * raioSismo(s.mag), rotulo: `M${mag}`, recente: s.horas <= 24 }),
      title: `Sismo M${mag}`, keyboard: false })
      .bindPopup(balao(`Sismo M${s.mag.toFixed(1)}`, `${s.km} km · ${quando} (${diaHoraNumerico(s.quando)})`, profundidade(s.prof), s.lugar ?? ""), OPCOES_BALAO).addTo(g);
    limites.extend([s.lat, s.lon]);
    algum = true;
  }
  return algum;
}

/** Vulcoes do relatorio semanal: o simbolo diz o que e; o balao, a situacao e o periodo. Sem selo de nivel (a fonte nao tem escala). */
export function desenharVulcoes(g: L.LayerGroup, vulcoes: Vulcao[], limites: L.LatLngBounds, raioKm = MAPA_PERTO_KM): boolean {
  let algum = false;
  for (const v of vulcoes) {
    L.marker([v.lat, v.lon], { icon: iconeRisco("vulcao", { tamanho: 26 }), title: `Vulcão ${v.nome}`, keyboard: false })
      .bindPopup(balao(`Vulcão ${v.nome}`, `${v.km} km${v.pais ? ` · ${v.pais}` : ""}`, v.status, v.periodo ? `relatório de ${v.periodo}` : ""), OPCOES_BALAO).addTo(g);
    limites.extend([v.lat, v.lon]);
    if (v.km <= raioKm) algum = true;
  }
  return algum;
}

export function desenharFogo(g: L.LayerGroup, incendios: Incendio[], limites: L.LatLngBounds): boolean {
  for (const i of incendios) {
    // chama; o tamanho segue o numero de focos (a potencia fica no balao: nada so pela cor)
    L.marker([i.lat, i.lon], { icon: iconeRisco("fogo", { tamanho: 20 + 2 * Math.min(6, i.focos) }), title: `Incêndio a ${i.km.toFixed(1)} km`, keyboard: false })
      .bindPopup(balao(`Incêndio a ${i.km.toFixed(1)} km`, `${i.focos} foco(s)${i.frp !== null ? ` · ${i.frp.toFixed(1)} MW` : ""}`,
        `confiança ${i.confianca}`), OPCOES_BALAO).addTo(g);
    limites.extend([i.lat, i.lon]);
  }
  return incendios.length > 0;
}

/** Ocorrencias de transito: congestionamento por baixo, o que pesa por cima. */
export function desenharVias(g: L.LayerGroup, lista: OcorrenciaVia[], limites: L.LatLngBounds | null = null): boolean {
  for (const o of [...lista].sort((a, b) => (a.categoria === 6 ? -1 : 0) - (b.categoria === 6 ? -1 : 0))) {
    const quando = o.horas == null ? "" : o.horas < 48 ? `há ${o.horas.toFixed(0)} h` : `há ${(o.horas / 24).toFixed(0)} dias`;
    const b = balao(`${o.tipo}${o.nova ? " (nova)" : ""}`, [o.de, o.para].filter(Boolean).join(" → "), o.dois_sentidos ? "nos dois sentidos" : "",
      o.atraso_s ? `atraso ${Math.round(o.atraso_s / 60)} min` : "", quando, `${o.km.toFixed(1)} km`);
    const pts = o.linha.map(([la, lo]) => [la, lo] as [number, number]);
    if (!pts.length) continue;
    (pts.length > 1 ? L.polyline(pts, { className: `via ${classeVia(o)}`, weight: 4 }) : L.circleMarker(pts[0], { radius: 6, className: `via ${classeVia(o)}` }))
      .bindPopup(b, OPCOES_BALAO).addTo(g);
    if (limites && o.categoria !== 6) pts.forEach((p) => limites.extend(p));
  }
  return lista.length > 0;
}

/** Voce (ponto pulsante) e, se houver, a casa. */
export function desenharVoce(g: L.LayerGroup, voce: Ponto, casa: Ponto | null = null) {
  if (casa) L.marker(ll(casa), { icon: L.divIcon({ className: "casa-marca", iconSize: [12, 12] }), title: "Sua casa", keyboard: false }).addTo(g);
  L.marker(ll(voce), { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
}

/** Ponto a `km` de `p` no rumo `graus` (aproximacao plana: distancias de algumas dezenas de km). */
const andar = (p: { lat: number; lon: number }, graus: number, km: number): [number, number] => [
  p.lat + (km * Math.cos((graus * Math.PI) / 180)) / 110.57,
  p.lon + (km * Math.sin((graus * Math.PI) / 180)) / (111.32 * Math.cos((p.lat * Math.PI) / 180)),
];

/** Tempestades com raios (GOES-19): raios dos ultimos 30 min pela idade, area da celula, trilha e cone da proxima 1 h. */
const diaMes = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });

/** Onde ja alagou: pontos (historico proprio: maior e mais forte quanto mais vezes; oficial: contorno) e areas oficiais. */
export function desenharAlagamentos(g: L.LayerGroup, a: Alagamentos): boolean {
  for (const x of a.areas) {
    L.polygon(x.poligono, { className: "alagou-area" }).bindPopup(balao(x.nome, `${x.fonte}`), OPCOES_BALAO).addTo(g);
  }
  for (const p of a.pontos) {
    const vezes = p.vezes ?? 0;
    L.circleMarker([p.lat, p.lon], { radius: p.oficial ? 5 : Math.min(9, 4 + vezes), className: `alagou${p.oficial ? " oficial" : vezes >= 3 ? " frequente" : ""}` })
      .bindPopup(balao(p.rua || "Ponto de alagamento",
        p.oficial ? `Levantamento oficial${p.ano ? ` de ${p.ano}` : ""}` : `Alagou em ${vezes} dia${vezes === 1 ? "" : "s"}${p.ultimo ? `; último ${diaMes(p.ultimo)}` : ""}`,
        p.fonte), OPCOES_BALAO).addTo(g);
  }
  return a.pontos.length + a.areas.length > 0;
}

export function desenharTempestade(g: L.LayerGroup, t: Tempestade, limites: L.LatLngBounds | null = null): boolean {
  for (const r of t.raios) {
    L.circleMarker([r.lat, r.lon], { radius: 2, className: `raio-glm idade-${r.idade_min <= 10 ? 0 : r.idade_min <= 20 ? 1 : 2}`, interactive: false }).addTo(g);
  }
  for (const c of t.celulas) {
    const trilha = c.trilha.map((p) => [p.lat, p.lon] as L.LatLngTuple);
    if (trilha.length > 1) L.polyline(trilha, { className: "celula-trilha", interactive: false }).addTo(g);
    if (c.vel_kmh && c.rumo != null) {
      const frente = andar(c, c.rumo, c.vel_kmh);   // onde o centro estara em 1 h
      const esq = andar({ lat: frente[0], lon: frente[1] }, c.rumo - 90, c.raio_km + c.vel_kmh * 0.35);
      const dir = andar({ lat: frente[0], lon: frente[1] }, c.rumo + 90, c.raio_km + c.vel_kmh * 0.35);
      const tras1 = andar(c, c.rumo - 90, c.raio_km), tras2 = andar(c, c.rumo + 90, c.raio_km);
      L.polygon([tras1, esq, dir, tras2], { className: `celula-cone${c.chega ? " chega" : ""}`, interactive: false }).addTo(g);
    }
    const raios = c.com_raios !== false;
    L.circle([c.lat, c.lon], { radius: c.raio_km * 1000, className: `celula-area ${c.intensidade}${c.chega ? " chega" : ""}${raios ? "" : " sem-raios"}` })
      .bindPopup(balao(`Tempestade ${c.intensidade} ${raios ? "com raios" : "sem raios"}${c.salto ? (raios ? " (raios aumentando)" : " (se fortalecendo)") : ""}`,
        raios ? `${c.raios_10min} raios em 10 min` : `nuvem a ${Math.round((c.tb_min ?? 0) - 273)} °C no topo${c.chuva_mmh ? `; chuva estimada de ~${Math.round(c.chuva_mmh)} mm/h` : ""}`,
        c.vel_kmh != null && c.rumo != null ? `andando a ${c.vel_kmh} km/h` : "parada ou sem direção definida",
        c.chega ? (c.eta_min ? `chega em ~${c.eta_min} min` : "sobre você") : `a ${Math.round(c.dist_km)} km`), OPCOES_BALAO).addTo(g);
    if (limites && c.dist_km <= 120) limites.extend([c.lat, c.lon]);
  }
  // estacoes em terra que medem algo agora (rajada, chuva da hora, trovoada): confirmam o que o satelite ve
  for (const e of t.estacoes ?? []) {
    if (!e.texto) continue;
    L.circleMarker([e.lat, e.lon], { radius: 6, className: `estacao-tempo n${e.nivel}${e.aprox ? " aprox" : ""}` })
      .bindPopup(balao(e.nome, e.texto, `${e.fonte}${e.aprox ? " (posição pelo centro do município)" : ""}`), OPCOES_BALAO).addTo(g);
  }
  return t.celulas.length > 0 || t.raios.length > 0;
}
