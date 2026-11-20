// Escala de niveis do Sentinela (11/2026): 0 Normal, 1 Atencao, 2 Alerta (laranja), 3 Perigo. Pacotes publicados antes
// (sem "escala") usavam 0/1/2 com 2 = vermelho: na leitura, todo nivel 2 vira 3, para nunca mostrar Perigo como Alerta.
export const ESCALA = 4;
export const NIVEL = ["Normal", "Atenção", "Alerta", "Perigo"];
export const CLASSE = ["n0", "n1", "n2", "n3"];
const CAMPOS = new Set(["nivel", "geral", "nivel_min", "ultimo_nivel"]);

/** Converte (no lugar) um pacote antigo para a escala de 4 niveis; pacote novo volta como esta. */
export function normalizarEscala(dados) {
  if (!dados || typeof dados !== "object" || (dados.escala ?? 0) >= ESCALA) return dados;
  const visitar = (o) => {
    if (Array.isArray(o)) { o.forEach(visitar); return; }
    if (!o || typeof o !== "object") return;
    for (const [k, v] of Object.entries(o)) {
      if (CAMPOS.has(k) && v === 2) o[k] = 3;
      else if (v && typeof v === "object") visitar(v);
    }
  };
  visitar(dados);
  return dados;
}
