# Sentinela Fortaleza

Monitor de situação pessoal com fontes abertas e sem chave de API. Coleta:

- conectividade;
- avisos do INMET;
- tempo e qualidade do ar;
- clima espacial;
- tráfego aéreo, com radar de 50 km;
- câmbio;
- surtos da OMS;
- desastres do GDACS;
- notícias.

Cada fonte recebe um nível: VERDE, AMARELO, VERMELHO ou SEM DADOS. Os níveis vêm de limiares fixos em `backend/app/config.py` e são heurísticas de triagem, não previsões.

## Estrutura

- `backend/`: FastAPI. Uma thread coleta em segundo plano a cada `INTERVALO_MIN` e guarda o histórico em SQLite (`/data/sentinela.db`).
- `frontend/`: React + Vite + TS. O nginx serve o build e repassa `/api/` para o backend.
- `docker-compose.yml`: os dois serviços e o volume `sentinela-data`.

### API

| Rota | O que faz |
|---|---|
| `GET /api/estado` | Último ciclo completo. Responde 503 até a primeira coleta terminar. |
| `GET /api/saude` | Usada pelo healthcheck: `ok`, `coletando`, `ultimo_ciclo`, `proximo_ciclo`. |
| `POST /api/coletar` | Força uma coleta. Responde 429 se houver uma em andamento ou se a última foi há menos de 60 s. |

## Rodar com Docker

```bash
cp .env.example .env        # opcional: porta, centro do radar, intervalo, tópico ntfy
docker compose up -d --build
```

O painel fica em http://localhost:8080. Para abrir direto numa aba, use `#sec-NN`, por exemplo http://localhost:8080/#sec-06 para o radar.

A porta fica aberta para a rede local, e a API não tem autenticação. Não exponha à internet sem um proxy com autenticação na frente.

### Migrar um `sentinela.db` existente

A linha de base de tráfego aéreo usa os últimos 30 dias do `sentinela.db`. Para levar o banco antigo para o volume, faça isto **com o backend parado**:

```bash
docker compose stop backend
docker compose run --rm --no-deps -v "$PWD/sentinela.db:/import/sentinela.db:ro" backend \
  cp /import/sentinela.db /data/sentinela.db
docker compose start backend
```

A cópia roda como o usuário do container (uid 10001), então o backend continua conseguindo gravar no banco.

### Comandos úteis

```bash
docker compose logs -f backend        # coletas e erros
docker compose ps                     # estado e healthcheck
curl -X POST localhost:8080/api/coletar
docker compose down                   # para tudo; o volume (histórico) é mantido
```

### Observações

- **Conectividade:** é medida de dentro do container. A saída para a internet é a mesma do host, então o resultado é equivalente.
- **Recarga e coleta:** o painel busca dados novos a cada 60 s, sem recarregar a página. Se a API falhar, aparece "DADOS DESATUALIZADOS" e os últimos dados ficam na tela. Cada vez que o backend reinicia, ele faz uma coleta imediatamente.

## Desenvolvimento

```bash
# backend (porta 8000)
uv pip install --python .venv/bin/python -r backend/requirements-dev.txt
cd backend && ../.venv/bin/python -m pytest
DB_PATH=../sentinela.db ../.venv/bin/uvicorn app.api:app --reload

# frontend (porta 5173, repassa /api para localhost:8000)
cd frontend && npm install && npm test && npm run dev
```
