// Mapa de fundo comum (Esri Dark Gray: fundo + nomes, sem chave de API) e utilitarios dos mapas Leaflet.
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Ponto } from "./tipos";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
const ATRIBUICAO =
  'Mapa &copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export const ll = (p: Ponto): L.LatLngExpression => [p.lat, p.lon];

/** Cria o mapa com o fundo escuro e a camada de nomes discreta (rotulos do painel ficam por cima). */
export function criarMapa(div: HTMLElement): L.Map {
  const m = L.map(div, { zoomControl: true, attributionControl: true, worldCopyJump: true, maxZoom: 16 });
  L.tileLayer(`${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, attribution: ATRIBUICAO }).addTo(m);
  L.tileLayer(`${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16, opacity: 0.5 }).addTo(m);
  return m;
}

/** Elemento com texto seguro (nada vindo da API vira HTML). */
export function el(tag: string, classe: string, texto?: string): HTMLElement {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

/** Enquadra os limites; sem tamanho ainda (testes, aba oculta) usa setView para nao gerar zoom invalido. */
export function enquadrar(m: L.Map, limites: L.LatLngBounds, centro: Ponto, zoomReserva = 9) {
  if (m.getSize().x > 0) m.fitBounds(limites, { padding: [12, 12], maxZoom: 11 });
  else m.setView(ll(centro), zoomReserva);
}
