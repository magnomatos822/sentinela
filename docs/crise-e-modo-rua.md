# Página de crise, Modo Rua, publicação e kit do pendrive

Detalhe movido do `AGENTS.md` em 11/2026, sem reescrita. As regras gerais (localização, privacidade, exceções
decididas pelo usuário e convenções) continuam em [`../AGENTS.md`](../AGENTS.md).

## Página de crise, Modo Rua e offline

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
  Regra para o mapa offline (R4b): nunca baixar sozinho; perguntar e avisar em dados móveis/economia de dados
  (`navigator.connection`); conferir `mapa/info.json` (~200 B) antes de oferecer atualização (mais de 3 meses ou a pedido).
  `/api/relatorio-crise` (v1) continua para o kit do pendrive.
- Kit do pendrive: `./kit-crise.sh <pasta>` grava cópias consistentes dos dois bancos (backup do SQLite + integrity_check), a página de crise com o retrato embutido em `retrato.js` (abre por `file://`, sem internet), RESTAURAR.md, LEIA-ME.txt e SHA256SUMS.
