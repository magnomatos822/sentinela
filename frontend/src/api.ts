import { useEffect, useRef, useState } from "react";
import type { Aeronaves, Conectividade, Estado, Ponto } from "./tipos";

export const INTERVALO_MS = 60_000;
export const INTERVALO_INICIAL_MS = 5_000; // enquanto o backend faz a primeira coleta
export const INTERVALO_AERONAVES_MS = 10_000;

async function getJson<T>(url: string, sinal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal: sinal, headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(r.status === 503 ? "primeira coleta em andamento" : `HTTP ${r.status}`);
  return r.json();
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

/** Chama `buscar` agora e depois a cada `intervalo`; troca de `chave` reinicia. Falha nunca apaga o ultimo dado. */
export function usePeriodico<T>(chave: string | null, buscar: (s: AbortSignal) => Promise<T>, intervalo: number): Periodico<T> {
  const [p, setP] = useState<Periodico<T>>({ dados: null, erro: null, ultimaResposta: null });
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
        if (vivo) setP({ dados, erro: null, ultimaResposta: new Date() });
      } catch (e) {
        if (vivo) setP((l) => ({ ...l, erro: e instanceof Error ? e.message : String(e) }));
      }
      if (vivo) timer = setTimeout(ciclo, temDados ? intervalo : Math.min(intervalo, INTERVALO_INICIAL_MS));
    };

    void ciclo();
    return () => {
      vivo = false;
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [chave, intervalo]);

  return p;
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
export function useAeronaves(centro: Ponto | null, raioKm: number, intervalo = INTERVALO_AERONAVES_MS) {
  const url = urlAeronaves(centro, raioKm);
  return usePeriodico(url, (s) => getJson<Aeronaves>(url, s), intervalo);
}

export const INTERVALO_CONECTIVIDADE_MS = 60_000;

/** Medida atual, visao regional, IP e historico de 24 h, a cada 60 s. */
export function useConectividade(intervalo = INTERVALO_CONECTIVIDADE_MS) {
  return usePeriodico("conectividade", (s) => getJson<Conectividade>("/api/conectividade", s), intervalo);
}
