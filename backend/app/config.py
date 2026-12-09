"""Configuracao. Todo limiar e uma heuristica, nao uma previsao.

Valores ajustaveis por variavel de ambiente (docker-compose / .env); sem elas valem os padroes abaixo.
Horarios internos do backend sao sempre UTC (util.agora); quem converte para o fuso do usuario e o navegador.
"""
import os


def _env_float(nome, padrao):
    v = os.environ.get(nome)
    return float(v) if v not in (None, "") else padrao


RAIO_NM = 250                         # raio de busca de aeronaves (maximo das APIs)
CASA_LAT = _env_float("CASA_LAT", -3.7171)  # ponto de reserva da instalacao (coleta de 15 min; sem posicao do usuario)
CASA_LON = _env_float("CASA_LON", -38.5359)
RADAR_KM = _env_float("RADAR_KM", 50)       # raio do radar de aeronaves no painel
RAIO_MAX_KM = 150                     # maior raio aceito por /api/aeronaves
AERONAVES_CACHE_S = 10                # resposta ao vivo da adsb.lol reaproveitada por este tempo
ADSB_TIMEOUT_PRINCIPAL = 8            # adsb.lol: um no travado no rodizio de DNS nao segura a resposta inteira
ROTAS_TTL_S = 6 * 3600                # rota por indicativo (base publica) reaproveitada por este tempo
ROTA_DESVIO_MAX = 60                  # graus entre rumo atual e direcao do destino para a rota ser plausivel
ROTA_APROXIMACAO = (40, 10000)        # a menos de 40 km do destino e abaixo de 10.000 ft: manobrando para pousar
DB_PATH = os.environ.get("DB_PATH") or "/data/sentinela.db"
INTERVALO_MIN = max(5, int(_env_float("INTERVALO_MIN", 15)))  # minutos entre coletas (minimo 5)
NTFY_TOPIC = os.environ.get("NTFY_TOPIC") or ""  # alerta no celular via https://ntfy.sh (opcional)
TIMEOUT = 15
BACKUP_REPLICA_DIR = os.environ.get("BACKUP_REPLICA_DIR") or "/replica"   # replica do Litestream (HD), montada so leitura
BACKUP_STATUS_DIR = os.environ.get("BACKUP_STATUS_DIR") or "/status"      # estado do espelho do Google Drive (rclone)
BACKUP_PAGINA_DIR = os.environ.get("BACKUP_PAGINA_DIR") or "/status-pagina"  # estado do publicador da pagina de crise
PUBLICACAO_TRIGGER = os.environ.get("PUBLICACAO_TRIGGER") or f"{BACKUP_PAGINA_DIR}/publicacao-pendente"
HD_EXTERNO_DIR = os.environ.get("HD_EXTERNO_DIR") or ""                   # vazio: replica local, no mesmo disco
BACKUP_ATRASO_MAX_S = 15 * 60          # copia mais velha que isso = atrasada (HD) ...
DRIVE_ATRASO_MAX_S = 60 * 60           # ... e para o Google Drive (espelho a cada ~10 min)
CRISE_SENHA = os.environ.get("CRISE_SENHA") or ""   # senha do retrato de crise (pagina publica criptografada); >= 12 caracteres
ADMIN_LOGIN = os.environ.get("ADMIN_LOGIN") or "admin"
ADMIN_SENHA = os.environ.get("ADMIN_SENHA") or ""   # usada somente na criacao inicial; o banco guarda o hash
VIGIA_SITE = os.environ.get("VIGIA_SITE") or ""   # site do Firebase do vigia na nuvem (R2); vazio = sem vigia
if not __import__("re").fullmatch(r"[a-z0-9][a-z0-9-]{1,62}", VIGIA_SITE):
    VIGIA_SITE = ""                                  # so ID de site valido entra no endereco publicado
VIGIA_PESSOAS_SITE = os.environ.get("VIGIA_PESSOAS_SITE") or ""  # site separado para vigia cifrado por pessoa (U4b)
if not __import__("re").fullmatch(r"[a-z0-9][a-z0-9-]{1,62}", VIGIA_PESSOAS_SITE):
    VIGIA_PESSOAS_SITE = ""
# Contas (U1, app/contas.py): login obrigatorio em toda a API, salvo healthcheck, entrar e convite.
EXIGIR_LOGIN = (os.environ.get("EXIGIR_LOGIN") or "1") != "0"
SENTINELA_URL = os.environ.get("SENTINELA_URL") or ""          # endereco publico (ex.: https://sentinela.x.ts.net), p/ links de convite
SENTINELA_INTERNO = os.environ.get("SENTINELA_INTERNO") or ""  # chave dos containers internos (publicador, kit) sem login
# Proxies da instalacao que dizem quem e o cliente (X-Forwarded-For): nomes de servico do compose, IPs ou faixas.
# Caddy (VPS) e Tailscale (Funnel) poem o IP real; de qualquer outro vizinho o cabecalho e ignorado (api._ip).
PROXIES_CONFIAVEIS = [p.strip() for p in (os.environ.get("PROXIES_CONFIAVEIS") or "caddy,tailscale").split(",") if p.strip()]
# Casa por pessoa (U2, app/casas.py): ponto cifrado com esta chave (32 bytes, base64url), fora das replicas.
CASAS_CHAVE = os.environ.get("CASAS_CHAVE") or ""
CASAS_INTERVALO_MIN = max(15, int(_env_float("CASAS_INTERVALO_MIN", 30)))   # 30 min: cota gratis do TomTom (2.500/dia)
FIREBASE_PROJETO = os.environ.get("FIREBASE_PROJETO") or ""   # pagina de crise/Modo Rua: https://<projeto>.web.app
CRISE_ITERACOES = 600_000            # PBKDF2-SHA256: custo de cada tentativa de adivinhar a senha
CACHE_RENOVAR_X = 3                 # nas rotas do painel, card vencido ha menos de 3 x ttl volta na hora e renova em 2o plano
CACHE_MAX_MEMORIA = 2000           # entradas do cache em memoria (sai a usada ha mais tempo); o disco fica em memoria.db
UA = "SentinelaFortaleza/1.0 (uso pessoal)"

# Escala de 4 niveis (11/2026), a mesma das fontes oficiais (INMET, MeteoAlarm, GDACS, CAP) e da Defesa Civil.
# Regra: previsao sozinha vai no maximo a LARANJA (Alerta); VERMELHO (Perigo) exige medicao ou aviso oficial maximo.
VERDE, AMARELO, LARANJA, VERMELHO = 0, 1, 2, 3
ROTULO = {VERDE: "Normal", AMARELO: "Atenção", LARANJA: "Alerta", VERMELHO: "Perigo", None: "Sem dados"}  # painel, ntfy
ESCALA = 4                            # versao da escala: vai no pacote do celular e marca a migracao dos bancos

LIMIAR = {
    "escala_noaa": (2, 3, 4),     # maior escala R/S (NOAA): >=2 atencao, >=3 alerta, >=4 perigo
    # escala G (tempestade geomagnetica) depende da latitude geomagnetica do ponto (G_LATITUDE_MAG):
    "escala_g_faixa": (1, 3, 4),  # o ponto esta na faixa que a tempestade alcanca: G1 atencao, G3 alerta, G4 perigo
    "escala_g_fora": (3, 4, None),  # fora dela so sobra o efeito global: G3 GPS/HF intermitentes, G4 GPS degradado por horas
    "chuva_dia_mm": (50, 100),    # chuva prevista em 24 h
    "rajada_kmh": (60, 90),
    "sensacao_c": (41, 46),
    "frio_c": (-20, -30),         # sensacao minima: <= -20 amarelo, <= -30 vermelho
    "neve_dia_cm": (10, 30),      # neve prevista no dia
    "pm25": (35, 55),             # ug/m3
    "dolar_pct": (2.0, 5.0),      # variacao diaria absoluta USD/BRL
    "voos_queda": 0.30,           # trafego < 30% da mediana do mesmo horario
    "voos_min_amostras": 10,
}

# Clima espacial: ate onde cada degrau G da NOAA chega (latitude geomagnetica, graus) pela tabela NOAA Space Weather
# Scales (aurora e efeitos na rede eletrica); abaixo disso G1/G2 nao mudam nada no chao.
G_LATITUDE_MAG = {1: 60, 2: 55, 3: 50, 4: 45, 5: 40}
G_NOME = {1: "menor", 2: "moderada", 3: "forte", 4: "severa", 5: "extrema"}
POLO_GEOMAGNETICO = (80.8, -72.7)    # polo norte do dipolo (IGRF, 2025); aproximacao de dipolo, erro de poucos graus

# Noticias (app/noticias.py): cidade e pais vem do Google News pela posicao; estes sao os feeds do "mundo"
FEEDS = [  # (nome, url, idioma)
    ("Folha Mundo", "https://feeds.folha.uol.com.br/mundo/rss091.xml", "pt"),
    ("BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml", "en"),
    ("The Guardian", "https://www.theguardian.com/world/rss", "en"),
    ("Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml", "en"),
    ("NYT World", "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", "en"),
    ("DW", "https://rss.dw.com/rdf/rss-en-all", "en"),
    ("France 24", "https://www.france24.com/en/rss", "en"),
]
NOTICIAS_CACHE_S = 900                # cada feed/busca reaproveitado por este tempo
NOTICIAS_HORAS = 48                   # manchetes mais velhas que isso saem (RSS guarda pouco mais que isso)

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
# Alvos da IODA vem da posicao: estado/provincia (codigo Natural Earth -> regiao da IODA) e pais.
IODA_REGIOES_CACHE_S = 86400          # lista de regioes de um pais na IODA (muda raramente)
CONECT_REGIONAL_CACHE_S = 600         # visao regional por ponto (arredondado ~1 km)
IODA_SINAIS = {"bgp": "BGP", "ping-slash24": "sondagem ativa"}  # telescopio (merit-nt) e ruidoso aqui
IODA_JANELA_H = 6                     # alertas mais antigos que isso nao contam

# Cinturao Digital do Ceara: a ETICE opera o AS28197 (borda do Cinturao com a internet).
# Mede-se de fora: roteamento (RIPEstat), IODA e latencia ate servidores dentro do bloco da ETICE.
# Nao enxerga os enlaces internos entre cidades (a ETICE nao publica esse status).
ETICE_ASN = "28197"
ETICE_COBERTURA = ("BR-CE",)          # ISO 3166-2: o Cinturao so aparece para quem esta dentro (AGENTS.md regra 3)
ETICE_HOSTS = [  # DNS autoritativos de ce.gov.br, dentro de 189.90.160.0/20 (AS28197)
    ("ETICE DNS intsrv007", "189.90.164.21", 53),
    ("ETICE DNS intsrv008", "189.90.164.31", 53),
]
RIPESTAT = "https://stat.ripe.net/data"
ETICE_VISIBILIDADE_MIN = 80           # % dos coletores BGP do mundo que precisam ver o prefixo
ETICE_TRANSITO_POWER_MIN = 10         # vizinho "left" com menos que isso e ruido, nao provedor de transito

# Avisos meteorologicos: provedor escolhido pelo pais do usuario (AGENTS.md)
AVISOS_RAIO_CONTEXTO_KM = 300         # avisos a ate esta distancia aparecem como contexto (nao mudam o nivel)
AVISOS_CACHE_S = 300                  # listas de avisos (INMET, WMO) reaproveitadas por este tempo
AVISOS_CAP_TEMPO_S = 20               # orcamento para baixar CAPs da WMO numa consulta; o resto vem depois
AVISOS_MAX_PONTOS = 250               # pontos por anel enviados ao navegador (poligonos simplificados)

# Condicoes ambientais no ponto do usuario (app/ambiente.py). Todo limiar e heuristica.
AMB_CACHE_S = 600                     # resposta por ponto (arredondado ~1 km) reaproveitada por este tempo
AMB_AQI = (101, 151, 201)             # AQI (EPA): sensiveis / insalubre / muito insalubre -> atencao / alerta / perigo
AMB_RIO_FATOR = 3                     # pico previsto >= 3x a mediana historica do dia...
AMB_RIO_MIN_M3S = 100                 # ...e acima disso (corrego de 0,1 -> 0,4 m3/s nao e cheia)
AMB_SISMO_RAIO_KM, AMB_SISMO_DIAS, AMB_SISMO_MAG_MIN = 300, 30, 2.5  # 30 dias de contexto; o nivel olha 24 h
# Janelas do seletor do painel (Agora usa os dados de 24 h, so esconde os graficos). Horas para tras e para frente;
# cada fonte corta no proprio limite (previsao do ar: 5 dias; mar: 7 dias).
JANELAS = {"24h": (24, 24), "7d": (7 * 24, 7 * 24)}
AR_MAX_FUTURO_H = 5 * 24
MAR_MAX_FUTURO_H = 7 * 24
AMB_RIO_PASSADO_D, AMB_RIO_FUTURO_D = 7, 7
AMB_FOGO_DIAS = 7                     # tendencia diaria de focos (o nivel olha 24 h)
AMB_SISMO_AMARELO = (4.5, 100, 24)    # magnitude, km, horas
AMB_SISMO_VERMELHO = (6.0, 300, 24)
FIRMS_MAP_KEY = os.environ.get("FIRMS_MAP_KEY") or ""  # focos de incendio (NASA FIRMS); vazio = bloco inativo
AMB_FOGO_RAIO_KM = 25
# Nivel conta incendios (focos agrupados), nao pixels: 3 pixels vizinhos de 375 m sao o mesmo fogo.
AMB_FOGO_AGRUPAR_KM = 1.5             # focos a ate isso um do outro (24 h) viram um incendio
AMB_FOGO_PERTO_KM = 10                # um incendio a ate isso -> amarelo
AMB_FOGO_INCENDIOS = 5                # ou tantos incendios a ate AMB_FOGO_RAIO_KM -> amarelo

# Tempo no ponto do usuario (app/tempo.py): previsao Open-Meteo, nivel nas proximas 48 h
TEMPO_CACHE_S = 600
TEMPO_DIAS = 7                        # faixa de proximos dias (hoje incluso)
TEMPO_AVALIA_H = 48
TEMPO_GRANIZO = (96, 99)              # codigos WMO de trovoada com granizo -> amarelo

# Saude no ponto do usuario (app/saude.py). Todo limiar e heuristica de saude publica, nao conselho medico.
SAUDE_CALOR = {"moderado": (32, 24), "alto": (39, 26)}  # (sensacao maxima C, noite minima C) -> categoria
SAUDE_CALOR_EXTREMO_C = 46            # sensacao -> extremo (vermelho)
SAUDE_FRIO_C = (0, -15)               # sensacao minima: recomendacao / amarelo
SAUDE_FUMACA_KM = 25                  # incendio a ate isso (card Riscos)...
SAUDE_FUMACA_PM25 = 35                # ...com PM2.5 agora acima disso (ug/m3) -> fumaca provavel (amarelo)
SAUDE_UV_RECOMENDA = 8                # UV maximo de hoje a partir do qual entra recomendacao (card Tempo)
SAUDE_INFODENGUE = (2, 3, 4)          # nivel InfoDengue (cores dele): 2 atencao / 3 transmissao sustentada -> alerta / 4 epidemia -> perigo
SAUDE_SEMANAS = 12                    # series semanais (InfoDengue, FluNet)
MPOX_CACHE_S = 6 * 3600               # casos de mpox por pais (OMS, semanal ou mensal conforme o pais, ~1 mes de atraso)
MPOX_SERIE_DIAS = 365                 # janela do grafico
MPOX_COMPARA_DIAS = 91                # ultimos ~3 meses de dados x os ~3 meses anteriores (informativo, sem nivel)
SINAN_MPOX_CACHE_S = 12 * 3600        # notificacoes de mpox por UF (e-SUS Sinan): republicado sem ritmo conhecido (o de
                                      # 10/09/2026 tinha notificacoes ate 09/09); ano anterior quase nao muda
# SRAG (SIVEP-Gripe, "banco vivo" semanal do Ministerio, CSV de ~290 MB lido em streaming numa thread)
SRAG_PAGINA_S = 6 * 3600              # pagina do conjunto de dados: de onde sai o nome do arquivo da semana
SRAG_CACHE_S = 6 * 3600               # confere a publicacao; so baixa de novo quando o nome do arquivo muda
SRAG_ANO_ANTERIOR_S = 30 * 86400      # o arquivo do ano anterior tambem e republicado toda semana, mas quase nao muda
SRAG_SEMANAS = 26                     # grafico: meio ano de semanas epidemiologicas
SRAG_INCOMPLETAS = 2                  # ultimas semanas ainda chegando (08/12/2026: semana 48 com 1/3 das anteriores)
SRAG_RECENTES = 4                     # resumo: ultimas semanas completas
SAUDE_GRIPE_ALTA_PCT = 10            # positividade de influenza (%) a partir da qual a temporada esta ativa
# Medicamentos na rede municipal (BNAFAR/Horus, API DATASUS): a base so lista o que TEM em estoque, entao o sinal de
# desabastecimento e a queda no numero de produtos distintos em relacao a uma posicao de >= 3 semanas atras (guardada
# no SQLite a cada consulta nova).
SAUDE_ESTOQUE_QUEDA_PCT = 20          # queda de produtos na farmacia basica (AF) ou no total -> amarelo
SAUDE_ESTOQUE_COMPARA_DIAS = 21       # compara com a posicao guardada mais recente com pelo menos esta idade
SAUDE_ESTOQUE_PARADO_DIAS = 21        # posicao mais velha que isso = municipio parou de reportar (informativo)
SAUDE_ESTOQUE_VENCE_DIAS = 30         # lotes vencendo em ate isso
SAUDE_ESTOQUE_VIGENTE_DIAS = 45       # linhas com posicao mais velha que isso sao residuo antigo (unidade parada)
SAUDE_ESTOQUE_RETENCAO_DIAS = 400     # snapshots guardados

# Mar e costa (app/mar.py): so para pontos que o modelo marinho cobre (~12-15 km da costa em Fortaleza)
MAR_CACHE_S = 1800
MAR_LITORAL_KM = 20                   # litoral = modelo tem mare para o ponto E ate 20 km da costa
MAR_RESSACA_M = (2.5, 4.0)            # ondas nas proximas 24 h: amarelo / vermelho
MAR_AVANCO_ONDA_M = (2.0, 3.0)        # avanco do mar: na mesma hora, ondas >= isso...
MAR_AVANCO_MARE_FRACAO = 0.85         # ...com nivel >= 85% da maior preamar prevista (relativo ao local)...
MAR_SIZIGIA_DIAS = 2                  # ...em sizigia (ate 2 dias da lua nova ou cheia)
# Medicao na costa (app/maregrafos.py, app/tsunami.py): so contexto, nunca muda nivel (nao ha limiar oficial)
MAR_MAREGRAFO_KM = 50                 # cobertura: marégrafo da IOC/UNESCO a ate 50 km do ponto
MAR_MAREGRAFO_PARADO_H = 6            # estacao sem leitura ha mais que isso e pulada (vai para a proxima mais perto)
MAR_MAREGRAFO_MIN_H = 18              # horas em comum com o modelo para comparar medido x previsto
MAR_ENCAIXE_MAX_MIN = 120             # procura o deslocamento de horario entre medido e modelo ate +-2 h...
MAR_ENCAIXE_PASSO_MIN = 5             # ...de 5 em 5 min
MAR_ENCAIXE_RMS_FRACAO = 0.15         # encaixe bom: erro medio <= 15% da amplitude medida (senao nao corrige horario)
MAR_ENCAIXE_AMP_MIN_M = 0.2           # mare menor que isso (micromare) nao tem horario confiavel para corrigir
MAR_ATRASO_MIN_MIN = 10               # diferenca de horario so aparece a partir de 10 min
IOC_LISTA_S, IOC_SERIE_S = 86400, 600  # lista de estacoes 1 dia; serie 10 min
TSUNAMI_FEED_S = 300                  # mensagens dos centros oficiais (NTWC, PTWC): 5 min
TSUNAMI_JANELA_H = 24                 # mensagens das ultimas 24 h
NDBC_LISTA_S, DART_S = 86400, 900      # lista de estacoes 1 dia; leitura DART 15 min
DART_PERTO_N, DART_EVENTO_H = 3, 6    # as 3 DART mais proximas; "modo evento" nas ultimas 6 h
# Embarcacoes (AIS) pelo aisstream.io (app/embarcacoes.py): WebSocket com chave gratuita; sem chave o bloco fica inativo.
AISSTREAM_KEY = os.environ.get("AISSTREAM_KEY") or ""
EMB_RAIO_KM = 30                      # embarcacoes listadas a ate isso do usuario
EMB_AREA_TTL_S = 1800                 # area deixa de ser assinada se ninguem a pediu nesse tempo
EMB_EXPIRA_S = 1800                   # embarcacao sem posicao nova ha mais que isso sai da lista
EMB_MAX_AREAS = 20                    # areas assinadas ao mesmo tempo (as pedidas mais recentemente)

# Chuva observada (Cemaden, so Brasil): estacoes do municipio do usuario. A Cemaden usa limiares por municipio que
# nao sao publicos; estes sao heuristica de alagamento para chuva acumulada.
CHUVA_CEMADEN_MM = (60, 100)          # maior acumulado em 24 h entre as estacoes ativas: amarelo / vermelho
CHUVA_ESTACAO_ATIVA_H = 3             # estacao sem leitura ha mais que isso esta parada (nao entra)
CHUVA_CACHE_S = 600                   # lista de estacoes de uma UF reaproveitada por este tempo

# Observatorio de Riscos Climaticos da Prefeitura (app/observatorio.py). Fonte municipal: so vale dentro da cobertura
# (AGENTS.md regra 3). Paginas HTML lidas de forma tolerante; qualquer mudanca de layout desliga so o bloco.
OBS_FORTALEZA = "https://observatorio.fortaleza.ce.gov.br/riscos-climaticos"
OBS_FONTE = "Observatório de Riscos Climáticos de Fortaleza"
OBS_FONTE_CALOR = "Prefeitura de Fortaleza (Protocolo de Calor e Saúde)"
OBS_COBERTURA_IBGE = ("2304400",)     # municipios (IBGE) cobertos: protocolo de calor, ocorrencias, recursos hidricos
OBS_ESTACAO_KM = 10                   # estacao meteorologica municipal a ate isso do ponto entra (observado, chuva)
OBS_ESTACAO_ATIVA_H = 3               # estacao sem leitura ha mais que isso nao conta
OBS_CACHE_S = 600                     # painel de calor e estacoes
OBS_CONTEXTO_CACHE_S = 6 * 3600       # ocorrencias da Defesa Civil e limpeza de canais/lagoas (mudam devagar)
OBS_VELHO_S = 12 * 3600               # com o observatorio fora, o ultimo valor bom vale por isso (com a idade)
OBS_CALOR_NIVEL = {3: AMARELO, 4: LARANJA, 5: VERMELHO}    # protocolo municipal (UTCI): Alerta / Emergencia / Resposta ampliada

# Infraestrutura (app/infraestrutura.py, so Brasil). Todo limiar e heuristica de triagem.
INFRA_CACHE_S = 300                   # carga do ONS por area reaproveitada por este tempo
ONS_CARGA_RAZAO = (0.85, 0.70)        # carga verificada / programada nos 2 ultimos pontos: amarelo / vermelho...
ONS_CARGA_QUEDA = 0.15                # ...so se a razao caiu ao menos isso frente a melhor das ultimas horas (repentino)
ONS_CARGA_QUEDA_H = 6                 # horas olhadas para tras para achar a "razao normal"
ONS_PARADO_H = 2                      # ultimo ponto verificado mais velho que isso = ONS sem atualizar (informativo)
ONS_EAR_BAIXA_PCT = 25                # energia armazenada do subsistema abaixo disso -> amarelo (risco de racionamento)
ONS_EAR_CACHE_S = 3 * 3600
# Quedas de energia registradas pelo ONS (interrupcao de carga, base SIPER, publicada uma vez por dia com ~1 dia de
# atraso). O ONS nao publica regua de gravidade; o "agora" e o detector de carga acima.
ONS_QUEDAS_CACHE_S = 3 * 3600
QUEDAS_ATENCAO_H = 24                 # queda no estado do usuario = Atencao por 24 h (decisao do usuario, 11/2026)...
ONS_QUEDAS_ATRASO_H = 24              # ...contadas da publicacao: a de 26/11 16:35 saiu 26,5 h depois, entao a janela e 48 h
QUEDAS_ESTADO_DIAS = 365              # quedas no estado do usuario listadas (as mais recentes primeiro)
QUEDAS_REGIAO_DIAS = 90               # quedas no subsistema que nao atingiram o estado
QUEDAS_PAIS_DIAS = 365                # perturbacoes que atingiram 2+ estados em qualquer lugar do Brasil
QUEDAS_LISTA = 10                     # itens por lista
QUEDAS_MEDIA_ANOS = 5                 # janelas de 12 meses anteriores para a media do estado
ANA_RAIO_KM = 100                     # reservatorios monitorados pela ANA a ate isso do usuario
ANA_VOLUME_BAIXO_PCT = 20             # volume agregado (ponderado pela capacidade) abaixo disso -> amarelo
ANA_MEDICAO_VELHA_DIAS = 15           # medicao mais velha que isso nao entra no agregado
ANA_CACHE_S = 3600                    # serie de cada reservatorio (sarws) reaproveitada por este tempo (a ultima boa fica em disco)
ANA_TENDENCIA_DIAS = 30               # janela da tendencia do volume (informativa, nao muda o nivel)
ANP_PAGINA = ("https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/"
              "levantamento-de-precos-de-combustiveis-ultimas-semanas-pesquisadas")
ANP_SEMANAS = 5                       # resumos semanais lidos (a variacao compara a ultima com 4 semanas antes)
ANP_ALTA_PCT = 10                     # gasolina, diesel ou GLP subindo isso em 4 semanas -> amarelo (pressao no abastecimento)
IPCA_MESES = 6                        # meses de variacao do IPCA de alimentos mostrados
OSM_RAIO_M = 3000                     # estabelecimentos essenciais (OpenStreetMap) a ate isso do usuario
OSM_CACHE_S = 86400

# Cloudflare Radar (app/radar.py): queda de trafego de internet por estado e por operadora, com detector proprio
# (o Radar nao marcou nenhuma queda no Brasil em 52 semanas ate 11/2026). Token gratuito, so leitura do Radar.
CLOUDFLARE_RADAR_TOKEN = os.environ.get("CLOUDFLARE_RADAR_TOKEN") or ""
RADAR_LIMIAR = 0.70                   # trafego <= 70 % do normal (mesmo dia da semana e hora, 3 semanas) ...
RADAR_HORAS = 2                       # ... por 2 horas completas seguidas -> amarelo (pior normal medido: 0,88)
RADAR_BASE_MIN = 0.15                 # hora com trafego normal abaixo disso (fracao do pico) nao e avaliada
RADAR_FATIA_MIN = 1.0                 # operadora com menos que isso (% do trafego humano do estado) fica de fora ...
RADAR_LIMIAR_PEQUENA = 0.50           # ... salvo a da internet de casa, avaliada com limiar mais duro (serie ruidosa:
                                      # a V.tal no Ceara chegou a 0,73 sem queda real em 11/2026)
RADAR_OPERADORAS = 5
RADAR_CACHE_S = 900
RADAR_VELHO_S = 6 * 3600

# Modo Rua (app/rua.py): o essencial para quem esta fora de casa, publicado cifrado junto do retrato de crise.
RUA_PONTOS_RAIO_M = 15000             # pontos seguros (OSM) em volta da casa guardados no celular para uso offline
RUA_PONTOS_CACHE_S = 7 * 86400        # mudam devagar; o Overpass e lento (consulta em segundo plano)
RUA_CHUVA_FORTE_MMH = 10              # chuva prevista >= isso por hora nas proximas 3 h entra no diagnostico
RUA_DESORDEM_H = 6                    # desordem/protesto violento: noticias da cidade das ultimas 6 h...
RUA_DESORDEM_FONTES = 3               # ...em pelo menos 3 veiculos distintos = atencao (noticia nunca passa disso)
RUA_NOTICIAS_H = 12                   # noticias de crise da cidade mais novas que isso entram no diagnostico

# Tempestade se aproximando (app/raios.py): raios do GOES-19 GLM (NOAA, bucket publico noaa-goes19, sem chave).
# O radar publico (RainViewer) nao cobre Fortaleza; o GLM cobre as Americas. Todo limiar e heuristica de triagem.
RAIOS_BUCKET = "https://noaa-goes19.s3.amazonaws.com"
RAIOS_COBERTURA = (-54, 54, -140, -10)  # lat min, lat max, lon min, lon max: campo de visao aproximado do GLM do GOES-Leste
RAIOS_BLOCO = 8 * 1024                  # leitura por faixa: ~140 KB de cada arquivo de ~520 KB (so as variaveis de raio)
RAIOS_MEMORIA_S = 3600                  # raios guardados em memoria (a ultima hora)
RAIOS_VIGILANCIA_S = 600                # sem motivo: 1 arquivo a cada 10 min (sabe se ha atividade perto)
RAIOS_PERTO_KM = 300                    # raio a ate isso de um ponto vigiado liga o modo ativo...
RAIOS_ATIVO_DEPOIS_S = 2 * 3600         # ...que dura ate 2 h depois do ultimo raio perto
RAIOS_PONTO_TTL_S = 1800                # ponto consultado no painel continua vigiado por 30 min
RAIOS_CAPE_GATILHO = 1000               # J/kg: instabilidade prevista nas proximas 6 h que liga o modo ativo
RAIOS_JANELA_S = 600                    # celulas por janela de 10 min...
RAIOS_JANELAS = 4                       # ...nas ultimas 4 janelas (trilha de 40 min)
RAIOS_CELULA_KM = 15                    # raios a ate isso entre si sao a mesma celula
RAIOS_LIGACAO_KM = 30                   # centro andou ate isso entre janelas = a mesma celula
RAIOS_MARGEM_KM = 5                     # "chega" se a menor distancia prevista for <= raio da celula + isso
RAIOS_HORIZONTE_MIN = 120               # chegada prevista so ate 2 h (extrapolar mais que isso nao vale)
RAIOS_TAXA = (2, 10)                    # raios/min da celula: moderada / forte
RAIOS_SALTO_X = 2                       # taxa atual >= 2x a media das janelas anteriores (e >= 5/min) = salto de raios
RAIOS_NIVEL_KM = (20, 10, 5)            # raio a ate isso: atencao / alerta / perigo
RAIOS_VINDO_KM = 50                     # celula a ate isso vindo para voce: atencao
RAIOS_ETA_MIN = (60, 30)                # chegada em ate isso: alerta / (forte com salto) perigo
TOMTOM_KEY = os.environ.get("TOMTOM_KEY") or ""   # vias (TomTom Traffic Incidents, chave gratuita); vazio = bloco inativo
# Interferencia de GPS (app/gps.py): metodo do GPSJam (gpsjam.org/faq) sobre os avioes ao vivo da adsb.lol/adsb.fi
GPS_RAIO_KM = 100                     # avioes a ate isso do usuario (o GPSJam usa hexagonos de ~40 km por 24 h)
GPS_NACP_MIN = 8                      # NACp < 8 = posicao pior que 0,05 NM: abaixo do minimo da FAA (14 CFR 91.227)
GPS_PCT = (2, 10, None)               # % de avioes com GPS ruim: regua do GPSJam (2-10% media, >10% alta; sem Perigo)
GPS_MIN_AVIOES = 2                    # o GPSJam esconde hexagono com 1 aviao ou menos
GPS_CACHE_S = 300
# Cabos submarinos (app/cabos.py): Submarine Cable Map (TeleGeography, CC BY-NC-SA 3.0)
CABOS_CACHE_S = 30 * 86400            # a malha muda devagar (cabo novo leva anos)
CABOS_RAIO_KM = 300                   # pontos de chegada perto do usuario
CABOS_PONTOS = 3                      # no maximo tantos pontos; sem nenhum no raio, o mais proximo
VIAS_RAIO_KM = 10                     # ocorrencias de transito a ate isso do usuario
VIAS_NOVAS_H = 6                      # interdicao que comecou ha ate isso conta como nova...
VIAS_NOVAS_MIN = 3                    # ...e tantas novas -> amarelo (as antigas, ex.: obras, sao contexto); alagamento -> amarelo
VIAS_CACHE_S = 300
RISCOS_MUNDO_LENTOS = ("DR",)        # eventos lentos (seca): no "mundo" so se forem no pais do usuario
RISCOS_GDACS_KM = 500                 # desastre GDACS conta como "perto" se voce esta na area dele ou a ate isso do ponto
RISCOS_VULCAO_KM = 500                # vulcao do relatorio semanal Smithsonian/USGS: so contexto, mesmo raio do GDACS; nao muda nivel
RISCOS_VULCAO_CACHE_S = 6 * 3600      # o relatorio sai uma vez por semana: o feed global e reaproveitado por este tempo

# Onde ja alagou (app/alagamentos.py): historico proprio (alagamentos do TomTom gravados nos ciclos do servidor, nunca
# a posicao do usuario) + camadas oficiais por municipio (so dentro da cobertura, regra 3).
ALAG_FUNDIR_M = 150                   # ocorrencias a ate isso viram o mesmo ponto (dias distintos somam)
ALAG_RAIO_KM = 15                     # /api/alagamentos: pontos e areas ate isso do ponto
ALAG_EFEITO_KM = 2                    # tempestade: "ja alagou perto" se ha ponto ate isso
ALAG_RUA_MAX = 60                     # Modo Rua (pontos.bin): os mais frequentes perto da casa
ALAG_OFICIAL_CACHE_S = 30 * 86400     # camadas oficiais mudam devagar (levantamentos)
ALAGAMENTO_FONTES = (
    # Prefeitura de Fortaleza, Plano Integrado de Regularizacao Fundiaria (PIRF) das ZEIS, levantamento UECE 2019.
    # Portal de dados abertos (CKAN) sem licenca declarada no conjunto: dado publico, usado com a fonte citada.
    {"id": "fortaleza-pirambu", "ibge": ("2304400",), "nome": "ZEIS Pirambu: ponto de alagamento",
     "fonte": "Prefeitura de Fortaleza (PIRF ZEIS, UECE 2019)", "ano": 2019,
     "url": "https://dados.fortaleza.ce.gov.br/dataset/e8e4261d-ac63-44d9-aaa1-ea35d132a063/resource/"
            "2a7b69a2-d519-47ab-af01-c5b1fa125e9b/download/pirf-zeis-pirambu-pontos-de-alagamento-zeis-pirambu.geojson"},
    {"id": "fortaleza-lagamar", "ibge": ("2304400",), "nome": "ZEIS Lagamar: área de alagamento",
     "fonte": "Prefeitura de Fortaleza (PIRF ZEIS, UECE 2019)", "ano": 2019,
     "url": "https://dados.fortaleza.ce.gov.br/dataset/c45ebe54-e0ca-4f42-9224-f10c0950af57/resource/"
            "85ecc622-3958-4f22-b732-e0032be357e8/download/pirf-zeis-lagamar-area-de-alagamento-zeis-lagamar.geojson"},
)

# Tempestade sem raios: nuvens de tempestade pelo infravermelho do GOES-19 (ABI banda 13, 10,3 um, disco cheio a cada
# 10 min; app/nuvens.py). Topo frio = nuvem alta e profunda (conveccao). So a janela em volta dos pontos vigiados desce
# (pedacos de 226x226 pixels do netCDF4 lidos por faixa: ~350 KB por leitura em vez de 24 MB).
NUVENS_PREFIXO = "ABI-L2-CMIPF"
NUVENS_BANDA = "M6C13"
NUVENS_JANELA_KM = 250                # janela de leitura: isso para cada lado de cada ponto vigiado
NUVENS_INTERVALO_S = 600              # um quadro novo a cada 10 min (o disco cheio do ABI)
NUVENS_QUADROS = 5                    # quadros guardados (trilha de 40 min, como os raios)
NUVENS_TB_K = (235, 221, 210)         # topo da nuvem: convectiva / forte / muito forte (limiares classicos de IR)
NUVENS_MIN_PX = 25                    # celula com menos pixels frios que isso (~100 km2) e nuvem pequena: ignora
NUVENS_LIGACAO_KM = 40                # centro andou ate isso entre quadros = a mesma celula (nuvem cresce e o centro pula)
NUVENS_CRESCE = (1.5, 8)              # area x1,5 ou topo 8 K mais frio em 20 min = tempestade se fortalecendo
NUVENS_SOBRE_K = (235, 221)           # voce embaixo de topo assim: atencao / alerta (chuva estimada, sem confirmacao)
NUVENS_PERTO_KM = 300                 # celulas ate isso do ponto entram na resposta

# Medido em terra na regiao (app/estacoes.py): confirma o que o satelite ve. METAR (aviationweather.gov, global) e
# pluviometros do Cemaden (por UF; posicao pelo centro do municipio).
ESTACOES_RAIO_KM = 150
ESTACOES_METAR_URL = "https://aviationweather.gov/api/data/metar?bbox={bbox}&format=json&hours=2"
ESTACOES_CACHE_S = 600
ESTACOES_RAJADA_KMH = (40, 60, 100)   # rajada medida: a regua dos avisos do INMET (potencial perigo 40-60, perigo 60-100, grande perigo > 100)
ESTACOES_CHUVA_1H_MM = (20, 30, 60)    # chuva medida em 1 h: a mesma regua (20-30, 30-60, > 60 mm/h)
ESTACOES_MAX_IDADE_S = 5400            # leitura mais velha que 1 h 30 nao conta como "agora"
ESTACOES_CONFIRMA_KM = 30             # estacao ate isso da borda da celula confirma a tempestade


# --- configuracao da instalacao editada no painel (pagina Instalacao, so administrador) -------------------------------
# So o que nao e segredo e que so o backend le: segredos (CASAS_CHAVE, SENTINELA_INTERNO, chaves de API, credencial do
# Firebase) e o que outros containers leem (Firebase, vigia, Drive, porta, HD) continuam no .env. O valor salvo no banco
# (tabela `instalacao`, app/instalacao.py) vale por cima do .env e e aplicado AQUI, uma vez, antes dos outros modulos
# importarem as constantes (`from .config import CASA_LAT`): por isso uma mudanca so vale depois de reiniciar o backend.
# (chave, tipo, minimo, maximo, rotulo, ajuda)
INSTALACAO_CAMPOS = (
    ("CASA_LAT", float, -90, 90, "Posição aproximada: latitude",
     "Usada só quando a pessoa não dá a posição do navegador nem escolhe um lugar; também é o ponto da coleta de 15 min. "
     "Nunca é a casa de uma conta."),
    ("CASA_LON", float, -180, 180, "Posição aproximada: longitude", "Junto com a latitude."),
    ("RADAR_KM", float, 5, RAIO_MAX_KM, "Raio do radar de aeronaves (km)", "Raio padrão do mapa de aeronaves no painel."),
    ("INTERVALO_MIN", int, 5, 120, "Coleta geral (min)", "Intervalo da coleta da posição aproximada (cards-base e rede)."),
    ("CASAS_INTERVALO_MIN", int, 15, 240, "Coleta das casas (min)",
     "Intervalo do ciclo das casas das contas. 30 min cabe na cota grátis do TomTom."),
    ("NTFY_TOPIC", str, 0, 64, "Tópico ntfy da posição aproximada",
     "Alerta no celular para o ponto da coleta geral (cada conta tem o próprio tópico em Alertas). Vazio desliga."),
    ("SENTINELA_URL", str, 0, 200, "Endereço público do painel",
     "Usado nos links de convite e de alertas (ex.: https://sentinela.exemplo.ts.net). Vazio usa o endereço do pedido."),
)
_INSTALACAO_FORMATO = {"NTFY_TOPIC": r"[A-Za-z0-9_-]*", "SENTINELA_URL": r"(https://[A-Za-z0-9.-]+(:\d+)?(/[^\s]*)?)?"}


def converter_instalacao(chave, texto):
    """Texto -> valor validado do campo (ValueError com mensagem para a tela)."""
    campo = next((c for c in INSTALACAO_CAMPOS if c[0] == chave), None)
    if not campo:
        raise ValueError(f"campo desconhecido: {chave}")
    _, tipo, minimo, maximo, rotulo, _ = campo
    texto = str(texto).strip()
    if tipo is str:
        if len(texto) > maximo or not __import__("re").fullmatch(_INSTALACAO_FORMATO.get(chave, r".*"), texto):
            raise ValueError(f"{rotulo}: formato inválido")
        return texto
    try:
        v = tipo(float(texto.replace(",", "."))) if tipo is int else float(texto.replace(",", "."))
    except ValueError:
        raise ValueError(f"{rotulo}: precisa ser um número") from None
    if tipo is int and float(texto.replace(",", ".")) != v:
        raise ValueError(f"{rotulo}: precisa ser um número inteiro")
    if not (minimo <= v <= maximo):
        raise ValueError(f"{rotulo}: entre {minimo} e {maximo}")
    return v


# padrao da instalacao (.env ou o valor do codigo), guardado antes de aplicar o banco: a pagina mostra e "voltar ao padrao"
INSTALACAO_PADRAO = {c[0]: globals()[c[0]] for c in INSTALACAO_CAMPOS}
INSTALACAO_APLICADA = {}   # o que veio do banco nesta inicializacao (o "em uso")


def _aplicar_instalacao():
    if os.environ.get("SENTINELA_LER_INSTALACAO", "1") == "0" or not os.path.exists(DB_PATH):
        return
    import sqlite3
    try:
        con = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True, timeout=2)
        try:
            linhas = con.execute("SELECT chave, valor FROM instalacao").fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return   # banco novo (sem a tabela) ou ocupado: fica o .env
    for chave, texto in linhas:
        try:
            globals()[chave] = INSTALACAO_APLICADA[chave] = converter_instalacao(chave, texto)
        except ValueError:
            pass   # valor que deixou de ser valido (limite mudou): fica o padrao


_aplicar_instalacao()
