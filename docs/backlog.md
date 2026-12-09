# Backlog registrado pelo usuário

Detalhe movido do `AGENTS.md` em 11/2026, sem reescrita. As regras gerais (localização, privacidade, exceções
decididas pelo usuário e convenções) continuam em [`../AGENTS.md`](../AGENTS.md).

## Backlog registrado pelo usuário (prioridade alta)

- **Rede de saúde (SUS) sob pressão, com antecedência.** O usuário quer ver no card Saúde sinais de colapso da
  rede (leitos, SRAG, filas, epidemias como a covid) a tempo de se preparar. Feito (11/2026): estoque de
  medicamentos da rede municipal (BNAFAR/Hórus). Levantamento das demais fontes (11/11/2026): InfoGripe/Fiocruz
  (nível de alerta semanal de SRAG — a melhor fonte) não respondia do ambiente do usuário (timeout em todos os hosts
  da Fiocruz; o InfoDengue, em outro provedor, responde); SRAG/SIVEP pela API DATASUS devolve 502 em qualquer
  filtro de mês recente; `cnes-leitos` vem incompleto nas competências recentes (1 linha por hospital) e o
  registro de ocupação covid parou em 2021–22 — não usar sem reavaliar. Não existe ocupação de leitos pública
  nacional em tempo real. Regra: dizer o atraso de cada fonte e "fonte não cobre sua região" fora do Brasil.
  Reteste (08/12/2026): InfoGripe continua fora (timeout em `info.gripe.fiocruz.br` e `gitlab.procc.fiocruz.br`;
  `gitlab.fiocruz.br` pede login). **SIVEP-Gripe agora responde**: o "banco vivo" de 2026 está em
  `dadosabertos.saude.gov.br/dataset/srag-2019-a-2026`, semanal, com a data no nome do arquivo
  (`ckan.saude.gov.br/SRAG/2026/INFLUD26-30-11-2026.{parquet,csv}`; é preciso descobrir o nome a cada semana pela
  página ou pela API do CKAN). Parquet de 20 MB (exige `pyarrow`) ou CSV de 290 MB; 257.866 notificações, 194 colunas,
  com município de residência (`CO_MUN_RES`, IBGE 6 dígitos), semana de início dos sintomas (`SEM_PRI`), UTI,
  evolução e classificação (`CLASSI_FIN`: 1 influenza, 2 outro vírus, 3 outro agente, 4 não especificado, 5 covid).
  Atraso: notificações até 29/11 publicadas em 30/11 (no dia do teste, 8 dias sem nova publicação); as 2 últimas
  semanas chegam incompletas (semana 48 com 1/3 do normal), e sem o nowcast do InfoGripe não há correção nem nível
  oficial — mostrar só contagens por semana, marcando as incompletas, sem limiar próprio. Feito em 08/12/2026 lendo
  o CSV, sem `pyarrow` (decisão do usuário): bloco `srag` do card Saúde (ver `docs/cards.md`). Pendente: nível
  oficial quando o InfoGripe voltar.
- **Doenças transmissíveis por estado (mpox e outras).** Feito (27/11/2026): mpox por país pela OMS e por estado e
  município pelo e-SUS Sinan no card Saúde, informativo (ver `docs/cards.md`). Pendente: outras doenças de notificação
  compulsória. Levantamento da fonte por estado (27/11/2026): o Ministério publica os microdados do **e-SUS Sinan/Mpox**
  em `dadosabertos.saude.gov.br/dataset/mpox` (CSV/JSON/XML zipados por ano, 2022–2026, o de 2026 com 126 KB e 4.106
  notificações; também na API `apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/mpox`, paginada). Tem UF e
  município de residência (`co_uf_res`, `id_mn_resi`, código IBGE), data de notificação e de início dos sintomas,
  classificação final (`classi_fin`: o dicionário só documenta 1 = confirmado laboratorialmente e 3 = provável; 2, 4, 5,
  6 e 8 aparecem nos dados sem descrição — o 2, com 2.853 notificações, deve ser "descartado", não confirmado) e
  evolução. Conferido: 429 confirmados em 2026 até 09/09 contra 570 da OMS de janeiro a setembro (a OMS conta pela data
  do relatório). Limite: a última publicação foi em 10/09/2026 (notificações até 09/09), ~11 semanas antes do
  levantamento, e o portal não expõe o histórico para saber o ritmo — a OMS (país) já mostrava a alta de outubro
  (297 casos em 4 semanas) que o Sinan ainda não tinha. Viável: casos confirmados + prováveis por UF de residência,
  por semana de início dos sintomas, com a data da publicação bem visível. O painel do Ministério
  (`gov.br/saude/.../painel-mpox`) é Power BI, sem dado aberto. A busca por "e-SUS Sinan" no mesmo portal lista
  também dengue, chikungunya, zika, febre amarela e SRAG antiga (2009–2018). Conferido em 08/12/2026: arboviroses em
  `ckan.saude.gov.br/SINAN/{Dengue,Chikungunya,Zikavirus}/csv/{DENG,CHIK,ZIKA}BR26.csv.zip` (mesmo layout Sinan:
  `DT_NOTIFIC`, `SEM_PRI`, `ID_MN_RESI`, `CLASSI_FIN`, `EVOLUCAO`), republicadas no sábado (05/12) com notificações
  até 29/11 (dengue, chikungunya) e 16/11 (zika); dengue tem 19 MB zipado e 146 MB de CSV por ano. Não entra: o
  InfoDengue, já em uso, sai da mesma notificação, por município, toda semana e com nowcast e nível; o Sinan só
  acrescentaria casos graves (`CLASSI_FIN` 11 e 12) e óbitos (`EVOLUCAO` 2) por UF, ao custo de ler 146 MB por semana.
- **Infraestrutura da cidade em crise (dentro de Conectividade e infraestrutura).** Transporte público, remédios,
  abastecimento (supermercados, água, energia, combustível), serviços essenciais; por posição, fonte e atraso
  explícitos. Feito (11/2026): energia (ONS), quedas de energia registradas por estado e região (ONS, interrupção de
  carga; a base da ANEEL de interrupções na distribuição tem 250–400 MB por ano e semanas de atraso), água (ANA/SAR), quadro de serviços essenciais, chuva (Cemaden, em
  Riscos), combustível (ANP), preço dos alimentos (IBGE) e supermercados/farmácias/postos/hospitais perto (OSM — onde ficam, não se estão abertos). Levantamento de 11/11/2026 do que ainda não tem fonte utilizável: **estoques de alimentos** (CONAB publica
  só PDF mensal, o último de 07/2025; `consultaweb`/`dados.conab` sem resposta — preço de alimento como sinal indireto
  fica para o card Economia); **IBAMA/Siema** (WFS do GeoServer 404, dataset parado em 07/2024); **alertas da Defesa
  Civil** e **FUNCEME** (sem API pública que responda); **transporte** (GTFS estático trimestral; ônibus ao vivo só com token em SP/SPTrans ou no Rio; Etufor não responde; vias interditadas, alagamentos e acidentes: feito pela TomTom em 12/11/2026; catálogo ONTL/INFRASA com 293 bases e API pública com CORS: praças de pedágio da ANTT já embutidas no Modo Rua de carro — `rua/dados/pedagios.json`, 205 praças ativas em 13 UFs, sem tarifa; radares (id 846) candidatos às referências da etapa 4; ferrovias/portos/frota são referência geográfica/estatística); **estoque/funcionamento de supermercados** (sem fonte pública). Série diária por reservatório do web service da ANA (`sarws`): em uso desde 12/2026 como fonte do volume e da
  tendência de 30 dias, depois que a camada do SAR esvaziou (ver `docs/cards.md`); usinas do SIN e Cantareira seguem sem
  fonte aberta funcionando. Focos de calor do INPE a cada
  10 min (`dataserver-coids.inpe.br/queimadas/.../focos/csv/10min/`) como reserva do FIRMS.
- **Conflitos, ataques e violência perto do usuário — sem fonte utilizável (levantamento de 17/11/2026, nada
  implementado).** Pedido a partir do RedAlert (`github.com/PwnTheStack/RedAlert`, biblioteca C# BSD-3 que lê a API
  do Comando da Frente Interna de Israel). Testado do servidor do usuário:
  - **Pikud HaOref oficial** (`oref.org.il/WarningMessages/Alert/alerts.json` e histórico): 403 da CloudFront fora
    de Israel. Só cobre Israel.
  - **Tzofar** (`api.tzevaadom.co.il/notifications`, `/alerts-history`, `tzevaadom.co.il/static/cities.json`):
    responde (200; CORS só para o próprio site), republica o Pikud HaOref com localidades, lat/lng e `countdown`.
    **Descartado pelo usuário**: só Israel e app privado sem API documentada nem termos.
  - **ACLED** (eventos georreferenciados no mundo todo, inclusive Brasil): API em `acleddata.com/api/acled/read` com
    OAuth por e-mail + **senha da conta** (`/oauth/token`, `grant_type=password`). Nível **Open** (e-mail genérico,
    gmail etc.) **sem API** e só dados agregados; **Research** (e-mail institucional, após análise) com API e eventos
    com **12 meses de atraso**; dados recentes só em Partner/Enterprise (licença). Não serve sem licença.
  - **UCDP GED** (`ucdpapi.pcr.uu.se`): 401, exige token; dados mensais.
  - **ReliefWeb v2** (`api.reliefweb.int/v2`): 403 sem `appname` aprovado; relatórios, não eventos com coordenadas
    (a v1 foi desativada, 410).
  - **GDELT DOC** (`api.gdeltproject.org/api/v2/doc/doc`): responde sem chave, mas ~15 s por consulta e 429 com
    consultas seguidas; derivado de texto de notícias (só serviria como contexto, e o card Notícias já faz isso).
  - **alerts.in.ua** (Ucrânia): 403 (verificação de segurança; exige token). Só Ucrânia.
  - Não testado: **Fogo Cruzado** (tiroteios georreferenciados em tempo real, API com cadastro gratuito; cobertura
    conhecida Grande Rio, Recife, Salvador e Belém, sem Fortaleza).
  Reavaliar se surgir licença do ACLED, cobertura do Fogo Cruzado onde há usuários, ou fonte oficial aberta.
- **Mar e costa: redes de observação oceânica (avaliadas em 23/11/2026).** Entraram no card: marégrafos da **IOC/UNESCO**
  (`app/maregrafos.py`, global, uso não comercial) e tsunami da **NOAA** (feeds NTWC/PTWC e DART do NDBC, `app/tsunami.py`).
  Ficaram de fora:
  - **PNBOIA** (boias costeiras da Marinha: ondas medidas em Fortaleza, Recife, Santos, Rio Grande...): **não está no
    NDBC** (a lista `activestations.xml` não tem nenhuma boia costeira brasileira) e o site da Marinha responde 403
    com verificação anti-robô. Sem acesso aberto automatizado; reavaliar se a Marinha publicar API ou ERDDAP.
  - **PIRATA** (boias do Atlântico Tropical): no NDBC só 31001–31005, e só a 31003 com dado (vento e ar, sem água);
    na NOAA PMEL (ERDDAP `pmelTaoDySst`, via CoastWatch) a temperatura do mar diária chega com ~3 semanas de atraso
    e só 5 das 18 boias transmitindo. Não serve para monitorar; o El Niño já está em Tendências (ONI).
  - **Índices do Atlântico** (TNA/TSA, NOAA PSL, mensais; o "dipolo" que pesa na chuva do Nordeste): em uso desde
    12/2026 no bloco `atlantico` de Tendências, ao lado do ENSO (`psl.noaa.gov/data/correlation/tna.data` e `tsa.data`).
  - **Boias de onda do NDBC** perto do usuário: muitas nos EUA e no Canadá, nenhuma no Brasil. Não entrou por decisão
    do usuário; o código do DART (mesmo arquivo `realtime2`) serve de base se um dia houver uso nessas costas.
  - **Sobre-elevação do nível médio** (ressaca persistente medida): pediria a média de ~30 dias do próprio marégrafo
    (um mês de leituras de minuto). Parte futura, se o usuário quiser.

- **Fontes do Monitor the Situation (monitor-the-situation.com, avaliadas em 08/12/2026).** Mapa mundial de notícias e
  OSINT; quase todas as fontes dele já estavam no Sentinela (USGS, GDACS, FIRMS, Cloudflare Radar, RainViewer, ADS-B,
  aisstream). Entraram: **interferência de GPS** (método e régua do GPSJam, calculada dos aviões que já recebemos da
  adsb.lol/adsb.fi, sem dependência nova; o arquivo diário do GPSJam, `gpsjam.org/data/AAAA-MM-DD-h3_4.csv`, responde,
  mas exige converter hexágonos H3) e **cabos submarinos** (Submarine Cable Map). Ficaram de fora: NHC da NOAA (só
  Atlântico Norte e Pacífico Leste; o GDACS já cobre ciclones no mundo), NASA GIBS (camadas de imagem de satélite, sem
  chave; candidato a camada de mapa), nota de confiança das notícias por número de fontes (ideia de tela, candidata no
  card Notícias); Flightradar24 e Yahoo Finance (pagos ou sem licença aberta); rótulos de aviões militares e formações
  navais (estimativa, fora do propósito).
