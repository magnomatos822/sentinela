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
  `FEEDS` marcados como locais (G1 Ceará), `IODA_ALVOS` (Ceará/Brasil), `ETICE_*` (Cinturão Digital).
- `backend/app/coletores.py`: `col_inmet` (só Brasil, filtro por texto), `col_clima`/`col_ar` no ponto
  fixo, notícias com termos locais fixos.
- `frontend`: rótulos "Ceará"/"Cinturão Digital" fixos no card de conectividade.
- Já segue o princípio: barra lateral (país e posição do usuário, fuso do navegador) e mapa de aeronaves
  (`/api/aeronaves?lat&lon`).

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
