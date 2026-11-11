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
   reserva quando o navegador não fornece a posição.
2. **A posição vem do navegador** (Geolocation API, com permissão do usuário) e é enviada ao backend em
   cada requisição que dela depende (`lat`, `lon`). Rotas do backend que usam localização aceitam esses
   parâmetros e só caem no `.env` quando eles faltam. Lembre que o navegador só libera geolocalização em
   `https://` ou `localhost`.
3. **Fontes de dados: prefira cobertura global.** Uma fonte regional (ex.: INMET só cobre o Brasil; ETICE /
   Cinturão Digital só o Ceará; IODA por região) só é usada quando o usuário está dentro da cobertura
   dela. Fora da cobertura, o card diz explicitamente "fonte não cobre sua região" e, se existir, usa uma
   alternativa para aquela região — nunca mostra dado de outro lugar como se fosse local.
4. **Filtros por área usam geometria ou códigos, não texto.** Para saber se algo afeta o usuário, use o
   ponto dele contra polígonos/raios/códigos oficiais. Procurar o nome do lugar em texto livre gera falso
   positivo (já aconteceu: aviso de Goiás contado como do Ceará).
5. **Níveis (VERDE/AMARELO/VERMELHO) refletem o risco para o local do usuário.** Algo distante pode
   aparecer como contexto, mas não muda o nível do card por estar no mesmo estado/país.
6. **Fuso, idioma e unidades** seguem a localização/navegador do usuário (fuso calculado a partir da
   posição; textos hoje em pt-BR).
7. **Privacidade:** arredonde coordenadas (~1 km, 2 casas decimais) antes de enviá-las a serviços de
   terceiros; não grave a posição do usuário no banco.
8. **Dados coletados periodicamente pelo backend** (thread de 15 min) são de um único ponto. O que precisa
   ser por usuário deve vir de rotas sob demanda com `lat`/`lon`, com cache por ponto arredondado.

### Dívida atual (código ainda preso a Fortaleza) — migrar ao tocar em cada parte

- `backend/app/config.py`: `LAT`/`LON`, `FUSO` (UTC−3 fixo), `AEROPORTO` (SBFZ), `TERMOS_LOCAIS`,
  `FEEDS` marcados como locais (G1 Ceará).
- `backend/app/coletores.py`: notícias com termos locais fixos.
- Já segue o princípio: barra lateral (país e posição do usuário, fuso do navegador), mapa de aeronaves
  (`/api/aeronaves?lat&lon`) e avisos meteorológicos (`/api/avisos?lat&lon`, `app/avisos.py`: INMET no
  Brasil, NWS nos EUA, agregador CAP da WMO nos demais; "atinge você" por polígono; o nível do card e o
  nível geral no navegador são recalculados para a posição do usuário), tempo (`/api/tempo?lat&lon`,
  `app/tempo.py`: Open-Meteo Forecast com `timezone=auto`, agora + séries + 7 dias + UV; nível nas próximas 48 h
  com chuva, neve, rajada, calor, frio extremo e granizo), riscos naturais
  (`/api/riscos?lat&lon`, `app/riscos.py`), saúde (`/api/saude-local?lat&lon`, `app/saude.py`; `/api/saude` é o
  healthcheck), mar e costa (`/api/mar?lat&lon`, `app/mar.py`) e conectividade (`/api/conectividade?lat&lon`: a
  rede medida é a do servidor; a visão regional da IODA é o estado/província do usuário — polígono em
  `app/dados/regioes.json`, Natural Earth admin-1 com ISO 3166-2, casado com a IODA pelo `ne_region_id` = `diss_me`
  — e o país; o Cinturão Digital/ETICE só aparece com o ponto em `ETICE_COBERTURA` = `BR-CE`). `local.regiao(lat, lon)`
  dá o estado/província de qualquer ponto (limitação do dado: Fernando de Noronha vem como BR-RN). Cards por
  posição substituem o card do backend e o nível geral via `frontend/src/nivelLocal.ts` — use esse mecanismo
  para os próximos; `oculto: true` tira o card de quem ele não se aplica (ex.: mar no interior).
- Cards por contexto (`VETORES` em `coletores.py`, nesta ordem): Alertas oficiais · Tempo · Mar e costa ·
  Riscos naturais (sismos USGS, incêndios FIRMS — focos a ≤1,5 km agrupados em incêndio; amarelo só com incêndio a
  ≤10 km ou 5 no raio de 25 km —, rios GloFAS, desastres GDACS perto = dentro da área ou ≤500 km; "no mundo" só
  eventos repentinos laranja/vermelhos, seca só no país do usuário; mapa em `componentes/MapaRiscos.tsx`; fonte sem
  ocorrência vira a linha "Sem ocorrência")
  · Saúde (integrada: "Hoje para sua saúde" = recomendações por regra fixa para todos/grupos sensíveis, cada uma com
  fonte e link ao card de origem; ar CAMS; calor/frio e UV vindos do cache de Tempo; fumaça = incêndio ≤25 km do
  cache de Riscos + PM2.5 ≥ 35; dengue/chikungunya/zika pelo InfoDengue por município — `local.municipio(lat, lon)`,
  malha IBGE em `app/dados/municipios.json`, só Brasil, fora diz "não cobre sua região"; influenza/VSR pela FluNet
  da OMS por país; surtos OMS; pólen só Europa; o UV detalhado fica em Tempo) · Conectividade e
  infraestrutura (inclui clima espacial NOAA) · Tráfego aéreo · Economia · Notícias. Um dado novo entra no
  card do seu contexto, não vira card próprio. Cards de blocos usam `ambiente.consultar(card, …, blocos,
  avaliar)` (blocos em paralelo, falha isolada, cache por ponto) e, no frontend, `componentes/blocosAmbiente.tsx`.
- Gráficos de tempo usam `frontend/src/componentes/SerieTempo.tsx`: passado apagado, linha "agora", previsão
  viva, fuso do navegador. Janelas por tipo de dado: previsão = "agora + o que vem" (com contexto do passado);
  eventos = "o que aconteceu" (recente em destaque). Cards novos seguem o mesmo componente.
- Seletor de janela no topo (`frontend/src/janela.tsx`, `useJanela()`): Agora = só valores atuais e o que está
  ativo (sem gráficos); 24 h (padrão) e 7 dias = horizonte para trás e para frente, cortado no limite da fonte,
  com a janela real no título. O backend recebe `janela=24h|7d` (`JANELAS` em `config.py`). Avisos e aeronaves
  não dependem da janela (vigente/ao vivo).

### Como um card obtém a localização

- Frontend: `useLocal()` (`frontend/src/localizacao.tsx`) dentro do `<ProvedorLocalizacao>` que envolve o
  painel. Dá `ponto` (posição do navegador ou `null` = reserva do `.env`), `local` (ponto efetivo + país,
  resolvido pelo backend) e as ações de usar/desligar o navegador. Não crie outro pedido de geolocalização.
- Backend: `GET /api/local?lat&lon` devolve o país (`app/local.py`, fronteiras Natural Earth 1:50m em
  `app/dados/paises.json`, sem serviço externo). Ilhas muito pequenas (ex.: Fernando de Noronha) ficam
  fora do contorno e voltam sem país.

## Testes

```bash
cd backend && ../.venv/bin/python -m pytest      # sem rede: fontes externas são simuladas
cd frontend && npm test && npm run build          # build roda tsc
docker compose up -d --build                      # http://localhost:8080
```
