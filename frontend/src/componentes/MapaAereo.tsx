import { Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import { useAeronaves } from "../api";
import { MINUTOS_A_FRENTE, arco, distKm, estiloRota, fmtAlt, fmtRota, pontoAFrente } from "../geo";
import type { AeronaveVivo, Aeronaves, Radar } from "../tipos";
import { useLocal } from "../localizacao";
import { criarMapa, el, ll } from "../mapaBase";

const ANEIS = [0.2, 0.5, 1];

/** Hora ISO (UTC) no fuso do navegador; cópias offline antigas podem vir "HH:MM" — mostra como está. */
function fmtHora(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** A foto da ultima coleta vira o mesmo formato do ao vivo (sem rota), para o mapa nunca ficar vazio. */
export function daFoto(r: Radar): Aeronaves {
  return { ...r, ac: r.ac.map((a) => ({ ...a, matricula: "", vs: null, squawk: "", rota: null })) };
}

/** De onde vêm as aeronaves; vazio quando a resposta não diz (foto antiga). */
export function textoFontes(d: Pick<Aeronaves, "fontes" | "falhas">): string {
  if (!d.fontes?.length) return "";
  const falhas = (d.falhas ?? []).map((f) => {
    const [rede, ...motivo] = f.split(": ");
    return ` · sem resposta de ${rede}${motivo.length ? ` (${motivo.join(": ")})` : ""}: pode faltar aeronave na lista`;
  });
  return `Fontes: ${d.fontes.join(" + ")} · redes comunitárias de ADS-B, podem não ver todos os voos${falhas.join("")}`;
}

function classeAv(a: AeronaveVivo) {
  return a.emerg ? "emerg" : a.alt === "ground" ? "solo" : "voo";
}

export function iconeAeronave(a: AeronaveVivo): L.DivIcon {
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

export function balao(a: AeronaveVivo): HTMLElement {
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

function Controle({ navegador }: { navegador: boolean }) {
  return (
    <div className="mapa-ctl">
      <span className="sub">
        {navegador
          ? "Centro: o ponto escolhido na barra lateral"
          : "Centro: posição aproximada · ative sua localização ou escolha um lugar na barra lateral"}
      </span>
    </div>
  );
}

export function MapaAereo({ foto }: { foto: Radar }) {
  const loc = useLocal();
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
    const m = criarMapa(div.current!);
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
    const apt = dados.aeroporto;
    if (apt && distKm(centro, apt) <= dados.raio_km) {
      L.circleMarker(ll(apt), { radius: 3, className: "apt-ref", interactive: false })
        .bindTooltip(el("span", "", apt.nome), { permanent: true, direction: "right", className: "rot-destino" })
        .addTo(g);
    }
    L.marker(ll(centro), { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
    const caixa = L.latLng(centro.lat, centro.lon).toBounds(dados.raio_km * 2000);
    if (m.getSize().x > 0) m.fitBounds(caixa, { padding: [8, 8] });
    else m.setView(ll(centro), 9); // sem tamanho ainda (testes): evita zoom invalido
  }, [centro.lat, centro.lon, dados.raio_km, dados.aeroporto?.nome]); // eslint-disable-line -- centro e recriado a cada render

  useEffect(() => {
    if (avioes.current) desenharAeronaves(avioes.current, dados.ac);
  }, [dados.ac]);

  return (
    <div className="mapa-bloco">
      <Controle navegador={loc.fonte !== "servidor"} />
      <div className="mapa" ref={div} role="region" aria-label={`Mapa: ${dados.ac.length} aeronave(s) a até ${dados.raio_km} km`} />
      <div className="legenda sub">
        <span><i className="l-vetor" /> direção nos próximos {MINUTOS_A_FRENTE} min</span>
        <span><i className="l-rota" /> rota programada até o destino (base pública)</span>
        <span><i className="l-incerta" /> rota não confirmada pelo rumo</span>
      </div>
      <div className="alvos">
        <div className="sub">
          {aoVivo
            ? `${dados.ac.length} no raio de ${dados.raio_km} km · ao vivo ${fmtHora(dados.hora)}`
            : `${dados.ac.length} no raio de ${dados.raio_km} km · foto da coleta das ${fmtHora(dados.hora)}` +
              (vivo.erro ? ` · ao vivo indisponível (${vivo.erro})` : "")}
        </div>
        {textoFontes(dados) && <div className="sub av-fontes">{textoFontes(dados)}</div>}
        {dados.ac.length > 0 && (
          <TableContainer component={Paper} className="saude-tabela">
            <Table aria-label="Aeronaves no raio">
              <TableHead><TableRow><TableCell>Voo</TableCell><TableCell className="col-larga">Modelo</TableCell>
                <TableCell align="right">Distância</TableCell><TableCell align="right">Altitude</TableCell>
                <TableCell align="right" className="col-larga">Velocidade</TableCell><TableCell>Rota</TableCell></TableRow></TableHead>
              <TableBody>
                {dados.ac.map((a, i) => (
                  <TableRow key={`${a.id}-${i}`} className={`av-lin${a.emerg ? " emerg" : ""}`}>
                    <TableCell component="th" scope="row" className="tab-nome">
                      {a.id}{a.emerg && <Chip className="av-emerg" label={`Emergência ${a.squawk}`.trim()} color="error" />}
                    </TableCell>
                    <TableCell className="col-larga">{a.tipo || "—"}</TableCell>
                    <TableCell align="right">{`${a.km.toFixed(1)} km`}</TableCell>
                    <TableCell align="right">{fmtAlt(a.alt)}</TableCell>
                    <TableCell align="right" className="col-larga">{typeof a.gs === "number" ? `${(a.gs * 1.852).toFixed(0)} km/h` : "—"}</TableCell>
                    <TableCell>{a.rota ? fmtRota(a.rota) + (a.rota.plausivel ? "" : " (?)") : <span className="fraco">—</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </div>
    </div>
  );
}
