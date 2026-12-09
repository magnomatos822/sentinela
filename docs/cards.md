# Cards, Visão geral e fontes por posição

Detalhe movido do `AGENTS.md` em 11/2026, sem reescrita. As regras gerais (localização, privacidade, exceções
decididas pelo usuário e convenções) continuam em [`../AGENTS.md`](../AGENTS.md).

### O que já segue o princípio (a dívida do `config.py` foi quitada em 11/2026)

- Horários internos do backend são UTC (`util.agora`); strings de hora que chegam ao painel são ISO e o
  navegador formata no fuso do usuário (regra 6). Fontes por posição (Open-Meteo, mar, UV) já usavam o fuso do
  local via `utc_offset_seconds`. A coleta de 15 min usa `CASA_LAT`/`CASA_LON` (a reserva do `.env`); não existe
  mais ponto, fuso ou aeroporto fixos no código. Amostra de voo gravada na época do UTC−3 é convertida pela
  linha de base de `col_voos` (offset do `ts`).
- Já segue o princípio: barra lateral (país e posição do usuário, fuso do navegador), mapa de aeronaves
  (`/api/aeronaves?lat&lon`; a referência de aeroporto é a mais próxima do ponto — dataset OurAirports em
  `app/dados/aeroportos.json`, ~9,7 mil aeroportos com IATA ou médio/grande, licença ODbL com crédito em
  `aeronaves.py`; `aeroporto` pode ser `null` e o painel formata `hora` ISO no fuso do navegador)
  e avisos meteorológicos (`/api/avisos?lat&lon`, `app/avisos.py`: INMET no
  Brasil, NWS nos EUA, agregador CAP da WMO nos demais; "atinge você" por polígono; o nível do card e o
  nível geral no navegador são recalculados para a posição do usuário), tempo (`/api/tempo?lat&lon`,
  `app/tempo.py`: Open-Meteo Forecast com `timezone=auto`, agora + séries + 7 dias + UV; nível nas próximas 48 h
  com chuva, neve, rajada, calor, frio extremo e granizo), riscos naturais
  (`/api/riscos?lat&lon`, `app/riscos.py`), saúde (`/api/saude-local?lat&lon`, `app/saude.py`; `/api/saude` é o
  healthcheck), mar e costa (`/api/mar?lat&lon`, `app/mar.py`; só no litoral, dois blocos medidos que nunca mudam o nível:
  **nível do mar medido** no marégrafo da IOC/UNESCO mais próximo (`app/maregrafos.py`: até 50 km, estação sem leitura há
  mais de 6 h é pulada; a lista global é baixada e a mais perto escolhida no servidor; uso não comercial), com o
  deslocamento de horário que melhor encaixa a curva medida na do modelo (±2 h, em torno da média de cada uma; só com
  encaixe bom — erro ≤ 15% da amplitude — e diferença ≥ 10 min), as próximas marés no horário provável e a amplitude
  medida x prevista. Comparar hora a hora foi descartado: o erro de horário do modelo (35 min em Fortaleza, 11/2026)
  virava "50 cm abaixo" num dia calmo (fixture de regressão em `tests/fixtures/costa`); elevação persistente do nível
  médio não aparece. **Tsunami** (`app/tsunami.py`): mensagens do NTWC e do PTWC (NOAA) das últimas 24 h, com tipo e
  distância (nunca "afeta você" pelo nome do país), e as 3 estações DART mais próximas **do mesmo oceano** (`bacia`,
  aproximada por faixas ao longo das Américas, África e Ásia/Austrália, testada com cidades dos três oceanos), com modo
  evento (medida de 1 min ou 15 s); o nível de tsunami continua vindo do GDACS em Riscos. embarcações AIS em `/api/embarcacoes?lat&lon`, `app/embarcacoes.py`: aisstream.io com `AISSTREAM_KEY`, uma conexão WebSocket contínua assina retângulos em volta dos pontos pedidos nos últimos 30 min — centro arredondado a 0,1° —, navios em memória por MMSI; informativo, socorro AIS 970/972/974 só destacado; cobertura de antenas voluntárias: em 11/2026 zero navios no Ceará, 35 em Santos em 3 min, e o painel diz "nenhum receptor cobre esta orla" em vez de lista vazia) e conectividade (`/api/conectividade?lat&lon`: a
  rede medida é a do servidor; a visão regional da IODA é o estado/província do usuário — polígono em
  `app/dados/regioes.json`, Natural Earth admin-1 com ISO 3166-2, casado com a IODA pelo `ne_region_id` = `diss_me`
  — e o país; o Cinturão Digital/ETICE só aparece com o ponto em `ETICE_COBERTURA` = `BR-CE`). `local.regiao(lat, lon)`
  dá o estado/província de qualquer ponto (limitação do dado: Fernando de Noronha vem como BR-RN). Cards por
  posição substituem o card do backend e o nível geral via `frontend/src/nivelLocal.ts` — use esse mecanismo
  para os próximos; `oculto: true` tira o card de quem ele não se aplica (ex.: mar no interior). Com o ponto do
  usuário a mais de 1 km do ponto do servidor (`outroPonto`), card por posição ainda sem resposta fica "Sem dados"
  ("Ainda sem dados deste lugar."), nunca com o nível do `.env`; e `usePeriodico(..., lugar)` (`lugarDe(p)` em
  `api.ts`) esvazia o dado ao trocar de lugar, mantendo-o só quando muda a janela no mesmo lugar.
- Cards por contexto (`VETORES` em `coletores.py`, nesta ordem): Alertas oficiais · Tempo · Mar e costa ·
  Riscos naturais (sismos USGS — com profundidade e classe raso/intermediário/profundo, só informação, e hora local do evento —, incêndios FIRMS — focos a ≤1,5 km agrupados em incêndio; amarelo só com incêndio a
  ≤10 km ou 5 no raio de 25 km; no Brasil soma as últimas 3 h do Painel do Fogo/SIPAM, BDQueimadas/~10 min sem
  chave, que também é a reserva de 24 h quando o FIRMS falha ou não tem chave; fora do Brasil, FIRMS só —,
  rios GloFAS, **vulcões** do relatório semanal Smithsonian/USGS (`riscos.vulcoes`, feed global em cache de 6 h com chave `("gvp","semanal")`, georss + status do título; os a ≤500 km (`RISCOS_VULCAO_KM`) aparecem no mapa e num bloco fechado; só contexto, sem escala oficial não muda nível; dado de até 7 dias, sai às quintas; uso não comercial com citação "Smithsonian/USGS"; a escala oficial USGS HANS só cobre os EUA e ficou para depois), desastres GDACS perto = dentro da área ou ≤500 km; "no mundo" só
  eventos repentinos laranja/vermelhos, seca só no país do usuário; chuva observada pelas estações do Cemaden do
  município do usuário — só Brasil, a consulta sai só com a UF, estação sem leitura há > 3 h não conta, "-" = 0 mm,
  ≥ 60/100 mm em 24 h amarelo/vermelho; mapa em `componentes/MapaRiscos.tsx`; fonte sem ocorrência vira a linha
  "Sem ocorrência")
  · Saúde (integrada: "Hoje para sua saúde" = recomendações por regra fixa para todos/grupos sensíveis, cada uma com
  fonte e link ao card de origem; ar CAMS; calor/frio e UV vindos do cache de Tempo; fumaça = incêndio ≤25 km do
  cache de Riscos + PM2.5 ≥ 35; dengue/chikungunya/zika pelo InfoDengue por município — `local.municipio(lat, lon)`,
  malha IBGE em `app/dados/municipios.json`, só Brasil, fora diz "não cobre sua região"; influenza/VSR pela FluNet
  da OMS por país; SRAG = bloco `srag` (`app/srag.py`, só Brasil): casos por semana epidemiológica de início dos
  sintomas (domingo) no município e no estado de residência, com UTI, óbitos (`EVOLUCAO` 2), influenza
  (`CLASSI_FIN` 1), covid (5) e VSR (`PCR_VSR` 1), pelo "banco vivo" do SIVEP-Gripe; o nome do CSV da semana sai da
  página `dadosabertos.saude.gov.br/dataset/srag-2019-a-2026` (sem API do CKAN nem listagem do S3); o CSV (~290 MB) é
  lido em streaming numa thread (`cache.agendar`, ~50 s e ~40 MB de memória) e só ficam as contagens por município
  (~2 MB no disco); a cada 6 h confere a página e só baixa de novo quando a publicação mudou (`cache.ultimo`); o ano
  anterior entra quando o gráfico de 26 semanas atravessa a virada e só é refeito a cada 30 dias; sem o nowcast do
  InfoGripe, as 2 últimas semanas ficam fora do gráfico e da soma das 4 últimas completas; informativo, sem nível;
  mpox = bloco `mpox`, casos e mortes confirmados por país da OMS (`xmart-api-public.who.int/MPX/V_MPX_VALIDATED_DAILY`,
  filtro por ISO3, só o país sai do servidor; cache de 6 h em disco), publicado por semana para uns países (Brasil,
  Argentina) e por mês para outros (Portugal, Lituânia) — a cadência sai dos últimos intervalos, porque alguns eram
  semanais em 2022 — com ~1 mês de atraso (em 27/11/2026 o último do Brasil era a semana de 26/10); compara os últimos
  91 dias de dados com os 91 anteriores, mostra o último período, o total desde 2022 e o gráfico de 12 meses;
  no Brasil, no topo do bloco, confirmados (`classi_fin` 1) e prováveis (3) no estado e no município de residência
  pelos microdados do e-SUS Sinan/Mpox (zip por ano em `s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/mpox/csv/`, ano
  atual e anterior, ~130–175 KB cada; recorte pelo código IBGE do município — 2 primeiros dígitos = UF, 6 primeiros =
  `id_mn_resi` —, nunca por texto; data = início dos sintomas, senão a notificação; 12 meses e janelas de 91 dias
  contados da última notificação do arquivo, não de hoje; série por semana de sintomas; óbitos = `evolucao` 1; ano
  ainda não publicado responde 403 e o bloco segue com o anterior; cache de 12 h em disco, cópia de até 60 dias);
  o Ministério republica sem data fixa (em 27/11/2026 o arquivo era de 10/09, notificações até 09/09), então o bloco
  diz a data e os dias; cada fonte cai sozinha (`erro_estado`, `erro_pais`); informativo, sem nível (nenhuma das duas
  publica régua de gravidade); medicamentos da rede municipal pelo BNAFAR/Hórus (API DATASUS, só Brasil; a base só lista o
  que há em estoque, então cada consulta grava um snapshot em `saude_estoque` no SQLite e o sinal é a queda de
  produtos distintos frente à posição guardada ≥ 3 semanas antes); surtos OMS; pólen só Europa; o UV detalhado
  fica em Tempo) · Conectividade e
  infraestrutura (clima espacial NOAA: escalas R/S/G, Kp e previsão de G em `conectividade.espaco()`, global, sem nível;
  o nível é do ponto em `espaco_no_ponto`: R e S pela régua `escala_noaa`, G pela latitude geomagnética do ponto (dipolo,
  `POLO_GEOMAGNETICO`) contra o alcance de cada degrau da tabela da NOAA (`G_LATITUDE_MAG`: G1 60°, G2 55°, G3 50°, G4
  45°, G5 40°); dentro do alcance `escala_g_faixa` (G1 atenção, G3 alerta, G4 perigo), fora só o efeito global
  `escala_g_fora` (G3 atenção, G4 alerta); tempestade em curso sem efeito no ponto aparece por extenso no resumo e na
  linha do bloco Internet, "sem efeito aqui"; "Serviços essenciais" no topo = quadro que junta energia, água, internet da
  região e farmácia municipal do card Saúde, sem mudar nível; `/api/infraestrutura?lat&lon`, `app/infraestrutura.py`,
  queda de tráfego de internet = Cloudflare Radar (`app/radar.py`, bloco `radar`, global, token `CLOUDFLARE_RADAR_TOKEN`):
  o Radar não marcou nenhuma queda no Brasil em 52 semanas (11/2026), então há um detector próprio — série HTTP por hora
  (28 dias, normalizada pela janela, por isso buscada inteira), última hora completa ÷ mediana do mesmo dia da semana e
  hora nas 3 semanas anteriores (comparar com a semana inteira dava 0,65 em domingos normais; assim o pior normal foi
  0,88); ≤ `RADAR_LIMIAR` 0,70 por 2 h = amarelo, no estado ou numa operadora com ≥ 1 % do tráfego humano do estado
  (top do próprio Radar), e ≤ 0,50 para a operadora de casa quando ela é pequena no estado (série ruidosa); estado do
  Radar (código GeoNames) casado com o ISO pelo centro dentro do polígono de `local.regiao`; o Radar recusa `location` +
  `asn` juntos (série por operadora só com `geoId`); quedas/anomalias prontas do país como contexto (contam se ativas na
  operadora ou nacionais); entra no diagnóstico do Modo Rua (energia + internet do Radar = apagão regional; só internet =
  guia "sem sinal") e no vigia sem a operadora de casa (no GitHub o IP é da máquina do GitHub);
  interferência de GPS = bloco `gps` (`app/gps.py`, global): aviões ao vivo da adsb.lol e da adsb.fi (`aeronaves.baixar`)
  a até `GPS_RAIO_KM` 100 km, cache de 5 min por ponto arredondado a ~10 km; método do GPSJam (gpsjam.org/faq): aviões com
  NACp < 8 (erro maior que 0,05 NM, abaixo do mínimo da FAA, 14 CFR 91.227) contam como GPS ruim; % = 100 × (ruins − 1) ÷
  aviões (o −1 evita acusar por um transponder só); régua do GPSJam `GPS_PCT`: < 2 % baixa, 2–10 % média = Atenção,
  > 10 % alta = Alerta (sem Perigo); só mensagens ADS-B (não MLAT nem TIS-B) e com integridade declarada (SIL > 0, porque
  GPS sem certificação informa NACp baixo sempre); menos de 2 aviões = amostra pequena, sem nível. Diferente do GPSJam
  (24 h por hexágono), é o retrato de agora; avião no alto sente mais que o chão e a fonte não diz a causa. Em Atenção
  ou Alerta vira raiz `gps` em `cascata.ts` (efeito G1, guia "GPS errado") e entra no Modo Rua (`docs/crise-e-modo-rua.md`);
  cabos submarinos = bloco `cabos` (`app/cabos.py`, global, contexto sem nível): Submarine Cable Map da TeleGeography
  (CC BY-NC-SA 3.0; `api/v3/landing-point/landing-point-geo.json` inteiro, recorte no servidor, e `landing-point/{id}.json`
  por ponto, cache de 30 dias em disco); pontos de chegada a até `CABOS_RAIO_KM` 300 km (no máximo 3), senão o mais
  próximo com a distância; cada cabo com ano, se é previsto e os países que liga; a fonte não diz se o cabo funciona,
  então com queda medida no Radar o bloco só lembra que a causa pode ser outra;
  só Brasil: energia = carga verificada × programada do ONS da UF — UFs sem série usam o subsistema — com alerta só
  para queda repentina frente à programada (apagão regional) e energia armazenada do subsistema; quedas registradas =
  bloco `quedas`, interrupção de carga do ONS (dados abertos `interrupcao_carga`, CSV de ~0,8 MB com todo corte desde 2007:
  rede de operação, ou só distribuição acima de 100 MW por 10 min; por estado, distribuidora, MW, tempo médio de recomposição
  e energia não suprida; publicado uma vez por dia, ~1 dia de atraso; cache de 3 h em disco, cópia de até 30 dias se o ONS
  cair), linhas agrupadas pelo código da perturbação (SIPER) porque uma falha em cadeia corta vários estados com o mesmo
  código — o apagão nacional de 14/10/2025 é um código só, com os 27 estados, 8.187 MW; recortes por UF e subsistema, nunca
  por texto: no estado em 12 meses (contagem × média das 5 janelas de 12 meses anteriores cobertas pelo registro), as 3 maiores
  no estado em 5 anos, na região (subsistema) em 90 dias sem atingir o estado e as que atingiram 2+ estados no país em
  12 meses fora do estado; o ONS não publica régua de gravidade e o registro chega depois da recomposição (a queda
  acontecendo agora é a carga acima), então o nível é regra do usuário (11/2026): queda no estado = Atenção por 24 h depois
  de publicada (`QUEDAS_ATENCAO_H`), contadas como início nas últimas 48 h porque o registro sai no dia seguinte
  (`ONS_QUEDAS_ATRASO_H`; a de 26/11 16:35 entrou 26,5 h depois), nunca passa de Atenção; região e país são contexto; a ANEEL publica as interrupções da distribuição (`interrupcoes-de-energia-eletrica-nas-redes-de-distribuicao`),
  mas são 250–400 MB por ano e com semanas de atraso, avaliada em 11/2026 e deixada de fora; água = reservatórios
  do Nordeste e semiárido monitorados pela ANA (SAR) a ≤ 100 km (12/2026): a camada IG/SAR do SNIRH, que trazia tudo,
  esvaziou em 21/11/2026 (`count: 0` em qualquer filtro, FeatureServer e MapServer); onde fica cada reservatório e a
  capacidade foram para `app/dados/reservatorios_ana.json` (499, da última cópia boa, casados por nome + município com os
  códigos do sarws) e o volume diário vem de `sarws.ana.gov.br` (`DadosHistoricosReservatorios`, só em http: o https
  falha no TLS), uma consulta por reservatório perto, só com o código, série guardada em disco sem prazo; a tendência de
  30 dias (por reservatório e agregada, sempre sobre o mesmo conjunto de reservatórios) é informativa; medição com data
  no futuro não conta como atual; usinas do SIN e Cantareira ficaram sem fonte (a lista do SIN no sarws dá erro 500 e os
  códigos da Cantareira não foram achados) e o bloco diz isso a quem está fora da rede do Nordeste; combustível = resumo semanal da ANP — XLSX lido com a biblioteca padrão, links lidos da página porque o nome muda toda semana, município casado pelo nome oficial do IBGE + UF, senão o estado —, amarelo com alta ≥ 10 % de gasolina/diesel S10/GLP no período publicado; alimentos = IPCA "alimentação no domicílio" do IBGE/SIDRA da área medida do estado, senão Brasil, informativo; abastecimento perto = OpenStreetMap/Overpass em rota própria `/api/servicos-perto`, consulta numa thread porque o servidor público leva ~36 s e o nginx corta em 60 s, a rota responde `pendente` e o painel pergunta de novo em 20 s; vias = TomTom Traffic Incidents com `TOMTOM_KEY`, global, caixa de 10 km no ponto arredondado, a mesma ocorrência nos dois sentidos vira uma, amarelo só com alagamento ou 3+ interdições começadas nas últimas 6 h — as antigas, como obras, são contexto, porque em Fortaleza há ~25 permanentes; no navegador o nível do card soma rede + infraestrutura) · Tráfego aéreo · Economia (`/api/economia?lat&lon`, `app/economia.py`: cadeia mundo → país → cidade → casa; mundo = índice de alimentos da FAO e câmbio da moeda local (Frankfurter/BCE); país = safra do IBGE (LSPA, estimativa atual × safra final do ano anterior, feijão com 3 safras, quebra = queda ≥ 10 % num básico) e Banco Central (Selic, PTAX — no máximo 20 nos "últimos" —, IPCA 12 m, Focus); cidade = IPCA por item da área medida do estado; casa = orçamento digitado pelo usuário, guardado só no navegador, e meios de pagamento: status das maquininhas Mercado Pago, Pagar.me e Cielo — a Cloudflare é só informativa porque vive "parcialmente degradada" —, relatos de falha de Pix ou cartão na imprensa em 24 h — amarelo com 5 ou mais veículos distintos — e queda regional de internet ou energia; vermelho com 2 ou mais maquininhas fora e queda regional; estoques da CONAB declarados sem fonte) · Notícias (`/api/noticias?lat&lon`, `app/noticias.py`: sua cidade = busca do Google News pelo nome oficial do município — código IBGE → API de localidades — + UF, fora do Brasil o estado/província; seu país = manchetes da edição do Google News pelo código do país; mundo = feeds internacionais só com categoria de crise; categorias por palavra inteira com exclusões, mesma história em várias fontes agrupada; gráfico de 6 h só com a cidade, porque RSS guarda poucas horas; categorias só da cidade (`SO_LOCAL`, nunca entram no mundo): `transporte`, `desordem` (ataques a ônibus, comércio fechado, frota recolhida, toque de recolher, arrastão, saques a lojas, ordem de facção, Força Nacional; "saque" sozinho fica de fora por causa do FGTS) e `protesto_violento` (quebra-quebra, barricadas, pneus queimados, confronto com a polícia, bloqueio de via, feridos, bombas de gás, balas de borracha, tumulto), com chip próprio e no topo da lista da cidade (`ordenarCidade`); informativo, sempre VERDE — texto nunca decide risco). Um dado novo entra no
  card do seu contexto, não vira card próprio. Cards de blocos usam `ambiente.consultar(card, …, blocos,
  avaliar)` (blocos em paralelo, falha isolada, cache por ponto) e, no frontend, `componentes/blocosAmbiente.tsx`.
- Anatomia dos cards (11/2026): "Por que este nível" no topo, um motivo por linha com a forma do nível e "ver" para o
  bloco que o explica (só onde há lista de motivos própria: Tempo, Mar, Riscos, Saúde, Infraestrutura, Economia; em
  Avisos os avisos são o motivo e Conectividade tem o diagnóstico, então não repetem); blocos em posição fixa, com o nível
  de cada um vindo do backend (`niveis`, régua única em `ambiente.detalhar`): o anormal ganha selo no título, borda de
  estado e abre sozinho, mesmo se começava fechado; "Fontes e método" fechado por último em todos.
- Visão geral (`componentes/VisaoGeral.tsx`, lógica pura em `frontend/src/visao.ts`): monta-se no navegador a partir dos cards já calculados para a posição — briefing "por que este nível" com o que fazer, próximas 48 h (chuva forte, rajadas, calor, pico do ar, ressaca, maior preamar, avisos), matriz de domínios ordenada pela atenção, saúde das fontes e "desde sua última visita" (localStorage). Histórico de 7 dias em `/api/historico` (blocos de 3 h, leituras da coleta de 15 min): só existe para o ponto do `.env` e some com o usuário a > 25 km dele. Card novo que tenha motivos, eventos futuros ou fontes deve entrar em `visao.ts`.
  **Visibilidade de sala de controle (11/2026):** barra de status fixa no topo de todas as telas (`BarraStatus.tsx`: nível
  com forma, alarmes novos, Prepare-se com o tempo para agir, lugar e hora, fontes respondendo, conexão; no celular uma
  linha só, que quebra em duas em vez de cortar texto). **Cabine (11/2026, `frontend/src/fase.ts`)**, no modelo de cabine de
  aviões grandes (FAA AC 25.1322-1, ECAM, Endsley 1995): a barra é a faixa mestre e mostra a **fase da operação** em
  palavra — Normal, Preparação (algo previsto), Resposta (Atenção ou mais medido, ou falha em cadeia) ou Recuperação (o
  nível caiu de Alerta/Perigo nas últimas 24 h, pelo diário). A Visão geral tem **três colunas fixas**: Alertas e ações
  (motivos do nível, uma lista só de "O que fazer" — `planoDeAcao` em `visao.ts`: o que a condição medida pede agora e
  as tarefas do Prepare-se, sem repetir texto — e falhas em cadeia), Agora (grade de cards por contexto e mapa de
  situação) e O que vem (Prepare-se, 48 h em lista, 7 dias, vantagem); embaixo, matriz, diário, fontes e ver mais. A fase
  só marca a coluna em foco, **nunca muda a posição**; seção opcional aparece no próprio lugar. Na coluna Alertas e
  ações, como no ECAM (falha → procedimento → STATUS): **Procedimentos** (`status.ts`, `componentes/Status.tsx`) abre,
  para cada falha medida, o guia do Modo Rua do mesmo tipo (`frontend/src/guias.ts`, cópia de `crise/public/rua/guias.js`
  conferida em `guiasParidade.test.js`; energia → Apagão, internet sozinha → Sem internet, chuva, desordem/protesto,
  greve, calor forte ou protocolo municipal ≥ 3, fumaça provável), fechado até abrir, com passos marcáveis só neste
  navegador e só no dia; os 3 passos que falam da tela do celular (`SO_NO_CELULAR`) somem no painel. **Status** fica
  sempre no fim da coluna: serviços em crise, fontes sem resposta e cards com dado velho ("Fora do ar ou não
  confiável") e até 5 consequências ativas da cadeia, confirmadas primeiro ("Limitações"); com tudo funcionando, uma
  linha só. Serviço fora do ar é estado, não ação: sai de "O que fazer". Logo abaixo da cabine, em lugar fixo,
  **Planos por tipo de crise** (`frontend/src/planos.ts`, `componentes/Planos.tsx`; catálogo revisado pelo usuário em
  11/2026): Apagão, Chuva forte e alagamento, Calor, Incêndio e fumaça, Desordem, Greve de transporte e Sem internet, cada
  um com Preparar, Agir (os guias dos Procedimentos) e Recuperar; todo item com fonte (CDC/USDA, FDA, Ready.gov, OMS,
  Ministério da Saúde, Defesa Civil, EPA, FCC) ou marcado "orientação geral" quando não há fonte específica. No Normal é
  biblioteca fechada; fora dele, o plano em uso abre sozinho: Agir para o que acontece agora, Preparar para o tipo do
  Prepare-se, Recuperar para o que terminou. **Memória das crises** (`registrarCrises`, `sentinela:crises:<lugar>`, só no
  navegador): o tipo que tinha procedimento e sumiu ganha a hora do fim, guardada por 72 h; nas primeiras 24 h a fase é
  Recuperação (além do nível que caiu de Alerta/Perigo pelo diário). Itens marcados ficam no navegador (Recuperar
  recomeça a cada crise). No celular empilha
  Alertas e ações → Agora → O que vem. A grade de cards por contexto (um por contexto, na ordem de `VETORES`: nível com forma,
  resumo, selo de dado velho e link para o card; destaque só em Alerta e Perigo) fica no topo da coluna Agora. As linhas vitais (FEMA) foram
  experimentadas e retiradas a pedido do usuário (11/2026). **Mapa de situação** (`MapaSituacao.tsx`) junta avisos, incêndios, sismos (7 dias), GDACS, vias, radar de chuva e,
  se ligados, aeronaves e navios ao vivo, por chips em três grupos fixos (Agora / Contexto / Ao vivo; escolha em
  `sentinela:camadas`; aeronaves e navios desligados no começo). Chips e título contam só o que está a até 50 km
  (`contagem`; o mapa desenha tudo e o resto vai para "Fora do quadro"); o título (`resumoPerto`) separa o que acontece
  agora do histórico de onde já alagou e deixa de fora aviso previsto. Camada ao vivo mostra "carregando…" ou "fora do ar"
  (contorno tracejado, com a hora do último dado) no chip; chips de 44 px no celular e em tela de toque. Faixa larga logo
  abaixo da cabine (antes de Planos; no computador a legenda fica aberta ao lado, no celular recolhida), aberta em qualquer
  fase; no Normal o radar começa desligado sem gravar a escolha (`poupar`) e só consulta se a pessoa ligar o chip; camada
  ao vivo só consulta ligada e com o mapa aberto. "Ver no mapa" nos avisos e nos Motivos do nível: o motivo ganha
  `camada` só por ligação exata (id do aviso, card da tempestade ou `bloco` de `motivos_bloco` em Riscos e Infra; nunca
  pelo texto); o clique abre o mapa, liga a camada sem gravar, enquadra o anel e os itens dela a até 50 km (aviso: quadro
  de sempre com o contorno dele em destaque), rola e põe o foco na linha "Mostrando no mapa…" ("Voltar ao quadro").
  Cada balão termina com "Abrir card X" (`anexarCard` + `CARD_DA_CAMADA`; sem mexer em `camadas.ts`: cada camada desenha
  num subgrupo próprio). "Fontes e método" fechado no fim do bloco (`fontesDoMapa`): só as camadas ligadas, com a fonte do
  próprio dado onde ele traz (avisos, tempestade, radar, já alagou); FIRMS, USGS, GDACS, TomTom, ADS-B e aisstream.io são
  texto fixo, então mudar a fonte no backend pede mudar `fontesDoMapa` junto. Radar:
  `/api/radar-chuva` (`app/chuva_radar.py`, RainViewer, gratuito para uso pessoal com crédito) com a lista de quadros em
  cache; as peças o navegador baixa de `tilecache.rainviewer.com` (CSP do nginx). Limites da fonte (11/2026): últimas 2 h em
  passos de 10 min (animação e régua), zoom nativo 7 (visão de região), sem previsão, só onde há radar. Marcadores com a
  forma do nível (`iconeNivel` em `camadas.ts`) e legenda padrão (`LegendaMapa.tsx`); o fundo cinza da Esri (apagado de
  propósito, ISA-101) troca claro/escuro com o sistema. **Ciência** (`ciencia.ts`, ISA-18.2): motivo novo até "Ciente", subir de nível reabre, normalizado some em
  24 h, 3+ do mesmo card viram grupo, por lugar; a barra conta os novos. **Diário** de mudanças de nível (7 dias) na
  Visão geral e em `#alertas`. Selo de dado velho (`frescor.ts`): atrasado com > 3 intervalos do card sem novidade ou
  erro na última tentativa, velho com > 8 ou memória de crise.
  **Adiante (11/2026):** `frontend/src/adiante.ts` é o mesmo motor do Modo Rua (`crise/public/rua/adiante.js`) em TypeScript
  — o build do frontend só enxerga `frontend/` — com entrada normalizada (`entradaDosCards` / `entradaDoPacote`);
  `adianteParidade.test.js` roda os dois com a mesma entrada e exige o mesmo resultado (mudou um, mude o outro). Na Visão
  geral o modo vira `crise` > `atencao` > `preparar` (risco previsto em 48 h, sem crise medida) > `normal`; chuva forte nas
  próximas 6 h já é origem na cadeia (`cascata.ts`), então fica em atenção, com o "Prepare-se" logo abaixo dos motivos.
  Seções (`componentes/Adiante.tsx`): Prepare-se (janela com prazo, porquê com fontes cruzadas, outros riscos em 48 h; cor
  do acento, nunca a de Atenção), "Faça agora" (tarefas que vencem em 48 h + tendências, no máximo 5, marcar fica no
  navegador em `sentinela:feito` por 7 dias), "O que vem a seguir" na crise, "Vantagem de hoje" no normal (até 3 tarefas
  das tendências) e "Próximos 7 dias". O prazo para chegar em casa só existe com a posição real do navegador e a casa da
  conta (`pos`/`casa`; com outro lugar escolhido, não).
- Falhas em cadeia na Visão geral (`frontend/src/cascata.ts`, puro; tela em `componentes/FalhasEmCadeia.tsx`): a partir de
  **raízes** — falhas medidas por fontes que já existem — deduz os **efeitos** que elas costumam provocar, agrupados por
  **faixa de criticidade** (Vida e segurança → Comunicação e serviços → Mobilidade → Comida e abastecimento). Raízes:
  energia (`infra.energia.queda` do ONS, regional: o texto diz a área; início estimado pelo trecho final da série ≤ 85 %
  da programada, até 6 h para trás); internet (IODA regional em `queda` ou Cloudflare Radar — o nível do card soma clima
  espacial, que não é queda de rede); chuva (aviso do INMET que `atinge` o ponto com evento Tempestade, Chuvas Intensas ou
  Acumulado de Chuva — vocabulário fechado, comparação exata —, chuva ≥ 10 mm/h nas próximas 6 h no Open-Meteo ou
  alagamento no TomTom); desordem (notícias da cidade, ≥ 3 veículos em 6 h, como o Modo Rua); transporte (notícia de
  greve em 12 h); GPS (bloco `gps` do card infra em Atenção ou Alerta). Cada regra (`REGRAS`) tem faixa, horizonte (agora, ao anoitecer pelo pôr do sol do card Tempo, horas
  após a queda, na hora da chuva), `evidencia` (forte/moderada/fraca) e `base`; efeito é **Confirmado** quando outra fonte
  mede o efeito (ex.: internet caída depois da energia), senão **Provável**; regra fraca só aparece com a raiz
  confirmada por 2+ sinais; aviso oficial que prevê o efeito (riscos publicados pelo INMET por evento e severidade:
  corte de energia, queda de árvores, raios, deslizamento, transtornos rodoviários) troca a base pelo número do aviso.
  Com 2+ raízes, linha "Falhas correlacionadas" (energia + internet = apagão regional provável, como em `rua.py`).
  **Efeito deduzido nunca muda nível**: o geral continua vindo só do que foi medido. Modos da tela (`modoVisao`), que
  alimentam a fase e só mudam ênfase: normal (sem raiz e nível Normal: "Nenhuma falha em cadeia detectada"), atenção (1
  raiz ou nível Atenção: matriz só com o que está fora do normal) e crise (nível Perigo ou 2+ raízes: 2 efeitos por
  faixa à mostra — as ações ficam na cadeia e não se repetem em "O que fazer" — e "O que vem a seguir"). Greve no
  transporte sozinha não muda o modo. Card novo que seja raiz ou efeito entra em `cascata.ts`, com base empírica.
- Tendências de 2 anos (M3, `/api/tendencias?lat&lon`, `app/tendencias.py`, informativo): chuva e temperatura mensais
  × normal 1991–2020 no ponto (Open-Meteo Arquivo/ERA5; a normal fica no disco sem prazo; "% do normal" só com normal
  ≥ 30 mm/mês — na estação seca, mm lado a lado), El Niño/La Niña (ONI da NOAA, efeito típico por macrorregião
  IBGE), Atlântico tropical (TNA e TSA da NOAA PSL, mensais, ~1 mês de atraso; gradiente TNA − TSA, o "dipolo" que
  posiciona a ZCIT; bloco `atlantico`, disco sem prazo; efeito descrito só pelo sinal, para o Nordeste e o Norte, e "efeito
  pequeno ou não estudado" no resto, sem limiar nem cor de estado), dengue (InfoDengue, 104 semanas), energia armazenada (ONS), alimentos (IPCA); fontes sem histórico
  (reservatórios, combustível, chuva Cemaden) gravadas um valor por dia em `historico_diario` pelo ciclo de 15 min
  (`tendencias.registrar_casa`, só o ponto do `.env`, 2 anos). Aparece no card Tempo ("Clima: últimos 24 meses") e
  na Visão geral (pequenos múltiplos).
- Fonte municipal: Observatório de Riscos Climáticos da Prefeitura de Fortaleza (`app/observatorio.py`, componentes em
  `frontend/src/componentes/Observatorio.tsx`). Cobertura por código IBGE em `OBS_COBERTURA_IBGE` (como `ETICE_COBERTURA`);
  fora dela os blocos voltam `{"cobertura": false}` sem consultar nada e o painel não mostra o bloco (a regra genérica é a
  alternativa). Páginas HTML lidas de forma tolerante (`ForaDoFormato` desliga só o bloco; disco com `OBS_VELHO_S` = 12 h),
  testadas contra cópias reais aparadas em `backend/tests/fixtures/observatorio` — ao mudar o layout do site, atualize as
  fixtures. Usos: **Saúde** `calor_oficial` = nível do Protocolo de Calor e Saúde (1 Monitoramento … 5 Resposta ampliada, UTCI,
  vale para o município todo; Alerta → amarelo, Emergência/Resposta ampliada → vermelho, 1–2 informativo) substitui a regra
  genérica de calor (o frio genérico continua) e as recomendações citam o texto do protocolo; **Tempo** `/api/municipal` =
  estação municipal ativa mais próxima a ≤ `OBS_ESTACAO_KM` (10 km), leitura do holograma ≤ 3 h, posição casada pelo id do
  painel de calor; **Riscos** `chuva_municipal` (mesmos limiares 60/100 mm do Cemaden, estações ≤ 10 km), `ocorrencias` da
  Defesa Civil (sazonalidade por mês e totais, base com atraso explícito) e `recursos` (limpeza de canais e lagoas) como
  contexto. Os quatro blocos são `opcionais` no `consultar` e só contam em "saúde das fontes" onde cobrem. Nos testes, o
  `conftest` corta a rede de `observatorio.http_get`.
- **Tempestade se aproximando (11/2026, `app/raios.py`, `/api/tempestade`).**
  - **Fonte: raios do satélite GOES-19 GLM (NOAA).** Bucket público `noaa-goes19`, arquivos de 20 s, sem chave.
    - Cobertura do GOES-Leste: lat −54..54, lon −140..−10. Fora dela, "fonte não cobre sua região".
    - O RainViewer não cobre Fortaleza; o Blitzortung proíbe uso para alerta.
  - **Leitura econômica.** `pyfive` lê o netCDF4 por faixas HTTP (`LeitorFaixas`, blocos de 8 KB): só as variáveis de
    raio descem, ~150 KB dos ~520 KB do arquivo.
    - O `pyfive` puxa numpy, numcodecs e fsspec.
  - **Thread `Vigia` com dois modos.**
    - Vigilância: 1 arquivo a cada 10 min.
    - Ativo: lê todos os arquivos. Liga com raio a ≤ 300 km de um ponto vigiado, previsão de trovoada (95/96/99) ou
      CAPE ≥ 1000; fica ligado por mais 2 h.
    - Pontos vigiados: `.env`, casas, e os consultados no painel nos últimos 30 min (arredondados, só em memória).
  - **Células e chegada.**
    - Células por janela de 10 min (união a ≤ 15 km), rastreadas em 4 janelas (velocidade e rumo por média ponderada).
    - Chegada por extrapolação em linha reta (raio + 5 km).
    - Salto de raios = taxa ≥ 2× e ≥ 5/min.
  - **Nível.**
    - Raio a ≤ 5/10/20 km: Perigo/Alerta/Atenção.
    - Chegada em ≤ 60 min: Alerta.
    - Forte com salto chegando em ≤ 30 min: Perigo.
  - **Efeitos.** Rajada e chuva previstas para a hora de chegada (Open-Meteo), e "já alagou perto" (≤ 2 km).
  - **Onde aparece.**
    - Card Tempo, nível somado em `nivelLocal.deTempo`.
    - Chip na barra.
    - Camada "Raios e tempestades" do mapa de situação.
    - Sinal `tempestade` do motor adiante, com a chegada recalculada no aparelho por `chegadaNoPonto`; a mesma conta
      existe em Python, TS e JS.
    - ntfy por casa (`alertas.laco_tempestade`, a cada 2 min só com o modo ativo, uma vez por célula, sem localização
      no texto).
  - **Limites.** Tempestade sem raios não aparece (vale a previsão). O vigia do GitHub não recebe tempestades.
- **Onde já alagou (11/2026, `app/alagamentos.py`, `/api/alagamentos`).**
  - **Histórico próprio.**
    - A tabela `alagamentos` é alimentada pelos ciclos do servidor: `rua.montar`, para o ponto do `.env` e as casas,
      grava os alagamentos do TomTom (categoria 11).
    - Pontos a ≤ 150 m viram um só; `dias` conta dias distintos.
    - Guarda o incidente público, nunca a posição do usuário. Rotas sob demanda não gravam.
  - **Camadas oficiais.**
    - Ficam em `ALAGAMENTO_FONTES` (`config.py`), por código IBGE: Fortaleza, PIRF ZEIS Pirambu (13 pontos) e Lagamar
      (2 áreas), levantamento UECE 2019.
    - O portal CKAN não declara licença nesses conjuntos: dado público, citado com a fonte.
    - Cache em disco sem prazo.
    - Fora da cobertura, a nota diz que só há o histórico próprio.
  - **Onde aparece.**
    - Camada "Já alagou" no mapa de situação: desligada no padrão; liga sozinha com tempestade chegando, a menos que a
      pessoa a desligue.
    - Bloco fechado "Onde já alagou perto" no card Riscos.
    - Pacote do Modo Rua (`rua.pontos.alagou`, até 60, no `pontos.bin`).
    - Desvio na rota com chuva forte (`docs/viagem.md`).
- Gráficos de tempo usam `frontend/src/componentes/SerieTempo.tsx`: passado apagado, linha "agora", previsão
  viva, fuso do navegador. Janelas por tipo de dado: previsão = "agora + o que vem" (com contexto do passado);
  eventos = "o que aconteceu" (recente em destaque). Cards novos seguem o mesmo componente.
- Seletor de janela no topo (`frontend/src/janela.tsx`, `useJanela()`): Agora = só valores atuais e o que está
  ativo (sem gráficos); 24 h (padrão) e 7 dias = horizonte para trás e para frente, cortado no limite da fonte,
  com a janela real no título. O backend recebe `janela=24h|7d` (`JANELAS` em `config.py`). Avisos e aeronaves
  não dependem da janela (vigente/ao vivo).

### Base empírica das falhas em cadeia

Referências das `base` em `frontend/src/cascata.ts` (força da evidência entre parênteses). Muito vem dos EUA; do Brasil,
o apagão de 15/08/2023, a NT 138/2022 do Ministério da Saúde e relatos de imprensa.

- **E1 semáforos** (moderada): semáforos apagados no apagão de 2023 em várias capitais (imprensa); aumento de
  acidentes não comprovado — desligamentos preventivos na Califórnia, 2019, tiveram ~7 % menos acidentes
  (CDC, stacks.cdc.gov/view/cdc/208743). O texto não afirma aumento de acidentes.
- **E2 rua escura** (forte): Chalfin et al. 2022, J. Quant. Criminology — iluminação em NY, −36 % de crimes noturnos ao
  ar livre; Doleac e Sanders 2015, REStat — luz reduz roubo na hora do pôr do sol; Imelda e Guo 2024 (Cidade do Cabo)
  — racionamento aumenta roubo e furto, não arrombamento; postes apagados em Chicago deslocam roubo para ruas vizinhas.
- **E3 saúde em casa** (forte): Casey et al. 2020, Curr Environ Health Rep (revisão de 50 estudos); Anderson e Bell 2012,
  Epidemiology (NY 2003, +25 % de mortes por doença); Dominianni et al. 2018 (internações respiratórias); FDA (insulina
  até 28 dias fora da geladeira entre 15 e 30 °C, varia por produto).
- **E12 monóxido de carbono** (forte): mortes oficiais de NY 2003 na maioria por CO; Texas 2021, geradores em mais da
  metade das mortes conhecidas por CO (Texas Tribune); Casey et al. 2020.
- **E4 celular** (moderada): FCC DIRS — no furacão Milton, 1.351 de 1.953 antenas fora por falta de energia; baterias
  duram horas (a exigência de 8 h da FCC foi derrubada).
- **E5 Pix e cartão** (fraca): sem estudo; só aparece com internet caída ou maquininhas fora (card Economia).
- **E6 metrô e elevador** (forte): NY 2003 (centenas de trens parados entre estações, resgates em elevadores); apagão
  BR 2023 (metrô parado ou atrasado em 5 capitais).
- **E7 postos** (moderada): furacão Sandy, ~60 % dos postos fechados em NJ e ~70 % em Long Island (AAA; EIA).
- **E8–E10 geladeira, freezer, comércio** (forte/moderada): CDC/USDA (4 h; freezer 48 h cheio, 24 h pela metade; descarte
  acima de 4 °C por mais de 2 h); Marx et al. 2006, AJPH — diarreia após o apagão de NY ligada a carne (OR 2,7) e frutos
  do mar.
- **E11 água** (forte): apagão BR 2023 (Embasa em todos os 367 municípios, Compesa com 80 % das unidades paradas);
  Cleveland e Detroit 2003 (ordem de ferver por queda de pressão).
- **K5 calor + queda** (moderada, simulação): Stone et al. 2023, Environ Sci Technol — onda de calor com apagão em Phoenix.
- **I2 avisos pela internet**, **C2 sem aviso**, **D2** (fracas): dedução ou relatos isolados.
- **C1 enchente** (forte): 58–63 % das mortes em enchente nos EUA dentro de veículos (CIRA/Colorado State 1996–2023;
  Han e Sharif 2021, Texas).
- **C2, C4, C5, C6 com aviso** (forte): riscos publicados pelo INMET por evento e severidade (modelo fixo; conferido em
  30 dias de CAP no WIS2, `wis2bra.inmet.gov.br`, out–nov/2026).
- **C3 leptospirose** (forte): Ministério da Saúde, NT 138/2022 — 1 a 30 dias após a exposição, em geral 5 a 14.
- **D1 ônibus recolhidos** (moderada): relatos de Natal 2023, Fortaleza 2018, Porto Velho 2025.
- **D3 noite** (moderada): Doleac e Sanders 2015.
- **G1 GPS errado** (moderada): EASA SIB 2022-02 (boletim de segurança sobre bloqueio e falsificação de GNSS, revisado
  desde 2022); em 10/2023 o exército de Israel anunciou o bloqueio de GPS no norte do país, e aplicativos de mapa
  passaram a mostrar usuários em Beirute ou no Cairo (imprensa). O efeito no chão depende da distância do bloqueador.
- **T1 greve** (forte): Anderson 2014, AER — greve de transporte em Los Angeles, +47 % de atraso nas vias expressas.
