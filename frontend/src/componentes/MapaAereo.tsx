import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef } from "react";
import { useAeronaves } from "../api";
import { MINUTOS_A_FRENTE, arco, distKm, estiloRota, fmtAlt, fmtRota, pontoAFrente } from "../geo";
import type { AeronaveVivo, Aeronaves, Ponto, Radar } from "../tipos";
import { useLocalizacao } from "../useLocalizacao";

// Esri Dark Gray: fundo + camada de nomes (PNG transparente), sem chave de API
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
const TILES_FUNDO = `${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`;
const TILES_NOMES = `${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`;
const ATRIBUICAO =
  'Mapa &copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ANEIS = [0.2, 0.5, 1];

const ll = (p: Ponto): L.LatLngExpression => [p.lat, p.lon];

/** Elemento com texto seguro (nada vindo da API vira HTML). */
function el(tag: string, classe: string, texto?: string): HTMLElement {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

/** A foto da ultima coleta vira o mesmo formato do ao vivo (sem rota), para o mapa nunca ficar vazio. */
export function daFoto(r: Radar): Aeronaves {
  return { ...r, ac: r.ac.map((a) => ({ ...a, matricula: "", vs: null, squawk: "", rota: null })) };
}

function classeAv(a: AeronaveVivo) {
  return a.emerg ? "emerg" : a.alt === "ground" ? "solo" : "voo";
}

function iconeAeronave(a: AeronaveVivo): L.DivIcon {
  const raiz = el("div", "av-marca");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "-10 -10 20 20");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  const seta = document.createElementNS("http://www.w3.org/2000/svg", typeof a.rumo === "number" ? "path" : "circle");
  if (typeof a.rumo === "number") {
    seta.setAttribute("d", "M0 -8L5.5 6L0 3L-5.5 6Z");
    seta.setAttribute("transform", `rotate(${a.rumo.toFixed(0)})`);
  } else {
    seta.setAttribute("r", "4");
  }
  svg.appendChild(seta);
  raiz.appendChild(svg);
  if (a.alt !== "ground" || a.emerg) {
    const rot = el("span", "av-rot", a.id.slice(0, 10));
    rot.appendChild(el("small", "", fmtAlt(a.alt)));
    raiz.appendChild(rot);
  }
  return L.divIcon({ className: `av-icone ${classeAv(a)}`, html: raiz, iconSize: [22, 22], iconAnchor: [11, 11] });
}

function balao(a: AeronaveVivo): HTMLElement {
  const b = el("div", "balao");
  b.appendChild(el("strong", "", a.id));
  const linhas: [string, string][] = [
    ["Modelo", [a.tipo, a.matricula].filter(Boolean).join(" · ") || "?"],
    ["Altitude", fmtAlt(a.alt) + (typeof a.vs === "number" && Math.abs(a.vs) >= 300 ? (a.vs > 0 ? " ↑" : " ↓") : "")],
    ["Velocidade", typeof a.gs === "number" ? `${(a.gs * 1.852).toFixed(0)} km/h` : "?"],
    ["Rumo", typeof a.rumo === "number" ? `${a.rumo.toFixed(0)}°` : "?"],
    ["Distância", `${a.km.toFixed(1)} km`],
  ];
  if (a.rota) linhas.push(["Rota", `${fmtRota(a.rota)} · ${estiloRota(a.rota).rotulo}`]);
  if (a.emerg) linhas.push(["Squawk", `${a.squawk} (emergência)`]);
  for (const [k, v] of linhas) {
    const l = el("div", "");
    l.appendChild(el("span", "k", k));
    l.appendChild(el("span", "", v));
    b.appendChild(l);
  }
  return b;
}

function desenharAeronaves(grupo: L.LayerGroup, ac: AeronaveVivo[]) {
  grupo.clearLayers();
  for (const a of ac) {
    const rota = a.rota;
    if (rota && a.alt !== "ground") {
      const { classe } = estiloRota(rota);
      L.polyline(arco(a, rota.destino).map(ll), { className: classe, interactive: false }).addTo(grupo);
      const nome = el("span", "", rota.destino.iata || rota.destino.icao);
      L.circleMarker(ll(rota.destino), { radius: 4, className: `${classe} apt-destino`, interactive: false })
        .bindTooltip(nome, { permanent: true, direction: "right", className: "rot-destino" })
        .addTo(grupo);
    }
    const frente = pontoAFrente(a);
    if (frente) L.polyline([ll(a), ll(frente)], { className: `vetor ${classeAv(a)}`, interactive: false }).addTo(grupo);
    L.marker(ll(a), { icon: iconeAeronave(a), zIndexOffset: a.emerg ? 1000 : 0, keyboard: false })
      .bindPopup(balao(a), { className: "balao-hud", closeButton: false })
      .addTo(grupo);
  }
}

function Controle({ loc }: { loc: ReturnType<typeof useLocalizacao> }) {
  const texto =
    loc.fonte === "navegador"
      ? `Centro: sua posição (navegador${loc.precisaoM ? `, ±${Math.round(loc.precisaoM)} m` : ""})`
      : "Centro: CASA_LAT/LON do .env (aproximado)";
  return (
    <div className="mapa-ctl">
      <span className="sub">{texto}</span>
      {loc.fonte === "navegador" ? (
        <button type="button" onClick={loc.usarCasa}>Usar posição do .env</button>
      ) : (
        <button type="button" onClick={loc.usarNavegador} disabled={loc.buscando}>
          {loc.buscando ? "Localizando…" : "◎ Usar minha localização"}
        </button>
      )}
      {loc.erro && <span className="mapa-erro">{loc.erro}</span>}
    </div>
  );
}

export function MapaAereo({ foto }: { foto: Radar }) {
  const loc = useLocalizacao();
  const vivo = useAeronaves(loc.ponto, foto.raio_km);
  const fotoConvertida = useMemo(() => daFoto(foto), [foto]);
  const dados = vivo.dados ?? fotoConvertida;
  const aoVivo = vivo.dados !== null && vivo.erro === null;
  const centro = vivo.dados?.centro ?? loc.ponto ?? foto.centro;

  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const base = useRef<L.LayerGroup | null>(null);
  const avioes = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const m = L.map(div.current!, { zoomControl: true, attributionControl: true, worldCopyJump: true });
    m.setMaxZoom(16); // limite dos servicos Canvas da Esri
    L.tileLayer(TILES_FUNDO, { maxZoom: 16, attribution: ATRIBUICAO }).addTo(m);
    L.tileLayer(TILES_NOMES, { maxZoom: 16, opacity: 0.5 }).addTo(m); // nomes discretos: rotulos das aeronaves por cima
    base.current = L.layerGroup().addTo(m);
    avioes.current = L.layerGroup().addTo(m);
    mapa.current = m;
    return () => {
      m.remove();
      mapa.current = null;
    };
  }, []);

  // centro, aneis de distancia e enquadramento: so quando o centro ou o raio mudam
  useEffect(() => {
    const m = mapa.current;
    const g = base.current;
    if (!m || !g) return;
    g.clearLayers();
    for (const f of ANEIS) {
      L.circle(ll(centro), { radius: dados.raio_km * f * 1000, className: "anel-mapa", interactive: false }).addTo(g);
    }
    const { nome, ...apt } = dados.aeroporto;
    if (distKm(centro, apt) <= dados.raio_km) {
      L.circleMarker(ll(apt), { radius: 3, className: "apt-ref", interactive: false })
        .bindTooltip(el("span", "", nome), { permanent: true, direction: "right", className: "rot-destino" })
        .addTo(g);
    }
    L.marker(ll(centro), { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
    const caixa = L.latLng(centro.lat, centro.lon).toBounds(dados.raio_km * 2000);
    if (m.getSize().x > 0) m.fitBounds(caixa, { padding: [8, 8] });
    else m.setView(ll(centro), 9); // sem tamanho ainda (testes): evita zoom invalido
  }, [centro.lat, centro.lon, dados.raio_km]); // eslint-disable-line -- centro e recriado a cada render

  useEffect(() => {
    if (avioes.current) desenharAeronaves(avioes.current, dados.ac);
  }, [dados.ac]);

  return (
    <div className="mapa-bloco">
      <Controle loc={loc} />
      <div className="mapa" ref={div} role="region" aria-label={`Mapa: ${dados.ac.length} aeronave(s) a até ${dados.raio_km} km`} />
      <div className="legenda sub">
        <span><i className="l-vetor" /> direção nos próximos {MINUTOS_A_FRENTE} min</span>
        <span><i className="l-rota" /> rota programada até o destino (base pública)</span>
        <span><i className="l-incerta" /> rota não confirmada pelo rumo</span>
      </div>
      <div className="alvos">
        <div className="sub">
          {aoVivo
            ? `${dados.ac.length} no raio de ${dados.raio_km} km · ao vivo ${dados.hora}`
            : `${dados.ac.length} no raio de ${dados.raio_km} km · foto da coleta das ${dados.hora}` +
              (vivo.erro ? ` · ao vivo indisponível (${vivo.erro})` : "")}
        </div>
        <ul>
          {dados.ac.map((a, i) => {
            const partes = [a.id, a.tipo, `${a.km.toFixed(1)} km`, fmtAlt(a.alt)];
            if (typeof a.gs === "number") partes.push(`${(a.gs * 1.852).toFixed(0)} km/h`);
            if (a.rota) partes.push(fmtRota(a.rota) + (a.rota.plausivel ? "" : " (?)"));
            return <li key={`${a.id}-${i}`} className={a.emerg ? "emerg" : undefined}>{partes.filter(Boolean).join(" · ")}</li>;
          })}
        </ul>
      </div>
    </div>
  );
}
