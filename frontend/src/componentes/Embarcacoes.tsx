// Embarcacoes perto da orla (AIS pelo aisstream.io, GET /api/embarcacoes): mapa e lista, dentro do card Mar e costa.
// A cor diz o tipo, mas o tipo tambem vai escrito na legenda, no balao e na lista (cor nunca e a unica pista).
import { Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { useEmbarcacoes } from "../api";
import { criarMapa, el, enquadrar } from "../mapaBase";
import type { Embarcacao, Embarcacoes, Ponto } from "../tipos";
import { balao } from "./MapaRiscos";

export const CATEGORIAS: Record<string, string> = {
  carga: "carga", tanque: "tanque", passageiros: "passageiros", pesca: "pesca", recreio: "recreio",
  servico: "serviço (rebocador, prático…)", outro: "outro", desconhecido: "tipo ainda desconhecido",
};
const MAX_LISTA = 12;
export const nos = (v: number | null) => (v === null ? "—" : `${v.toFixed(1).replace(".", ",")} nós`);
export const nomeNavio = (n: Embarcacao) => n.nome ?? `MMSI ${n.mmsi}`;
const classeNavio = (n: Embarcacao) => (n.socorro ? "socorro" : `cat-${n.categoria ?? "desconhecido"}`);

export function icone(n: Embarcacao): L.DivIcon {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "-10 -10 20 20");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  const movendo = !n.parado && n.rumo !== null;
  const f = document.createElementNS("http://www.w3.org/2000/svg", movendo ? "path" : "circle");
  if (movendo) {
    f.setAttribute("d", "M0 -8L4.5 6L0 3.5L-4.5 6Z");
    f.setAttribute("transform", `rotate(${n.rumo!.toFixed(0)})`);
  } else f.setAttribute("r", "4");
  svg.appendChild(f);
  const raiz = el("div", "emb-marca");
  raiz.appendChild(svg);
  return L.divIcon({ className: `emb-icone ${classeNavio(n)}`, html: raiz, iconSize: [18, 18], iconAnchor: [9, 9] });
}

function MapaEmbarcacoes({ centro, navios, raioKm }: { centro: Ponto; navios: Embarcacao[]; raioKm: number }) {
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
    const limites = L.latLng(centro.lat, centro.lon).toBounds(2 * 8_000);
    L.circle([centro.lat, centro.lon], { radius: raioKm * 1000, className: "anel-risco anel-emb", interactive: false }).addTo(g);
    for (const n of navios) {
      L.marker([n.lat, n.lon], { icon: icone(n), title: nomeNavio(n) })
        .bindPopup(balao(nomeNavio(n), n.socorro ? `SINAL DE SOCORRO: ${n.socorro}` : CATEGORIAS[n.categoria ?? "desconhecido"],
          n.status ?? "", n.parado ? "parado" : `${nos(n.sog)}${n.rumo !== null ? ` · rumo ${n.rumo.toFixed(0)}°` : ""}`,
          n.destino ? `destino ${n.destino}` : "", `${n.km.toFixed(1)} km · posição de ${n.idade_min} min atrás`),
        { className: "balao-hud", closeButton: false }).addTo(g);
      limites.extend([n.lat, n.lon]);
    }
    L.marker([centro.lat, centro.lon], { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
    enquadrar(m, limites, centro, 10);
  }, [centro.lat, centro.lon, navios, raioKm]);
  return <div className="mapa mapa-emb" ref={div} role="region" aria-label={`Mapa de embarcações: ${navios.length} a até ${raioKm} km`} />;
}

/** Texto de situacao quando nao ha embarcacao: coletando, sem receptor que cubra a orla ou fonte com erro. */
export function situacao(e: Embarcacoes): string | null {
  if (!e.ativo) return "Fonte não configurada nesta instalação.";
  if (e.erro && !e.conectado) return `Fonte ${e.erro}.`;
  if (e.navios.length) return null;
  const min = e.minutos_coletando ?? 0;
  if (min < 5) return `Coletando há ${min} min: embarcações paradas só transmitem a cada ~3 min.`;
  return `Nenhuma embarcação recebida em ${min} min a até ${e.raio_km} km. Provavelmente nenhum receptor AIS cobre esta orla `
    + "(a fonte depende de antenas de voluntários); não significa mar vazio.";
}

export function ListaEmbarcacoes({ dados }: { dados: Embarcacoes }) {
  const cats = Object.entries(dados.por_categoria ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="aqi-cab">
        <span className="aqi-num">{dados.total ?? dados.navios.length}</span>
        <span className="fraco">{`embarcação(ões) a até ${dados.raio_km} km · ${dados.navios.filter((n) => !n.parado).length} em movimento`}</span>
      </div>
      <div className="legenda sub emb-legenda">
        {cats.map(([c, q]) => <span key={c}><i className={`l-emb cat-${c}`} />{`${CATEGORIAS[c] ?? c} (${q})`}</span>)}
        <span>▲ em movimento (aponta o rumo) · ● parado</span>
      </div>
      <TableContainer component={Paper} className="saude-tabela">
        <Table aria-label="Embarcações mais próximas">
          <TableHead><TableRow><TableCell>Embarcação</TableCell><TableCell>Tipo</TableCell>
            <TableCell className="col-larga">Movimento</TableCell><TableCell align="right">Distância</TableCell></TableRow></TableHead>
          <TableBody>
            {dados.navios.slice(0, MAX_LISTA).map((n) => (
              <TableRow key={n.mmsi} className={`tab-emb${n.socorro ? " emb-socorro" : ""}`}>
                <TableCell component="th" scope="row" className="tab-nome">{nomeNavio(n)}</TableCell>
                <TableCell>{n.socorro ? <Chip label={`SOCORRO: ${n.socorro}`} color="error" />
                  : <Chip className="emb-tipo" label={CATEGORIAS[n.categoria ?? "desconhecido"]} />}</TableCell>
                <TableCell className="col-larga fraco">{[n.parado ? "parado" : nos(n.sog), n.status, n.destino && `→ ${n.destino}`].filter(Boolean).join(" · ")}</TableCell>
                <TableCell align="right">{`${n.km.toFixed(1).replace(".", ",")} km`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {dados.navios.length > MAX_LISTA && <div className="fraco">{`Mais ${dados.navios.length - MAX_LISTA} embarcação(ões) só no mapa.`}</div>}
    </>
  );
}

export function BlocoEmbarcacoes({ centro }: { centro: Ponto }) {
  const { dados, erro } = useEmbarcacoes(centro);
  const sit = dados && situacao(dados);
  return (
    <section className="amb-bloco largo emb">
      <h3 className="amb-tit">Embarcações perto da orla (AIS)</h3>
      {!dados ? <div className="amb-na">{erro ? `Embarcações indisponíveis (${erro}).` : "buscando embarcações…"}</div> : (
        <>
          {sit && <div className={dados.ativo && !dados.erro ? "amb-na" : "amb-fora"}>{sit}</div>}
          {dados.navios.length > 0 && (
            <>
              <MapaEmbarcacoes centro={centro} navios={dados.navios} raioKm={dados.raio_km} />
              <ListaEmbarcacoes dados={dados} />
            </>
          )}
          <div className="fraco">
            {"Posições AIS ao vivo pelo aisstream.io (antenas de voluntários; sem garantia de cobertura). Informativo: não muda o nível do card. "
              + "Barcos pequenos e de pesca artesanal em geral não transmitem AIS."}
          </div>
        </>
      )}
    </section>
  );
}
