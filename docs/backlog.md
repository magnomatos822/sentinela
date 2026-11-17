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
