import { useEffect, useState } from "react";

export const ABA_PADRAO = "sec-00";

/** "#sec-06" -> "sec-06"; vazio ou invalido -> visao geral. */
export function abaDoHash(hash: string, validas?: readonly string[]): string {
  const id = hash.replace(/^#/, "");
  if (!/^sec-\d\d$/.test(id)) return ABA_PADRAO;
  return validas && !validas.includes(id) ? ABA_PADRAO : id;
}

/** Aba ativa = ancora da URL, para manter links como painel#sec-06 e o botao voltar. */
export function useHashAba(validas?: readonly string[]): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const mudou = () => setHash(window.location.hash);
    window.addEventListener("hashchange", mudou);
    return () => window.removeEventListener("hashchange", mudou);
  }, []);
  return abaDoHash(hash, validas);
}
