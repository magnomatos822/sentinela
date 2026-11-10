import { useCallback, useEffect, useState } from "react";
import type { Ponto } from "./tipos";

const CHAVE = "sentinela.localizacao"; // "navegador" quando o usuario escolheu usar a posicao do navegador

export interface Localizacao {
  ponto: Ponto | null; // null = usar CASA_LAT/LON do backend
  precisaoM: number | null;
  fonte: "casa" | "navegador";
  disponivel: boolean; // geolocalizacao so existe em contexto seguro (https ou localhost)
  buscando: boolean;
  erro: string | null;
  usarNavegador: () => void;
  usarCasa: () => void;
}

function ler(): string | null {
  try {
    return localStorage.getItem(CHAVE);
  } catch {
    return null;
  }
}

function gravar(v: string | null) {
  try {
    if (v) localStorage.setItem(CHAVE, v);
    else localStorage.removeItem(CHAVE);
  } catch {
    /* modo privado: so nao lembra a escolha */
  }
}

const MENSAGEM: Record<number, string> = {
  1: "permissão de localização negada",
  2: "posição indisponível",
  3: "tempo esgotado ao obter a posição",
};

export function useLocalizacao(geo: Geolocation | undefined = globalThis.navigator?.geolocation): Localizacao {
  const disponivel = Boolean(geo) && globalThis.isSecureContext !== false;
  const [ponto, setPonto] = useState<Ponto | null>(null);
  const [precisaoM, setPrecisao] = useState<number | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const pedir = useCallback(() => {
    if (!geo || !disponivel) {
      setErro("localização do navegador só funciona em https ou localhost");
      return;
    }
    setBuscando(true);
    geo.getCurrentPosition(
      (p) => {
        setPonto({ lat: p.coords.latitude, lon: p.coords.longitude });
        setPrecisao(p.coords.accuracy);
        setErro(null);
        setBuscando(false);
        gravar("navegador");
      },
      (e) => {
        setErro(MENSAGEM[e.code] ?? e.message);
        setBuscando(false);
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 300_000 },
    );
  }, [geo, disponivel]);

  // a escolha fica lembrada: se o usuario ja usou o navegador, pede de novo ao abrir
  useEffect(() => {
    if (ler() === "navegador" && disponivel) pedir();
  }, [pedir, disponivel]);

  const usarCasa = useCallback(() => {
    gravar(null);
    setPonto(null);
    setPrecisao(null);
    setErro(null);
  }, []);

  return { ponto, precisaoM, fonte: ponto ? "navegador" : "casa", disponivel, buscando, erro, usarNavegador: pedir, usarCasa };
}
