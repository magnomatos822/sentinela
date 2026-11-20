// "Servicos essenciais" no card Conectividade e infraestrutura: um quadro que junta sinais ja calculados para a
// posicao do usuario por outros blocos e cards (energia e agua deste card, internet da regiao, farmacia municipal do
// card Saude). Nao muda nivel: cada sinal ja pesa no card de origem.
import type { Conectividade, InfraCard, SaudeCard } from "./tipos";

export type EstadoServico = "n0" | "n1" | "n2" | "n3" | "nx"; // normal, atencao, alerta, perigo, sem dados

export interface LinhaServico {
  servico: string;
  estado: EstadoServico;
  texto: string;
  fonte: string;
  card?: string; // chave do card de origem, quando nao e este
}

const dataCurta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

export function servicosEmCrise(infra: InfraCard | null, conect: Conectividade | null, saude: SaudeCard | null): LinhaServico[] {
  const linhas: LinhaServico[] = [];
  const e = infra?.energia;
  const erroE = infra?.erros.energia;
  if (!e) linhas.push({ servico: "Energia elétrica", estado: "nx", texto: erroE ? `fonte ${erroE}` : "aguardando o ONS", fonte: "ONS" });
  else if (!e.cobertura) linhas.push({ servico: "Energia elétrica", estado: "nx", texto: "fonte não cobre sua região (só Brasil)", fonte: "ONS" });
  else {
    const parado = e.parado && e.atraso_h != null ? ` · ONS sem atualizar há ${e.atraso_h.toFixed(0)} h` : "";
    const ear = e.ear && e.ear.pct < 25 ? e.ear : null;
    if (e.queda) linhas.push({ servico: "Energia elétrica", estado: e.queda >= 3 ? "n3" : e.queda >= 2 ? "n2" : "n1", fonte: "ONS",
      texto: `carga em ${e.razao_pct}% da programada (${e.area_nome}): possível apagão regional${parado}` });
    else if (ear) linhas.push({ servico: "Energia elétrica", estado: "n1", fonte: "ONS",
      texto: `energia armazenada no ${ear.subsistema} em ${ear.pct.toFixed(0)}%: risco de racionamento${parado}` });
    else linhas.push({ servico: "Energia elétrica", estado: "n0", fonte: "ONS",
      texto: `normal${e.razao_pct != null ? ` · ${e.razao_pct}% da carga programada` : ""} (${e.area_nome})${parado}` });
  }
  const a = infra?.agua;
  const erroA = infra?.erros.agua;
  if (!a) linhas.push({ servico: "Água (reservatórios)", estado: "nx", texto: erroA ? `fonte ${erroA}` : "aguardando a ANA", fonte: "ANA" });
  else if (!a.cobertura) linhas.push({ servico: "Água (reservatórios)", estado: "nx", texto: "fonte não cobre sua região (só Brasil)", fonte: "ANA" });
  else if (a.agregado_pct == null) linhas.push({ servico: "Água (reservatórios)", estado: "nx", fonte: "ANA",
    texto: a.total ? "reservatórios perto de você sem medição recente" : `nenhum reservatório monitorado a até ${a.raio_km} km` });
  else linhas.push({ servico: "Água (reservatórios)", estado: a.agregado_pct < 20 ? "n1" : "n0", fonte: "ANA",
    texto: `${a.agregado_pct.toFixed(0)}% do volume a até ${a.raio_km} km${a.agregado_pct < 20 ? ": risco de racionamento" : ""}` });
  const c = infra?.combustivel;
  if (c?.cobertura && c.produtos?.length) {
    const altas = c.produtos.filter((x) => x.alerta && (x.variacao_pct ?? 0) >= 10);
    const gas = c.produtos.find((x) => x.nome === "Gasolina comum") ?? c.produtos[0];
    linhas.push({ servico: "Combustível", fonte: "ANP", estado: altas.length ? "n1" : "n0",
      texto: altas.length ? `${altas.map((x) => `${x.nome.toLowerCase()} +${x.variacao_pct!.toFixed(0)}%`).join(", ")} em ${altas[0].semanas} semanas: pressão no abastecimento`
        : `${gas.nome.toLowerCase()} R$ ${gas.preco.toFixed(2).replace(".", ",")}${gas.variacao_pct != null ? ` (${gas.variacao_pct > 0 ? "+" : ""}${gas.variacao_pct.toFixed(1).replace(".", ",")}% em ${gas.semanas} sem.)` : ""} em ${c.lugar}` });
  }
  const al = infra?.alimentos;
  if (al?.cobertura && al.ultimo) {
    linhas.push({ servico: "Preço dos alimentos", fonte: "IBGE", estado: "n0",
      texto: `${al.ultimo.variacao > 0 ? "+" : ""}${al.ultimo.variacao.toFixed(2).replace(".", ",")}% em ${al.ultimo.nome}${al.acumulado_12m != null ? ` · ${al.acumulado_12m.toFixed(1).replace(".", ",")}% em 12 meses` : ""} (${al.propria ? al.area : "Brasil"})` });
  }
  const v = infra?.vias;
  if (v?.ativo) {
    const alerta = (v.alagamentos ?? 0) > 0 || (v.interdicoes_novas ?? 0) >= 3;
    linhas.push({ servico: "Vias e trânsito", fonte: "TomTom", estado: alerta ? "n1" : "n0",
      texto: (v.alagamentos ? `${v.alagamentos} alagamento(s) · ` : "") + `${v.interdicoes_novas ?? 0} interdição(ões) nova(s) em 6 h`
        + ` · ${v.por_tipo?.["via interditada"] ?? 0} interditada(s) no total a até ${v.raio_km} km` });
  }
  const reg = conect?.regional?.find((r) => r.estado) ?? null;
  if (!reg) linhas.push({ servico: "Internet na sua região", estado: "nx", texto: "visão regional indisponível", fonte: "IODA" });
  else linhas.push({ servico: "Internet na sua região", fonte: "IODA",
    estado: reg.estado === "queda" ? "n3" : reg.estado === "instavel" ? "n1" : "n0",   // queda medida = Perigo
    texto: `${reg.estado === "queda" ? "queda detectada" : reg.estado === "instavel" ? "instável" : "normal"} (${reg.nome})` });
  const m = saude?.medicamentos;
  const base = { servico: "Farmácia municipal (SUS)", fonte: "BNAFAR", card: "saude" };
  if (!m) linhas.push({ ...base, estado: "nx", texto: saude?.erros.medicamentos ? `fonte ${saude.erros.medicamentos}` : "aguardando o card Saúde" });
  else if (!m.cobertura) linhas.push({ ...base, estado: "nx", texto: "fonte não cobre sua região (só Brasil)" });
  else if (!m.reporta) linhas.push({ ...base, estado: "nx", texto: "o município não reporta estoque recente" });
  else if (m.variacao_pct !== null && m.variacao_pct <= -20)
    linhas.push({ ...base, estado: "n1", texto: `${Math.abs(m.variacao_pct).toFixed(0)}% menos produtos que em ${dataCurta(m.posicao_anterior ?? "")}` });
  else linhas.push({ ...base, estado: "n0", texto: `${m.produtos} produtos em estoque` + (m.variacao_pct === null ? " (comparação após 3 semanas de histórico)"
    : ` (${m.variacao_pct > 0 ? "+" : ""}${m.variacao_pct.toFixed(0)}% desde ${dataCurta(m.posicao_anterior ?? "")})`) });
  return linhas;
}
