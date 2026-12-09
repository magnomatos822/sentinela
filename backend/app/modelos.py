"""Contrato da API. O texto vai cru: quem escapa e o frontend (React) ao renderizar."""
from datetime import datetime
from typing import Optional, Union

from pydantic import BaseModel

Nivel = Optional[int]  # 0 VERDE, 1 AMARELO, 2 VERMELHO, None sem dados


class Detalhe(BaseModel):
    t: str
    u: Optional[str] = None  # so http(s); filtrado por link_seguro nos coletores


class Ponto(BaseModel):
    lat: float
    lon: float


class Aeroporto(Ponto):
    nome: str


class Aeronave(BaseModel):
    id: str
    tipo: str
    lat: float
    lon: float
    km: float
    alt: Union[int, float, str, None]  # pes, "ground" ou desconhecida
    rumo: Optional[float] = None
    gs: Optional[float] = None         # nos
    emerg: bool


class Radar(BaseModel):
    hora: str                      # ISO em UTC; o navegador formata no fuso do usuario
    centro: Ponto
    raio_km: float
    aeroporto: Optional[Aeroporto]  # o mais proximo do centro (OurAirports); None se desconhecido
    ac: list[Aeronave]
    fontes: list[str] = []         # redes ADS-B que responderam (foto antiga: vazia)
    falhas: list[str] = []         # "rede: motivo" das que nao responderam


class AeroportoRota(Ponto):
    iata: str
    icao: str
    cidade: str


class Rota(BaseModel):
    """Rota programada do indicativo (base publica), nao o plano de voo real."""
    origem: AeroportoRota
    destino: AeroportoRota
    plausivel: Optional[bool]  # rumo atual aponta para o destino? None se o rumo e desconhecido


class AeronaveVivo(Aeronave):
    matricula: str
    vs: Optional[float] = None  # razao de subida, pes/min
    squawk: str
    rota: Optional[Rota] = None


class Aeronaves(BaseModel):
    hora: str                      # ISO em UTC; o navegador formata no fuso do usuario
    centro: Ponto
    raio_km: float
    aeroporto: Optional[Aeroporto]  # o mais proximo do centro (OurAirports); None se desconhecido
    ac: list[AeronaveVivo]
    fontes: list[str] = []         # redes ADS-B que responderam
    falhas: list[str] = []         # "rede: motivo" das que nao responderam


class Setor(BaseModel):
    chave: str
    codigo: str
    titulo: str
    nivel: Nivel
    rotulo: str
    resumo: str
    detalhes: list[Detalhe]
    radar: Optional[Radar] = None  # so no setor de voos


class Local(BaseModel):
    lat: float
    lon: float
    raio_nm: float


class Estado(BaseModel):
    atualizado_em: datetime
    geral: Nivel
    rede: Nivel  # nivel do setor de conectividade
    local: Local
    setores: list[Setor]


class Saude(BaseModel):
    ok: bool
    coletando: bool
    ultimo_ciclo: Optional[datetime] = None
    proximo_ciclo: Optional[datetime] = None


class DestinoMedido(BaseModel):
    nome: str
    ms: Optional[float] = None   # mediana das tentativas; None se todas falharam
    perda: float                 # % de tentativas que falharam
    erro: Optional[str] = None


class Dns(BaseModel):
    ok: int
    total: int
    ms: Optional[float] = None
    falhas: list[str]


class Medida(BaseModel):
    ts: datetime
    destinos: list[DestinoMedido]
    etice: list[DestinoMedido] = []  # servidores dentro da rede da ETICE (nao contam para "sua rede")
    dns: Dns


class SinalRegional(BaseModel):
    chave: str
    nome: str
    estado: str                  # normal / instavel / queda
    pct: Optional[int] = None    # valor atual em % da mediana de 24 h


class Regional(BaseModel):
    nome: str
    estado: Optional[str] = None  # None quando a IODA nao respondeu
    erro: Optional[str] = None
    sinais: list[SinalRegional]


class Transito(BaseModel):
    asn: int
    nome: str


class Cinturao(Regional):
    """Cinturao Digital do Ceara (ETICE, AS28197) visto de fora: IODA + roteamento (RIPEstat)."""
    visibilidade: Optional[int] = None  # % dos coletores BGP do mundo que veem o prefixo
    vistos: Optional[int] = None
    coletores: Optional[int] = None
    prefixos: Optional[int] = None
    transito: list[Transito] = []
    transito_perdido: list[str] = []
    erro_ripe: Optional[str] = None
    problemas: list[str] = []  # motivos para considerar o Cinturao com problema (vazio = normal ou sem dados)


class PrevisaoG(BaseModel):
    data: str                        # AAAA-MM-DD (UTC, como a NOAA publica)
    g: int


class EspacoClima(BaseModel):
    """Escalas NOAA de clima espacial (R radio HF, S radiacao, G geomagnetica) e indice Kp; o nivel e o impacto sao do
    ponto do usuario (tempestade G pesa pela latitude geomagnetica)."""
    r: int
    s: int
    g: int
    kp: Optional[float] = None
    previsao_g: list[PrevisaoG] = []
    lat_mag: Optional[int] = None    # |latitude geomagnetica| do ponto, graus
    faixa_g: bool = False            # a tempestade G de agora alcanca o ponto
    efeito_g: bool = False           # a tempestade G de agora muda o nivel no ponto
    nivel: Nivel
    impacto: Optional[str] = None


class IpPublico(BaseModel):
    ip: str
    provedor: str
    cidade: str


class PontoHistorico(BaseModel):
    t: datetime
    ms: Optional[float] = None
    perda: float


class Historico(BaseModel):
    bloco_min: int
    desde: datetime
    destinos: dict[str, list[PontoHistorico]]


class Pais(BaseModel):
    codigo: str  # ISO 3166-1 alfa-2
    nome: str


class RegiaoUsuario(BaseModel):
    codigo: str  # ISO 3166-2 (ex.: BR-CE)
    nome: str


class Conectividade(BaseModel):
    agora: Optional[Medida] = None                    # rede do servidor (onde o backend roda)
    regional: Optional[list[Regional]] = None         # estado/provincia (se a IODA tiver) e pais do ponto
    regional_em: Optional[datetime] = None
    pais: Optional[Pais] = None
    regiao: Optional[RegiaoUsuario] = None
    regiao_ioda: bool = False                         # False: a IODA nao tem o estado do ponto (so o pais)
    cinturao_cobre: bool = False                      # o ponto esta na cobertura do Cinturao Digital
    cinturao: Optional[Cinturao] = None               # so quando cinturao_cobre
    nivel: Nivel = None                               # para o ponto (rede do servidor + regiao + clima espacial)
    resumo: Optional[str] = None
    espaco: Optional[EspacoClima] = None
    ip: Optional[IpPublico] = None
    historico: Historico


class LocalUsuario(BaseModel):
    """Onde o usuario esta (ou a reserva do .env) e o pais correspondente."""
    lat: float
    lon: float
    fonte: str  # "usuario" (veio na requisicao) ou "padrao" (CASA_LAT/CASA_LON do .env)
    pais: Optional[Pais] = None  # None: oceano ou fora das fronteiras conhecidas


class Aviso(BaseModel):
    id: str
    fonte: str                     # INMET, NWS ou WMO
    evento: str
    severidade: str                # como a fonte publica (ex.: "Perigo Potencial", "Moderate")
    grau: int                      # escala comum: 0 menor, 1 moderado, 2 severo, 3 extremo
    cor: str
    inicio: Optional[datetime] = None
    fim: Optional[datetime] = None
    area: str
    titulo: str
    riscos: list[str]
    instrucoes: list[str]
    link: Optional[str] = None
    poligonos: list[list[list[list[float]]]]  # [poligono][anel][ponto][lon, lat], simplificados
    atinge: Optional[bool] = None  # o ponto do usuario esta na area? None = aviso sem area desenhada
    distancia_km: Optional[float] = None


class Avisos(BaseModel):
    """Avisos meteorologicos oficiais para um ponto."""
    lat: float
    lon: float
    pais: Optional[Pais] = None
    fonte: Optional[str] = None    # None: nenhuma fonte cobre este lugar
    cobertura: bool
    nota: Optional[str] = None
    erro: Optional[str] = None
    nivel: Nivel                   # so avisos ativos que atingem o ponto contam
    ativos: list[Aviso]
    proximos: list[Aviso]
    longe_no_pais: int             # avisos alem do raio de contexto (so contados)
    pendentes: int                 # CAPs da WMO ainda baixando (aparecem nas proximas consultas)
    atualizado: datetime


class Poluente(BaseModel):
    chave: str
    nome: str
    valor: float          # ug/m3
    ref_oms: float        # diretriz OMS 2021 (ug/m3)
    pct: int              # valor em % da diretriz


class HoraUv(BaseModel):
    hora: str             # HH:MM no fuso do local
    uv: float


class Uv(BaseModel):
    agora: Optional[float] = None
    max: float
    hora_max: str
    categoria: str
    cor: str
    orientacao: str
    horas: list[HoraUv]


class UvAmanha(BaseModel):
    max: float
    categoria: str
    cor: str


class PontoAr(BaseModel):
    t: datetime
    aqi: Optional[float] = None
    pm25: Optional[float] = None


class PicoAr(BaseModel):
    t: datetime
    aqi: float
    categoria: str
    cor: str


class Polen(BaseModel):
    nome: str
    valor: int            # graos/m3


class Ar(BaseModel):
    aqi: Optional[int] = None       # AQI (EPA, EUA)
    categoria: Optional[str] = None
    cor: Optional[str] = None
    recomendacao: Optional[str] = None
    aqi_europeu: Optional[int] = None
    poluentes: list[Poluente]
    dominante: Optional[str] = None
    poeira: Optional[float] = None
    polen: list[Polen]
    fuso: Optional[str] = None
    serie: list[PontoAr] = []         # janela pedida (24 h ou 7 dias para tras e para frente; previsao ate 5 dias)
    pico: Optional[PicoAr] = None     # maior AQI previsto nas proximas 48 h


class DiaRio(BaseModel):
    dia: str
    vazao: float
    mediana: Optional[float] = None


class Rios(BaseModel):
    serie: list[DiaRio]               # 7 dias atras + 7 a frente
    hoje: Optional[str] = None
    pico_m3s: float
    pico_dia: str
    fator: Optional[float] = None
    relevante: bool


class Sismo(BaseModel):
    mag: float
    lugar: str
    km: int
    lat: Optional[float] = None
    lon: Optional[float] = None
    quando: datetime
    horas: float
    link: Optional[str] = None


class FocoIncendio(BaseModel):
    km: float
    data: str
    hora: str
    confianca: str


class Incendio(BaseModel):
    """Focos agrupados (a ate AMB_FOGO_AGRUPAR_KM um do outro, 24 h)."""
    km: float                       # do foco mais perto
    lat: float
    lon: float
    focos: int
    frp: Optional[float] = None     # potencia radiativa somada (MW)
    confianca: str                  # baixa / nominal / alta (a maior do grupo)


class DiaFogo(BaseModel):
    dia: str
    focos: int


class Fogo(BaseModel):
    ativo: bool                     # False: sem FIRMS_MAP_KEY no .env
    focos: int
    mais_perto_km: Optional[float] = None
    lista: list[FocoIncendio]
    incendios: list[Incendio] = []            # focos agrupados, do mais perto ao mais longe (24 h)
    satelites: list[str] = []                 # quais responderam (zero focos com nenhum satelite = sem dado)
    ultima_deteccao: Optional[datetime] = None  # deteccao mais recente na area consultada (UTC)
    por_dia: list[DiaFogo] = []               # focos no raio por dia (UTC), ultimos 7 dias


class Surto(BaseModel):
    titulo: str
    data: Optional[datetime] = None
    recente: bool                  # publicado nos ultimos 30 dias
    seu_pais: bool                 # o titulo cita o pais do usuario
    link: Optional[str] = None


class Surtos(BaseModel):
    pais: Optional[str] = None
    lista: list[Surto]


class Desastre(BaseModel):
    titulo: str
    codigo: str = ""               # tipo do GDACS: EQ, TC, FL, VO, DR, WF, TS
    tipo: str
    alerta: str                    # VERMELHO / LARANJA / VERDE (GDACS)
    grau: int                      # 0 verde, 1 laranja, 2 vermelho
    km: int                        # distancia ate o ponto do evento
    na_area: bool                  # o usuario esta dentro da area afetada (retangulo do GDACS)
    seu_pais: bool
    pais: str                      # ate 3 paises + "+N"
    link: Optional[str] = None
    data: Optional[datetime] = None
    lat: Optional[float] = None    # ponto do evento
    lon: Optional[float] = None
    caixa: Optional[list[float]] = None  # area afetada [lon_min, lon_max, lat_min, lat_max]


class Desastres(BaseModel):
    perto: list[Desastre]          # na area ou a ate RISCOS_GDACS_KM
    mundo: list[Desastre]          # laranja/vermelho no resto do mundo (contexto)
    mundo_total: int
    atualizado: datetime


class MotivoBloco(BaseModel):
    """Um motivo do nivel com o bloco que o explica (regua unica: ambiente.detalhar)."""
    bloco: str
    nivel: Nivel
    texto: str


class CardBlocos(BaseModel):
    lat: float
    lon: float
    janela: str = "24h"
    nivel: Nivel
    motivos: list[str]
    niveis: dict[str, Nivel] = {}          # nivel de cada bloco (o painel nao recalcula limiar)
    motivos_bloco: list[MotivoBloco] = []  # os motivos com o bloco de cada um, do mais grave ao menos
    erros: dict[str, str]          # bloco -> mensagem, quando a fonte falhou
    atualizado: datetime
    velho_de: Optional[datetime] = None  # todas as fontes cairam: este e o ultimo card bom guardado (memoria de crise)


class UvResumo(BaseModel):
    max: float
    hora_max: str
    categoria: str
    cor: str


class CalorSaude(BaseModel):
    """Risco de calor/frio para a saude nas proximas 48 h, da previsao do card Tempo."""
    risco: int                              # 0 sem risco, 1 moderado, 2 alto, 3 extremo
    categoria: str
    sensacao_max: Optional[float] = None
    dia_sensacao: Optional[str] = None
    noite_min: Optional[float] = None       # a noite mais quente (minima) das proximas duas
    dia_noite: Optional[str] = None
    sensacao_min: Optional[float] = None
    uv: Optional[UvResumo] = None           # UV maximo de hoje (detalhes no card Tempo)


class SemanaCasos(BaseModel):
    t: str                                  # inicio da semana epidemiologica (AAAA-MM-DD)
    casos: Optional[float] = None           # casos estimados (InfoDengue: corrige o atraso de notificacao)


class DoencaMosquito(BaseModel):
    chave: str                              # dengue, chikungunya, zika
    nome: str
    nivel: int                              # InfoDengue: 1 baixo, 2 atencao, 3 transmissao sustentada, 4 epidemia
    nivel_nome: str
    casos_est: Optional[float] = None
    casos: Optional[int] = None
    incidencia: Optional[float] = None      # casos por 100 mil habitantes na semana
    rt: Optional[float] = None
    semana: str                             # SE/ano
    inicio_semana: str
    municipio: str = ""
    serie: list[SemanaCasos] = []


class Municipio(BaseModel):
    codigo: str                             # IBGE (7 digitos)
    nome: str = ""


class Mosquitos(BaseModel):
    cobertura: bool                         # False: fora do Brasil (o InfoDengue nao cobre)
    municipio: Optional[Municipio] = None
    doencas: list[DoencaMosquito] = []
    sem_dados: list[str] = []               # doencas sem serie no InfoDengue para o municipio (ou fonte fora)


class SemanaGripe(BaseModel):
    t: str
    semana: str
    amostras: int
    influenza: int
    positividade: Optional[float] = None    # % das amostras com influenza
    vsr: Optional[int] = None
    completa: bool                          # False: semana ainda chegando (poucas amostras)


class Respiratorios(BaseModel):
    cobertura: bool
    pais: Optional[str] = None
    semanas: list[SemanaGripe] = []
    tendencia: Optional[str] = None         # subindo / estável / caindo (positividade, semanas completas)
    ultima: Optional[SemanaGripe] = None    # ultima semana completa


class ProgramaEstoque(BaseModel):
    sigla: str
    nome: str
    produtos: int                           # produtos distintos (CATMAT) em estoque
    lotes: int
    vencendo_30d: int                       # lotes que vencem em ate 30 dias
    produtos_antes: Optional[int] = None    # na posicao de comparacao (>= 3 semanas antes)
    variacao_pct: Optional[float] = None


class Medicamentos(BaseModel):
    """Estoque da rede municipal (BNAFAR/Horus). A base so lista o que tem: o sinal e a queda de produtos."""
    cobertura: bool                         # False: fora do Brasil
    municipio: Optional[Municipio] = None
    reporta: bool                           # False: sem dados ou posicao mais velha que SAUDE_ESTOQUE_PARADO_DIAS
    posicao: Optional[str] = None           # data da posicao de estoque mais recente
    dias_desde_posicao: Optional[int] = None
    unidades: int = 0                       # unidades com posicao vigente
    unidades_paradas: int = 0               # unidades cuja ultima posicao e antiga
    programas: list[ProgramaEstoque] = []
    produtos: int = 0
    lotes: int = 0
    vencendo_30d: int = 0
    posicao_anterior: Optional[str] = None
    produtos_antes: Optional[int] = None
    variacao_pct: Optional[float] = None
    historico: list[dict] = []              # [{t: posicao, produtos}] snapshots guardados


class Fumaca(BaseModel):
    provavel: bool
    incendio_km: Optional[float] = None
    pm25: Optional[float] = None


class Recomendacao(BaseModel):
    grupo: str                              # todos / sensiveis
    texto: str
    fonte: str
    card: str                               # chave do card de origem (saude, clima, riscos)
    nivel: int


class SaudeCard(CardBlocos):
    """Saude no ponto, integrada a Tempo (calor, UV) e Riscos (incendios -> fumaca). Bloco None = fonte fora."""
    ar: Optional[Ar] = None
    calor: Optional[CalorSaude] = None
    mosquitos: Optional[Mosquitos] = None
    respiratorios: Optional[Respiratorios] = None
    medicamentos: Optional[Medicamentos] = None
    surtos: Optional[Surtos] = None
    calor_oficial: Optional[dict] = None    # protocolo municipal de calor (app/observatorio.py), so na cobertura
    fumaca: Optional[Fumaca] = None
    recomendacoes: list[Recomendacao] = []


class EstacaoChuva(BaseModel):
    nome: str
    t: datetime                             # ultima leitura (UTC)
    mm: dict[str, float]                    # acumulado por janela: "1h", "3h", ..., "96h"


class Chuva(BaseModel):
    """Chuva observada nas estacoes do Cemaden do municipio do usuario (so Brasil)."""
    cobertura: bool
    municipio: Optional[str] = None         # codigo IBGE
    cidade: Optional[str] = None
    estacoes: int = 0                       # no municipio
    ativas: int = 0                         # com leitura ha ate CHUVA_ESTACAO_ATIVA_H
    lista: list[EstacaoChuva] = []
    max_24h: Optional[float] = None
    estacao_max: Optional[str] = None
    max_72h: Optional[float] = None


class RiscosCard(CardBlocos):
    """Riscos naturais no ponto: sismos, incendios, rios/cheias, desastres GDACS e chuva observada (Cemaden)."""
    sismos: Optional[list[Sismo]] = None
    fogo: Optional[Fogo] = None
    rios: Optional[Rios] = None
    desastres: Optional[Desastres] = None
    chuva: Optional[Chuva] = None
    chuva_municipal: Optional[dict] = None  # estacoes da prefeitura a ate OBS_ESTACAO_KM (app/observatorio.py)
    ocorrencias: Optional[dict] = None      # Defesa Civil municipal: sazonalidade e totais (contexto)
    recursos: Optional[dict] = None         # limpeza de canais e lagoas (contexto)


class PontoCarga(BaseModel):
    t: datetime
    verificada: Optional[float] = None      # MW
    programada: Optional[float] = None      # MW


class Ear(BaseModel):
    subsistema: str
    pct: float                              # energia armazenada, % da maxima
    data: str
    variacao_30d: Optional[float] = None    # pontos percentuais


class Energia(BaseModel):
    """Carga do ONS na UF do usuario (ou no subsistema) e energia armazenada do subsistema."""
    cobertura: bool
    uf: Optional[str] = None
    area: Optional[str] = None              # codigo da area de carga do ONS
    area_nome: Optional[str] = None
    por_subsistema: bool = False            # a UF nao tem serie propria
    subsistema: Optional[str] = None
    agora_mw: Optional[float] = None
    programada_mw: Optional[float] = None
    razao_pct: Optional[int] = None
    ultimo: Optional[datetime] = None
    atraso_h: Optional[float] = None
    parado: bool = False
    queda: int = 0                          # nivel do sinal de queda repentina
    serie: list[PontoCarga] = []
    ear: Optional[Ear] = None
    erro_ear: Optional[str] = None


class Reservatorio(BaseModel):
    nome: str
    sistema: str
    municipio: Optional[str] = None
    uf: Optional[str] = None
    km: int
    capacidade_hm3: Optional[float] = None
    volume_hm3: Optional[float] = None
    pct: Optional[float] = None
    classe: Optional[str] = None
    data: Optional[str] = None
    idade_dias: Optional[int] = None
    atual: bool                             # medicao recente: entra no agregado
    variacao_30d: Optional[float] = None    # pontos percentuais em ~30 dias (informativo)


class PontoAgua(BaseModel):
    dia: str
    pct: float


class Agua(BaseModel):
    """Reservatorios monitorados pela ANA (SAR) perto do usuario."""
    cobertura: bool
    raio_km: int = 0
    sistema: Optional[str] = None           # rede com fonte funcionando (hoje so Nordeste e semiarido)
    total: int = 0
    reservatorios: list[Reservatorio] = []
    agregado_pct: Optional[float] = None    # ponderado pela capacidade, so medicoes recentes
    principal: Optional[str] = None
    desatualizados: int = 0
    falhas: int = 0                         # reservatorios sem resposta da ANA e sem copia guardada
    copia_de: Optional[str] = None          # algum reservatorio veio da ultima serie guardada (ANA fora agora)
    tendencia_dias: int = 30
    serie: list[PontoAgua] = []             # agregado dia a dia, mesmo conjunto de reservatorios na janela toda
    variacao_30d: Optional[float] = None    # pontos percentuais entre o inicio e o fim da serie


class PrecoCombustivel(BaseModel):
    nome: str
    unidade: str
    preco: float
    postos: int
    alerta: bool                            # entra no sinal de alta (gasolina, diesel, GLP)
    preco_antes: Optional[float] = None
    variacao_pct: Optional[float] = None
    semanas: Optional[int] = None           # semanas entre o preco antigo e o atual
    serie: list[dict] = []                  # [{semana (data final), preco, postos}] do mais antigo ao atual


class Combustivel(BaseModel):
    """Precos medios do levantamento semanal da ANP no municipio (ou no estado, se nao for pesquisado)."""
    cobertura: bool
    escala: Optional[str] = None            # municipio | estado
    lugar: Optional[str] = None
    semana: Optional[str] = None            # data final da semana mais recente
    produtos: list[PrecoCombustivel] = []


class MesIpca(BaseModel):
    mes: str
    nome: str
    variacao: float


class Alimentos(BaseModel):
    """IPCA "alimentacao no domicilio" (IBGE) da area medida do estado, ou do Brasil."""
    cobertura: bool
    area: Optional[str] = None
    propria: bool = False                   # False: o estado nao tem area medida (mostra o Brasil)
    meses: list[MesIpca] = []
    ultimo: Optional[MesIpca] = None
    acumulado_12m: Optional[float] = None


class OcorrenciaVia(BaseModel):
    tipo: str
    categoria: Optional[int] = None         # iconCategory do TomTom (8 interditada, 11 alagamento, 1 acidente...)
    descricao: Optional[str] = None
    de: Optional[str] = None
    para: Optional[str] = None
    vias: list[str] = []
    atraso_s: Optional[int] = None
    gravidade: Optional[int] = None         # 0 desconhecida a 4 (via interditada)
    inicio: Optional[datetime] = None
    horas: Optional[float] = None           # ha quanto tempo comecou
    nova: bool = False                      # interdicao que comecou ha ate VIAS_NOVAS_H
    dois_sentidos: bool = False             # a fonte manda uma ocorrencia por sentido: juntadas
    km: float
    linha: list[list[float]] = []           # [[lat, lon]] simplificada


class Vias(BaseModel):
    """Ocorrencias de transito (TomTom) a ate raio_km. Sem TOMTOM_KEY o bloco fica inativo."""
    ativo: bool
    raio_km: int = 0
    total: int = 0
    por_tipo: dict[str, int] = {}
    interdicoes_novas: int = 0
    alagamentos: int = 0
    lista: list[OcorrenciaVia] = []


class InfraCard(CardBlocos):
    """Infraestrutura no ponto: energia (ONS), agua (ANA), combustivel (ANP) e alimentos (IBGE). So Brasil."""
    energia: Optional[Energia] = None
    agua: Optional[Agua] = None
    combustivel: Optional[Combustivel] = None
    alimentos: Optional[Alimentos] = None
    vias: Optional[Vias] = None
    radar: Optional[dict] = None            # queda de trafego de internet no estado/operadoras (app/radar.py)
    gps: Optional[dict] = None              # interferencia de GPS pelos avioes ao vivo (app/gps.py)
    cabos: Optional[dict] = None            # cabos submarinos que chegam perto (app/cabos.py, contexto)


class LugarServico(BaseModel):
    nome: Optional[str] = None
    km: float
    lat: float
    lon: float
    horario: Optional[str] = None           # opening_hours do OSM, como cadastrado


class ServicosPerto(BaseModel):
    """Supermercados, farmacias, postos e hospitais a ate raio_km (OpenStreetMap). Onde ficam, nao se estao abertos."""
    raio_km: float
    contagem: dict[str, int] = {}
    proximos: dict[str, list[LugarServico]] = {}
    erro: Optional[str] = None
    pendente: bool = False                  # consulta ao OpenStreetMap em andamento: pergunte de novo em segundos


class HoraMar(BaseModel):
    t: datetime
    mare: Optional[float] = None          # nivel do mar em relacao ao medio (m), com mare
    onda: Optional[float] = None          # altura significativa total (m)
    onda_dir: Optional[float] = None      # de onde vem (graus)
    onda_periodo: Optional[float] = None
    swell: Optional[float] = None
    swell_dir: Optional[float] = None
    swell_periodo: Optional[float] = None
    onda_vento: Optional[float] = None
    vento: Optional[float] = None         # km/h a 10 m
    rajada: Optional[float] = None
    vento_dir: Optional[float] = None
    corrente: Optional[float] = None      # km/h
    corrente_dir: Optional[float] = None  # para onde vai (graus)
    agua: Optional[float] = None          # temperatura da superficie (C)


class Mare(BaseModel):
    t: datetime
    altura: float
    tipo: str                             # alta / baixa


class Sizigia(BaseModel):
    ativa: bool
    fase: str
    dias_da_sizigia: float


class Sol(BaseModel):
    nascer: datetime
    por: datetime


class EstacaoMaregrafo(BaseModel):
    codigo: str
    nome: str
    km: float


class LeituraNivel(BaseModel):
    t: datetime
    nivel: float


class MareCorrigida(BaseModel):
    tipo: str
    modelo: datetime                      # horario do modelo
    provavel: datetime                    # horario provavel pelo marégrafo
    altura: Optional[float] = None


class Maregrafo(BaseModel):
    """Nivel do mar medido no marégrafo da IOC mais proximo (app/maregrafos.py). So contexto: nunca muda o nivel."""
    fonte: str
    erro: Optional[str] = None
    cobertura: Optional[bool] = None
    raio_km: Optional[float] = None
    estacao: Optional[EstacaoMaregrafo] = None
    sensor: Optional[str] = None
    ultimo: Optional[LeituraNivel] = None
    serie: list[LeituraNivel] = []
    comparadas_h: Optional[int] = None
    atraso_min: Optional[int] = None      # positivo: a mare medida chega depois do horario do modelo
    erro_medio_m: Optional[float] = None  # erro medio do encaixe das curvas (m)
    encaixe_bom: Optional[bool] = None
    amplitude_medida: Optional[float] = None
    amplitude_prevista: Optional[float] = None
    mares_corrigidas: list[MareCorrigida] = []


class MensagemTsunami(BaseModel):
    centro: str
    boletim: str
    regiao: str
    t: datetime
    lat: float
    lon: float
    categoria: str
    magnitude: Optional[float] = None
    link: Optional[str] = None
    km: float


class EstacaoDart(BaseModel):
    id: str
    nome: str
    km: float
    ultima: Optional[datetime] = None
    evento: Optional[bool] = None
    erro: Optional[str] = None


class TsunamiCosta(BaseModel):
    """Mensagens dos centros oficiais e DART do mesmo oceano (app/tsunami.py). So contexto: nivel vem do GDACS (Riscos)."""
    fonte: str
    bacia: str
    mensagens: list[MensagemTsunami] = []
    dart: list[EstacaoDart] = []
    erros: dict[str, str] = {}


class MarCosta(BaseModel):
    """Mar e costa no ponto do usuario; litoral=False: longe do mar (card nao se aplica)."""
    lat: float
    lon: float
    janela: str = "24h"
    litoral: bool
    costa_km: Optional[float] = None
    celula_km: Optional[float] = None     # distancia ate a celula do modelo marinho usada
    fuso: Optional[str] = None
    agora: Optional[HoraMar] = None
    serie: list[HoraMar] = []             # janela pedida para tras; para frente >= 72 h (ate 7 dias), hora a hora
    mares: list[Mare] = []
    proximas_mares: list[Mare] = []
    amplitude_hoje: Optional[float] = None
    sizigia: Optional[Sizigia] = None
    sol: Optional[Sol] = None
    nivel: Nivel
    motivos: list[str]
    atualizado: datetime
    velho_de: Optional[datetime] = None  # fonte fora: ultimo dado bom guardado no disco (memoria de crise)
    niveis: dict[str, Nivel] = {}          # ondas, avanco (regua unica)
    motivos_bloco: list[MotivoBloco] = []
    maregrafo: Optional[Maregrafo] = None  # so no litoral
    tsunami: Optional[TsunamiCosta] = None  # so no litoral


class TempoAgora(BaseModel):
    temp: Optional[float] = None          # C
    sensacao: Optional[float] = None
    umidade: Optional[float] = None       # %
    chuva: Optional[float] = None         # mm na ultima hora
    nuvens: Optional[float] = None        # %
    pressao: Optional[float] = None       # hPa ao nivel do mar
    vento: Optional[float] = None         # km/h a 10 m
    vento_dir: Optional[float] = None     # de onde vem (graus)
    rajada: Optional[float] = None
    dia: bool = True
    codigo: Optional[int] = None          # codigo de tempo WMO
    condicao: Optional[str] = None
    icone: Optional[str] = None           # limpo, parcial, nublado, nevoa, chuva, trovoada, neve


class HoraTempo(BaseModel):
    t: datetime
    temp: Optional[float] = None
    sensacao: Optional[float] = None
    chuva_prob: Optional[float] = None    # %
    chuva: Optional[float] = None         # mm na hora
    neve: Optional[float] = None          # cm na hora
    codigo: Optional[int] = None
    vento: Optional[float] = None
    rajada: Optional[float] = None
    uv: Optional[float] = None


class DiaTempo(BaseModel):
    dia: str                              # AAAA-MM-DD no fuso do local
    codigo: Optional[int] = None
    condicao: Optional[str] = None
    icone: Optional[str] = None
    max: Optional[float] = None
    min: Optional[float] = None
    sensacao_max: Optional[float] = None
    sensacao_min: Optional[float] = None
    chuva: Optional[float] = None         # mm
    chuva_prob: Optional[float] = None    # %
    neve: Optional[float] = None          # cm
    rajada: Optional[float] = None        # km/h
    uv_max: Optional[float] = None
    nascer: Optional[datetime] = None
    por: Optional[datetime] = None


class TempoCard(BaseModel):
    """Tempo e clima no ponto do usuario (Open-Meteo Forecast, fuso pela posicao)."""
    lat: float
    lon: float
    janela: str = "24h"
    fuso: Optional[str] = None
    agora: TempoAgora
    serie: list[HoraTempo] = []           # janela pedida, hora a hora
    dias: list[DiaTempo] = []             # hoje + proximos dias
    uv: Optional[Uv] = None
    uv_amanha: Optional[UvAmanha] = None
    sol: Optional[Sol] = None
    nivel: Nivel
    motivos: list[str]
    atualizado: datetime
    velho_de: Optional[datetime] = None  # fonte fora: ultimo dado bom guardado no disco (memoria de crise)


class Embarcacao(BaseModel):
    mmsi: str
    nome: Optional[str] = None
    categoria: Optional[str] = None         # carga, tanque, passageiros, pesca, recreio, servico, outro; None = desconhecido
    tipo: Optional[int] = None              # codigo de tipo de navio do AIS
    lat: float
    lon: float
    km: float
    sog: Optional[float] = None             # velocidade em nos
    rumo: Optional[float] = None            # graus (rumo no fundo; sem ele, a proa)
    parado: bool = False
    status: Optional[str] = None
    destino: Optional[str] = None
    quando: Optional[datetime] = None       # horario da posicao (UTC)
    idade_min: int = 0
    socorro: Optional[str] = None           # transmissor de socorro AIS (prefixo 970/972/974)


class Embarcacoes(BaseModel):
    """Embarcacoes (AIS, aisstream.io) a ate raio_km do usuario. Informativo: nao muda nivel."""
    ativo: bool                             # False: sem AISSTREAM_KEY
    raio_km: int
    conectado: bool = False
    erro: Optional[str] = None
    minutos_coletando: int = 0              # ha quanto tempo a area do usuario esta assinada
    total: int = 0
    por_categoria: dict[str, int] = {}
    navios: list[Embarcacao] = []


class Noticia(BaseModel):
    titulo: str
    fonte: str
    fontes: list[str]                       # a mesma historia em varios veiculos
    link: Optional[str] = None
    data: Optional[datetime] = None
    idioma: str
    categorias: list[str]                   # conflito, saude, clima, infraestrutura, abastecimento, ciber, social


class NoticiasCidade(BaseModel):
    cobertura: bool
    lugar: Optional[str] = None             # "Fortaleza (CE)" ou o estado/provincia fora do Brasil
    escala: Optional[str] = None            # municipio | estado
    itens: list[Noticia] = []


class NoticiasPais(BaseModel):
    cobertura: bool
    pais: Optional[str] = None
    itens: list[Noticia] = []


class NoticiasMundo(BaseModel):
    itens: list[Noticia] = []
    falhas: list[str] = []


class BlocoLinha(BaseModel):
    t: datetime
    crise: int


class NoticiasCard(CardBlocos):
    """Noticias no ponto: sua cidade, seu pais e sinais de crise no mundo. Informativo (sempre VERDE)."""
    cidade: Optional[NoticiasCidade] = None
    pais: Optional[NoticiasPais] = None
    mundo: Optional[NoticiasMundo] = None
    linha: list[BlocoLinha] = []
    por_categoria: dict[str, int] = {}


class HistoricoNiveis(BaseModel):
    """Nivel de cada card por bloco de horas (ponto padrao do .env, o unico gravado pela coleta de 15 min)."""
    inicio: datetime
    bloco_h: int
    blocos: int
    ponto: Ponto
    niveis: dict[str, list[Optional[int]]]
