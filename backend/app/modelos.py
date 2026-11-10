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
    hora: str
    centro: Ponto
    raio_km: float
    aeroporto: Aeroporto
    ac: list[Aeronave]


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
    hora: str
    centro: Ponto
    raio_km: float
    aeroporto: Aeroporto
    ac: list[AeronaveVivo]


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


class Conectividade(BaseModel):
    agora: Optional[Medida] = None
    regional: Optional[list[Regional]] = None
    regional_em: Optional[datetime] = None
    cinturao: Optional[Cinturao] = None
    ip: Optional[IpPublico] = None
    historico: Historico


class Pais(BaseModel):
    codigo: str  # ISO 3166-1 alfa-2
    nome: str


class LocalUsuario(BaseModel):
    """Onde o usuario esta (ou a reserva do .env) e o pais correspondente."""
    lat: float
    lon: float
    fonte: str  # "usuario" (veio na requisicao) ou "padrao" (CASA_LAT/CASA_LON do .env)
    pais: Optional[Pais] = None  # None: oceano ou fora das fronteiras conhecidas
