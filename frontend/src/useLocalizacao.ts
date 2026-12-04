import { useCallback, useEffect, useState } from "react";
import type { Ponto } from "./tipos";

// Ponto efetivo do painel, nesta ordem:
//   1. lugar escolhido pelo usuario ("ver outro lugar", lembrado neste navegador);
//   2. a posicao do navegador (pedida ao abrir: e o padrao);
//   3. nada (null): o backend usa a posicao aproximada configurada no servidor, so como reserva.
/** Margem acima da qual a posicao do navegador veio da internet (IP/Wi-Fi), tipico de notebook e computador: pode ser
 *  outro bairro ou cidade. Com ela, a casa cadastrada vale mais que essa posicao e "Estou em casa agora" nao aparece. */
export const PRECISAO_SEM_GPS_M = 1000;
export const semGps = (precisaoM: number | null) => precisaoM != null && precisaoM > PRECISAO_SEM_GPS_M;

const CHAVE_LUGAR = "sentinela.lugar";
const CHAVE_RECENTES = "sentinela.lugares";
const MAX_RECENTES = 5;

export interface Lugar extends Ponto {
  nome: string;
  casa?: boolean; // "ver minha casa": a faixa do topo diz "sua casa", nao "outro lugar"
}

export interface Localizacao {
  ponto: Ponto | null; // null = reserva do servidor
  gps: Ponto | null; // a posicao do navegador, mesmo quando outro lugar esta escolhido
  precisaoM: number | null;
  fonte: "lugar" | "navegador" | "servidor";
  lugar: Lugar | null;
  recentes: Lugar[];
  disponivel: boolean; // geolocalizacao so existe em contexto seguro (https ou localhost)
  buscando: boolean;
  erro: string | null;
  usarNavegador: () => void;
  /** Leitura nova com GPS (alta precisao, sem reaproveitar posicao antiga), para marcar a casa. */
  pedirPreciso: () => Promise<{ ponto: Ponto; precisaoM: number }>;
  escolherLugar: (l: Lugar) => void;
  voltarParaMinha: () => void;
}

function ler<T>(chave: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(chave) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function gravar(chave: string, v: unknown) {
  try {
    if (v == null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, JSON.stringify(v));
  } catch {
    /* modo privado: so nao lembra a escolha */
  }
}

const valido = (l: unknown): l is Lugar =>
  !!l && typeof (l as Lugar).nome === "string" && Number.isFinite((l as Lugar).lat) && Number.isFinite((l as Lugar).lon);

const MENSAGEM: Record<number, string> = {
  1: "permissão de localização negada",
  2: "posição indisponível",
  3: "tempo esgotado ao obter a posição",
};

export function useLocalizacao(geo: Geolocation | undefined = globalThis.navigator?.geolocation): Localizacao {
  const disponivel = Boolean(geo) && globalThis.isSecureContext !== false;
  const [gps, setGps] = useState<Ponto | null>(null);
  const [precisaoM, setPrecisao] = useState<number | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [lugar, setLugar] = useState<Lugar | null>(() => { const l = ler<Lugar>(CHAVE_LUGAR); return valido(l) ? l : null; });
  const [recentes, setRecentes] = useState<Lugar[]>(() => (ler<Lugar[]>(CHAVE_RECENTES) ?? []).filter(valido).slice(0, MAX_RECENTES));

  const pedir = useCallback(() => {
    if (!geo || !disponivel) {
      setErro("localização do navegador só funciona em https ou localhost");
      return;
    }
    setBuscando(true);
    geo.getCurrentPosition(
      (p) => {
        setGps({ lat: p.coords.latitude, lon: p.coords.longitude });
        setPrecisao(p.coords.accuracy);
        setErro(null);
        setBuscando(false);
      },
      (e) => {
        setErro(MENSAGEM[e.code] ?? e.message);
        setBuscando(false);
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 300_000 },
    );
  }, [geo, disponivel]);

  // O pedido do painel aceita posicao de rede (rapida, pode errar por km no computador); marcar a casa precisa do GPS.
  const pedirPreciso = useCallback(() => new Promise<{ ponto: Ponto; precisaoM: number }>((ok, falha) => {
    if (!geo || !disponivel) {
      falha(new Error("localização do navegador só funciona em https ou localhost"));
      return;
    }
    geo.getCurrentPosition(
      (p) => {
        const ponto = { lat: p.coords.latitude, lon: p.coords.longitude };
        setGps(ponto);
        setPrecisao(p.coords.accuracy);
        setErro(null);
        ok({ ponto, precisaoM: p.coords.accuracy });
      },
      (e) => falha(new Error(MENSAGEM[e.code] ?? e.message)),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }), [geo, disponivel]);

  // por padrao, a posicao do usuario: pede ao abrir (o navegador lembra a permissao)
  useEffect(() => {
    if (disponivel) pedir();
  }, [pedir, disponivel]);

  const escolherLugar = useCallback((l: Lugar) => {
    const novo: Lugar = { nome: l.nome, lat: l.lat, lon: l.lon, ...(l.casa ? { casa: true } : {}) };
    setLugar(novo);
    gravar(CHAVE_LUGAR, novo);
    if (novo.casa) return;   // a casa nao entra nos recentes
    setRecentes((r) => {
      const lista = [novo, ...r.filter((x) => x.nome !== novo.nome)].slice(0, MAX_RECENTES);
      gravar(CHAVE_RECENTES, lista);
      return lista;
    });
  }, []);

  const voltarParaMinha = useCallback(() => {
    setLugar(null);
    gravar(CHAVE_LUGAR, null);
    if (!gps) pedir();
  }, [gps, pedir]);

  const ponto = lugar ? { lat: lugar.lat, lon: lugar.lon } : gps;
  const fonte = lugar ? "lugar" : gps ? "navegador" : "servidor";
  return { ponto, gps, precisaoM, fonte, lugar, recentes, disponivel, buscando, erro, usarNavegador: pedir, pedirPreciso, escolherLugar, voltarParaMinha };
}
