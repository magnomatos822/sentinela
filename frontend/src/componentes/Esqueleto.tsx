// Esqueleto do painel enquanto o primeiro estado nao chega: o mesmo molde da tela real (lateral, barra, resumo e as tres
// colunas da cabine, com as mesmas classes de grade), para nada saltar na troca. O unico `role="status"` e o texto;
// os blocos sao enfeite (aria-hidden) e o brilho para sozinho com prefers-reduced-motion.
const bloco = (k: string | number, classe = "") => <div key={k} className={`esqueleto ${classe}`} aria-hidden="true" />;

export function Esqueleto({ erro }: { erro: string | null }) {
  return (
    <div className="app esq-app" aria-busy="true">
      <div className="esq-lateral" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => bloco(i, "esq-item"))}</div>
      <main>
        <p className="esq-texto" role="status">{erro ? `AGUARDANDO BACKEND · ${erro}` : "INICIANDO VARREDURA"}</p>
        {bloco("barra", "esq-barra")}
        <div className="vg-resumo" aria-hidden="true">{[0, 1, 2].map((i) => bloco(i, "esq-celula"))}</div>
        <div className="vg-cabine" aria-hidden="true">
          {["alertas", "agora", "vem"].map((c) => (
            <div key={c} className={`vg-col vg-col-${c}`}>{[0, 1, 2].map((i) => bloco(i, "esq-bloco"))}</div>
          ))}
        </div>
      </main>
    </div>
  );
}
