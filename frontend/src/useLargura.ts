import { useEffect, useRef, useState } from "react";

/** Largura real do elemento (graficos desenham em pixels, sem distorcer texto). */
export function useLargura<T extends HTMLElement>(padrao: number) {
  const ref = useRef<T>(null);
  const [largura, setLargura] = useState(padrao);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setLargura(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, largura] as const;
}
