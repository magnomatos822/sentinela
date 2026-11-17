# AGENTS.md — Sentinela

Monitor de situação (conectividade, tempo, avisos, tráfego aéreo, câmbio, saúde, desastres, notícias).
`backend/` FastAPI (Python 3.13), `frontend/` React + Vite + TS, `docker-compose.yml` sobe os dois.

## Princípio prioritário: a localização é a do usuário, em qualquer lugar do mundo

O Sentinela é acessado por usuários em qualquer país. **Tudo que depende de localização é calculado a
partir de onde o usuário está**, não de uma cidade fixa. Isso tem prioridade sobre qualquer outra decisão
de produto ou implementação.

Regras:

1. **Nunca fixe cidade, estado ou país no código.** Nada de "Fortaleza", "Ceará", coordenadas, fuso ou
   aeroporto embutidos em lógica, filtros ou textos. Valores do `.env` (`CASA_LAT`/`CASA_LON`) são só a
   reserva quando não há posição do navegador nem lugar escolhido; o painel chama isso de "posição aproximada" e nunca
   mostra ".env" ao usuário (é detalhe de instalação).
2. **A posição vem do navegador** (Geolocation API, pedida ao abrir: é o padrão) **ou de um lugar escolhido pelo
   usuário** ("ver outro lugar" na barra lateral: busca por texto em `/api/buscar-lugar`, `app/lugares.py`, Nominatim
   com cache de 30 dias e no máximo 1 consulta/s; o lugar e até 5 recentes ficam só no navegador). Com outro lugar
   escolhido, uma faixa no topo diz que não é a localização do usuário, e "desde sua última visita" é guardado por
   lugar. O ponto efetivo é enviado ao backend em cada requisição que dele depende (`lat`, `lon`). Rotas do backend que usam localização aceitam esses
   parâmetros e só caem no `.env` quando eles faltam. Lembre que o navegador só libera geolocalização em
   `https://` ou `localhost`.
3. **Fontes de dados: prefira cobertura global.** Uma fonte regional (ex.: INMET só cobre o Brasil; ETICE /
   Cinturão Digital só o Ceará; IODA por região) só é usada quando o usuário está dentro da cobertura
   dela. Fora da cobertura, o card diz explicitamente "fonte não cobre sua região" e, se existir, usa uma
   alternativa para aquela região — nunca mostra dado de outro lugar como se fosse local.
4. **Filtros por área usam geometria ou códigos, não texto.** Para saber se algo afeta o usuário, use o
   ponto dele contra polígonos/raios/códigos oficiais. Procurar o nome do lugar em texto livre gera falso
   positivo (já aconteceu: aviso de Goiás contado como do Ceará).
5. **Níveis (0/1/2 = constantes `VERDE`/`AMARELO`/`VERMELHO` no código; na tela, no ntfy e na página de crise: Normal / Atenção / Perigo, `ROTULO` em `config.py` e `tipos.ts`) refletem o risco para o local do usuário.** Algo distante pode
   aparecer como contexto, mas não muda o nível do card por estar no mesmo estado/país.
6. **Fuso, idioma e unidades** seguem a localização/navegador do usuário (fuso calculado a partir da
   posição; textos hoje em pt-BR).
7. **Privacidade:** arredonde coordenadas (~1 km, 2 casas decimais) antes de enviá-las a serviços de
   terceiros; não grave a posição do usuário no banco.
8. **Dados coletados periodicamente pelo backend** (thread de 15 min) são de um único ponto. O que precisa
   ser por usuário deve vir de rotas sob demanda com `lat`/`lon`, com cache por ponto arredondado.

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
  healthcheck), mar e costa (`/api/mar?lat&lon`, `app/mar.py`; embarcações AIS em `/api/embarcacoes?lat&lon`, `app/embarcacoes.py`: aisstream.io com `AISSTREAM_KEY`, uma conexão WebSocket contínua assina retângulos em volta dos pontos pedidos nos últimos 30 min — centro arredondado a 0,1° —, navios em memória por MMSI; informativo, socorro AIS 970/972/974 só destacado; cobertura de antenas voluntárias: em 11/2026 zero navios no Ceará, 35 em Santos em 3 min, e o painel diz "nenhum receptor cobre esta orla" em vez de lista vazia) e conectividade (`/api/conectividade?lat&lon`: a
  rede medida é a do servidor; a visão regional da IODA é o estado/província do usuário — polígono em
  `app/dados/regioes.json`, Natural Earth admin-1 com ISO 3166-2, casado com a IODA pelo `ne_region_id` = `diss_me`
  — e o país; o Cinturão Digital/ETICE só aparece com o ponto em `ETICE_COBERTURA` = `BR-CE`). `local.regiao(lat, lon)`
  dá o estado/província de qualquer ponto (limitação do dado: Fernando de Noronha vem como BR-RN). Cards por
  posição substituem o card do backend e o nível geral via `frontend/src/nivelLocal.ts` — use esse mecanismo
  para os próximos; `oculto: true` tira o card de quem ele não se aplica (ex.: mar no interior).
- Cards por contexto (`VETORES` em `coletores.py`, nesta ordem): Alertas oficiais · Tempo · Mar e costa ·
  Riscos naturais (sismos USGS, incêndios FIRMS — focos a ≤1,5 km agrupados em incêndio; amarelo só com incêndio a
  ≤10 km ou 5 no raio de 25 km; no Brasil soma as últimas 3 h do Painel do Fogo/SIPAM, BDQueimadas/~10 min sem
  chave, que também é a reserva de 24 h quando o FIRMS falha ou não tem chave; fora do Brasil, FIRMS só —,
  rios GloFAS, desastres GDACS perto = dentro da área ou ≤500 km; "no mundo" só
  eventos repentinos laranja/vermelhos, seca só no país do usuário; chuva observada pelas estações do Cemaden do
  município do usuário — só Brasil, a consulta sai só com a UF, estação sem leitura há > 3 h não conta, "-" = 0 mm,
  ≥ 60/100 mm em 24 h amarelo/vermelho; mapa em `componentes/MapaRiscos.tsx`; fonte sem ocorrência vira a linha
  "Sem ocorrência")
  · Saúde (integrada: "Hoje para sua saúde" = recomendações por regra fixa para todos/grupos sensíveis, cada uma com
  fonte e link ao card de origem; ar CAMS; calor/frio e UV vindos do cache de Tempo; fumaça = incêndio ≤25 km do
  cache de Riscos + PM2.5 ≥ 35; dengue/chikungunya/zika pelo InfoDengue por município — `local.municipio(lat, lon)`,
  malha IBGE em `app/dados/municipios.json`, só Brasil, fora diz "não cobre sua região"; influenza/VSR pela FluNet
  da OMS por país; medicamentos da rede municipal pelo BNAFAR/Hórus (API DATASUS, só Brasil; a base só lista o
  que há em estoque, então cada consulta grava um snapshot em `saude_estoque` no SQLite e o sinal é a queda de
  produtos distintos frente à posição guardada ≥ 3 semanas antes); surtos OMS; pólen só Europa; o UV detalhado
  fica em Tempo) · Conectividade e
  infraestrutura (clima espacial NOAA; "Serviços essenciais" no topo = quadro que junta energia, água, internet da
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
  só Brasil: energia = carga verificada × programada do ONS da UF — UFs sem série usam o subsistema — com alerta só
  para queda repentina frente à programada (apagão regional) e energia armazenada do subsistema; água = reservatórios
  do SAR/ANA a ≤ 100 km, camadas inteiras baixadas e filtradas no servidor, última cópia boa em `ana_sar.json` ao lado
  do banco porque o serviço às vezes volta vazio; combustível = resumo semanal da ANP — XLSX lido com a biblioteca padrão, links lidos da página porque o nome muda toda semana, município casado pelo nome oficial do IBGE + UF, senão o estado —, amarelo com alta ≥ 10 % de gasolina/diesel S10/GLP no período publicado; alimentos = IPCA "alimentação no domicílio" do IBGE/SIDRA da área medida do estado, senão Brasil, informativo; abastecimento perto = OpenStreetMap/Overpass em rota própria `/api/servicos-perto`, consulta numa thread porque o servidor público leva ~36 s e o nginx corta em 60 s, a rota responde `pendente` e o painel pergunta de novo em 20 s; vias = TomTom Traffic Incidents com `TOMTOM_KEY`, global, caixa de 10 km no ponto arredondado, a mesma ocorrência nos dois sentidos vira uma, amarelo só com alagamento ou 3+ interdições começadas nas últimas 6 h — as antigas, como obras, são contexto, porque em Fortaleza há ~25 permanentes; no navegador o nível do card soma rede + infraestrutura) · Tráfego aéreo · Economia (`/api/economia?lat&lon`, `app/economia.py`: cadeia mundo → país → cidade → casa; mundo = índice de alimentos da FAO e câmbio da moeda local (Frankfurter/BCE); país = safra do IBGE (LSPA, estimativa atual × safra final do ano anterior, feijão com 3 safras, quebra = queda ≥ 10 % num básico) e Banco Central (Selic, PTAX — no máximo 20 nos "últimos" —, IPCA 12 m, Focus); cidade = IPCA por item da área medida do estado; casa = orçamento digitado pelo usuário, guardado só no navegador, e meios de pagamento: status das maquininhas Mercado Pago, Pagar.me e Cielo — a Cloudflare é só informativa porque vive "parcialmente degradada" —, relatos de falha de Pix ou cartão na imprensa em 24 h — amarelo com 5 ou mais veículos distintos — e queda regional de internet ou energia; vermelho com 2 ou mais maquininhas fora e queda regional; estoques da CONAB declarados sem fonte) · Notícias (`/api/noticias?lat&lon`, `app/noticias.py`: sua cidade = busca do Google News pelo nome oficial do município — código IBGE → API de localidades — + UF, fora do Brasil o estado/província; seu país = manchetes da edição do Google News pelo código do país; mundo = feeds internacionais só com categoria de crise; categorias por palavra inteira com exclusões, mesma história em várias fontes agrupada; gráfico de 6 h só com a cidade, porque RSS guarda poucas horas; informativo, sempre VERDE — texto nunca decide risco). Um dado novo entra no
  card do seu contexto, não vira card próprio. Cards de blocos usam `ambiente.consultar(card, …, blocos,
  avaliar)` (blocos em paralelo, falha isolada, cache por ponto) e, no frontend, `componentes/blocosAmbiente.tsx`.
- Visão geral (`componentes/VisaoGeral.tsx`, lógica pura em `frontend/src/visao.ts`): monta-se no navegador a partir dos cards já calculados para a posição — briefing "por que este nível" com o que fazer, próximas 48 h (chuva forte, rajadas, calor, pico do ar, ressaca, maior preamar, avisos), matriz de domínios ordenada pela atenção, saúde das fontes e "desde sua última visita" (localStorage). Histórico de 7 dias em `/api/historico` (blocos de 3 h, leituras da coleta de 15 min): só existe para o ponto do `.env` e some com o usuário a > 25 km dele. Card novo que tenha motivos, eventos futuros ou fontes deve entrar em `visao.ts`.
- Tendências de 2 anos (M3, `/api/tendencias?lat&lon`, `app/tendencias.py`, informativo): chuva e temperatura mensais
  × normal 1991–2020 no ponto (Open-Meteo Arquivo/ERA5; a normal fica no disco sem prazo; "% do normal" só com normal
  ≥ 30 mm/mês — na estação seca, mm lado a lado), El Niño/La Niña (ONI da NOAA, efeito típico por macrorregião
  IBGE), dengue (InfoDengue, 104 semanas), energia armazenada (ONS), alimentos (IPCA); fontes sem histórico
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
- Gráficos de tempo usam `frontend/src/componentes/SerieTempo.tsx`: passado apagado, linha "agora", previsão
  viva, fuso do navegador. Janelas por tipo de dado: previsão = "agora + o que vem" (com contexto do passado);
  eventos = "o que aconteceu" (recente em destaque). Cards novos seguem o mesmo componente.
- Seletor de janela no topo (`frontend/src/janela.tsx`, `useJanela()`): Agora = só valores atuais e o que está
  ativo (sem gráficos); 24 h (padrão) e 7 dias = horizonte para trás e para frente, cortado no limite da fonte,
  com a janela real no título. O backend recebe `janela=24h|7d` (`JANELAS` em `config.py`). Avisos e aeronaves
  não dependem da janela (vigente/ao vivo).

### Cache e memória de crise (`backend/app/cache.py`)

- Todo dado que vem de fora passa por `cache.obter(chave, ttl, buscar, ...)` — não crie cache próprio no módulo. A
  chave é uma tupla cujo primeiro elemento é a fonte (aparece em `/api/cache`).
- Memória: LRU de `CACHE_MAX_MEMORIA` entradas. Disco (`disco=True`): SQLite em `/data/memoria.db` (WAL,
  `synchronous=FULL`, resiste a queda de energia), só valores que viram JSON — datas viram texto ISO; o que não vira
  JSON fica só na memória e o erro vai para o log, nunca derruba quem pediu.
- `velho_max` (segundos, `cache.SEMPRE` = sem prazo): com a fonte fora, devolve o último valor bom e a idade
  (`obter_meta`). `ttl_falha`: falha guardada, sem martelar a fonte. Uma busca por vez por chave. `agendar`: busca em
  segundo plano para fonte lenta (Overpass), a rota responde `pendente`.
- Em disco hoje: cards de `ambiente.consultar` — saúde, riscos, infraestrutura, notícias —, ANA (sem prazo,
  substituiu `ana_sar.json`), ANP, IPCA, nomes do IBGE, energia armazenada do ONS, regiões da IODA, nomes de AS e OSM, páginas do Observatório municipal (painel de calor, estações, holograma, ocorrências, recursos hídricos; `velho_max` de 12 h).
  Só memória: avisos (aviso velho engana), carga do ONS, TomTom, Cemaden, notícias por feed (o card inteiro
  vai ao disco).
- Memória de crise: se todas as fontes de um card caem, `consultar` devolve o último card bom com `velho_de`, e o
  painel avisa a data e a idade (`MemoriaCrise` em `Setor.tsx`).
- Réplicas (M2, `backup/` e `backup/README.md` com a restauração): o container `litestream` replica `memoria.db` e
  `sentinela.db` em tempo real para `HD_EXTERNO_DIR` (sem ele, `backup/replica-local`, no mesmo disco); o container
  `rclone` espelha essa pasta, criptografada (remote `sentinela-cripto`), para o Google Drive a cada
  `DRIVE_INTERVALO_S`. Só sincroniza com o arquivo-marca `SENTINELA_REPLICA` na pasta — HD desconectado nunca apaga o
  Drive — e com `--max-delete`. O estado aparece em `/api/backup` e no rodapé da Visão geral. Credenciais em
  `backup/rclone/`, fora do git.
- Página de crise (F1, grátis e sem cartão): `/api/relatorio-crise` monta o retrato da casa (`app/crise.py`, o ponto do `.env`: avisos, motivos, saúde, serviços essenciais, onde se abastecer, tempo, marés, notícias de crise e telefones de emergência) e cifra com `CRISE_SENHA` (AES-256-GCM, PBKDF2-SHA256 com 600 mil iterações); o container `publicador` (`crise/`) publica a página estática `crise/public` (decifra no navegador com WebCrypto e funciona offline via service worker) no Firebase Hosting a cada `CRISE_INTERVALO_S`; o estado aparece em `/api/backup` (`pagina`). Nada vindo dos dados vira HTML na página. - Offline no aparelho (M4): o painel é PWA (`frontend/public/sw.js`, `manifest.webmanifest`); o service worker guarda o app e as últimas respostas de `GET /api/*` e, sem servidor, devolve a cópia com `X-Sentinela-Offline` — o painel mostra "Sem conexão… dados guardados neste aparelho (de HH:MM)" (`useOffline` em `api.ts`). Peças do mapa Esri não são guardadas (termos de uso). Service worker só funciona em https ou localhost: celular pela rede local em http não fica offline (use a página de crise do Firebase, que é https).
- Modo Rua (R1, fora de casa: blecaute, greve de transporte, anoitecer longe de casa): página estática em JS puro
  `crise/public/rua/` (Firebase `https://<projeto>.web.app/rua/`, com GPS e offline; local em `/crise/rua/`, nginx com
  `crise/public` montado e `/crise/retrato.json` → `/api/relatorio-crise`). Lê a parte `rua` do retrato cifrado
  (`app/rua.py`: `casa` exata só dentro do pacote, `diagnostico` por regra fixa — energia ONS + internet IODA = "provável
  apagão regional", avisos que atingem a casa, notícias de crise da cidade em 12 h, nova categoria `transporte` que só
  vale para a cidade (`SO_LOCAL`), chuva ≥ 10 mm/h em 3 h — e `pontos` seguros do OSM a 15 km da casa: polícia, bombeiros,
  hospital, clínica, farmácia, posto, estação, terminal; Overpass por caixa + regex, ~50 s, em segundo plano, disco sem
  prazo). No aparelho (`rua/logica.js`, testado em `frontend/src/rua.test.js`): distância e seta até a casa (bússola
  opcional), pôr do sol por fórmula (±3 min do Open-Meteo, sem rede), tempo a pé × escurecer, pontos mais perto (um de
  cada tipo a ≤ 5 km, duplicados ponto/área removidos), SMS "estou bem / preciso de ajuda" com a posição (4 casas, para a
  família), telefones de emergência, guias offline (`rua/guias.js`; no contexto rural, "Longe da cidade" (`acesso_rural`) vem primeiro e anoitecer/sem_sinal usam
  os passos `rural` — `passosDe`/`ordemPara`; na cidade o guia rural fica no fim). Longe da casa (> 13 km) e com rede, busca pontos no
  Overpass com a área arredondada. A posição atual não vai ao servidor. Sal da criptografia fixo por instalação
  (`crise_sal` ao lado do banco): o celular pode "lembrar" a chave derivada (CryptoKey não exportável em IndexedDB), não a
  senha. Vigia na nuvem (R2): `.github/workflows/vigia.yml` roda `python -m app.vigia` no GitHub Actions a cada 30 min
  (`app/vigia.py`: energia, IODA, avisos, notícias da cidade e chuva no ponto da casa → `rua.diagnostico`), cifra com
  `CRISE_SENHA` + `CRISE_SAL` (o mesmo sal de `/data/crise_sal`, que tem prioridade em `crise.sal_da_instalacao`) e publica
  `vigia.json` num segundo site do Firebase (`vigia/firebase.json`, CORS liberado: o conteúdo é cifrado). `VIGIA_SITE` no
  `.env` põe `vigia_url` no pacote e libera o endereço no CSP da página (`crise/publicar.sh`); a página usa o diagnóstico
  mais novo entre casa e vigia (`escolherDiagnostico`) e guarda a última cópia cifrada no aparelho. Configuração em
  `backup/README.md`.
- Interface do Modo Rua (11/2026, "situação primeiro"): um app só em `crise/public/rua/index.html` com abas pelo endereço
  (`#agora` `#perto` `#viagem` `#guias` `#sos` `#ajustes`), SOS como botão
  central da barra de abas e ⚙ para ajustes (visual de 11/2026: painel único de indicadores com divisórias, listas
  agrupadas com selo colorido por tipo de ponto, números tabulares). `rua.js` = dados (pacote, chave lembrada, vigia, Overpass), `telas.js` = desenho de cada aba a partir
  do estado (funções puras, testes em `frontend/src/ruaTelas.test.js`), `app.js` = efeitos (senha, GPS, bússola,
  navegação por ruas em `navegacao.js` (a pé/carro, rota vetorial offline, instruções, voz e recálculo), ações por
  `data-acao`; não redesenha enquanto um campo está em uso), `icones.js` = ícones SVG montados
  pelo DOM. Agora: faixa Normal/Atenção/Perigo (cor + ícone + palavra) com frase e uma ação, detalhes e fontes só em
  "por quê?", 4 blocos (escurece, casa, saúde/polícia mais perto, internet e idade dos dados). Tema claro de alto
  contraste ou grafite seguindo o celular, `data-tema` fixa (ajustes). Configuração (casa, contatos, bússola, tema,
  esquecer senha) fica fora da tela de crise.
- Viagem de carro (R3, aba `#viagem` do Modo Rua — `viagem-ui.js: montarViagem` —, sem senha: só fontes públicas e o GPS): planeja com internet e
  guarda o plano no aparelho (`localStorage`) para a estrada sem sinal. Fontes chamadas pelo navegador, todas com CORS:
  Nominatim (só o texto digitado), OSRM com Valhalla de reserva (origem arredondada a 2 casas), Open-Meteo multi-ponto
  na hora de passagem (pontos a cada `passoPara(km)` ≥ 30 km, no máximo 40; chuva ≥ 10 mm/h, rajada ≥ 60 km/h,
  visibilidade < 1 km, trovoada), INMET com polígono × rota na janela de validade (fora do retângulo do Brasil: "fonte não
  cobre"), Overpass por pequenos raios a cada 5 km, em lotes de até ~50 km, com cache local por área válido por 7 dias, uma repetição curta e espelho
  (`overpass.kumi.systems`) quando o servidor público está lotado; áreas novas ou vencidas são consultadas, e, se ambas as fontes falharem, usa busca limitada do Nominatim por tipo. Trecho cuja consulta falhou fica "não conferido" e nunca entra em "km sem posto"
  (`maiorTrechoSem(..., falhas)`). Escuro na estrada pelo pôr do sol calculado no aparelho, com "saia X min antes".
  Na estrada: km percorrido (ponto mais perto da linha de 1 km), próximo posto/hospital/polícia à frente, alertas adiante,
  SMS de saída. Com GPS, o painel "Na estrada" fica no topo do plano (`painelEstrada`/`mapaEstrada` em `viagem-ui.js`):
  quanto falta, mapa vetorial offline da linha girado no sentido da viagem (frente para cima, N no anel), barra com postos,
  hospitais e alertas, próximos apoios com distância e aviso grande fora da rota; tela mantida acesa (Wake Lock) com plano
  e GPS na aba. O redesenho a cada leitura do GPS preserva os detalhes abertos. A linha à frente é pintada por risco
  (`riscoPorKm` em `viagem.js`: trechos de tempo e avisos; noite pela hora de passagem em cada km, tracejada). "Perfil da
  viagem" (`perfilViagem`, SVG): eixo km + hora de passagem, chuva e rajada por amostra (`tempo.serie`, gravada por
  `tempoNaRota`; planos antigos mostram só os trechos), luz, alertas, postos/hospitais e trecho sem posto. Instruções do
  OSRM traduzidas por `textoManobra` (`navegacao.js`); o Valhalla é pedido em pt-BR.
  **Modo a pé** (11/2026): exceção à regra 7 decidida pelo usuário — na rota a pé e na de carro (inclusive no recálculo) a
  origem vai ao Valhalla/OSRM com 3 casas (~100 m), porque com ~1 km a rota começava em outra rua e as primeiras manobras
  não batiam. Linha a cada 50 m, manobras do Valhalla
  (`lerRota` → `plano.passos` com km, rua e tipo; `grausManobra` para a seta), previsão em até ~9 pontos com sensação
  térmica e UV (calor = mesmos limites do card Tempo, 41/46 °C; conselho de água/sombra a partir de 32 °C ou UV ≥ 8).
  Painel "A caminho" (`painelCaminhada`): minutos que faltam, aviso de escuro antes de chegar, próxima manobra ("Em 50 m,
  vire…"), mapa de quarteirão (≤ 600 m à frente, ruas das manobras, escala de 100 m) girado pela bússola quando ligada
  (`extra.direcao`; senão, sentido do trajeto e botão para ligar), fora do trajeto a mais de `FORA_A_PE_KM` (150 m).
  Apoios de pedestre (`apoiosAPe`): farmácia, polícia, saúde e transporte — pontos do pacote do aparelho a até
  `PERTO_A_PE_KM` (300 m) + hospital/polícia do Overpass a até 1 km; posto não entra. "Passo a passo pelas ruas" (feito,
  atual) e "Perfil da caminhada" (chuva, calor, luz, alertas, apoios). Alertas a pé dizem "a 800 m do início", não "km".
  **Modo dirigindo** (carro, 11/2026; etapas: 1 dados de manobra, 2 tela, 3 voz — feitas; 4 escuro automático e
  referências — pendente). Base: diretriz de distração da NHTSA (olhada ≤ 2 s, tarefa ≤ 12 s), ISO 15008 (texto ~20′ de
  arco ≈ 24 px a 65 cm), esquema Android Auto/CarPlay (manobra no topo, mapa girado, faixa de chegada; o resto só parado).
  Voz (etapa 3, 17/11/2026): `anuncioVoz` em `viagem.js` (pura, testada) decide o que falar — cada manobra duas vezes,
  ~25 s antes (distância pela velocidade, 150–500 m) e ~6 s antes (40–100 m); "leves" e a saída não falam, a chegada sim;
  recalculo (km da manobra muda > 50 m) recomeça o anúncio. O efeito é `estado.falar` (speechSynthesis pt-BR, cancela a
  fala anterior), chamado pelo `desenhar` da Viagem só com o modo dirigindo ativo; botão "Voz/Mudo" na barra
  (`data-acao="voz-dirigindo"`, lembrado em `rua-voz-dirigindo`; ligar fala "Voz ativada" — iOS só libera áudio após gesto).
  O plano de carro pede `steps=true` ao OSRM e grava `plano.passos` (`passosDoOsrm`: km, texto curto de `textoManobra`,
  `via` em placa, `graus` da seta, `leve` = troca de nome/siga em frente, que não vira cartão; Valhalla com o mesmo
  formato). `modoDirigindo` entra ≥ 15 km/h e sai após 20 s < 5 km/h; o toque em "Modo dirigindo"/"Ver plano" vale até o
  automático mudar; nunca a pé. Tela (`painelDirigindo`, tela cheia, `body.dirigindo-ativo` esconde cabeçalho e abas):
  manobra + placa, "Depois:" se a seguinte vem em ≤ 1 km, mapa com `alcanceDirigindo` (velocidade/20 km, 0,8–8 km, mais
  perto da manobra), faixa chegada/faltam/tempo, no máximo um alerta (≤ 30 km), SOS e "Ver plano". Velocidade em `app.js`
  (`coords.speed` ou derivada; leitura com mais de 30 s não vale) e GPS preciso (`maximumAge` 1 s, alta precisão) só com a
  aba Viagem aberta — o GPS geral continua econômico (1 min).
  Correção após teste real dirigindo (11/2026): `progresso` projeta a posição sobre os segmentos (km contínuo; antes
  saltava de ponto em ponto da linha de 1 km); a linha guardada é o traçado real do serviço (`linhaDaRota`: Douglas-Peucker
  a 3 m, pontos extras só em retas > 500 m de carro / 50 m a pé, no máximo 8000 pontos) — a reamostragem a cada 100 m
  descartava vértices e cortava esquinas na diagonal (o OSRM devolve ~24 pontos/km; a cópia em `teste/viagem/osrm.json`
  tem só ~2/km); `linhaGrossa` (1 km) serve às consultas pesadas; `pontoNaLinha` interpola entre vértices; "fora da rota" de carro a `FORA_CARRO_KM` (300 m); recálculo automático
  (fora por 8 s, com internet, um a cada 30 s) e `reancorar` leva tempo, avisos, escuro e postos para o km da rota nova sem
  rede; ícone por forma de manobra (`formaManobra`, `m-*` em `icones.js`). Mapa com ruas no modo dirigindo
  (`mapa-vivo.js`): MapLibre GL 4.7.1 (build CSP, worker de arquivo próprio, conferido contra o pacote do npm) em
  `rua/vendor/maplibre/` — fora do `manifesto.json`, então só baixa no celular de quem usa — com o estilo `liberty` da OpenFreeMap
  dia e noite (o `dark` deles é escuro demais para dirigir: água rgb(27,27,29) em fundo rgb(12,12,12)); à noite a paleta
  `coresNoite` recolore o Liberty — fundo grafite, água azul, rodovias âmbar, avenidas claras, ruas com contraste ≥ 3,5:1,
  nomes claros com halo, padrões de imagem quase transparentes — guardando as cores originais para voltar ao dia (sem chave; o servidor de peças vê a área do mapa, aceito pelo usuário para dirigir e andar);
  elemento fixo fora do que é redesenhado, câmera girada no sentido da rota, inclinada 45°, zoom de `alcanceDirigindo`
  (`zoomPara`), prédios 3D escondidos, rota pintada por risco acima das ruas e abaixo dos nomes; sem internet, sem WebGL
  ou com erro, usa `mapaEstrada`. CSP do Firebase e do nginx liberam `tiles.openfreemap.org`. A pé ainda usa o desenho
  vetorial. Bússola (11/2026, seta torta no iPhone): `direcaoDoSensor` soma o ângulo da tela também ao
  `webkitCompassHeading` (iPhone deitado vira a página para paisagem = 90° de erro); `AbsoluteOrientationSensor` com
  `referenceFrame: "screen"`; toda leitura de bússola é magnética e recebe a declinação local do World Magnetic Model 2025
  (`rua/wmm.js`, coeficientes oficiais embutidos, conferido contra pygeomag em `frontend/src/wmm.test.js`; Fortaleza ≈ −20°,
  vale até 2030 — trocar pelo WMM2030 então); o rumo do GPS já é verdadeiro. Nota de teste: o Firefox sem tela não captura WebGL; para ver o mapa numa captura, copie o canvas com
  `preserveDrawingBuffer` para uma imagem. Lógica pura em `rua/viagem.js` (testes em `frontend/src/viagem.test.js` com respostas reais salvas em
  `frontend/src/teste/viagem/`). Fora do escopo por exigirem chave numa página pública: TomTom (interdições) e FIRMS.
- Economia de dados (fase T; o Firebase grátis transfere 360 MB/dia e o celular pode estar em dados móveis): o
  publicador manda `estado.bin` (~4 KB, muda a cada 15 min) e `pontos.bin` (~21 KB, semanal), formato v2 de
  `crise.cifrar_v2` (gzip → AES-256-GCM, binário: `SNT2` | iterações | sal | iv | cifra), vindos de
  `/api/publicacao/{nome}`; antes era um `retrato.json` de 189 KB a cada abertura. `crise.publicavel` repete os mesmos
  bytes quando o conteúdo não mudou (memória), então o ETag não muda e, com `Cache-Control: public, max-age=0,
  must-revalidate, s-maxage=86400` (a CDN guarda, o deploy limpa), o celular recebe 304 sem corpo — com `no-cache` a CDN
  do Firebase não guarda e nunca responde 304. `crise/publicar.sh` gera `manifesto.json` (hash de cada arquivo) e o
  service worker (`crise/public/sw.js`) baixa só os arquivos cujo hash mudou; dados vão rede-primeiro com revalidação e
  cópia offline. Atualização no aparelho (11/2026): antes a versão nova só aparecia na abertura seguinte e, no iPhone com o
  app na tela inicial (que volta da suspensão sem recarregar), parecia nunca atualizar. Agora o `sw.js` faz uma
  sincronização por vez, grava quando trouxe arquivos novos (`__mudou_em__`, só se havia versão anterior), responde à
  mensagem `sincronizar` e, ao ativar uma versão nova, recarrega as páginas abertas menos a de `#viagem`; `atualizar.js`
  (importado pelos dois `inicio.js`) pergunta ao abrir, ao voltar para a frente e na troca de service worker, e recarrega se
  os arquivos mudaram depois que a página abriu — nunca dirigindo nem com campo em uso, nunca duas vezes em 60 s.
  Decifragem no aparelho em `crise/public/cofre.js` (v2 e v1; `DecompressionStream`). Tamanhos publicados
  aparecem no rodapé da Visão geral (`tamanhos` em `/api/backup`). O vigia publica pela API REST do Hosting em Python
  (`app/firebase_hosting.py`: JWT da conta de serviço, populateFiles, envio só do hash novo, finalize, release), sem Node.
  Regra para o mapa offline (R4b): nunca baixar sozinho; perguntar e avisar em dados móveis/economia de dados
  (`navigator.connection`); conferir `mapa/info.json` (~200 B) antes de oferecer atualização (mais de 3 meses ou a pedido).
  `/api/relatorio-crise` (v1) continua para o kit do pendrive.
- Kit do pendrive: `./kit-crise.sh <pasta>` grava cópias consistentes dos dois bancos (backup do SQLite + integrity_check), a página de crise com o retrato embutido em `retrato.js` (abre por `file://`, sem internet), RESTAURAR.md, LEIA-ME.txt e SHA256SUMS.
- Tempo e mar também vão ao disco (memória de crise com `velho_de`); as datas voltam a ser `datetime` na leitura (`util.reidratar_datas`), porque outros módulos fazem conta com elas.
- Nos testes, `conftest` limpa a memória a cada teste e o disco já é um arquivo novo (`DB_PATH` temporário); para
  "reiniciar" no meio de um teste use `cache.limpar()`, e para zerar tudo `cache.limpar(disco=True)`.

### Contas e acesso de fora (U1 de 4, família e amigos)

- Toda a API exige login (middleware em `api.py`), salvo `LIVRES` (healthcheck, entrar, eu, sair) e
  `/api/conta/convite/*`; uma varredura em `tests/test_contas.py` garante que rota nova nasce protegida. `ADMIN`
  (coleta forçada, cache, backup, retrato, publicação, convites, usuários) é só do administrador. `INTERNOS`
  (retrato e publicação) aceitam o cabeçalho `X-Sentinela-Interno` = `SENTINELA_INTERNO` do `.env` (publicador e
  `kit-crise.sh`). POST/DELETE com `Origin` de outro host recebem 403 (CSRF).
- `app/contas.py`: convites de uso único (7 dias; no banco só o hash do token), senha em `scrypt`, sessão em cookie
  `HttpOnly`/`SameSite=Lax`/`Secure` em https ou `*.ts.net` (30 dias, no banco só o hash), bloqueio de 15 min após
  10 erros por login/IP, mesmo erro para login inexistente e senha errada. Primeiro administrador:
  `docker compose exec backend python -m app.contas primeiro-admin` (só sem usuários).
- Frontend: `src/conta.tsx` (barreira em `App`, `/convite/<token>`, Pessoas em `#pessoas` só para admin, Sair na
  lateral); 401 em qualquer consulta dispara `EVENTO_SESSAO` e volta à tela de entrar; o service worker nunca guarda
  `/api/conta/*` e sair apaga as cópias da API do aparelho.
- Acesso de fora: Tailscale Funnel (`docker compose --profile publico up -d`, `publico/funnel.json`, `TS_AUTHKEY`),
  endereço fixo `https://<TS_NOME>.<rede>.ts.net` sem domínio; `SENTINELA_URL` monta os links de convite.
- Nos testes, `conftest` desliga o login (`config.EXIGIR_LOGIN = False`); os testes de contas ligam.
- Casa por pessoa (U2, `app/casas.py`): uma casa por conta, ponto cifrado (AES-256-GCM, associado ao id da conta) com
  `CASAS_CHAVE` do `.env`, que não vai nas réplicas — perdê-la obriga a recadastrar as casas. Rotas `GET/PUT/DELETE
  /api/conta/casa` só da própria conta (não existe rota para ver a casa de outra pessoa). Ciclo de casas em thread a cada
  `CASAS_INTERVALO_MIN` (30 min, cota grátis do TomTom): nível de cada contexto pelas mesmas funções por ponto do painel
  (`niveis_do_ponto`, cache por ponto) em `historico_casa` (30 dias); `/api/historico` devolve o da casa de quem está
  logado. O ciclo de 15 min do `.env` continua (card-base, aeronaves, rede), mas nunca preenche a casa de uma conta.
  Cada pessoa indica a própria casa; mudar de casa apaga o histórico antigo; remover a pessoa apaga casa e
  histórico. Painel: "Minha casa" na lateral (busca ou "estou em casa agora"); sem GPS nem lugar, o ponto efetivo é a
  casa (`fonte: "casa"`); "ver minha casa" usa o lugar com `casa: true` e a faixa diz "Vendo sua casa".
- Regra 7 (privacidade), com contas: a casa que a pessoa cadastra fica gravada cifrada porque a coleta precisa dela; a
  posição do GPS continua nunca sendo gravada.
- Alertas por pessoa (U3, `app/alertas.py`): tópico ntfy próprio e aleatório por conta (tabela `alertas`, trocável),
  disparado pelo ciclo de casas só quando o nível geral da casa sobe até o mínimo escolhido (amarelo ou vermelho) e uma
  vez quando volta ao normal. A mensagem passa pelo ntfy.sh público: só o nome da casa, o nível e os contextos — nunca
  coordenadas, endereço ou texto de fonte. Título em RFC 2047 (acentos). Rotas `GET/POST /api/conta/alertas` (ações
  ativar, desativar, trocar, mínimo, teste), só da própria conta; página `#alertas` no painel. O `NTFY_TOPIC` global
  do `.env` continua avisando o ponto do ciclo de 15 min. Nos testes, `conftest` bloqueia envio real (`enviar_fn`).
- Página de crise e Modo Rua por pessoa (U4, `app/pacotes.py`): o navegador gera um par ECDH P-256 (`src/modoRua.tsx`,
  página `#modo-rua`) e cifra a privada com a senha da conta (PBKDF2-SHA256 600 mil + AES-GCM); o servidor guarda a
  pública e a privada já cifrada (tabela `pacotes`) e não conhece a senha. A ativação acontece **no login**
  (`ativarSePreciso` em `modoRua.tsx`, chamado por `Entrar`/`AceitarConvite` com a senha ainda na mão: confere
  `/api/conta/modo-rua` e, se não configurado, gera o par e envia — silencioso, não atrapalha o login), para o card
  `#modo-rua` nunca pedir a senha de novo; o campo manual só aparece em sessão restaurada por cookie antes da primeira
  ativação (a senha não fica gravada em lugar nenhum: só em memória até o primeiro reload). O ciclo de casas monta o pacote de cada pessoa
  com casa e chave (`crise.montar` no ponto da casa, separado em estado/pontos) no formato v3: `SNT3` | pública efêmera
  (65) | iv | AES-GCM(gzip(JSON)), chave = HKDF-SHA256(ECDH, sal = pública efêmera, info `sentinela-v3`); conteúdo igual
  repete os bytes (304). Publicação: `/api/publicacao/usuarios.tar` (publicador, chave interna) → Firebase
  `/u/<id_publico>/{estado.bin, pontos.bin, chave.json}`; local `/crise/u/...` → `/api/pacote/{id}/{arquivo}`, só para o
  dono (outra pessoa recebe 404) ou o publicador. No celular, `cofre.js` (`abrirChaveV3`, v3 em `abrir`) e
  `rua/app.js` (`idPessoal`: `?u=<id>` fica no aparelho e sai do endereço; chave lembrada por `u:<id>`). Interoperabilidade
  Python↔navegador testada com fixture gerada pelo backend (`frontend/src/teste/v3/`, `v3.test.js`). O pacote da casa
  do servidor (`CRISE_SENHA`, v2) e o kit do pendrive continuam. Pendente (U4b): vigia na nuvem por pessoa.

### Como um card obtém a localização

- Frontend: `useLocal()` (`frontend/src/localizacao.tsx`) dentro do `<ProvedorLocalizacao>` que envolve o
  painel. Dá `ponto` (lugar escolhido, senão posição do navegador, senão `null` = reserva do servidor), `fonte`
  (`lugar` | `navegador` | `servidor`), `lugar`, `recentes`, `escolherLugar`, `voltarParaMinha`, `local` (ponto efetivo + país,
  resolvido pelo backend) e as ações de usar/desligar o navegador. Não crie outro pedido de geolocalização.
- Backend: `GET /api/local?lat&lon` devolve o país (`app/local.py`, fronteiras Natural Earth 1:50m em
  `app/dados/paises.json`, sem serviço externo). Ilhas muito pequenas (ex.: Fernando de Noronha) ficam
  fora do contorno e voltam sem país.

## Backlog registrado pelo usuário (prioridade alta)

- **Rede de saúde (SUS) sob pressão, com antecedência.** O usuário quer ver no card Saúde sinais de colapso da
  rede (leitos, SRAG, filas, epidemias como a covid) a tempo de se preparar. Feito (11/2026): estoque de
  medicamentos da rede municipal (BNAFAR/Hórus). Levantamento das demais fontes (11/11/2026): InfoGripe/Fiocruz
  (nível de alerta semanal de SRAG — a melhor fonte) não respondia do ambiente do usuário (timeout em todos os hosts
  da Fiocruz; o InfoDengue, em outro provedor, responde); SRAG/SIVEP pela API DATASUS devolve 502 em qualquer
  filtro de mês recente; `cnes-leitos` vem incompleto nas competências recentes (1 linha por hospital) e o
  registro de ocupação covid parou em 2021–22 — não usar sem reavaliar. Não existe ocupação de leitos pública
  nacional em tempo real. Pendente: SRAG quando InfoGripe ou SIVEP estiverem acessíveis. Regra: dizer o atraso de
  cada fonte e "fonte não cobre sua região" fora do Brasil.
- **Infraestrutura da cidade em crise (dentro de Conectividade e infraestrutura).** Transporte público, remédios,
  abastecimento (supermercados, água, energia, combustível), serviços essenciais; por posição, fonte e atraso
  explícitos. Feito (11/2026): energia (ONS), água (ANA/SAR), quadro de serviços essenciais, chuva (Cemaden, em
  Riscos), combustível (ANP), preço dos alimentos (IBGE) e supermercados/farmácias/postos/hospitais perto (OSM — onde ficam, não se estão abertos). Levantamento de 11/11/2026 do que ainda não tem fonte utilizável: **estoques de alimentos** (CONAB publica
  só PDF mensal, o último de 07/2025; `consultaweb`/`dados.conab` sem resposta — preço de alimento como sinal indireto
  fica para o card Economia); **IBAMA/Siema** (WFS do GeoServer 404, dataset parado em 07/2024); **alertas da Defesa
  Civil** e **FUNCEME** (sem API pública que responda); **transporte** (GTFS estático trimestral; ônibus ao vivo só com token em SP/SPTrans ou no Rio; Etufor não responde; vias interditadas, alagamentos e acidentes: feito pela TomTom em 12/11/2026; catálogo ONTL/INFRASA com 293 bases e API pública com CORS: praças de pedágio da ANTT já embutidas no Modo Rua de carro — `rua/dados/pedagios.json`, 205 praças ativas em 13 UFs, sem tarifa; radares (id 846) candidatos às referências da etapa 4; ferrovias/portos/frota são referência geográfica/estatística); **estoque/funcionamento de supermercados** (sem fonte pública). Também disponível e ainda não usado: série histórica diária
  por reservatório no web service da ANA (`sarws.ana.gov.br/SarWebService.asmx/DadosHistoricosNordeste`, sem
  coordenadas — casar pelo código com a camada do SAR) para tendência de 30 dias; focos de calor do INPE a cada
  10 min (`dataserver-coids.inpe.br/queimadas/.../focos/csv/10min/`) como reserva do FIRMS.

## Testes

```bash
cd backend && ../.venv/bin/python -m pytest      # sem rede: fontes externas são simuladas
cd frontend && npm test && npm run build          # build roda tsc
docker compose up -d --build                      # http://localhost:8080
```
