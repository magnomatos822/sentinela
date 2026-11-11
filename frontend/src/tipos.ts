// espelho de backend/app/modelos.py
export type Nivel = 0 | 1 | 2 | null;

export interface Detalhe {
  t: string;
  u: string | null;
}

export interface Ponto {
  lat: number;
  lon: number;
}

export interface Aeronave {
  id: string;
  tipo: string;
  lat: number;
  lon: number;
  km: number;
  alt: number | string | null; // pes, "ground" ou desconhecida
  rumo: number | null;
  gs: number | null; // nos
  emerg: boolean;
}

export interface Radar {
  hora: string;
  centro: Ponto;
  raio_km: number;
  aeroporto: Ponto & { nome: string };
  ac: Aeronave[];
}

export interface AeroportoRota extends Ponto {
  iata: string;
  icao: string;
  cidade: string;
}

/** Rota programada do indicativo (base publica), nao o plano de voo real. */
export interface Rota {
  origem: AeroportoRota;
  destino: AeroportoRota;
  plausivel: boolean | null; // rumo atual aponta para o destino? null se o rumo e desconhecido
}

export interface AeronaveVivo extends Aeronave {
  matricula: string;
  vs: number | null; // pes/min
  squawk: string;
  rota: Rota | null;
}

/** GET /api/aeronaves */
export interface Aeronaves {
  hora: string;
  centro: Ponto;
  raio_km: number;
  aeroporto: Ponto & { nome: string };
  ac: AeronaveVivo[];
}

export interface Setor {
  chave: string;
  codigo: string;
  titulo: string;
  nivel: Nivel;
  rotulo: string;
  resumo: string;
  detalhes: Detalhe[];
  radar: Radar | null;
}

export interface Estado {
  atualizado_em: string;
  geral: Nivel;
  rede: Nivel;
  local: Ponto & { raio_nm: number };
  setores: Setor[];
}

export const ROTULO: Record<string, string> = { "0": "VERDE", "1": "AMARELO", "2": "VERMELHO", null: "SEM DADOS" };

// classe CSS do nivel: n0 / n1 / n2 / nx
export const cls = (n: Nivel) => (n === null ? "nx" : `n${n}`);

// GET /api/conectividade (espelho de backend/app/modelos.py)
export interface DestinoMedido {
  nome: string;
  ms: number | null; // mediana das tentativas; null se todas falharam
  perda: number; // %
  erro: string | null;
}

export interface Medida {
  ts: string;
  destinos: DestinoMedido[];
  etice: DestinoMedido[]; // servidores dentro da rede da ETICE (nao contam para "sua rede")
  dns: { ok: number; total: number; ms: number | null; falhas: string[] };
}

export type EstadoRegional = "normal" | "instavel" | "queda";

export interface Regional {
  nome: string;
  estado: EstadoRegional | null; // null = IODA nao respondeu
  erro: string | null;
  sinais: { chave: string; nome: string; estado: EstadoRegional; pct: number | null }[];
}

/** Cinturao Digital do Ceara (ETICE, AS28197) visto de fora: IODA + roteamento (RIPEstat). */
export interface Cinturao extends Regional {
  visibilidade: number | null; // % dos coletores BGP do mundo que veem o prefixo
  vistos: number | null;
  coletores: number | null;
  prefixos: number | null;
  transito: { asn: number; nome: string }[];
  transito_perdido: string[];
  erro_ripe: string | null;
  problemas: string[];
}

export interface PontoHistorico {
  t: string;
  ms: number | null;
  perda: number;
}

export interface Conectividade {
  agora: Medida | null;
  regional: Regional[] | null;
  regional_em: string | null;
  cinturao: Cinturao | null;
  espaco: EspacoClima | null;
  ip: { ip: string; provedor: string; cidade: string } | null;
  historico: { bloco_min: number; desde: string; destinos: Record<string, PontoHistorico[]> };
}

// GET /api/avisos (espelho de backend/app/modelos.py)
export interface Aviso {
  id: string;
  fonte: string; // INMET, NWS ou WMO
  evento: string;
  severidade: string; // como a fonte publica
  grau: number; // 0 menor, 1 moderado, 2 severo, 3 extremo
  cor: string;
  inicio: string | null;
  fim: string | null;
  area: string;
  titulo: string;
  riscos: string[];
  instrucoes: string[];
  link: string | null;
  poligonos: number[][][][]; // [poligono][anel][ponto][lon, lat]
  atinge: boolean | null; // null = sem area desenhada
  distancia_km: number | null;
}

export interface Avisos {
  lat: number;
  lon: number;
  pais: { codigo: string; nome: string } | null;
  fonte: string | null;
  cobertura: boolean;
  nota: string | null;
  erro: string | null;
  nivel: Nivel;
  ativos: Aviso[];
  proximos: Aviso[];
  longe_no_pais: number;
  pendentes: number;
  atualizado: string;
}

// Blocos ambientais (espelho de backend/app/modelos.py), usados pelos cards Saude e Riscos naturais.
// Bloco null = nao se aplica ou fonte fora.
export interface BlocosAmbiente {
  lat: number;
  lon: number;
  ar: {
    aqi: number | null;
    categoria: string | null;
    cor: string | null;
    recomendacao: string | null;
    aqi_europeu: number | null;
    poluentes: { chave: string; nome: string; valor: number; ref_oms: number; pct: number }[];
    dominante: string | null;
    poeira: number | null;
    uv: { agora: number | null; max: number; hora_max: string; categoria: string; cor: string; orientacao: string;
      horas: { hora: string; uv: number }[] } | null;
    uv_amanha: { max: number; categoria: string; cor: string } | null;
    polen: { nome: string; valor: number }[];
    fuso: string | null;
    serie: { t: string; aqi: number | null; pm25: number | null }[]; // 24 h atras + 48 h a frente
    pico: { t: string; aqi: number; categoria: string; cor: string } | null; // maior AQI previsto (48 h)
  } | null;
  rios: { serie: { dia: string; vazao: number; mediana: number | null }[]; hoje: string | null; pico_m3s: number; pico_dia: string;
    fator: number | null; relevante: boolean } | null;
  sismos: { mag: number; lugar: string; km: number; quando: string; horas: number; link: string | null }[] | null;
  fogo: { ativo: boolean; focos: number; mais_perto_km: number | null;
    lista: { km: number; data: string; hora: string; confianca: string }[];
    satelites: string[]; ultima_deteccao: string | null; por_dia: { dia: string; focos: number }[] } | null;
  nivel: Nivel;
  motivos: string[];
  erros: Record<string, string>;
  atualizado: string;
}

// GET /api/mar (espelho de backend/app/modelos.py)
export interface HoraMar {
  t: string;
  mare: number | null; // nivel do mar (m) em relacao ao medio, com mare
  onda: number | null;
  onda_dir: number | null; // de onde vem (graus)
  onda_periodo: number | null;
  swell: number | null;
  swell_dir: number | null;
  swell_periodo: number | null;
  onda_vento: number | null;
  vento: number | null; // km/h
  rajada: number | null;
  vento_dir: number | null; // de onde vem
  corrente: number | null; // km/h
  corrente_dir: number | null; // para onde vai
  agua: number | null;
}

export interface Mare {
  t: string;
  altura: number;
  tipo: "alta" | "baixa";
}

export interface MarCosta {
  lat: number;
  lon: number;
  litoral: boolean;
  costa_km: number | null;
  celula_km: number | null;
  fuso: string | null;
  agora: HoraMar | null;
  serie: HoraMar[];
  mares: Mare[];
  proximas_mares: Mare[];
  amplitude_hoje: number | null;
  sizigia: { ativa: boolean; fase: string; dias_da_sizigia: number } | null;
  sol: { nascer: string; por: string } | null;
  nivel: Nivel;
  motivos: string[];
  atualizado: string;
}

export type ArBloco = NonNullable<BlocosAmbiente["ar"]>;
export type RiosBloco = NonNullable<BlocosAmbiente["rios"]>;
export type SismosBloco = NonNullable<BlocosAmbiente["sismos"]>;
export type FogoBloco = NonNullable<BlocosAmbiente["fogo"]>;

interface CardBlocos {
  lat: number;
  lon: number;
  janela: string;
  nivel: Nivel;
  motivos: string[];
  erros: Record<string, string>;
  atualizado: string;
}

// GET /api/saude-local
export interface SaudeCard extends CardBlocos {
  ar: ArBloco | null;
  surtos: { pais: string | null; lista: { titulo: string; data: string | null; recente: boolean; seu_pais: boolean; link: string | null }[] } | null;
}

export interface Desastre {
  titulo: string;
  tipo: string;
  alerta: string; // VERMELHO / LARANJA / VERDE (GDACS)
  grau: number;
  km: number;
  na_area: boolean; // voce esta dentro da area afetada
  seu_pais: boolean;
  pais: string;
  link: string | null;
  data: string | null;
}

// GET /api/riscos
export interface RiscosCard extends CardBlocos {
  sismos: SismosBloco | null;
  fogo: FogoBloco | null;
  rios: RiosBloco | null;
  desastres: { perto: Desastre[]; mundo: Desastre[]; mundo_total: number; atualizado: string } | null;
}

export interface EspacoClima {
  r: number;
  s: number;
  g: number;
  kp: number | null;
  nivel: Nivel;
  impacto: string | null;
}
