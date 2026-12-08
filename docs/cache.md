# Cache, memória de crise e réplicas

Detalhe movido do `AGENTS.md` em 11/2026, sem reescrita. As regras gerais (localização, privacidade, exceções
decididas pelo usuário e convenções) continuam em [`../AGENTS.md`](../AGENTS.md).

### Cache e memória de crise (`backend/app/cache.py`)

- Todo dado que vem de fora passa por `cache.obter(chave, ttl, buscar, ...)` — não crie cache próprio no módulo. A
  chave é uma tupla cujo primeiro elemento é a fonte (aparece em `/api/cache`).
- Memória: LRU de `CACHE_MAX_MEMORIA` entradas. Disco (`disco=True`): SQLite em `/data/memoria.db` (WAL,
  `synchronous=FULL`, resiste a queda de energia), só valores que viram JSON — datas viram texto ISO; o que não vira
  JSON fica só na memória e o erro vai para o log, nunca derruba quem pediu.
- `velho_max` (segundos, `cache.SEMPRE` = sem prazo): com a fonte fora, devolve o último valor bom e a idade
  (`obter_meta`). `ttl_falha`: falha guardada, sem martelar a fonte. Uma busca por vez por chave. `agendar`: busca em
  segundo plano para fonte lenta (Overpass), a rota responde `pendente`.
- `renovar=True` (12/2026): só vale dentro de `cache.renovando()`, que as rotas consultadas pelo painel ligam (tempo,
  saúde, riscos, mar, infraestrutura, economia, notícias, tendências). Valor vencido há menos de `CACHE_RENOVAR_X` × ttl
  volta na hora (meta `renovando`, o card mantém o próprio `atualizado`) e o novo é buscado em segundo plano. Motivo:
  o painel consulta com intervalo igual ao ttl, então toda consulta chegava logo depois do vencimento e esperava o
  cálculo inteiro; o service worker desiste em 10 s e o card ficava preso na cópia do aparelho (mar e economia levavam
  25–90 s na VPS). Usam: cards de `ambiente.consultar`, tempo, mar e as leituras DART. Ciclo do servidor, casas, vigia e
  pacotes continuam buscando na hora (threads novas não herdam o `renovando`; para levar a uma thread de propósito,
  `contextvars.copy_context().run`, como em `mar.medicao`). Mensagem oficial (tsunami, avisos) nunca usa.
- Chaves por ponto não acumulam: a trava de busca de uma chave sai quando ninguém a usa, e as falhas vencidas saem
  quando passam de `CACHE_MAX_MEMORIA`. O disco é lido fora da trava geral e só quando a chave não está na memória
  (vencida na memória = vencida no disco, as duas camadas são gravadas juntas).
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

- Tempo e mar também vão ao disco (memória de crise com `velho_de`); as datas voltam a ser `datetime` na leitura (`util.reidratar_datas`), porque outros módulos fazem conta com elas.
- Nos testes, `conftest` limpa a memória a cada teste e o disco já é um arquivo novo (`DB_PATH` temporário); para
  "reiniciar" no meio de um teste use `cache.limpar()`, e para zerar tudo `cache.limpar(disco=True)`.
