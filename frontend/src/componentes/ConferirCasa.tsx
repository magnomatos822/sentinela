// Conferir a casa no mapa antes de salvar: a posicao do navegador pode errar por centenas de metros (rede) ou por
// quilometros (notebook sem GPS: IP/Wi-Fi), e a busca devolve o centro da rua ou do bairro. O marcador arrasta, tocar no
// mapa move, e a busca aqui dentro leva o marcador para perto da casa antes do ajuste fino (ruas ou satelite).
import { useEffect, useRef, useState, type FormEvent } from "react";
import L from "leaflet";
import { buscarLugares } from "../api";
import { criarMapaDetalhe, ll } from "../mapaBase";
import type { Ponto } from "../tipos";
import type { Lugar } from "../useLocalizacao";

/** Margem a partir da qual a leitura do navegador provavelmente nao e a casa (GPS de celular ao ar livre fica em ~5-30 m). */
export const PRECISAO_DUVIDOSA_M = 100;
/** Acima disso a posicao veio da internet (IP/Wi-Fi), tipico de notebook e computador: pode ser outro bairro ou cidade. */
export const PRECISAO_SEM_GPS_M = 1000;

const zoomPara = (precisaoM: number | null) => (precisaoM == null ? 17 : precisaoM > PRECISAO_SEM_GPS_M ? 13 : precisaoM > 300 ? 15 : 18);
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1).replace(".", ",")} km` : `${Math.round(m)} m`);

export function ConferirCasa({ inicio, precisaoM = null, onSalvar, onVoltar }: {
  inicio: Ponto; precisaoM?: number | null; onSalvar: (p: Ponto) => void; onVoltar: () => void;
}) {
  const div = useRef<HTMLDivElement>(null);
  const mapa = useRef<{ m: L.Map; marca: L.Marker; circulo: L.Circle | null } | null>(null);
  const [ponto, setPonto] = useState<Ponto>(inicio);
  const [margem, setMargem] = useState<number | null>(precisaoM);
  const [texto, setTexto] = useState(""), [achados, setAchados] = useState<Lugar[] | null>(null), [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!div.current) return;
    const m = criarMapaDetalhe(div.current);
    m.setView(ll(inicio), zoomPara(precisaoM));
    const circulo = precisaoM ? L.circle(ll(inicio), { radius: precisaoM, className: "casa-precisao", interactive: false }).addTo(m) : null;
    const marca = L.marker(ll(inicio), {
      draggable: true, title: "Sua casa: arraste até o lugar certo", keyboard: true,
      icon: L.divIcon({ className: "casa-marca casa-marca-grande", iconSize: [18, 18] }),
    }).addTo(m);
    const mover = (p: L.LatLng) => { marca.setLatLng(p); setPonto({ lat: p.lat, lon: p.lng }); };
    marca.on("dragend", () => mover(marca.getLatLng()));
    m.on("click", (e: L.LeafletMouseEvent) => mover(e.latlng));
    mapa.current = { m, marca, circulo };
    const t = setTimeout(() => m.invalidateSize(), 0);   // a lateral pode ter acabado de abrir
    return () => { clearTimeout(t); m.remove(); mapa.current = null; };
  }, [inicio, precisaoM]);

  const irPara = (l: Lugar) => {
    setPonto({ lat: l.lat, lon: l.lon }); setMargem(null); setAchados(null); setMsg(null);
    const a = mapa.current;
    if (!a) return;
    a.circulo?.remove(); a.circulo = null;          // a margem era da leitura do navegador, nao vale mais
    a.marca.setLatLng(ll(l)); a.m.setView(ll(l), 17);
  };
  const buscar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg("buscando…");
    try { const l = await buscarLugares(texto); setAchados(l); setMsg(l.length ? null : "nada encontrado: tente o CEP, ou rua, bairro e cidade"); }
    catch { setMsg("busca indisponível agora"); }
  };

  return (
    <div className="casa-conferir">
      {margem != null && margem > PRECISAO_SEM_GPS_M ? (
        <div className="sub casa-aviso">
          Este aparelho não tem GPS: a posição veio da internet (margem de ±{km(margem)}) e pode estar em outro bairro ou
          cidade. Busque seu endereço abaixo e depois ajuste o marcador.
        </div>
      ) : margem != null && margem > PRECISAO_DUVIDOSA_M ? (
        <div className="sub casa-aviso">O navegador deu a posição com margem de ±{km(margem)}: confira no mapa antes de salvar.</div>
      ) : null}
      <form className="loc-busca" onSubmit={buscar} role="search">
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="CEP e número, ou rua, bairro, cidade…"
          aria-label="Levar o marcador até o endereço" minLength={2} required />
        <button type="submit">buscar</button>
      </form>
      {achados && achados.length > 0 && (
        <ul className="loc-lista">{achados.map((l) => <li key={`${l.lat},${l.lon}`}><button type="button" onClick={() => irPara(l)}>{l.nome}</button></li>)}</ul>
      )}
      {msg && <div className="sub">{msg}</div>}
      <div className="sub">Arraste o marcador (ou toque no mapa) até a sua casa. Em "Satélite" dá para ver o telhado.</div>
      <div ref={div} className="casa-mapa" role="application" aria-label="Mapa para marcar a casa" />
      <div className="loc-recentes">
        <button type="button" onClick={() => onSalvar(ponto)}>Salvar aqui</button>
        <button type="button" onClick={onVoltar}>Voltar</button>
      </div>
    </div>
  );
}
