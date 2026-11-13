// Localizacao do usuario para o app inteiro (AGENTS.md: tudo que depende de lugar usa a posicao dele).
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Ponto } from "./tipos";
import { useLocalizacao, type Localizacao } from "./useLocalizacao";

export interface LocalUsuario {
  lat: number;
  lon: number;
  fonte: "usuario" | "padrao"; // padrao = posicao aproximada do servidor (reserva quando nao ha ponto)
  pais: { codigo: string; nome: string } | null;
}

export interface ContextoLocal extends Localizacao {
  local: LocalUsuario | null; // ponto efetivo + pais, resolvido pelo backend (sem servico externo)
}

const Contexto = createContext<ContextoLocal | null>(null);

export function urlLocal(p: Ponto | null): string {
  return p ? `/api/local?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}` : "/api/local";
}

export function ProvedorLocalizacao({ children, geo }: { children: ReactNode; geo?: Geolocation }) {
  const loc = useLocalizacao(geo);
  const [local, setLocal] = useState<LocalUsuario | null>(null);
  const url = urlLocal(loc.ponto);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: LocalUsuario | null) => j && setLocal(j))
      .catch(() => {}); // sem pais identificado: o painel segue com o ponto que tiver
    return () => ctrl.abort();
  }, [url]);

  return <Contexto.Provider value={{ ...loc, local }}>{children}</Contexto.Provider>;
}

export function useLocal(): ContextoLocal {
  const c = useContext(Contexto);
  if (!c) throw new Error("useLocal precisa estar dentro de <ProvedorLocalizacao>");
  return c;
}
