import L from "leaflet";
import { Chip } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { corSegura, janela } from "../avisos";
import { useLocal } from "../localizacao";
import { criarMapa, el, enquadrar, ll } from "../mapaBase";
import type { Aviso, Avisos, Detalhe } from "../tipos";

const RAIO_CONTEXTO_KM = 300; // igual a AVISOS_RAIO_CONTEXTO_KM do backend

const hora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");

/** Onde o aviso esta em relacao a voce. "Atinge voce" usa a cor do nivel do Sentinela (texto sempre legivel). */
function Situacao({ a }: { a: Aviso }) {
  if (a.atinge) return <Chip className="av-tag atinge" label="Atinge você" color={a.grau >= 3 ? "error" : a.grau >= 2 ? "alerta" : "warning"} />;
  if (a.atinge === null) return <Chip className="av-tag" label="Área não informada" />;
  return <Chip className="av-tag" label={`A ${a.distancia_km?.toFixed(0)} km de você`} />;
}

/** Quem atinge voce primeiro, depois o mais grave (empate: ordem da fonte). */
export const ordenarAvisos = (lista: Aviso[]) =>
  lista.map((a, i) => ({ a, i })).sort((x, y) => Number(!!y.a.atinge) - Number(!!x.a.atinge) || y.a.grau - x.a.grau || x.i - y.i).map((x) => x.a);

export function AvisoCartao({ a, agora }: { a: Aviso; agora?: number }) {
  const j = janela(a, agora);
  return (
    <article className={`av-cartao grau${a.grau}${a.atinge ? " atinge" : ""}`} style={{ ["--sev" as string]: corSegura(a) }}>
      <header>
        <span className="av-ev">{a.evento || a.titulo}</span>
        <span className="av-sev"><i aria-hidden="true" /><Chip label={a.severidade} /></span>
        <Situacao a={a} />
      </header>
      <div className="av-tempo">
        <div className="av-barra" aria-hidden="true">
          {j.fracao !== null && <i style={{ width: `${Math.round(Math.min(1, Math.max(0, j.fracao)) * 100)}%` }} />}
        </div>
        <span>{j.texto}</span>
        <span className="fraco">{[a.inicio && `de ${hora(a.inicio)}`, a.fim && `até ${hora(a.fim)}`].filter(Boolean).join(" ")}</span>
      </div>
      {a.area && <div className="av-area" title={a.area}>{a.area}</div>}
      {a.riscos.length > 0 && <ul className="av-riscos">{a.riscos.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      {a.instrucoes.length > 0 && (
        <details open={!!a.atinge}>
          <summary>O que fazer</summary>
          <ul>{a.instrucoes.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </details>
      )}
      {a.link && /^https?:\/\//i.test(a.link) && (
        <a className="av-link" href={a.link} target="_blank" rel="noopener noreferrer">{`Fonte oficial (${a.fonte}) ↗`}</a>
      )}
    </article>
  );
}

function MapaAvisos({ dados }: { dados: Avisos }) {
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
    // enquadra o que importa: avisos que atingem voce; sem eles, o raio de contexto (300 km) em volta
    const limites = L.latLngBounds([ll(voce)]);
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
        p.bindPopup(b, { className: "balao-hud", closeButton: false }).addTo(g);
        if (a.atinge) {
          limites.extend(p.getBounds());
          algumAtinge = true;
        }
      }
    };
    dados.proximos.forEach((a) => desenhar(a, true));
    dados.ativos.forEach((a) => desenhar(a, false));
    L.marker(ll(voce), { icon: L.divIcon({ className: "voce", iconSize: [14, 14] }), interactive: false, keyboard: false }).addTo(g);
    enquadrar(m, algumAtinge ? limites : L.latLng(voce.lat, voce.lon).toBounds(2 * RAIO_CONTEXTO_KM * 1000), voce, 7);
  }, [dados]);

  const n = dados.ativos.length + dados.proximos.length;
  return <div className="mapa mapa-avisos" ref={div} role="region" aria-label={`Mapa de avisos: ${n} perto de você`} />;
}

/** Mapa num bloco recolhivel: aberto quando ha aviso ativo ou previsto por perto. Fechado, o Leaflet nem e montado. */
function MapaRecolhivel({ dados }: { dados: Avisos }) {
  const [aberto, setAberto] = useState(dados.ativos.length + dados.proximos.length > 0);
  return (
    <details className="amb-bloco av-mapa" open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary className="amb-tit">Mapa dos avisos</summary>
      {aberto && <MapaAvisos dados={dados} />}
    </details>
  );
}

export function PainelAvisos({ dados, erro, detalhes }: { dados: Avisos | null; erro: string | null; detalhes: Detalhe[] }) {
  const loc = useLocal();
  if (!dados) {
    return (
      <>
        <div className="sub">{erro ? `Avisos para sua localização indisponíveis (${erro}): mostrando a última coleta.` : "buscando avisos para sua localização…"}</div>
        <ul>{detalhes.map((d, i) => <li key={i}>{d.t}</li>)}</ul>
      </>
    );
  }
  const onde = dados.pais?.nome ?? "local sem país identificado";
  const origem = loc.fonte === "lugar" ? "o lugar escolhido" : loc.fonte === "navegador" ? "sua localização" : "a posição aproximada";
  if (!dados.cobertura) {
    return (
      <div className="av-vazio n-x">
        <strong>Nenhuma fonte de avisos meteorológicos cobre {onde}.</strong>
        <span className="sub">Fontes usadas: INMET (Brasil), NWS (EUA) e o agregador da Organização Meteorológica Mundial (cerca de 50 países).</span>
      </div>
    );
  }
  const meus = dados.ativos.filter((a) => a.atinge);
  return (
    <div className="avisos">
      <div className="vg-meta">
        <span>{`Fonte: ${dados.fonte}`}</span><span>{onde}</span><span>{`Para ${origem}`}</span>
        {dados.pendentes > 0 && <span>{`Baixando mais ${dados.pendentes} aviso(s) da WMO…`}</span>}
        {erro && <span className="vg-fora">{`Atualização falhou (${erro})`}</span>}
      </div>
      {dados.erro && <div className="av-nota n1">{dados.erro}</div>}
      {dados.nota && <div className="av-nota">{dados.nota}</div>}
      <MapaRecolhivel dados={dados} />
      <section>
        <div className="vg-cab">
          <h3 className="av-sec">Ativos agora</h3>
          {dados.ativos.length > 0 && <span className="vg-meta">{`${meus.length} atinge(m) você`}</span>}
        </div>
        {dados.ativos.length ? (
          <div className="av-lista">{ordenarAvisos(dados.ativos).map((a) => <AvisoCartao key={a.id} a={a} />)}</div>
        ) : (
          <div className="av-vazio">Nenhum aviso ativo na sua localização nem nos arredores.</div>
        )}
      </section>
      {dados.proximos.length > 0 && (
        <section>
          <h3 className="av-sec">Próximos</h3>
          <div className="av-lista">{ordenarAvisos(dados.proximos).map((a) => <AvisoCartao key={a.id} a={a} />)}</div>
        </section>
      )}
      {dados.longe_no_pais > 0 && (
        <div className="sub">{`${dados.longe_no_pais} aviso(s) em outras regiões do país, longe de você (não mostrados).`}</div>
      )}
    </div>
  );
}
