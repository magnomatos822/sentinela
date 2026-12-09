# Página de crise, Modo Rua, publicação e kit do pendrive

Detalhe movido do `AGENTS.md` em 11/2026, sem reescrita. As regras gerais (localização, privacidade, exceções
decididas pelo usuário e convenções) continuam em [`../AGENTS.md`](../AGENTS.md).

## Página de crise, Modo Rua e offline

- Página de crise (F1, grátis e sem cartão): `/api/relatorio-crise` monta o retrato da casa (`app/crise.py`, o ponto do `.env`: avisos, motivos, saúde, serviços essenciais, onde se abastecer, tempo, marés, notícias de crise e telefones de emergência) e cifra com `CRISE_SENHA` (AES-256-GCM, PBKDF2-SHA256 com 600 mil iterações); o container `publicador` (`crise/`) publica a página estática `crise/public` (decifra no navegador com WebCrypto e funciona offline via service worker) no Firebase Hosting a cada `CRISE_INTERVALO_S`; o estado aparece em `/api/backup` (`pagina`). Nada vindo dos dados vira HTML na página. - Offline no aparelho (M4): o painel é PWA (`frontend/public/sw.js`, `manifest.webmanifest`); o service worker guarda o app e as últimas respostas de `GET /api/*` e, sem resposta em 10 s, devolve a cópia com `X-Sentinela-Offline`; a resposta que chega depois do prazo é guardada mesmo assim (`daRede` + `waitUntil`). A cópia é marcada por resposta (`copia` no `Periodico`, `copiaDe` em `api.ts`): o card ganha o selo "Atrasado/Velho: dados de HH:MM (cópia do aparelho)" (`frescor.ts`), e o aviso geral "Sem conexão… dados guardados neste aparelho (de HH:MM)" só aparece quando o próprio `/api/estado` veio da cópia (ele só lê a memória do servidor: servidor fora). Ao voltar para a aba, `usePeriodico` busca na hora se a consulta seguinte já passou da hora. Peças do mapa Esri não são guardadas (termos de uso). O build sai em pedaços (`vite.config.ts`: `base` = React/MUI/emotion, `mapa` = Leaflet, e o app), para um deploy só do painel não obrigar o celular a baixar as bibliotecas de novo; o Vite grava `manifesto-app.json` e o service worker, na instalação e a cada abertura com rede (`arrumarAssets`), guarda os `.js`/`.css` do build atual e apaga os `/assets/` de builds antigos (fontes só quando a página pede; testado em `swPainel.test.js`). Service worker só funciona em https ou localhost: celular pela rede local em http não fica offline (use a página de crise do Firebase, que é https).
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
  (`app/vigia.py`: energia, IODA, avisos, notícias da cidade, chuva e interferência de GPS no ponto da casa → `rua.diagnostico`), cifra com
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
  caminho único, ações por `data-acao`; não redesenha enquanto um campo está em uso; com o app aberto, revalida o pacote a
  cada 5 min, ao voltar para a frente e ao voltar a rede — `recarregarPacote`, só reabre quando os bytes mudam
  (`mesmosBytes`), porque os `.bin` ficam fora do manifesto e a atualização do app não os traz; sem bússola, o rumo vem do
  GPS a cada leitura em movimento e expira 20 s parado — `direcaoPeloGps` em `logica.js`; o SMS e o SOS dizem a hora da
  leitura do GPS — `posT`, com "há N min" quando passa de 5 min; os dois vigias do GPS (econômico e o preciso da Viagem)
  passam por `aceitarLeitura` — só a mais nova, e a muito pior que uma boa de menos de 30 s é recusada — e a velocidade
  derivada só sai entre leituras de ≤ 50 m, `velocidadeDerivada`; contexto sem dados de apoios para o lugar — longe da casa
  sem busca feita ali, Overpass fora — mantém o anterior (ou urbano) em vez de virar rural: `apoiosCobrem`, com o centro da
  última busca em `rua-perto-em`; SOS com os números do país onde a pessoa está: o pacote leva `pais` e
  `emergencia_paises` (`crise.montar`), o aparelho consulta o país no Nominatim reverso com 2 casas ao andar > 20 km —
  `buscarPais`, guardado em `rua-pais`, vale até 50 km — e, fora do país da casa, mostra os de lá com aviso, ou o 112 quando a
  tabela não tem o país: `numerosEmergencia`; a tabela `crise.EMERGENCIA` cobre Brasil, Portugal, EUA, América do Sul
  (menos Guiana e Suriname), México, Canadá, Reino Unido, Suíça, Japão, China, Austrália, Nova Zelândia, África do Sul e
  a UE inteira no 112, cada número com fonte oficial do país (11/2026, listadas no código), na ordem de importância — os 3
  primeiros viram os botões grandes do SOS), `icones.js` = ícones SVG montados
  pelo DOM. A aba Agora é desenhada pelo cenário (abaixo). Tema claro de alto contraste ou grafite seguindo o celular,
  `data-tema` fixa (ajustes). Configuração (casa, contatos, bússola, tema, esquecer senha) fica fora da tela de crise.
- Por crise e por contexto (11/2026, fases 1–3 de "repensar o Modo Rua"):
  - **Condições combináveis.** O diagnóstico (`rua.diagnostico`) manda `condicoes` — todas as ativas ao mesmo tempo:
    `apagao_regional` ou `queda_energia`, `sem_internet`, `aviso` (com eventos), `chuva`, `calor` (sensação nas próximas
    6 h, limiares do card Tempo `LIMIAR["sensacao_c"]`) e `transporte` (notícia: nível 0). `situacao`/`frase`/`guias`
    continuam (pacotes antigos, vigia); sem `condicoes`, o aparelho deriva da `situacao`.
  - **Cenário e plano no aparelho** (`rua/cenarios.js`, funções puras, testes em `frontend/src/cenarios.test.js`):
    `FICHAS` por condição (prioridade, destino abrigo/casa, tipos de ponto preferidos, preferir 24 h, o que conferir,
    guia, ação); `cenario()` junta as do diagnóstico com as do aparelho (anoitecer longe de casa, aparelho sem rede,
    rural — as duas últimas só ajustam) e ordena; `plano()` devolve UMA decisão: abrigo no ponto preferido mais perto
    (casa ganha a ≤ 500 m), casa com luz, lugar 24 h (dos tipos da ficha, senão qualquer) quando vai escurecer antes de
    chegar e a casa fica a > 30 min, carona; apagão prefere 24 h (gerador) se a ≤ 1,5× do mais perto; rural conta de
    carro. Prazo do abrigo (11/2026): tempestade (`eta`) e chuva (`t` do pico; começa até 1 h antes) dão um prazo
    (`prazoMin`); casa ou lugar da lista que não se alcança dentro dele não serve, e o plano vira `abrigo_agora` ("entre
    agora no prédio firme mais próximo", com o lugar da lista e o tempo até ele, sem botão Ir) — antes mandava andar
    2 km com a tempestade em cima. Sem prazo (chuva de pacote antigo, aviso), como antes.
    Nível de agir (11/2026, decisão do usuário): condição abaixo de `nivelDeAgir(ficha)` — nível 0 (notícia de greve,
    escuro sem crise) ou aviso de Atenção (`abrigoDesde: 2`: amarelo cobre área enorme por 24–48 h) — vira plano
    `acompanhar`: informa ("Transporte parado: decida cedo…", "Acompanhe o aviso oficial…", "Já escureceu: volte por
    ruas iluminadas…; a pé passa de 30 min: prefira transporte ou carona") e mostra a casa com o Ir, sem "vá para casa
    agora" nem lugar 24 h. O anoitecer só tem nível 1 junto de uma crise ativa (condição que decide com nível ≥ 1); sozinho
    é 0, porque acontece toda noite fora de casa. O cartão usa `acaoDe(c)` (aviso de Atenção: `acaoAtencao`).
  - **Aba Agora:** faixa (nível do cenário; frase do diagnóstico, ou do item quando a `situacao` não cobre, ex.: calor,
    ou do anoitecer), "Seu plano" com o botão Ir, até 3 cartões de condição (ação, detalhe da crise — gerador, terminal,
    pico, eventos, escuro — e "Como agir" abrindo o guia), notas para os modificadores e só os blocos relevantes (casa;
    escurece se o escuro importa; mais perto e internet sem crise; internet também com rede ruim ou dados > 75 min).
  - **Caminho único** (`iniciarCaminho` em `app.js`): o Ir do plano e os pontos da aba Perto abrem na hora a bússola
    (funciona offline); com internet, planejam sozinhos o caminho pelas ruas com o motor da aba Viagem
    (`planejarCaminho` = `planejar` + `plano.crise`), no modo do contexto (rural = carro; botões trocam), e abrem o
    painel "A caminho". Sem rota, fica a bússola com o aviso. A travessia (`travessia.js`) e a rota própria de
    `navegacao.js` saíram (chaves `rua-seguro`/`rua-travessia` apagadas do aparelho).
  - **No plano da Viagem:** faixa "Indo para X · crise" com a ação; apoios a pé com os tipos da crise primeiro
    (`ordemApoios`); check-in (`checkin` em `viagem.js`): a caminho → "Avisar que saí" abaixo do painel; chegou (≤ 50 m)
    → "Avisar que cheguei bem"; atrasado (prevista + max(10 min, 30 %)) → "Está tudo bem?" com "Estou bem" e "Preciso de
    ajuda" (SMS com a posição). Web não envia SMS sozinha nem avisa em segundo plano: só com o app aberto.
  - **Perto e Guias (fase 4):** com crise, o primeiro filtro da aba Perto é "Para {crise}" (tipos preferidos da ficha;
    abertos 24 h primeiro quando a ficha pede; sem tipo preferido, qualquer lugar pela distância), escolhido enquanto
    `filtro` é `null` (não escolhido), com uma linha que explica a escolha. O selo "agora" dos Guias vem de `cen.guias`
    (prioridade das fichas), não mais de `guiasPara`.
  - **Incêndio e rural (fase 5):** `rua.diagnostico(fogo=…)` recebe o bloco `ambiente.fogo` do ponto da casa (FIRMS com
    chave; no Brasil o SIPAM, sem chave) e usa a regra do card Riscos (`ambiente.motivos_fogo`): item com fonte,
    `situacao` "incendio", guia "incendio" e condição com km e posição do incêndio mais perto; sem fonte, "incêndios
    (FIRMS/SIPAM)" em `fontes_fora`. O vigia também consulta (no GitHub não há `FIRMS_MAP_KEY`: só SIPAM). Ficha
    `incendio` (prioridade da chuva, hospital/clínica pela fumaça); com a casa a ≤ 3 km do fogo o plano não manda para
    casa, e sim ao lugar preferido a ≥ 5 km do fogo. Cartão com distância e direção a partir da casa; guia "Incêndio e
    fumaça". Seca/água ficam fora do Modo Rua (decisão do usuário: não pede ação na rua; estão no card Infraestrutura).
  - **Interferência de GPS (12/2026):** `rua.diagnostico(gps=…)` recebe o bloco `gps` do card infra no ponto da casa
    (aviões ADS-B a até 100 km, régua do GPSJam; `app/gps.py`); o vigia também consulta (adsb.lol e adsb.fi não pedem
    chave). Em Atenção ou Alerta: item com fonte, condição `gps`, guia "GPS errado (interferência)" e, sem crise maior,
    `situacao` "gps" com a frase "a posição do celular pode estar errada". Ficha `gps` é **modificadora** (não muda para
    onde ir). No aparelho, `gpsInterferido(d)` (`cenarios.js`) liga o aviso no quadro de GPS da navegação até o ponto
    (mesmo com boa precisão: posição falsa costuma vir com precisão boa) e no "fora da rota" da viagem, a pé e de carro.
    O guia também aparece no painel (`status.ts`, raiz `gps` de `cascata.ts`).
    Rural: a busca de pontos usa `caixaKm`/`cacheMin` do contexto (10 km / 60 min) e, perto da casa, completa o pacote
    (`juntarPontos`); `buscarAcesso` acha a estrada pavimentada mais próxima (motorway/trunk/primary/secondary, Overpass
    pela área arredondada, guardada em `rua-acesso`), mostrada no SOS e no fim do SMS de ajuda ("Acesso pela CE-060 a
    ~2 km daqui."). Teste com resposta real do Overpass em `frontend/src/teste/rua/acesso-quixeramobim.json`.
  - **Desordem urbana e protesto violento:** notícias da cidade nas categorias `desordem` e `protesto_violento` viram itens
    `desordem`/`protesto`; com ≥ `RUA_DESORDEM_FONTES` (3) veículos distintos nas últimas `RUA_DESORDEM_H` (6 h) — mesma
    história agrupada conta cada fonte — dão Atenção (notícia nunca passa disso), `situacao`, guia e condição; abaixo
    disso, só informam em "Por quê?" (e não caem em "outras notícias"). Sem bairro: o texto não localiza, e o cartão diz
    "notícias da cidade, sem localização exata" com as manchetes. No protesto, as interdições novas do TomTom perto da
    casa (`vias`, só no pacote da casa; o vigia não tem) aparecem como ruas a evitar. Fichas: desordem → casa cedo,
    lugares 24 h movimentados (hospital, posto, polícia); protesto → afastar-se da aglomeração. Guias "Ataques e desordem
    na cidade" e "Protesto violento". Multidão não tem fonte pública: só aparece pelas notícias e pelas ruas fechadas.
  - **Aba Agora montada pelo momento (11/2026, "adiante").** `rua/adiante.js` (puro, testes em `frontend/src/adiante.test.js`)
    cruza o que já vem no pacote — `rua.previsao` (12 h), `tempo.dias` (7 dias, agora com `sensacao_max`, `uv_max` e
    `codigo`), `mar.mares`, `avisos.proximos` (avisos publicados que começam depois e atingem a casa, novos no pacote),
    energia armazenada, reservatórios, combustível, dengue (`nivel_n`) e farmácia — com a posição, a casa e a luz do
    aparelho, e devolve sinais por horizonte (`agora`, `horas`, `dias`, `tendencia`) com prazo, ação e porquê. Limiares
    espelham `config.py` (`LIM`). Cruzamentos: chuva forte × tempo até casa ("saia até HH:MM", prazo = início − caminho −
    15 min), × preamar a ≤ 2 h (litoral), × escuro, × dengue ≥ 3; calor × apagão ativo e × volta longa a pé; vento ×
    chuva; calor nos próximos dias × energia armazenada < 25 %; chuva ≥ 20 mm em dias seguidos somando ≥ 100 mm.
    `modo`: `crise` (cenário com nível ≥ 1), `preparar` (sinal com nível nas próximas 48 h) ou `normal`; `montarAgora`
    (em `telas.js`) escolhe e ordena os blocos — crise: faixa, plano, condições, notas, "O que vem a seguir" (sinais que
    não repetem um cartão, a menos que tragam correlação; selo "cruzado"), indicadores; prepare-se: faixa própria (cor do
    acento, relógio, nunca a cor de Atenção: é previsão), plano = a janela ("Você tem X, até HH:MM", Ir para casa), "Faça
    agora" (tarefas que vencem em 48 h + tendências, no máximo 5), "Próximas 48 h" (riscos, pôr/nascer do sol, preamar),
    indicadores e 7 dias; normal: plano, indicadores, "Vantagem de hoje" (até 3 tarefas das tendências: abastecer, água
    para 3 dias, lanterna, repelente, remédios de uso contínuo) e 7 dias. Deduzido nunca muda o nível. Tarefa marcada
    como feita fica só no aparelho (`rua-feito`, 7 dias; ação `feito`).
  - **Tempestade com raios (11/2026).**
    - O pacote leva `rua.tempestade`: até 6 células a ≤ 150 km, com posição, raio, velocidade, rumo, intensidade, salto
      e a hora da observação.
    - No aparelho:
      - `primeiraChegada` / `chegadaNoPonto` (`logica.js`) recalculam a chegada para a posição atual. A célula anda com
        o relógio, sem rede.
      - A ficha `tempestade` (`cenarios.js`, prioridade 0, destino abrigo) entra com chegada em ≤ 60 min: Alerta; forte
        com salto em ≤ 30 min: Perigo.
      - A faixa diz quando chega e de que lado. O cartão mostra a hora, a velocidade e a idade da observação.
    - O motor adiante (`adiante.js`) tem o sinal com prazo para chegar em casa, com paridade com o painel.
    - O vigia na nuvem não baixa GLM: sem casa no ar, não há tempestade no Modo Rua.
    - O pacote também leva `rua.pontos.alagou`: os pontos que já alagaram perto da casa, usados no desvio da Viagem.
  - **Escala de 4 níveis e dado velho (11/2026):** faixa, cartões e sinais com Normal/Atenção/Alerta/Perigo, cada um com
    forma e palavra (`NIVEIS` e `seloNivel` em `telas.js`; losango `alerta` em `icones.js`); pacote antigo (sem
    `escala`) convertido em `cofre.abrir` (`crise/public/escala.js`); risco da rota na Viagem com Perigo para Grande Perigo
    do INMET (`nivelAvisoRota`, cor 3 em `mapa-vivo.js`). Selo hachurado na faixa quando o pacote está atrasado (> 45 min;
    vigia > 90 min) ou velho (> 2 h; vigia > 4 h) (`frescorPacote` em `logica.js`), e o indicador de internet acompanha.

## Economia de dados e kit do pendrive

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
  Mapa offline (R4b, feito em 11/2026): `rua/mapa-offline.js` baixa, só a pedido (Ajustes → "Mapa offline"), as peças
  vetoriais da OpenFreeMap da área da casa (~15 km, zoom 0–14, ~250 peças, poucos MB; a OpenFreeMap gera até 14 e o
  MapLibre amplia), o estilo Liberty, os sprites (1x/2x) e a faixa latina das fontes usadas, direto do celular — os termos
  da OpenFreeMap (10/2026) permitem offline até 3.000 peças ou 50 MB, no máximo 4 pedidos por vez (`planoDaArea` reduz zoom
  e raio até caber). Regras: nunca baixar sozinho; sempre perguntar com o tamanho e avisar em dados móveis/economia de dados
  (`avisoRede`, `navigator.connection`); progresso, cancelar, apagar; sugerir atualizar depois de 3 meses (`mapaVelho`).
  Guardado em `sentinela-mapa` (Cache Storage) e meta em `rua-mapa`. O `sw.js` atende `tiles.openfreemap.org`: peça, fonte
  e sprite guardados vêm do aparelho (a chave da peça tira a versão semanal do caminho, `chavePeca`, igual nos dois lados e
  testado), estilo e TileJSON tentam a rede primeiro. O `MapaVivo` liga sem internet quando o mapa offline existe.
  Cache Storage é da origem, não do escopo: no servidor próprio o painel (`frontend/public/sw.js`) e a crise
  (`crise/public/sw.js`) dividem a origem, então o `activate` de cada um só apaga versões antigas dos próprios caches
  (`sentinela-(app|api)-vN` e `crise-vN`); nenhum dos dois apaga `sentinela-mapa` (testado em `mapaOffline.test.js`).
  Na página de crise, senha errada só aparece quando a decifragem falha; cada seção é montada à parte (`parte` em
  `crise.js`), e uma seção com dado inesperado vira um aviso no lugar dela sem derrubar os telefones nem as outras.
  `/api/relatorio-crise` (v1) continua para o kit do pendrive.
- Kit do pendrive: `./kit-crise.sh <pasta>` grava cópias consistentes dos dois bancos (backup do SQLite + integrity_check), a página de crise com o retrato embutido em `retrato.js` (abre por `file://`, sem internet), RESTAURAR.md, LEIA-ME.txt e SHA256SUMS.
