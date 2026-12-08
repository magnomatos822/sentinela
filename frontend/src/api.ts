import { useEffect, useRef, useState } from "react";
import { EVENTO_SESSAO } from "./conta";
import type { Lugar } from "./useLocalizacao";
import type { Aeronaves, Alagamentos, Avisos, Backup, EconomiaCard, Tendencias, Conectividade, Embarcacoes, Estado, HistoricoNiveis, InfraCard, Municipal, NoticiasCard, ServicosPerto, MarCosta, RadarChuva, Tempestade, Ponto, RiscosCard, SaudeCard, TempoCard } from "./tipos";

export const INTERVALO_MS = 60_000;
export const INTERVALO_INICIAL_MS = 5_000; // enquanto o backend faz a primeira coleta
export const INTERVALO_AERONAVES_MS = 10_000;

/** Copia guardada no aparelho (service worker) servida porque o servidor nao respondeu: hora da copia, ou null. */
export const EVENTO_OFFLINE = "sentinela-offline";

async function getJson<T>(url: string, sinal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal: sinal, headers: { Accept: "application/json" } });
  if (r.status === 401 && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENTO_SESSAO));   // sessao acabou
  if (!r.ok) throw new Error(r.status === 503 ? "primeira coleta em andamento" : `HTTP ${r.status}`);
  const offline = r.headers?.get?.("X-Sentinela-Offline") === "1";
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENTO_OFFLINE, { detail: offline ? r.headers.get("X-Sentinela-Guardado") || "?" : null }));
  }
  return r.json();
}

/** Ultima resposta veio da copia do aparelho? Devolve a hora da copia mais antiga em uso, ou null. */
export function useOffline(): string | null {
  const [desde, setDesde] = useState<string | null>(null);
  useEffect(() => {
    const ouvir = (e: Event) => {
      const d = (e as CustomEvent<string | null>).detail;
      setDesde((atual) => (d ? (atual && atual < d ? atual : d) : null));
    };
    window.addEventListener(EVENTO_OFFLINE, ouvir);
    return () => window.removeEventListener(EVENTO_OFFLINE, ouvir);
  }, []);
  return desde;
}

export const buscarEstado = (sinal?: AbortSignal) => getJson<Estado>("/api/estado", sinal);

export function urlAeronaves(centro: Ponto | null, raioKm: number): string {
  const q = new URLSearchParams({ raio_km: String(raioKm) });
  if (centro) {
    q.set("lat", centro.lat.toFixed(4));
    q.set("lon", centro.lon.toFixed(4));
  }
  return `/api/aeronaves?${q}`;
}

export interface Periodico<T> {
  dados: T | null;
  erro: string | null; // erro da ultima tentativa; o ultimo dado bom continua em `dados`
  ultimaResposta: Date | null;
}

const VAZIO: Periodico<never> = { dados: null, erro: null, ultimaResposta: null };

/** O lugar de uma consulta por ponto (4 casas, as mesmas da URL); null = reserva do servidor. */
export const lugarDe = (p: Ponto | null) => (p ? `${p.lat.toFixed(4)},${p.lon.toFixed(4)}` : "servidor");

/** Chama `buscar` agora e depois a cada `intervalo`; troca de `chave` reinicia. Falha nunca apaga o ultimo dado.
 *  `lugar`: o dado so continua na tela durante a troca de chave se o lugar for o mesmo (trocar a janela 24 h/7 d nao
 *  pisca); outro lugar comeca vazio, para nunca mostrar o dado de la como se fosse daqui (AGENTS.md regra 3). */
export function usePeriodico<T>(chave: string | null, buscar: (s: AbortSignal) => Promise<T>, intervalo: number, lugar: string | null = chave): Periodico<T> {
  const [p, setP] = useState<{ per: Periodico<T>; lugar: string | null }>({ per: VAZIO, lugar });
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;

  useEffect(() => {
    if (chave === null) return;
    let vivo = true;
    let temDados = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ctrl = new AbortController();

    const ciclo = async () => {
      try {
        const dados = await buscarRef.current(ctrl.signal);
        temDados = true;
        if (vivo) setP({ per: { dados, erro: null, ultimaResposta: new Date() }, lugar });
      } catch (e) {
        const erro = e instanceof Error ? e.message : String(e);
        if (vivo) setP((l) => ({ per: { ...(l.lugar === lugar ? l.per : VAZIO), erro }, lugar }));
      }
      if (vivo) timer = setTimeout(ciclo, temDados ? intervalo : Math.min(intervalo, INTERVALO_INICIAL_MS));
    };

    void ciclo();
    return () => {
      vivo = false;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [chave, intervalo, lugar]);

  return p.lugar === lugar ? p.per : VAZIO;
}

export interface Leitura {
  estado: Estado | null;
  erro: string | null;
  ultimaResposta: Date | null;
}

/** Busca /api/estado agora e depois periodicamente. Uma falha nunca apaga o ultimo estado bom. */
export function useEstado(buscar = buscarEstado, intervalo = INTERVALO_MS): Leitura {
  const { dados, erro, ultimaResposta } = usePeriodico("estado", buscar, intervalo);
  return { estado: dados, erro, ultimaResposta };
}

/** Aeronaves ao vivo em volta de `centro` (null = CASA_LAT/LON do backend), a cada 10 s. */
export function useAeronaves(centro: Ponto | null, raioKm: number, intervalo = INTERVALO_AERONAVES_MS, ativo = true) {
  const url = urlAeronaves(centro, raioKm);
  return usePeriodico(ativo ? url : null, (s) => getJson<Aeronaves>(url, s), intervalo, lugarDe(centro));   // desligado: nao consulta
}

export const INTERVALO_CONECTIVIDADE_MS = 60_000;

/** Medida atual, visao regional, IP e historico de 24 h, a cada 60 s. */
export function urlConectividade(horas: number, p: Ponto | null): string {
  const q = new URLSearchParams();
  if (horas !== 24) q.set("horas", String(horas));
  if (p) {
    q.set("lat", p.lat.toFixed(4));
    q.set("lon", p.lon.toFixed(4));
  }
  return `/api/conectividade${q.size ? `?${q}` : ""}`;
}

/** Rede do servidor (historico) + visao regional da posicao do usuario (null = reserva do .env). */
export function useConectividade(horas = 24, p: Ponto | null = null, intervalo = INTERVALO_CONECTIVIDADE_MS) {
  const url = urlConectividade(horas, p);
  return usePeriodico(url, (s) => getJson<Conectividade>(url, s), intervalo, lugarDe(p));
}

export const INTERVALO_AVISOS_MS = 300_000;

export function urlAvisos(p: Ponto | null): string {
  return p ? `/api/avisos?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}` : "/api/avisos";
}

/** Avisos meteorologicos para a posicao do usuario (null = reserva do .env). Com CAPs ainda baixando, volta em 20 s. */
export function useAvisos(p: Ponto | null) {
  const url = urlAvisos(p);
  const [pendentes, setPendentes] = useState(false);
  const r = usePeriodico(url, (s) => getJson<Avisos>(url, s), pendentes ? 20_000 : INTERVALO_AVISOS_MS, lugarDe(p));
  useEffect(() => setPendentes((r.dados?.pendentes ?? 0) > 0), [r.dados]);
  return r;
}

export const INTERVALO_AMBIENTE_MS = 600_000;

/** Monta a URL com o ponto (null = reserva do .env) e a janela (24 h e o padrao do backend: nao vai na URL). */
function urlPorPonto(base: string, p: Ponto | null, janela: "24h" | "7d" = "24h"): string {
  const q = new URLSearchParams();
  if (p) {
    q.set("lat", p.lat.toFixed(4));
    q.set("lon", p.lon.toFixed(4));
  }
  if (janela !== "24h") q.set("janela", janela);
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

export const urlSaude = (p: Ponto | null, janela: "24h" | "7d" = "24h") => urlPorPonto("/api/saude-local", p, janela);
export const urlRiscos = (p: Ponto | null, janela: "24h" | "7d" = "24h") => urlPorPonto("/api/riscos", p, janela);

/** Saude (ar, polen, surtos da OMS) para a posicao do usuario (null = reserva do .env), a cada 10 min. */
export function useSaude(p: Ponto | null, janela: "24h" | "7d" = "24h") {
  const url = urlSaude(p, janela);
  return usePeriodico(url, (s) => getJson<SaudeCard>(url, s), INTERVALO_AMBIENTE_MS, lugarDe(p));
}

/** Riscos naturais (sismos, incendios, rios, GDACS) para a posicao do usuario, a cada 10 min. */
export function useRiscos(p: Ponto | null, janela: "24h" | "7d" = "24h") {
  const url = urlRiscos(p, janela);
  return usePeriodico(url, (s) => getJson<RiscosCard>(url, s), INTERVALO_AMBIENTE_MS, lugarDe(p));
}

export const urlTempo = (p: Ponto | null, janela: "24h" | "7d" = "24h") => urlPorPonto("/api/tempo", p, janela);

/** Tempo e clima para a posicao do usuario (null = reserva do .env), a cada 10 min. */
export function useTempo(p: Ponto | null, janela: "24h" | "7d" = "24h") {
  const url = urlTempo(p, janela);
  return usePeriodico(url, (s) => getJson<TempoCard>(url, s), INTERVALO_AMBIENTE_MS, lugarDe(p));
}

export const INTERVALO_MAR_MS = 1_800_000;

export const urlMar = (p: Ponto | null, janela: "24h" | "7d" = "24h") => urlPorPonto("/api/mar", p, janela);

/** Mar e costa para a posicao do usuario (null = reserva do .env), a cada 30 min. */
export function useMar(p: Ponto | null, janela: "24h" | "7d" = "24h") {
  const url = urlMar(p, janela);
  return usePeriodico(url, (s) => getJson<MarCosta>(url, s), INTERVALO_MAR_MS, lugarDe(p));
}

export const urlInfra = (p: Ponto | null, janela: "24h" | "7d" = "24h") => urlPorPonto("/api/infraestrutura", p, janela);

/** Energia (ONS) e agua (ANA) para a posicao do usuario, a cada 10 min. */
export function useInfra(p: Ponto | null, janela: "24h" | "7d" = "24h") {
  const url = urlInfra(p, janela);
  return usePeriodico(url, (s) => getJson<InfraCard>(url, s), INTERVALO_AMBIENTE_MS, lugarDe(p));
}

export const INTERVALO_EMBARCACOES_MS = 60_000;

export const urlEmbarcacoes = (p: Ponto | null) =>
  p ? `/api/embarcacoes?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}` : "/api/embarcacoes";

/** Embarcacoes (AIS) perto da posicao do usuario, a cada 60 s; so e chamado quando o card do mar aparece. */
export function useEmbarcacoes(p: Ponto | null, intervalo = INTERVALO_EMBARCACOES_MS, ativo = true) {
  const url = urlEmbarcacoes(p);
  return usePeriodico(ativo ? url : null, (s) => getJson<Embarcacoes>(url, s), intervalo, lugarDe(p));
}

export const INTERVALO_ALAGAMENTOS_MS = 1_800_000;
export function useAlagamentos(p: Ponto | null) {
  const url = p ? `/api/alagamentos?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}` : "/api/alagamentos";
  return usePeriodico(url, (s) => getJson<Alagamentos>(url, s), INTERVALO_ALAGAMENTOS_MS, lugarDe(p));
}

export const INTERVALO_TEMPESTADE_MS = { ativo: 120_000, vigia: 600_000 };
/** Tempestades com raios perto (GOES-19 GLM): a cada 2 min quando o servidor esta em modo ativo, senao a cada 10. */
export function useTempestade(p: Ponto | null) {
  const url = p ? `/api/tempestade?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}` : "/api/tempestade";
  const [ativo, setAtivo] = useState(false);
  const r = usePeriodico(url, (s) => getJson<Tempestade>(url, s), ativo ? INTERVALO_TEMPESTADE_MS.ativo : INTERVALO_TEMPESTADE_MS.vigia, lugarDe(p));
  useEffect(() => setAtivo(!!r.dados?.ativo), [r.dados]);
  return r;
}

export const INTERVALO_RADAR_CHUVA_MS = 300_000;
/** Quadros do radar de chuva (RainViewer, ultimas 2 h); so consulta com a camada ligada. */
export function useRadarChuva(ativo: boolean) {
  return usePeriodico(ativo ? "/api/radar-chuva" : null, (s) => getJson<RadarChuva>("/api/radar-chuva", s), INTERVALO_RADAR_CHUVA_MS);
}

export const INTERVALO_NOTICIAS_MS = 900_000;
export const urlNoticias = (p: Ponto | null) => urlPorPonto("/api/noticias", p);

/** Noticias da cidade e do pais do usuario e sinais de crise no mundo, a cada 15 min. */
export function useNoticias(p: Ponto | null) {
  const url = urlNoticias(p);
  return usePeriodico(url, (s) => getJson<NoticiasCard>(url, s), INTERVALO_NOTICIAS_MS, lugarDe(p));
}

/** Historico de niveis (7 dias, blocos de 3 h) do ponto de coleta, a cada 15 min. */
export function useHistorico(intervalo = 900_000) {
  return usePeriodico("/api/historico", (s) => getJson<HistoricoNiveis>("/api/historico", s), intervalo);
}

export const urlServicosPerto = (p: Ponto | null) => urlPorPonto("/api/servicos-perto", p);

/** Estabelecimentos essenciais perto (OSM): muda devagar, consulta a cada hora (o backend guarda 1 dia). Enquanto o
 * backend ainda consulta o Overpass (pendente), pergunta de novo em 20 s. */
export function useServicosPerto(p: Ponto | null, intervalo = 3_600_000) {
  const url = urlServicosPerto(p);
  const [pendente, setPendente] = useState(false);
  const r = usePeriodico(url, (s) => getJson<ServicosPerto>(url, s), pendente ? 20_000 : intervalo, lugarDe(p));
  useEffect(() => setPendente(!!r.dados?.pendente), [r.dados]);
  return r;
}

/** Estado das copias de seguranca (HD externo e Google Drive), a cada minuto. */
export function useBackup(intervalo = 60_000) {
  return usePeriodico("/api/backup", (s) => getJson<Backup>("/api/backup", s), intervalo);
}

/** 2 anos de historico no ponto (clima x normal, El Nino, dengue, energia, alimentos), a cada hora. */
export function useTendencias(p: Ponto | null) {
  const url = urlPorPonto("/api/tendencias", p);
  return usePeriodico(url, (s) => getJson<Tendencias>(url, s), 3_600_000, lugarDe(p));
}

/** Economia do mundo a sua casa, para a posicao do usuario, a cada 10 min (pagamentos mudam rapido). */
export function useEconomia(p: Ponto | null) {
  const url = urlPorPonto("/api/economia", p);
  return usePeriodico(url, (s) => getJson<EconomiaCard>(url, s), INTERVALO_AMBIENTE_MS, lugarDe(p));
}

/** "Ver outro lugar": busca por texto no backend (Nominatim/OSM, global, com cache). */
export async function buscarLugares(texto: string, f: typeof fetch = fetch): Promise<Lugar[]> {
  const r = await f(`/api/buscar-lugar?q=${encodeURIComponent(texto.trim())}`, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return ((await r.json()).lugares ?? []).map((l: Lugar) => ({ nome: l.nome, lat: l.lat, lon: l.lon }));
}

/** Estacao meteorologica municipal mais proxima (fonte da prefeitura, so na cobertura), a cada 10 min. */
export function useMunicipal(p: Ponto | null) {
  const url = urlPorPonto("/api/municipal", p);
  return usePeriodico(url, (s) => getJson<Municipal>(url, s), INTERVALO_AMBIENTE_MS, lugarDe(p));
}
