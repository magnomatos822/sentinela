// Planos por tipo de crise: Preparar (antes), Agir (o guia do Modo Rua, guias.ts) e Recuperar (depois), com a fonte de
// cada item (revisado pelo usuario em 11/2026; "orientacao geral" onde nao ha fonte especifica). E a memoria das crises
// que terminaram (so neste navegador, por lugar), que diz o que esta em recuperacao. Puro; nunca muda nivel.
import { GUIAS, passosPainel, type GuiaPainel } from "./guias";

export type TipoPlano = "apagao" | "chuva" | "calor" | "incendio" | "desordem" | "transporte" | "sem_sinal";
export type Etapa = "preparar" | "agir" | "recuperar";
export const ETAPAS: { chave: Etapa; titulo: string }[] = [
  { chave: "preparar", titulo: "Preparar" }, { chave: "agir", titulo: "Agir" }, { chave: "recuperar", titulo: "Recuperar" },
];
export const ORIENTACAO_GERAL = "orientação geral";

export interface ItemPlano { id: string; texto: string; fonte: string }
export interface Plano { tipo: TipoPlano; titulo: string; guias: GuiaPainel[]; preparar: ItemPlano[]; recuperar: ItemPlano[] }

const it = (id: string, texto: string, fonte: string): ItemPlano => ({ id, texto, fonte });

export const PLANOS: Plano[] = [
  { tipo: "apagao", titulo: "Apagão", guias: ["apagao"],
    preparar: [
      it("ap-p1", "Tenha lanterna e pilhas; evite velas, que causam incêndio.", "Ready.gov (falta de energia)"),
      it("ap-p2", "Mantenha power bank e celular carregados; anote em papel telefones da família.", "Ready.gov"),
      it("ap-p3", "Quem depende de aparelho elétrico de saúde: tenha bateria reserva e um plano de para onde ir.", "CDC; Ready.gov"),
      it("ap-p4", "Guarde água para 3 dias, cerca de 4 L por pessoa por dia (a bomba do prédio e a rede podem parar).", "Ready.gov"),
    ],
    recuperar: [
      it("ap-r1", "Geladeira sem energia por mais de 4 h: descarte carne, peixe, leite, ovos e sobras. Na dúvida, jogue fora.", "CDC/USDA"),
      it("ap-r2", "Freezer: o que ainda tem cristais de gelo ou está a 4 °C ou menos pode voltar a congelar.", "USDA"),
      it("ap-r3", "Religue os aparelhos aos poucos; a volta da energia pode dar pico.", "Ready.gov"),
      it("ap-r4", "Insulina e remédios que ficaram fora da geladeira: confira a bula ou pergunte na farmácia antes de usar.", "FDA"),
    ] },
  { tipo: "chuva", titulo: "Chuva forte e alagamento", guias: ["chuva"],
    preparar: [
      it("ch-p1", "Saiba se sua rua ou caminho alaga (camada \"Já alagou\" do mapa) e tenha uma rota alternativa.", "Defesa Civil"),
      it("ch-p2", "Documentos e remédios em saco plástico, num lugar alto.", "Defesa Civil; Ready.gov"),
      it("ch-p3", "Limpe calhas e ralos e tire objetos soltos do quintal.", "Defesa Civil"),
    ],
    recuperar: [
      it("ch-r1", "Volte para casa alagada só quando a Defesa Civil liberar; olhe se há rachaduras antes de entrar.", "Defesa Civil"),
      it("ch-r2", "Desligue a energia no quadro antes de entrar em casa molhada.", "Defesa Civil; Ready.gov"),
      it("ch-r3", "Descarte alimentos e remédios que tiveram contato com a água da enchente.", "Ministério da Saúde"),
      it("ch-r4", "Limpe com água sanitária: 1 copo (200 ml) para um balde de 20 L; use botas e luvas.", "Ministério da Saúde"),
      it("ch-r5", "Febre, dor de cabeça ou dor na panturrilha até 30 dias depois do contato com a água: procure atendimento e diga que esteve em enchente (leptospirose).", "Ministério da Saúde"),
    ] },
  { tipo: "calor", titulo: "Calor", guias: ["calor"],
    preparar: [
      it("ca-p1", "Saiba onde há lugar fresco perto de você (com ar-condicionado ou sombra).", "OMS (calor e saúde)"),
      it("ca-p2", "Combine quem vai checar idosos e quem mora sozinho, pelo menos uma vez ao dia.", "OMS; Ministério da Saúde"),
      it("ca-p3", "Cortinas ou papel nas janelas do lado do sol; garrafas de água à mão.", "OMS"),
    ],
    recuperar: [
      it("ca-r1", "Continue bebendo água: o corpo leva dias para se recuperar.", "OMS"),
      it("ca-r2", "Quem teve tontura ou confusão durante o calor: procure avaliação mesmo depois de melhorar.", "Ministério da Saúde"),
      it("ca-r3", "Confira remédios guardados em lugar quente; alguns perdem efeito.", "FDA"),
    ] },
  { tipo: "incendio", titulo: "Incêndio e fumaça", guias: ["incendio"],
    preparar: [
      it("in-p1", "Tenha máscaras PFF2 em casa; máscara de pano não filtra fumaça.", "CDC; EPA"),
      it("in-p2", "Saiba vedar um cômodo: panos molhados nas frestas, janelas fechadas.", "EPA"),
      it("in-p3", "Quem tem asma ou doença do coração: tenha os remédios de resgate em dia.", "CDC"),
    ],
    recuperar: [
      it("in-r1", "Abra a casa só quando o ar melhorar (card Saúde, qualidade do ar).", "EPA"),
      it("in-r2", "Limpe a cinza úmida e de máscara; não varra a seco, que levanta o pó.", "EPA; CDC"),
      it("in-r3", "Tosse ou falta de ar que não passa: procure atendimento.", "CDC"),
    ] },
  { tipo: "desordem", titulo: "Desordem na cidade", guias: ["desordem", "protesto"],
    preparar: [
      it("de-p1", "Combine com a família um ponto de encontro e quem busca as crianças na escola.", "Ready.gov (plano familiar)"),
      it("de-p2", "Tenha um caminho alternativo para casa e algum dinheiro em espécie.", ORIENTACAO_GERAL),
    ],
    recuperar: [
      it("de-r1", "Confirme pelos canais oficiais (Segurança Pública, prefeitura) antes de sair; não repasse boatos.", ORIENTACAO_GERAL),
      it("de-r2", "O transporte volta aos poucos: confira os horários antes de depender dele.", ORIENTACAO_GERAL),
    ] },
  { tipo: "transporte", titulo: "Greve de transporte", guias: ["transporte"],
    preparar: [
      it("tr-p1", "Combine trabalho remoto ou carona com antecedência.", ORIENTACAO_GERAL),
      it("tr-p2", "Saiba quanto tempo leva a pé ou de bicicleta até em casa.", ORIENTACAO_GERAL),
    ],
    recuperar: [it("tr-r1", "O serviço se normaliza aos poucos: espere atrasos no primeiro dia.", ORIENTACAO_GERAL)] },
  { tipo: "sem_sinal", titulo: "Sem internet", guias: ["sem_sinal"],
    preparar: [
      it("si-p1", "Telefones da família e endereços em papel.", "Ready.gov"),
      it("si-p2", "Rádio a pilha ou do carro (AM/FM) para avisos oficiais.", "Ready.gov"),
      it("si-p3", "Combine que, sem internet, a família usa SMS.", "FCC (dicas para emergência)"),
    ],
    recuperar: [
      it("si-r1", "Confira os avisos oficiais que podem ter chegado enquanto estava sem conexão.", ORIENTACAO_GERAL),
      it("si-r2", "Confirme que todos da família estão bem.", "Ready.gov"),
    ] },
];

/** Agir: os passos dos guias do tipo, como no painel (sem os da tela do celular). */
export const agir = (p: Plano) => p.guias.map((g) => ({ guia: g, titulo: GUIAS[g].titulo, passos: passosPainel(g) }));

/** Guia de um procedimento ativo (ou do Prepare-se) -> plano. Protesto e desordem sao o mesmo plano. */
export function tipoDoGuia(g: string | null | undefined): TipoPlano | null {
  if (!g) return null;
  if (g === "protesto") return "desordem";
  return PLANOS.some((p) => p.tipo === g) ? (g as TipoPlano) : null;
}

// --- memoria das crises (fim de cada tipo; so neste navegador, por lugar) ------------------------------------------------
export const MEMORIA_H = 72;
const H = 3_600_000;
interface Memoria { ativas: TipoPlano[]; fins: Partial<Record<TipoPlano, number>> }
const CHAVE = (lugar: string) => `sentinela:crises:${lugar}`;

function ler(lugar: string): Memoria {
  try {
    const m = JSON.parse(localStorage.getItem(CHAVE(lugar)) ?? "null") as Memoria | null;
    return m && Array.isArray(m.ativas) && m.fins ? m : { ativas: [], fins: {} };
  } catch { return { ativas: [], fins: {} }; }
}

/** Anota quais tipos estao ativos; o que estava ativo e sumiu ganha a hora do fim. Fins com mais de 72 h saem. */
export function registrarCrises(ativas: TipoPlano[], lugar = "minha", agora = Date.now()): Partial<Record<TipoPlano, number>> {
  const m = ler(lugar);
  const fins: Partial<Record<TipoPlano, number>> = {};
  for (const [t, f] of Object.entries(m.fins) as [TipoPlano, number][]) if (agora - f < MEMORIA_H * H && !ativas.includes(t)) fins[t] = f;
  for (const t of m.ativas) if (!ativas.includes(t)) fins[t] = agora;
  try { localStorage.setItem(CHAVE(lugar), JSON.stringify({ ativas, fins })); } catch { /* sem armazenamento: so nesta tela */ }
  return fins;
}

/** Crises que terminaram nas ultimas `horas` (padrao 72 h), mais recente primeiro. */
export function terminadas(lugar = "minha", agora = Date.now(), horas = MEMORIA_H): { tipo: TipoPlano; fim: number }[] {
  const m = ler(lugar);
  return (Object.entries(m.fins) as [TipoPlano, number][])
    .filter(([t, f]) => agora - f < horas * H && !m.ativas.includes(t)).map(([tipo, fim]) => ({ tipo, fim })).sort((a, b) => b.fim - a.fim);
}

/** Que etapa de cada plano abre sozinha: Agir para o que esta ativo, Recuperar para o que terminou (fase Recuperacao) e
 *  Preparar para o tipo previsto (Prepare-se). Nada abre no Normal: a secao e biblioteca. */
export function etapasAbertas({ ativos, terminados, previsto }: {
  ativos: TipoPlano[]; terminados: TipoPlano[]; previsto: TipoPlano | null;
}): Partial<Record<TipoPlano, Etapa>> {
  const saida: Partial<Record<TipoPlano, Etapa>> = {};
  if (previsto) saida[previsto] = "preparar";
  for (const t of terminados) saida[t] = "recuperar";
  for (const t of ativos) saida[t] = "agir";
  return saida;
}
