// Localizacao do usuario para o app inteiro (AGENTS.md: tudo que depende de lugar usa a posicao dele).
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Ponto } from "./tipos";
import { semGps, useLocalizacao, type Localizacao } from "./useLocalizacao";

export interface LocalUsuario {
  lat: number;
  lon: number;
  fonte: "usuario" | "padrao"; // padrao = posicao aproximada do servidor (reserva quando nao ha ponto)
  pais: { codigo: string; nome: string } | null;
}

export interface Casa { nome: string; lat: number; lon: number }

export interface ContextoLocal extends Omit<Localizacao, "fonte"> {
  local: LocalUsuario | null; // ponto efetivo + pais, resolvido pelo backend (sem servico externo)
  fonte: Localizacao["fonte"] | "casa"; // "casa" = sem lugar escolhido e sem posicao precisa do navegador: a casa (U2)
  casa: Casa | null; // casa cadastrada de quem esta logado
  definirCasa: (c: Casa | null) => void;
}

const Contexto = createContext<ContextoLocal | null>(null);

export function urlLocal(p: Ponto | null): string {
  return p ? `/api/local?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}` : "/api/local";
}

export function ProvedorLocalizacao({ children, geo }: { children: ReactNode; geo?: Geolocation }) {
  const base = useLocalizacao(geo);
  const [casa, definirCasa] = useState<Casa | null>(null);
  useEffect(() => {
    fetch("/api/conta/casa", { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null)).then((j) => j && j.casa && definirCasa(j.casa)).catch(() => {});
  }, []);
  // sem lugar escolhido, vale a casa da pessoa quando nao ha posicao do navegador ou quando ela e de internet (margem de
  // km, notebook sem GPS): a casa conferida no mapa e mais fiel que um ponto que pode estar em outro bairro ou cidade
  const usaCasa = !!casa && (base.fonte === "servidor" || (base.fonte === "navegador" && semGps(base.precisaoM)));
  const loc = { ...base, ponto: usaCasa ? { lat: casa!.lat, lon: casa!.lon } : base.ponto, fonte: usaCasa ? "casa" as const : base.fonte };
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

  return <Contexto.Provider value={{ ...loc, local, casa, definirCasa }}>{children}</Contexto.Provider>;
}

export function useLocal(): ContextoLocal {
  const c = useContext(Contexto);
  if (!c) throw new Error("useLocal precisa estar dentro de <ProvedorLocalizacao>");
  return c;
}
