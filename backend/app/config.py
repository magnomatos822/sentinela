"""Configuracao. Todo limiar e uma heuristica, nao uma previsao.

Valores ajustaveis por variavel de ambiente (docker-compose / .env); sem elas valem os padroes abaixo.
"""
import os
from datetime import timedelta, timezone


def _env_float(nome, padrao):
    v = os.environ.get(nome)
    return float(v) if v not in (None, "") else padrao


LAT, LON = -3.7319, -38.5267          # Fortaleza
FUSO = timezone(timedelta(hours=-3))  # America/Fortaleza (sem horario de verao)
RAIO_NM = 250                         # raio de busca de aeronaves (maximo das APIs)
CASA_LAT = _env_float("CASA_LAT", -3.7171)  # centro do radar (aproximado por IP; troque pelo seu ponto)
CASA_LON = _env_float("CASA_LON", -38.5359)
RADAR_KM = _env_float("RADAR_KM", 50)       # raio do radar de aeronaves no painel
AEROPORTO = ("SBFZ", -3.7763, -38.5326)  # referencia fixa desenhada no radar
RAIO_MAX_KM = 150                     # maior raio aceito por /api/aeronaves
AERONAVES_CACHE_S = 10                # resposta ao vivo da adsb.lol reaproveitada por este tempo
ROTAS_TTL_S = 6 * 3600                # rota por indicativo (base publica) reaproveitada por este tempo
ROTA_DESVIO_MAX = 60                  # graus entre rumo atual e direcao do destino para a rota ser plausivel
ROTA_APROXIMACAO = (40, 10000)        # a menos de 40 km do destino e abaixo de 10.000 ft: manobrando para pousar
DB_PATH = os.environ.get("DB_PATH") or "/data/sentinela.db"
INTERVALO_MIN = max(5, int(_env_float("INTERVALO_MIN", 15)))  # minutos entre coletas (minimo 5)
NTFY_TOPIC = os.environ.get("NTFY_TOPIC") or ""  # alerta no celular via https://ntfy.sh (opcional)
TIMEOUT = 15
UA = "SentinelaFortaleza/1.0 (uso pessoal)"

VERDE, AMARELO, VERMELHO = 0, 1, 2
ROTULO = {VERDE: "VERDE", AMARELO: "AMARELO", VERMELHO: "VERMELHO", None: "SEM DADOS"}

LIMIAR = {
    "escala_noaa": (2, 4),        # maior escala R/S/G: >=2 amarelo, >=4 vermelho
    "chuva_dia_mm": (50, 100),    # chuva prevista em 24 h
    "rajada_kmh": (60, 90),
    "sensacao_c": (41, 46),
    "pm25": (35, 55),             # ug/m3
    "dolar_pct": (2.0, 5.0),      # variacao diaria absoluta USD/BRL
    "voos_queda": 0.30,           # trafego < 30% da mediana do mesmo horario
    "voos_min_amostras": 10,
}

FEEDS = [  # (nome, url, e_local)
    ("G1 Ceará", "https://g1.globo.com/rss/g1/ce/ceara/", True),
    ("G1", "https://g1.globo.com/rss/g1/", False),
    ("Folha Mundo", "https://feeds.folha.uol.com.br/mundo/rss091.xml", False),
    ("Agência Brasil", "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml", False),
    ("BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml", False),
    ("The Guardian", "https://www.theguardian.com/world/rss", False),
    ("Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml", False),
    ("NYT World", "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", False),
    ("DW", "https://rss.dw.com/rdf/rss-en-all", False),
    ("France 24", "https://www.france24.com/en/rss", False),
]

TERMOS_CRISE = [
    "apagao", "blackout", "power outage", "cabo submarino", "submarine cable", "undersea cable",
    "pandemia", "pandemic", "surto", "outbreak", "h5n1", "gripe aviaria", "bird flu",
    "tempestade solar", "solar storm", "geomagnetic", "geomagnetica",
    "nuclear", "ciberataque", "ataque hacker", "cyberattack", "cyber attack",
    "desabastecimento", "racionamento", "falta de agua", "falta de combustivel", "shortage",
    "toque de recolher", "curfew", "calamidade", "estado de emergencia", "state of emergency",
    "ataques criminosos", "faccao", "faccoes", "onda de ataques", "greve geral",
    "enchente", "alagamento", "ressaca", "tsunami",
]
TERMOS_LOCAIS = ["fortaleza", "ceara", "caucaia", "pecem", "maracanau", "nordeste"]

HOSTS_TESTE = [  # conectividade medida daqui, do seu ponto de rede
    ("Cloudflare DNS", "1.1.1.1", 443),
    ("Google DNS", "8.8.8.8", 443),
    ("gov.br (Brasil)", "www.gov.br", 443),
    ("NASA (EUA)", "www.nasa.gov", 443),
    ("BBC (Europa)", "www.bbc.co.uk", 443),
]
DNS_TESTE = ["www.google.com", "www.gov.br"]  # resolucao de nomes, testada a parte da conexao
CONECT_TENTATIVAS = 3                 # conexoes por destino em cada medida (mediana e perda)
CONECT_INTERVALO_S = 60               # medida leve continua, so de conectividade (historico)
CONECT_RETENCAO_DIAS = 7
CONECT_PERDA_AMARELO = 20             # perda media (%) que deixa o card amarelo

# IODA (Georgia Tech): quedas de internet por regiao, vistas de fora da sua rede
IODA = "https://api.ioda.inetintel.cc.gatech.edu/v2"
IODA_ALVOS = [("region", "493", "Ceará"), ("country", "BR", "Brasil")]
IODA_SINAIS = {"bgp": "BGP", "ping-slash24": "sondagem ativa"}  # telescopio (merit-nt) e ruidoso aqui
IODA_JANELA_H = 6                     # alertas mais antigos que isso nao contam

# Cinturao Digital do Ceara: a ETICE opera o AS28197 (borda do Cinturao com a internet).
# Mede-se de fora: roteamento (RIPEstat), IODA e latencia ate servidores dentro do bloco da ETICE.
# Nao enxerga os enlaces internos entre cidades (a ETICE nao publica esse status).
ETICE_ASN = "28197"
ETICE_HOSTS = [  # DNS autoritativos de ce.gov.br, dentro de 189.90.160.0/20 (AS28197)
    ("ETICE DNS intsrv007", "189.90.164.21", 53),
    ("ETICE DNS intsrv008", "189.90.164.31", 53),
]
RIPESTAT = "https://stat.ripe.net/data"
ETICE_VISIBILIDADE_MIN = 80           # % dos coletores BGP do mundo que precisam ver o prefixo
ETICE_TRANSITO_POWER_MIN = 10         # vizinho "left" com menos que isso e ruido, nao provedor de transito
