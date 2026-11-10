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
  ip: { ip: string; provedor: string; cidade: string } | null;
  historico: { bloco_min: number; desde: string; destinos: Record<string, PontoHistorico[]> };
}
