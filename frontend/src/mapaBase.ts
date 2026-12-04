// Mapa de fundo comum (Esri Dark Gray: fundo + nomes, sem chave de API) e utilitarios dos mapas Leaflet.
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Ponto } from "./tipos";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
const ATRIBUICAO =
  'Mapa &copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export const ll = (p: Ponto): L.LatLngExpression => [p.lat, p.lon];

/** Tema da pagina (tokens.css): data-tema na raiz fixa; senao segue o sistema. Sem matchMedia (testes), escuro. */
export function temaEscuro(): boolean {
  const fixo = document.documentElement.dataset.tema;
  if (fixo === "claro") return false;
  if (fixo === "escuro") return true;
  return typeof window.matchMedia !== "function" || window.matchMedia("(prefers-color-scheme: dark)").matches;
}

const urlBase = (camada: "Base" | "Reference", escuro: boolean) => `${ESRI}/World_${escuro ? "Dark" : "Light"}_Gray_${camada}/MapServer/tile/{z}/{y}/{x}`;

/** Cria o mapa com o fundo cinza (claro ou escuro, como a pagina) e a camada de nomes discreta (rotulos do painel por cima).
 *  Base apagada de proposito (ISA-101): a cor fica para os dados. Se o sistema trocar claro/escuro, o fundo troca junto. */
export function criarMapa(div: HTMLElement): L.Map {
  const m = L.map(div, { zoomControl: true, attributionControl: true, worldCopyJump: true, maxZoom: 16 });
  const base = L.tileLayer(urlBase("Base", temaEscuro()), { maxZoom: 16, attribution: ATRIBUICAO }).addTo(m);
  const nomes = L.tileLayer(urlBase("Reference", temaEscuro()), { maxZoom: 16, opacity: 0.5 }).addTo(m);
  if (typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const trocar = () => { base.setUrl(urlBase("Base", temaEscuro())); nomes.setUrl(urlBase("Reference", temaEscuro())); };
    mq.addEventListener?.("change", trocar);
    m.on("unload", () => mq.removeEventListener?.("change", trocar));
  }
  return m;
}

/** Mapa para marcar um ponto exato (a casa): ruas com nomes ou satelite, ate zoom 19. O fundo cinza do painel (zoom 16,
 *  nomes apagados) nao deixa reconhecer a propria rua. Mesmo servidor Esri, ja liberado no CSP. */
export function criarMapaDetalhe(div: HTMLElement): L.Map {
  const m = L.map(div, { zoomControl: true, attributionControl: true, maxZoom: 19 });
  const ruas = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 19, attribution: ATRIBUICAO }).addTo(m);
  const satelite = L.layerGroup([
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, attribution: "Imagens &copy; Esri, Maxar, Earthstar Geographics" }),
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 19, opacity: 0.8 }),
  ]);
  L.control.layers({ Ruas: ruas, "Satélite": satelite }, undefined, { collapsed: false, position: "topright" }).addTo(m);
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
