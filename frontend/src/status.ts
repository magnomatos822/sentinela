// Procedimento por alarme e pagina de status, no modelo do ECAM (falha -> procedimento -> STATUS): que guia seguir para
// cada falha medida e o que esta fora do ar ou limitado. Puro e sem rede; nunca muda nivel.
import type { Cadeia } from "./cascata";
import { INTERVALO_CARD, frescor } from "./frescor";
import { GUIAS, GUIAS_PAINEL, passosPainel, type GuiaPainel } from "./guias";
import { servicosEmCrise } from "./servicos";
import type { Estado } from "./tipos";
import { fontes, type Cards } from "./visao";

export interface Procedimento { chave: GuiaPainel; titulo: string; passos: string[]; motivo: string; card: string }

/** Protocolo municipal de calor a partir deste degrau (1 Monitoramento ... 5 Resposta ampliada) pede o guia de calor. */
const CALOR_OFICIAL_GUIA = 3;

/** Guias para as falhas medidas agora, na ordem de GUIAS_PAINEL. Mesmas regras das fichas do Modo Rua (cenarios.js):
 *  energia -> Apagao; internet sozinha -> Sem internet; chuva -> Chuva; desordem/protesto (a mesma raiz) -> os dois;
 *  greve -> Transporte; calor forte ou protocolo municipal -> Calor; fumaca provavel -> Incendio; interferencia de GPS -> GPS. */
export function procedimentos(cadeia: Cadeia, c: Cards): Procedimento[] {
  const raiz = Object.fromEntries(cadeia.raizes.map((r) => [r.tipo, r]));
  const motivos: Partial<Record<GuiaPainel, { motivo: string; card: string }>> = {};
  if (raiz.energia) motivos.apagao = { motivo: raiz.energia.texto, card: raiz.energia.card };
  else if (raiz.internet) motivos.sem_sinal = { motivo: raiz.internet.texto, card: raiz.internet.card };
  if (raiz.chuva) motivos.chuva = { motivo: raiz.chuva.texto, card: raiz.chuva.card };
  if (raiz.desordem) {
    motivos.desordem = { motivo: raiz.desordem.texto, card: raiz.desordem.card };
    motivos.protesto = { motivo: raiz.desordem.texto, card: raiz.desordem.card };
  }
  if (raiz.transporte) motivos.transporte = { motivo: raiz.transporte.texto, card: raiz.transporte.card };
  if (raiz.gps) motivos.gps = { motivo: raiz.gps.texto, card: raiz.gps.card };
  const s = c.saude?.dados;
  const oficial = s?.calor_oficial?.cobertura && (s.calor_oficial.nivel ?? 0) >= CALOR_OFICIAL_GUIA ? s.calor_oficial : null;
  if ((s?.calor?.risco ?? 0) >= 2 || oficial) {
    motivos.calor = { motivo: oficial ? `Protocolo municipal de calor: ${oficial.nivel_nome ?? `nível ${oficial.nivel}`}` : `Calor ${s?.calor?.categoria ?? "forte"}`, card: "saude" };
  }
  if (s?.fumaca?.provavel) {
    motivos.incendio = { motivo: `Fumaça provável${s.fumaca.incendio_km != null ? `: incêndio a ${s.fumaca.incendio_km.toFixed(0)} km` : ""}`, card: "saude" };
  }
  return GUIAS_PAINEL.filter((k) => motivos[k]).map((k) => ({ chave: k, titulo: GUIAS[k].titulo, passos: passosPainel(k), ...motivos[k]! }));
}

export interface ItemFora { texto: string; card: string | null; classe: string }
export interface Limitacao { texto: string; estado: "confirmado" | "provavel" }
export interface Status { fora: ItemFora[]; limitacoes: Limitacao[]; fontesOk: number; fontesTotal: number }

/** Periodico por contexto (chave do setor), para o selo de dado velho. */
export function periodicoDoSetor(c: Cards, chave: string) {
  return ({ avisos: c.avisos, clima: c.tempo, saude: c.saude, riscos: c.riscos, mar: c.mar, conectividade: c.infra ?? c.conectividade,
    noticias: c.noticias, economia: c.economia } as Record<string, Cards[keyof Cards]>)[chave];
}

/** STATUS: o que esta fora do ar ou nao confiavel (servicos em crise, fontes sem resposta, card com dado velho) e as
 *  limitacoes que isso traz (consequencias ativas da falha em cadeia, so o texto, sem repetir). */
export function statusDaTela(cadeia: Cadeia, c: Cards, estado: Estado, agora: number): Status {
  const fora: ItemFora[] = servicosEmCrise(c.infra?.dados ?? null, c.conectividade?.dados ?? null, c.saude?.dados ?? null)
    .filter((l) => l.estado === "n1" || l.estado === "n2" || l.estado === "n3")
    .map((l) => ({ texto: `${l.servico}: ${l.texto}`, card: l.card ?? "conectividade", classe: l.estado }));
  const f = fontes(c);
  for (const nome of f.fora) fora.push({ texto: `Fonte sem resposta: ${nome}`, card: null, classe: "nx" });
  for (const s of estado.setores) {
    const fr = frescor(periodicoDoSetor(c, s.chave) as never, INTERVALO_CARD[s.chave] ?? 600_000, agora);
    if (fr.estado === "velho") fora.push({ texto: `${s.titulo}: dado velho (${fr.texto})`, card: s.chave, classe: "nx" });
  }
  const vistos = new Set<string>();
  // confirmadas primeiro (outra fonte mediu o efeito); a ordem de criticidade da cadeia se mantem dentro de cada grupo
  const limitacoes = cadeia.efeitos.filter((e) => !vistos.has(e.texto) && !!vistos.add(e.texto)).map((e) => ({ texto: e.texto, estado: e.estado }))
    .sort((x, y) => (x.estado === "confirmado" ? 0 : 1) - (y.estado === "confirmado" ? 0 : 1));
  return { fora, limitacoes, fontesOk: f.ok, fontesTotal: f.total };
}
