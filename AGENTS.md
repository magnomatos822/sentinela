# AGENTS.md — Sentinela

Monitor de situação (conectividade, tempo, avisos, tráfego aéreo, câmbio, saúde, desastres, notícias).
`backend/` FastAPI (Python 3.13), `frontend/` React + Vite + TS, `crise/` página de crise e Modo Rua (JS puro),
`docker-compose.yml` sobe tudo. Detalhes de cada parte em `docs/` (índice no fim).

## Princípio prioritário: a localização é a do usuário, em qualquer lugar do mundo

O Sentinela é acessado por usuários em qualquer país. **Tudo que depende de localização é calculado a
partir de onde o usuário está**, não de uma cidade fixa. Isso tem prioridade sobre qualquer outra decisão
de produto ou implementação.

Regras:

1. **Nunca fixe cidade, estado ou país no código.** Nada de "Fortaleza", "Ceará", coordenadas, fuso ou
   aeroporto embutidos em lógica, filtros ou textos. Valores do `.env` ou da página Instalação (`CASA_LAT`/`CASA_LON`) são só a
   reserva quando não há posição do navegador nem lugar escolhido; o painel chama isso de "posição aproximada" e nunca
   mostra ".env" ao usuário (é detalhe de instalação).
2. **A posição vem do navegador** (Geolocation API, pedida ao abrir: é o padrão) **ou de um lugar escolhido pelo
   usuário** ("ver outro lugar" na barra lateral: busca por texto em `/api/buscar-lugar`, `app/lugares.py`, Nominatim
   com cache de 30 dias e no máximo 1 consulta/s; texto que é só um CEP passa antes pelo ViaCEP, cobertura Brasil; o
   lugar e até 5 recentes ficam só no navegador). Com outro lugar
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

### Exceções à regra 7 decididas pelo usuário

- Todo trajeto do Modo Rua, a pé e de carro, inclusive no recálculo (`calcularRota` em `rua/viagem-ui.js`; o Ir do
  plano e os pontos da aba Perto usam o mesmo motor): a origem vai ao Valhalla/OSRM com 3 casas (~100 m).
- Destino que é a casa (`tipo: "casa"` ou a até 200 m da casa do pacote; `marcarPrivado`/`destinoParaServico` em
  `rua/viagem.js`, também no recálculo): vai ao Valhalla/OSRM com 3 casas (~100 m), nunca exato; a chegada é conferida
  contra o ponto exato, que fica só no aparelho.
- Mapa do modo dirigindo: o servidor de peças (OpenFreeMap) vê a área do mapa.
- Rota com chuva forte: os quadrados em volta dos pontos que já alagaram perto do trajeto (incidentes públicos) vão ao
  Valhalla como `exclude_polygons`.
- Contas: a casa cadastrada fica gravada cifrada (`CASAS_CHAVE`); a posição do GPS nunca é gravada.

### Como um card obtém a localização

- Frontend: `useLocal()` (`frontend/src/localizacao.tsx`) dentro do `<ProvedorLocalizacao>` que envolve o
  painel. Dá `ponto` (lugar escolhido, senão posição do navegador, senão `null` = reserva do servidor), `fonte`
  (`lugar` | `navegador` | `servidor`), `lugar`, `recentes`, `escolherLugar`, `voltarParaMinha`, `local` (ponto efetivo + país,
  resolvido pelo backend) e as ações de usar/desligar o navegador. Não crie outro pedido de geolocalização.
- Backend: `GET /api/local?lat&lon` devolve o país (`app/local.py`, fronteiras Natural Earth 1:50m em
  `app/dados/paises.json`, sem serviço externo). Ilhas muito pequenas (ex.: Fernando de Noronha) ficam
  fora do contorno e voltam sem país.

## Convenções que valem para qualquer mudança

- Dado de fora sempre por `cache.obter(chave, ttl, buscar, ...)` (`backend/app/cache.py`); sem cache próprio no
  módulo; a chave é uma tupla com a fonte primeiro. Detalhes: `docs/cache.md`.
- Um dado novo entra no card do seu contexto (ordem em `VETORES`, `coletores.py`), não vira card próprio. Cards de
  blocos: `ambiente.consultar(card, …, blocos, avaliar)` no backend e `componentes/blocosAmbiente.tsx` no frontend
  (`Bloco fechado` para contexto/histórico).
- Card calculado por posição substitui o do backend e o nível geral via `frontend/src/nivelLocal.ts`; `oculto: true`
  tira o card de quem ele não se aplica. Card com motivos, eventos futuros ou fontes entra em `frontend/src/visao.ts`.
- Régua única por bloco: o `avaliar` de um card de blocos junta `motivos_por_bloco(r)` (`{bloco: [(nivel, texto)]}`, a
  mesma chave de `BLOCOS`), e `ambiente.consultar(..., por_bloco=motivos_por_bloco)` devolve `niveis` e `motivos_bloco`.
  No painel, os blocos ficam em posição fixa e o nível de cada um vem de `niveis` (nunca recalcule limiar no frontend):
  `Bloco nivel={...} id={idBloco(card, bloco)}` ganha selo e abre sozinho quando anormal; `Atencao` lista os motivos com
  link para o bloco; todo card termina com "Fontes e método" fechado.
- Falhas em cadeia: card novo que seja origem de falha (raiz) ou efeito entra em `frontend/src/cascata.ts`, com faixa de
  criticidade, `evidencia` e `base` (referências em `docs/cards.md`, "Base empírica"). Efeito deduzido nunca muda nível.
- Gráficos de tempo: `componentes/SerieTempo.tsx`. Janela: `useJanela()` no frontend, `janela=24h|7d` no backend.
- **Escala de 4 níveis** (11/2026, como INMET, MeteoAlarm, GDACS, CAP e Defesa Civil): 0 Normal (verde), 1 Atenção
  (amarelo), 2 Alerta (laranja), 3 Perigo (vermelho); constantes `VERDE, AMARELO, LARANJA, VERMELHO` em `config.py` e
  `NORMAL, ATENCAO, ALERTA, PERIGO` em `frontend/src/tipos.ts`. Use a régua da própria fonte quando ela existir (aviso
  CAP/INMET → `avisos.nivel_aviso`; GDACS laranja/vermelho; InfoDengue 2/3/4; AQI da EPA; NOAA R/S/G); limiar novo é
  trio `(atenção, alerta, perigo)` em `util.nivel_por`, com `None` onde a régua não tem o degrau — nunca invente limiar.
  **Previsão sozinha vai no máximo a Alerta** (`util.previsao` / `previsao()` em `tipos.ts`); Perigo exige medição ou
  aviso oficial máximo. Notícias continuam no máximo em Atenção. Bancos e cache migraram uma vez (`banco.migrar_escala`,
  `cache._migrar_escala`, marca `meta.escala`); o pacote do celular leva `"escala": 4` e pacote antigo é convertido na
  leitura (`crise/public/escala.js`, chamado em `cofre.abrir`).
- Visual: cores, fontes e níveis em `crise/public/tokens.css` (cópia idêntica em `frontend/src/tokens.css`, conferida
  em teste, com contraste ≥ 4,5:1 dos níveis); claro/grafite seguindo o sistema; cor só para estado, sempre com palavra e
  forma (círculo, triângulo, losango, octógono: `FORMA_NIVEL` em `frontend/src/icones.tsx`, mesmos desenhos de
  `rua/icones.js`, paridade testada). MUI pinta superfícies, chips e células pelos tokens, nunca pela paleta. Referências
  de sala de controle (ISA-101, ISA-18.2, FEMA Lifelines como referência): só o anormal ganha cor; posição fixa (Visão geral em cabine,
  `frontend/src/fase.ts`: fase da operação na barra e três colunas fixas, Alertas e ações / Agora / O que vem; a fase só
  muda a ênfase, nunca a posição; cards por contexto no topo de Agora, na ordem dos contextos); acessibilidade visual
  (WCAG 2.2 AA): selo de Atenção/Alerta/Perigo preenchido do claro ao escuro (`--n1-f..--n3-f`, separação sob daltonismo
  conferida em `material.test.ts`), marca pequena com forma e tamanho por nível, nada cortado a 320 px; dado velho marcado no lugar (`frescor.ts` / `frescorPacote` no Modo Rua); alarme novo até dar ciência
  (`ciencia.ts`). Mapa novo desenha com `frontend/src/camadas.ts`, não com código próprio; ocorrência de risco usa a paleta de símbolos
  (`frontend/src/simbolos.ts`, `iconeRisco`: o símbolo diz o que é, em tinta neutra; a forma do nível no canto só quando a fonte
  dá o nível daquela ocorrência, como o GDACS). Sem emoji. Enquadramento: `QuadroPerto` (sempre no lugar, anel de 25 km; só o
  que está a até 50 km amplia o quadro, nunca um aviso enorme em que você está dentro nem a casa em outra cidade) e
  `ForaDoQuadro` dizendo o que ficou de fora.
- Tempestade e alagamento (11/2026): raios do GOES-19 GLM em `app/raios.py` (thread `Vigia`, leitura por faixas com
  `pyfive`; banda baixa em vigilância, todos os arquivos só no modo ativo) e onde já alagou em `app/alagamentos.py`
  (histórico próprio gravado só pelos ciclos do servidor + camadas oficiais por código IBGE). Detalhes em `docs/cards.md`.
- Toda rota da API nasce protegida por login (varredura em `tests/test_contas.py`); `ADMIN` e `INTERNOS` em `api.py`.
- Nos testes não há rede: o `conftest` desliga o login, limpa a memória do cache, usa um banco novo, corta a rede do
  Observatório e bloqueia envio ao ntfy.

## Documentação por parte

- `docs/cards.md` — cada card: rotas, fontes, coberturas, limiares; Visão geral, tendências, Observatório municipal.
- `docs/cache.md` — cache em memória e disco, memória de crise, réplicas (litestream, rclone).
- `docs/crise-e-modo-rua.md` — página de crise, Modo Rua, vigia na nuvem, painel offline (PWA), publicação econômica,
  kit do pendrive.
- `docs/viagem.md` — viagem de carro, modo a pé, modo dirigindo, mapa vivo, bússola.
- `docs/contas.md` — contas, convites, casa por pessoa, alertas e pacotes por pessoa.
- `docs/backlog.md` — backlog do usuário e fontes já avaliadas (o que não responde e por quê).
- `backup/README.md` — restauração das réplicas.

## Testes

```bash
cd backend && ../.venv/bin/python -m pytest      # sem rede: fontes externas são simuladas
cd frontend && npm test && npm run build          # build roda tsc
docker compose up -d --build                      # http://localhost:8080
```
