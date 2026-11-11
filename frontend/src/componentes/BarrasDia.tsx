// Contagem de eventos por dia (sismos, focos): barras simples, rotulo do dia embaixo, valor no tooltip.
export function BarrasDia({ titulo, dias, unidade }: { titulo: string; dias: { dia: string; valor: number }[]; unidade: string }) {
  const teto = Math.max(1, ...dias.map((d) => d.valor));
  const total = dias.reduce((s, d) => s + d.valor, 0);
  return (
    <div className="barras-dia">
      <div className="grafico-tit">{titulo}</div>
      <div className="barras" role="img" aria-label={`${titulo}: ${total} ${unidade} no período`}>
        {dias.map((d, i) => (
          <span key={d.dia} title={`${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}: ${d.valor} ${unidade}`} className={i === dias.length - 1 ? "hoje" : undefined}>
            <i style={{ height: `${d.valor ? Math.max(6, (d.valor / teto) * 100) : 0}%` }} />
            <small>{dias.length > 10 && i % 5 !== 0 && i !== dias.length - 1 ? "" : d.dia.slice(8, 10)}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Conta itens por dia (data local) nos ultimos `n` dias, terminando hoje. */
export function contarPorDia(datas: string[], n: number, agora = Date.now()): { dia: string; valor: number }[] {
  const chave = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const dias = Array.from({ length: n }, (_, k) => chave(agora - (n - 1 - k) * 86_400_000));
  const cont = Object.fromEntries(dias.map((d) => [d, 0]));
  for (const iso of datas) {
    const k = chave(Date.parse(iso));
    if (k in cont) cont[k] += 1;
  }
  return dias.map((dia) => ({ dia, valor: cont[dia] }));
}
