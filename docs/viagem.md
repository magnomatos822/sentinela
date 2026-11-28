# Viagem de carro, modo a pé e modo dirigindo (Modo Rua, aba #viagem)

Detalhe movido do `AGENTS.md` em 11/2026, sem reescrita. As regras gerais (localização, privacidade, exceções
decididas pelo usuário e convenções) continuam em [`../AGENTS.md`](../AGENTS.md).

- Viagem de carro (R3, aba `#viagem` do Modo Rua — `viagem-ui.js: montarViagem` —, sem senha: só fontes públicas e o GPS): planeja com internet e
  guarda o plano no aparelho (`localStorage`) para a estrada sem sinal. Fontes chamadas pelo navegador, todas com CORS:
  Nominatim (só o texto digitado), OSRM com Valhalla de reserva (origem arredondada a 3 casas, ~100 m: exceção à regra 7, ver "Modo a pé" abaixo), Open-Meteo multi-ponto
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
  ou com erro, usa `mapaEstrada`. CSP do Firebase e do nginx liberam `tiles.openfreemap.org`. A pé (11/2026) usa o mesmo
  mapa de ruas embutido no painel "A caminho" (`MapaVivo.encaixar`; o painel é redesenhado a cada leitura e o mapa só muda
  de caixa; `soltar` volta à tela cheia ao dirigir), plano (sem inclinação), ~350 m à frente (`ALCANCE_A_PE_KM`), girado pela
  bússola ou pelo trajeto, com rota por risco e apoios a pé; sem WebGL ou sem rede e sem mapa offline, o desenho vetorial. Bússola (11/2026, seta torta no iPhone): `direcaoDoSensor` soma o ângulo da tela também ao
  `webkitCompassHeading` (iPhone deitado vira a página para paisagem = 90° de erro); `AbsoluteOrientationSensor` com
  `referenceFrame: "screen"`; toda leitura de bússola é magnética e recebe a declinação local do World Magnetic Model 2025
  (`rua/wmm.js`, coeficientes oficiais embutidos, conferido contra pygeomag em `frontend/src/wmm.test.js`; Fortaleza ≈ −20°,
  vale até 2030 — trocar pelo WMM2030 então); o rumo do GPS já é verdadeiro. Nota de teste: o Firefox sem tela não captura WebGL; para ver o mapa numa captura, copie o canvas com
  `preserveDrawingBuffer` para uma imagem. Lógica pura em `rua/viagem.js` (testes em `frontend/src/viagem.test.js` com respostas reais salvas em
  `frontend/src/teste/viagem/`). Fora do escopo por exigirem chave numa página pública: TomTom (interdições) e FIRMS.
- **Casa como destino e check-in (11/2026).** Destino que é a casa (`tipo: "casa"` ou a até 200 m da casa do pacote,
  `marcarPrivado`) vai ao OSRM/Valhalla com 3 casas, como a origem (`destinoParaServico`, também no recálculo); a chegada
  continua contra o destino exato, que fica no aparelho. O check-in conta de quando a pessoa saiu (`marcarPartida`: 100 m
  sobre a rota grava `partiu`); sem partida nunca pergunta "Está tudo bem?", e plano esquecido (12 h após a chegada
  prevista) não pergunta nada. Limiares copiados do `config.py` (`LIMIAR` aqui, `LIM` em `adiante.js`) conferidos em
  `frontend/src/limiaresParidade.test.js`.
- **Chuva forte e pontos que já alagaram (11/2026).**
  - `chuvaForte(pacote)` em `viagem.js` liga com qualquer um destes:
    - diagnóstico de chuva/tempestade;
    - célula com raios no pacote;
    - previsão ≥ 10 mm/h nas próximas 3 h.
  - **Desvio.** `areasEvitar` monta quadrados de ~60 m nos pontos que já alagaram no corredor entre origem e destino:
    - corredor de 2 km ou 15 % do trajeto;
    - os mais frequentes primeiro, até 40;
    - sem bloquear a saída e a chegada.
  - **Rota.** A rota vai primeiro ao Valhalla com `exclude_polygons` (o OSRM não aceita área a evitar).
    - Sem rota assim, cai na normal e o plano avisa.
    - O recálculo fora da rota mantém o desvio.
    - Os quadrados (pontos públicos de alagamento perto do trajeto) vão ao Valhalla junto com a origem de 3 casas.
  - **Alerta no plano.** Ponto que já alagou a ≤ 50 m da rota (`alagouNaRota`) vira alerta no km: Alerta com chuva forte,
    senão Atenção. Fonte "histórico de alagamentos".
  - **Origem dos dados.** Vêm de `rua.pontos.alagou` (pontos.bin), passados por `planejar(..., r)` pela aba Viagem e pelo
    Ir do plano. Testes em `frontend/src/viagemAlagou.test.js`.
