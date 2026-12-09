// espelho de backend/app/modelos.py. Escala de 4 niveis (config.py): 0 Normal, 1 Atencao, 2 Alerta, 3 Perigo, null sem dados.
export type Nivel = 0 | 1 | 2 | 3 | null;
export const NORMAL = 0, ATENCAO = 1, ALERTA = 2, PERIGO = 3;
/** Previsao sozinha vai no maximo a Alerta (util.previsao no backend). */
export const previsao = (n: number) => Math.min(n, ALERTA);
/** Grau CAP/INMET (0 menor, 1 moderado/Perigo Potencial, 2 severo/Perigo, 3 extremo/Grande Perigo) -> nivel (avisos.nivel_aviso). */
export const nivelAviso = (grau: number) => (grau >= 3 ? PERIGO : grau >= 2 ? ALERTA : grau >= 1 ? ATENCAO : NORMAL);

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
  hora: string; // ISO em UTC; formatar no fuso do navegador
  centro: Ponto;
  raio_km: number;
  aeroporto: (Ponto & { nome: string }) | null; // o mais próximo do centro; null se desconhecido
  ac: Aeronave[];
  fontes?: string[]; // redes ADS-B que responderam (foto antiga: ausente)
  falhas?: string[]; // "rede: motivo" das que não responderam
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
  hora: string; // ISO em UTC; formatar no fuso do navegador
  centro: Ponto;
  raio_km: number;
  aeroporto: (Ponto & { nome: string }) | null; // o mais próximo do centro; null se desconhecido
  ac: AeronaveVivo[];
  fontes?: string[]; // redes ADS-B que responderam
  falhas?: string[]; // "rede: motivo" das que não responderam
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

export const ROTULO: Record<string, string> = { "0": "Normal", "1": "Atenção", "2": "Alerta", "3": "Perigo", null: "Sem dados" };

// classe CSS do nivel: n0 / n1 / n2 / n3 / nx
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
  pais: { codigo: string; nome: string } | null;
  regiao: { codigo: string; nome: string } | null; // ISO 3166-2 do ponto (ex.: BR-CE)
  regiao_ioda: boolean; // false: a IODA nao tem o estado/provincia, so o pais
  cinturao_cobre: boolean; // o ponto esta na cobertura do Cinturao Digital
  cinturao: Cinturao | null; // so quando cinturao_cobre
  espaco: EspacoClima | null;
  ip: { ip: string; provedor: string; cidade: string } | null;
  nivel: Nivel; // para o ponto: rede do servidor + regiao + clima espacial
  resumo: string | null;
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
    polen: { nome: string; valor: number }[];
    fuso: string | null;
    serie: { t: string; aqi: number | null; pm25: number | null }[]; // 24 h atras + 48 h a frente
    pico: { t: string; aqi: number; categoria: string; cor: string } | null; // maior AQI previsto (48 h)
  } | null;
  rios: { serie: { dia: string; vazao: number; mediana: number | null }[]; hoje: string | null; pico_m3s: number; pico_dia: string;
    fator: number | null; relevante: boolean } | null;
  sismos: { mag: number; lugar: string; km: number; lat?: number | null; lon?: number | null; prof?: number | null; quando: string; horas: number;
    link: string | null }[] | null;
  fogo: { ativo: boolean; focos: number; mais_perto_km: number | null;
    lista: { km: number; data: string; hora: string; confianca: string }[];
    incendios: Incendio[]; // focos agrupados (24 h), do mais perto ao mais longe
    satelites: string[]; ultima_deteccao: string | null; por_dia: { dia: string; focos: number }[] } | null;
  nivel: Nivel;
  motivos: string[];
  erros: Record<string, string>;
  atualizado: string;
  velho_de?: string | null; // todas as fontes cairam: ultimo card bom guardado no disco (memoria de crise)
}

// UV (OMS) do dia, no card Tempo; informativo
export interface Uv {
  agora: number | null;
  max: number;
  hora_max: string;
  categoria: string;
  cor: string;
  orientacao: string;
  horas: { hora: string; uv: number }[];
}
export interface UvAmanha {
  max: number;
  categoria: string;
  cor: string;
}

// GET /api/tempo (espelho de backend/app/modelos.py)
export type IconeTempo = "limpo" | "parcial" | "nublado" | "nevoa" | "chuva" | "trovoada" | "neve";

export interface HoraTempo {
  t: string;
  temp: number | null;
  sensacao: number | null;
  chuva_prob: number | null; // %
  chuva: number | null; // mm na hora
  neve: number | null; // cm na hora
  codigo: number | null;
  vento: number | null; // km/h
  rajada: number | null;
  uv: number | null;
}

export interface DiaTempo {
  dia: string; // AAAA-MM-DD no fuso do local
  codigo: number | null;
  condicao: string | null;
  icone: IconeTempo | null;
  max: number | null;
  min: number | null;
  sensacao_max: number | null;
  sensacao_min: number | null;
  chuva: number | null;
  chuva_prob: number | null;
  neve: number | null;
  rajada: number | null;
  uv_max: number | null;
  nascer: string | null;
  por: string | null;
}

export interface TempoCard {
  lat: number;
  lon: number;
  janela: string;
  fuso: string | null;
  agora: {
    temp: number | null;
    sensacao: number | null;
    umidade: number | null;
    chuva: number | null;
    nuvens: number | null;
    pressao: number | null;
    vento: number | null;
    vento_dir: number | null; // de onde vem
    rajada: number | null;
    dia: boolean;
    codigo: number | null;
    condicao: string | null;
    icone: IconeTempo | null;
  };
  serie: HoraTempo[];
  dias: DiaTempo[];
  uv: Uv | null;
  uv_amanha: UvAmanha | null;
  sol: { nascer: string; por: string } | null;
  nivel: Nivel;
  motivos: string[];
  atualizado: string;
  velho_de?: string | null; // fonte fora: ultimo dado bom guardado (memoria de crise)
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
  velho_de?: string | null; // fonte fora: ultimo dado bom guardado (memoria de crise)
  niveis?: Record<string, Nivel>; // ondas, avanco (regua unica)
  motivos_bloco?: MotivoBloco[];
  maregrafo?: Maregrafo; // so no litoral (app/maregrafos.py)
  tsunami?: TsunamiBloco; // so no litoral (app/tsunami.py)
}

/** Nivel do mar medido no marégrafo da IOC mais proximo. So contexto: nunca muda o nivel. */
export interface Maregrafo {
  fonte: string;
  erro?: string;
  cobertura?: boolean;
  raio_km?: number;
  estacao?: { codigo: string; nome: string; km: number };
  sensor?: string;
  ultimo?: { t: string; nivel: number };
  serie?: { t: string; nivel: number }[];
  comparadas_h?: number;
  atraso_min?: number; // positivo: a mare medida chega depois do horario do modelo
  erro_medio_m?: number;
  encaixe_bom?: boolean;
  amplitude_medida?: number;
  amplitude_prevista?: number | null;
  mares_corrigidas?: { tipo: string; modelo: string; provavel: string; altura: number | null }[];
}

/** Mensagens dos centros oficiais (NTWC, PTWC) e DART do mesmo oceano. So contexto: o nivel vem do GDACS (Riscos). */
export interface TsunamiBloco {
  fonte: string;
  bacia: string;
  mensagens: { centro: string; boletim: string; regiao: string; t: string; lat: number; lon: number; categoria: string;
    magnitude: number | null; link: string | null; km: number }[];
  dart: { id: string; nome: string; km: number; ultima?: string | null; evento?: boolean; erro?: string }[];
  erros: Record<string, string>;
}

export type ArBloco = NonNullable<BlocosAmbiente["ar"]>;
export type RiosBloco = NonNullable<BlocosAmbiente["rios"]>;
export type SismosBloco = NonNullable<BlocosAmbiente["sismos"]>;
export type FogoBloco = NonNullable<BlocosAmbiente["fogo"]>;

/** Um motivo do nivel com o bloco que o explica (regua unica do backend: ambiente.detalhar). */
export interface MotivoBloco { bloco: string; nivel: Nivel; texto: string }

interface CardBlocos {
  lat: number;
  lon: number;
  janela: string;
  nivel: Nivel;
  motivos: string[];
  niveis?: Record<string, Nivel>; // nivel de cada bloco: o painel nao recalcula limiar
  motivos_bloco?: MotivoBloco[];
  erros: Record<string, string>;
  atualizado: string;
}

// GET /api/saude-local
export interface DoencaMosquito {
  chave: string; // dengue, chikungunya, zika
  nome: string;
  nivel: number; // InfoDengue: 1 baixo, 2 atencao, 3 transmissao sustentada, 4 epidemia
  nivel_nome: string;
  casos_est: number | null;
  casos: number | null;
  incidencia: number | null; // por 100 mil habitantes na semana
  rt: number | null;
  semana: string; // SE/ano
  inicio_semana: string;
  municipio: string;
  serie: { t: string; casos: number | null }[];
}

export interface SemanaGripe {
  t: string;
  semana: string;
  amostras: number;
  influenza: number;
  positividade: number | null;
  vsr: number | null;
  completa: boolean;
}

export interface ProgramaEstoque {
  sigla: string;
  nome: string;
  produtos: number; // produtos distintos em estoque
  lotes: number;
  vencendo_30d: number;
  produtos_antes: number | null;
  variacao_pct: number | null;
}

export interface Medicamentos {
  cobertura: boolean;
  municipio: { codigo: string; nome: string } | null;
  reporta: boolean;
  posicao: string | null;
  dias_desde_posicao: number | null;
  unidades: number;
  unidades_paradas: number;
  programas: ProgramaEstoque[];
  produtos: number;
  lotes: number;
  vencendo_30d: number;
  posicao_anterior: string | null;
  produtos_antes: number | null;
  variacao_pct: number | null;
  historico: { t: string; produtos: number }[];
}

export interface Recomendacao {
  grupo: "todos" | "sensiveis";
  texto: string;
  fonte: string;
  card: string; // chave do card de origem (saude, clima, riscos)
  nivel: number;
}

// Observatorio de Riscos Climaticos (fonte municipal, so dentro da cobertura): app/observatorio.py
export interface CalorOficial {
  cobertura: boolean;
  nivel?: number; // 1 Monitoramento ... 5 Resposta ampliada (protocolo municipal, UTCI)
  nivel_nome?: string;
  situacao?: string | null;
  acao?: string | null;
  aviso?: string | null;
  niveis?: Record<string, string>;
  estacao?: { nome: string; km: number; agora: number | null; agora_nivel: number | null; dia_max: number | null; dia_nivel: number | null } | null;
  max_agora?: { valor: number | null; estacao: string; hora: string | null; nivel: number | null } | null;
  max_dia?: { valor: number | null; estacao: string; hora: string | null; nivel: number | null } | null;
  ranking?: { nome: string; agora: number | null; agora_nivel: number | null; dia_max: number | null; dia_nivel: number | null }[];
  serie?: { data: string; cidade: number | null; estacao: number | null }[];
  fonte?: string;
  link?: string;
  coletado?: string;
  velho?: boolean;
}

export interface EstacaoMunicipal {
  id: string;
  nome: string;
  temp: number | null;
  min: number | null;
  max: number | null;
  sensacao: number | null;
  umidade: number | null;
  vento_kmh: number | null;
  vento_de: string | null;
  rajada_kmh: number | null;
  chuva_hoje: number | null;
  chuva_mes: number | null;
  chuva_24h: number | null;
  uv: number | null;
  uv_categoria: string | null;
  pressao: number | null;
  km: number;
  leitura: string;
  idade_min: number;
}

// GET /api/municipal
export interface Municipal {
  cobertura: boolean;
  motivo?: string;
  erro?: string;
  estacao?: EstacaoMunicipal;
  ativas?: number;
  fonte?: string;
  link?: string;
  velho?: boolean;
}

export interface ChuvaMunicipal {
  cobertura: boolean;
  motivo?: string;
  lista?: { nome: string; km: number; mm_24h: number | null; mm_hoje: number | null; mm_mes: number | null; leitura: string }[];
  max_24h?: number | null;
  estacao_max?: string | null;
  fonte?: string;
  link?: string;
}

export interface Ocorrencias {
  cobertura: boolean;
  total?: number | null;
  periodo?: [number, number] | null;
  meses?: { mes: string; chuva_media: number | null; ocorrencias_media: number | null }[];
  anos?: { ano: number; chamados: number; ultimo: string | null }[];
  comparacao?: { de: string | null; ate: string | null; anos: [string, string]; chamados: [number, number] } | null;
  tipologia?: { nome: string; pct: number | null } | null;
  mes?: { mes: string; chuva_media: number | null; ocorrencias_media: number | null; posicao: number } | null;
  pico?: { mes: string; chuva_media: number | null; ocorrencias_media: number | null } | null;
  ultimo_registro?: string | null;
  fonte?: string;
  link?: string;
}

export interface RecursosHidricos {
  cobertura: boolean;
  total?: number;
  por_status?: { chave: string; rotulo: string; n: number }[];
  por_tipo?: Record<string, number>;
  atrasados?: { nome: string; tipo: string; bairro: string; ultima: string | null; dias: number | null; prioridade: boolean }[];
  atrasados_prioridade?: number;
  fonte?: string;
  link?: string;
}

/** Casos confirmados de mpox no pais (OMS): semanal ou mensal conforme o pais, ~1 mes de atraso. Informativo. */
export interface Mpox {
  cobertura: boolean;
  pais: string | null;
  sem_registro?: boolean;
  cadencia?: "semanal" | "mensal" | null;
  ultimo?: { data: string; casos: number; mortes: number };
  atraso_dias?: number;
  recentes?: number; // casos nos ultimos `compara_dias` de dados
  anteriores?: number | null; // nos `compara_dias` anteriores (null sem historico)
  compara_dias?: number;
  total_casos?: number | null;
  total_mortes?: number | null;
  serie?: { t: string; casos: number; mortes: number }[];
  erro_pais?: string | null;
  estado?: MpoxEstado | null; // so no Brasil (e-SUS Sinan)
  erro_estado?: string | null;
}

/** Confirmados e provaveis de mpox no estado e municipio de residencia (e-SUS Sinan), 12 meses ate a ultima notificacao. */
export interface MpoxEstado {
  uf: string;
  uf_nome: string;
  ate: string; // ultima notificacao no arquivo publicado (AAAA-MM-DD)
  atraso_dias: number;
  confirmados_12m: number;
  provaveis_12m: number;
  obitos_12m: number;
  recentes: number;
  anteriores: number | null;
  compara_dias: number;
  municipio: { nome: string | null; casos_12m: number };
  serie: { t: string; casos: number }[]; // por semana de inicio dos sintomas (segunda-feira)
}

/** Contagens de SRAG (SIVEP-Gripe) somadas em algumas semanas. */
export interface SomaSrag { casos: number; uti: number; obitos: number; influenza: number; covid: number; vsr: number }
/** SRAG no municipio e no estado de residencia (SIVEP-Gripe, so Brasil), por semana epidemiologica (domingo). Informativo. */
export interface Srag {
  cobertura: boolean;
  municipio?: { codigo: string; nome: string | null };
  uf?: string | null; uf_nome?: string | null;
  pendente?: boolean;           // lendo o arquivo da semana em segundo plano
  publicado?: string | null; ate?: string | null; atraso_dias?: number;
  semanas?: { t: string; municipio: number; uf: number; completa: boolean }[];
  recentes?: { semanas: number; desde: string | null; municipio: SomaSrag; uf: SomaSrag };
}

export interface SaudeCard extends CardBlocos {
  ar: ArBloco | null;
  calor: { risco: number; categoria: string; sensacao_max: number | null; dia_sensacao: string | null; noite_min: number | null;
    dia_noite: string | null; sensacao_min: number | null;
    uv: { max: number; hora_max: string; categoria: string; cor: string } | null } | null;
  mosquitos: { cobertura: boolean; municipio: { codigo: string; nome: string } | null; doencas: DoencaMosquito[]; sem_dados: string[] } | null;
  respiratorios: { cobertura: boolean; pais: string | null; semanas: SemanaGripe[]; tendencia: string | null; ultima: SemanaGripe | null } | null;
  mpox?: Mpox | null;
  srag?: Srag | null;
  medicamentos: Medicamentos | null;
  surtos: { pais: string | null; lista: { titulo: string; data: string | null; recente: boolean; seu_pais: boolean; link: string | null }[] } | null;
  fumaca: { provavel: boolean; incendio_km: number | null; pm25: number | null } | null;
  calor_oficial?: CalorOficial | null;
  recomendacoes: Recomendacao[];
}

export interface Incendio {
  km: number; // do foco mais perto
  lat: number;
  lon: number;
  focos: number;
  frp: number | null; // potencia radiativa somada (MW)
  confianca: "baixa" | "nominal" | "alta";
}

/** Vulcao do relatorio semanal Smithsonian/USGS (backend/app/riscos.py `vulcoes`): so contexto, nao muda nivel. */
export interface Vulcao { nome: string; pais: string; km: number; lat: number; lon: number; periodo: string; status: string; link: string | null }
export interface VulcoesBloco { perto: Vulcao[]; total: number; atualizado: string }

export interface Desastre {
  titulo: string;
  codigo?: string; // EQ, TC, FL, VO, DR, WF, TS
  tipo: string;
  alerta: string; // VERMELHO / LARANJA / VERDE (GDACS)
  grau: number;
  km: number;
  na_area: boolean; // voce esta dentro da area afetada
  seu_pais: boolean;
  pais: string; // ate 3 paises + "+N"
  link: string | null;
  data: string | null;
  lat?: number | null;
  lon?: number | null;
  caixa?: [number, number, number, number] | null; // [lon_min, lon_max, lat_min, lat_max]
}

// GET /api/riscos
export interface EstacaoChuva {
  nome: string;
  t: string; // ultima leitura
  mm: Record<string, number>; // acumulado por janela: "1h", "3h", ..., "96h"
}

/** Chuva observada nas estacoes do Cemaden do municipio (so Brasil). */
export interface Chuva {
  cobertura: boolean;
  municipio?: string | null;
  cidade?: string | null;
  estacoes?: number;
  ativas?: number;
  lista?: EstacaoChuva[];
  max_24h?: number | null;
  estacao_max?: string | null;
  max_72h?: number | null;
}

export interface RiscosCard extends CardBlocos {
  sismos: SismosBloco | null;
  fogo: FogoBloco | null;
  rios: RiosBloco | null;
  desastres: { perto: Desastre[]; mundo: Desastre[]; mundo_total: number; atualizado: string } | null;
  vulcoes?: VulcoesBloco | null;
  chuva?: Chuva | null;
  chuva_municipal?: ChuvaMunicipal | null;
  ocorrencias?: Ocorrencias | null;
  recursos?: RecursosHidricos | null;
}

export interface PontoCarga {
  t: string;
  verificada: number | null; // MW
  programada: number | null;
}

/** Carga do ONS na UF (ou subsistema) e energia armazenada do subsistema. */
export interface Energia {
  cobertura: boolean;
  uf?: string | null;
  area?: string | null;
  area_nome?: string | null;
  por_subsistema?: boolean;
  subsistema?: string | null;
  agora_mw?: number | null;
  programada_mw?: number | null;
  razao_pct?: number | null;
  ultimo?: string | null;
  atraso_h?: number | null;
  parado?: boolean;
  queda?: number; // nivel do sinal de queda repentina
  serie?: PontoCarga[];
  ear?: { subsistema: string; pct: number; data: string; variacao_30d: number | null } | null;
  erro_ear?: string | null;
}

/** Uma perturbacao registrada pelo ONS (SIPER): pode cortar carga em varios estados. `inicio` no horario de Brasilia. */
export interface QuedaEnergia {
  cod: string;
  inicio: string; // "AAAA-MM-DDTHH:MM", horario de Brasilia
  ufs: string[];
  mw: number; // carga interrompida somando todos os estados
  mw_uf: number | null; // so no estado do usuario
  minutos: number; // tempo medio para recompor (o maior entre as distribuidoras)
  mwh: number;
  agentes: string[];
  rede_basica: boolean;
  na_regiao?: boolean;
}

/** Quedas de energia registradas pelo ONS: estado, regiao (subsistema) e falhas em varios estados. Queda no estado
 * = Atencao nas 24 h depois de publicada (nivel vem de `niveis.quedas` do backend). */
export interface QuedasEnergia {
  cobertura: boolean;
  uf?: string;
  uf_nome?: string;
  subsistema?: string;
  ultimo_registro?: string | null;
  copia_de?: string | null;
  dias?: { estado: number; regiao: number; pais: number };
  n_12m?: number;
  media_anterior?: number | null;
  anos_media?: number;
  estado?: QuedaEnergia[];
  estado_total?: number;
  recentes?: QuedaEnergia[]; // no estado, ainda dentro da Atencao (24 h depois de publicada)
  atencao_h?: number;
  maiores?: QuedaEnergia[];
  regiao?: QuedaEnergia[];
  regiao_total?: number;
  pais?: QuedaEnergia[];
  pais_total?: number;
}

export interface Reservatorio {
  nome: string;
  sistema: string;
  municipio: string | null;
  uf: string | null;
  km: number;
  capacidade_hm3: number | null;
  volume_hm3: number | null;
  pct: number | null;
  classe: string | null;
  data: string | null;
  idade_dias: number | null;
  atual: boolean;
  variacao_30d?: number | null; // pontos percentuais em ~30 dias (informativo)
}

/** Reservatorios monitorados pela ANA perto do usuario (hoje so a rede do Nordeste e semiarido tem fonte). */
export interface Agua {
  cobertura: boolean;
  raio_km?: number;
  sistema?: string | null;
  total?: number;
  reservatorios?: Reservatorio[];
  agregado_pct?: number | null;
  principal?: string | null;
  desatualizados?: number;
  falhas?: number; // reservatorios sem resposta da ANA e sem copia guardada
  copia_de?: string | null;
  tendencia_dias?: number;
  serie?: { dia: string; pct: number }[]; // agregado dia a dia, mesmo conjunto de reservatorios na janela toda
  variacao_30d?: number | null;
}

export interface PrecoCombustivel {
  nome: string;
  unidade: string;
  preco: number;
  postos: number;
  alerta: boolean;
  preco_antes: number | null;
  variacao_pct: number | null;
  semanas: number | null;
  serie: { semana: string; preco: number; postos: number }[];
}

/** Precos medios da ANP no municipio (ou estado). So Brasil. */
export interface Combustivel {
  cobertura: boolean;
  escala?: string | null;
  lugar?: string | null;
  semana?: string | null;
  produtos?: PrecoCombustivel[];
}

/** IPCA "alimentacao no domicilio" (IBGE). So Brasil. */
export interface Alimentos {
  cobertura: boolean;
  area?: string | null;
  propria?: boolean;
  meses?: { mes: string; nome: string; variacao: number }[];
  ultimo?: { mes: string; nome: string; variacao: number } | null;
  acumulado_12m?: number | null;
}

export interface OcorrenciaVia {
  tipo: string;
  categoria: number | null; // iconCategory do TomTom: 8 via interditada, 11 alagamento, 1 acidente, 6 congestionamento
  descricao: string | null;
  de: string | null;
  para: string | null;
  vias: string[];
  atraso_s: number | null;
  gravidade: number | null;
  inicio: string | null;
  horas: number | null;
  nova: boolean;
  dois_sentidos: boolean;
  km: number;
  linha: [number, number][];
}

/** Ocorrencias de transito (TomTom) perto do usuario; inativo sem TOMTOM_KEY. */
export interface Vias {
  ativo: boolean;
  raio_km?: number;
  total?: number;
  por_tipo?: Record<string, number>;
  interdicoes_novas?: number;
  alagamentos?: number;
  lista?: OcorrenciaVia[];
}

export interface InfraCard extends CardBlocos {
  energia: Energia | null;
  quedas?: QuedasEnergia | null;
  agua: Agua | null;
  combustivel?: Combustivel | null;
  alimentos?: Alimentos | null;
  vias?: Vias | null;
  radar?: RadarTrafego | null;
  gps?: GpsInterferencia | null;
  cabos?: CabosSubmarinos | null;
}

/** Interferencia de GPS pelos avioes ao vivo (app/gps.py, metodo e regua do GPSJam). */
export interface GpsInterferencia {
  avioes: number; bons: number; ruins: number; ignorados: number;
  pct: number | null;              // 100 * (ruins - 1) / avioes; null com menos de 2 avioes
  nivel: Nivel | null; faixa: "baixa" | "média" | "alta" | null; raio_km: number;
  lista: { km: number; alt: number | string | null; nacp: number; id: string }[];
  fontes: string[]; falhas: string[];
}

/** Cabos submarinos que chegam perto (app/cabos.py, Submarine Cable Map). Contexto: a fonte nao diz se funcionam. */
export interface CabosSubmarinos {
  raio_km: number; no_raio: boolean; em_operacao: number;
  pontos: { id: string; nome: string; pais: string; km: number;
    cabos: { id: string; nome: string; ano: number | null; planejado: boolean; paises: string[]; nacional: boolean }[] }[];
}

// Cloudflare Radar (app/radar.py): queda de trafego de internet no estado e nas operadoras
export interface TrafegoAvaliado {
  razao: number | null; // trafego / normal (mesmo dia da semana e hora, 3 semanas)
  base_baixa?: boolean;
  sem_historico?: boolean;
  horas_abaixo: number;
  queda: boolean;
  desde: string | null;
  ultima_hora: string;
  pior_7d: number | null;
  grafico?: { t: string; v: number; normal: number | null }[];
  erro?: string;
}

export interface RadarTrafego {
  ativo: boolean;
  cobertura?: boolean;
  estado?: string;
  iso?: string;
  estado_trafego?: TrafegoAvaliado | null;
  operadoras?: ({ asn: number; nome: string; fatia: number | null; casa: boolean; limiar?: number } & Partial<TrafegoAvaliado>)[];
  alertas?: { tipo: "queda" | "anomalia"; inicio: string | null; fim: string | null; ativa: boolean; causa?: string | null;
    alcance?: string | null; descricao?: string | null; nome?: string | null; sua_operadora: boolean }[] | null;
  limiar?: number;
  horas?: number;
  fonte?: string;
}

export interface LugarServico { nome: string | null; km: number; lat: number; lon: number; horario: string | null }

/** Supermercados, farmacias, postos e hospitais perto (OpenStreetMap): onde ficam, nao se estao abertos. */
export interface ServicosPerto {
  raio_km: number;
  contagem: Record<string, number>;
  proximos: Record<string, LugarServico[]>;
  erro: string | null;
  pendente?: boolean; // o backend ainda consulta o OpenStreetMap
}

export interface EspacoClima {
  r: number;
  s: number;
  g: number;
  kp: number | null;
  previsao_g?: { data: string; g: number }[]; // NOAA: hoje e os 2 dias seguintes (datas em UTC)
  lat_mag?: number | null; // |latitude geomagnetica| do ponto
  faixa_g?: boolean; // a tempestade G de agora alcanca o ponto
  efeito_g?: boolean; // a tempestade G de agora muda o nivel no ponto
  nivel: Nivel; // para o ponto: G pesa pela latitude geomagnetica (backend)
  impacto: string | null;
}

export interface Embarcacao {
  mmsi: string;
  nome: string | null;
  categoria: string | null; // carga, tanque, passageiros, pesca, recreio, servico, outro; null = desconhecido
  tipo: number | null;
  lat: number;
  lon: number;
  km: number;
  sog: number | null; // nos
  rumo: number | null;
  parado: boolean;
  status: string | null;
  destino: string | null;
  quando: string | null;
  idade_min: number;
  socorro: string | null;
}

/** Embarcacoes (AIS, aisstream.io) perto do usuario. Informativo. */
export interface Embarcacoes {
  ativo: boolean;
  raio_km: number;
  conectado?: boolean;
  erro?: string | null;
  minutos_coletando?: number;
  total?: number;
  por_categoria?: Record<string, number>;
  navios: Embarcacao[];
}

export interface Noticia {
  titulo: string;
  fonte: string;
  fontes: string[]; // a mesma historia em varios veiculos
  link: string | null;
  data: string | null;
  idioma: string;
  categorias: string[];
}

/** Noticias no ponto: sua cidade, seu pais e sinais de crise no mundo. Informativo. */
export interface NoticiasCard extends CardBlocos {
  cidade: { cobertura: boolean; lugar: string | null; escala?: string | null; itens: Noticia[] } | null;
  pais: { cobertura: boolean; pais: string | null; itens: Noticia[] } | null;
  mundo: { itens: Noticia[]; falhas: string[] } | null;
  linha: { t: string; crise: number }[];
  por_categoria: Record<string, number>;
}

/** Nivel de cada card por bloco de horas (coleta de 15 min no ponto padrao do .env). */
export interface HistoricoNiveis {
  inicio: string;
  bloco_h: number;
  blocos: number;
  ponto: Ponto;
  niveis: Record<string, (0 | 1 | 2 | null)[]>;
}

/** Copias de seguranca: replica do Litestream no HD externo e espelho criptografado no Google Drive. */
export interface Backup {
  pagina?: { estado: string; mensagem: string; ultimo_ok: string | null; endereco: string | null;
    tamanhos?: { estado: number; pontos: number; codigo: number; arquivos: number } | null }; // bytes publicados (fase T)
  hd: { estado: string; mensagem: string; externo: boolean; marca: boolean; ultima_copia: string | null; bancos: Record<string, string | null> };
  drive: { estado: string; mensagem: string; ultimo_ok: string | null; ultima_tentativa: string | null };
}

export interface MesClima { mes: string; chuva: number; chuva_normal: number | null; pct: number | null; seco: boolean; temp: number | null;
  temp_normal: number | null; anomalia: number | null; parcial: boolean; dias: number }
export interface Enso { atual: { periodo: string; anom: number }; fase: string | null; intensidade: string | null;
  serie: { periodo: string; anom: number }[]; impacto: string | null }
/** Atlantico tropical (NOAA PSL): anomalias mensais TNA e TSA (°C) e o gradiente TNA - TSA. */
export interface MesAtlantico { mes: string; tna: number; tsa: number; gradiente: number }
export interface Atlantico { atual: MesAtlantico; serie: MesAtlantico[]; impacto: string }

/** 2 anos de historico no ponto (informativo). */
export interface Tendencias extends CardBlocos {
  clima: { meses: MesClima[]; chuva_3m_mm: number | null; normal_3m_mm: number | null; chuva_3m_pct: number | null;
    estacao_seca_3m: boolean; fonte: string } | null;
  enso: Enso | null;
  atlantico?: Atlantico | null;
  dengue: { cobertura: boolean; serie?: { t: string; casos: number | null }[] } | null;
  energia: { cobertura: boolean; subsistema?: string; serie?: { t: string; pct: number }[] } | null;
  alimentos: { cobertura: boolean; area?: string | null; propria?: boolean; serie?: { mes: string; variacao: number }[]; acumulado_12m?: number | null } | null;
  guardadas: { cobertura: boolean; desde?: string | null; series?: Record<string, { t: string; v: number }[]> } | null;
}

export interface ItemCesta { codigo: string; nome: string; categoria: string | null; mes: number; acum_12m: number; acum_3m: number; brasil_12m: number | null }
export interface ElosCadeia { camada: string; titulo: string; valor: string; detalhe: string; estado: number }
export interface StatusPagamento { nome: string; indicador: string | null; descricao: string; conta: boolean; erro: string | null }

/** Economia do mundo a sua casa (GET /api/economia). */
export interface EconomiaCard extends CardBlocos {
  mundo: { fao: { ultimo: Record<string, number | string>; variacao_12m: Record<string, number>; serie: Record<string, number | string>[] };
    cambio: { moeda: string; valor: number; data: string; variacao_30d: number; serie: { t: string; v: number }[] } | null; pais: string | null } | null;
  safra: { cobertura: boolean; referencia?: string; comparado_com?: string | null; estoques_conab?: string;
    culturas?: { nome: string; basica: boolean; toneladas: number; toneladas_antes: number | null; variacao_pct: number | null; quebra: boolean }[] } | null;
  macro: { cobertura: boolean; selic?: number; ipca_12m?: number; ipca_12m_mes?: string; focus_ipca?: Record<string, number>; focus_data?: string;
    dolar?: { valor: number; data: string; variacao_dia: number | null; variacao_30d: number | null; serie: { t: string; v: number }[] } } | null;
  cesta: { cobertura: boolean; area?: string | null; propria?: boolean; itens?: ItemCesta[]; mais_subiram?: ItemCesta[]; aceleraram?: ItemCesta[] } | null;
  pagamentos: { brasil: boolean; status: StatusPagamento[]; internet: string | null; energia: string | null;
    relatos: { veiculos?: number; noticias?: number; citadas?: [string, number][]; itens?: { titulo: string; fonte: string; data: string | null; link: string | null }[]; erro?: string } | null } | null;
  cadeia: { elos: ElosCadeia[]; risco_alta: string[] };
  recomendacoes: { texto: string; fonte: string; nivel: number }[];
}

// GET /api/radar-chuva (backend/app/chuva_radar.py)
export interface RadarChuva {
  host: string | null;
  quadros: { t: number; caminho: string }[];   // t = epoch (s), ultimas 2 h em passos de 10 min
  zoom_max: number;
  fonte: string;
  link: string;
  velho: boolean;
}

// GET /api/tempestade (backend/app/tempestade.py): tempestades perto do ponto, com raios (GOES-19 GLM) ou so pela nuvem
// (infravermelho do GOES-19, chuva estimada), confirmadas pelas estacoes em terra (METAR, Cemaden)
export interface CelulaTempestade {
  id: string; lat: number; lon: number; raio_km: number; raios_10min: number; taxa: number;   // taxa = raios/min
  intensidade: "fraca" | "moderada" | "forte"; salto: boolean;                                // salto de raios: sinal de severa
  vel_kmh: number | null; rumo: number | null;                                                // rumo = para onde vai (graus)
  trilha: { lat: number; lon: number }[];
  dist_km: number; de: string; chega: boolean; eta_min: number | null; menor_km: number;      // de = de que lado ela esta
  com_raios?: boolean; tb_min?: number | null; chuva_mmh?: number | null; observado?: string | null;   // sem raios: salto = se fortalecendo
  confirmada?: { nome: string; texto: string; nivel: number }[];                               // estacoes dentro dela que medem algo
}
export interface EstacaoTempo {
  fonte: string; nome: string; lat: number; lon: number; km: number; t: string | null; rajada_kmh: number | null;
  chuva_1h: number | null; texto: string; nivel: number; aprox: boolean;                     // aprox = posicao pelo centro do municipio
}
/** Onde ja alagou (/api/alagamentos): historico proprio (vezes = dias distintos) e camadas oficiais da cidade. */
export interface PontoAlagou {
  lat: number; lon: number; rua: string | null; km: number; fonte: string; oficial: boolean;
  vezes?: number; primeiro?: string; ultimo?: string; ano?: number;
}
export interface Alagamentos {
  pontos: PontoAlagou[]; areas: { poligono: [number, number][]; nome: string; fonte: string; ano: number; km: number }[];
  fontes: string[]; cobertura_oficial: boolean; raio_km: number; erros: string[]; nota: string | null;
}
export interface Tempestade {
  cobertura: boolean; ativo: boolean; atraso_s?: number | null;
  celulas: CelulaTempestade[]; raios: { lat: number; lon: number; idade_min: number }[];
  raio_mais_perto_km?: number | null; nivel: Nivel; motivos: string[]; efeitos: string[];
  fonte: string; erro?: string | null; observado?: string; nota: string;
  estacoes?: EstacaoTempo[]; nuvem_observado?: string | null; nuvem_atraso_s?: number | null;
}
