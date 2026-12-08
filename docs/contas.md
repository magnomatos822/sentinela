# Contas, casa, alertas e pacotes por pessoa

Detalhe movido do `AGENTS.md` em 11/2026, sem reescrita. As regras gerais (localização, privacidade, exceções
decididas pelo usuário e convenções) continuam em [`../AGENTS.md`](../AGENTS.md).

### Contas e acesso de fora (U1 de 4, família e amigos)

- Toda a API exige login (middleware em `api.py`), salvo `LIVRES` (healthcheck, entrar, eu, sair) e
  `/api/conta/convite/*`; uma varredura em `tests/test_contas.py` garante que rota nova nasce protegida. `ADMIN`
  (coleta forçada, cache, backup, retrato, publicação, convites, usuários) é só do administrador. `INTERNOS`
  (retrato e publicação) aceitam o cabeçalho `X-Sentinela-Interno` = `SENTINELA_INTERNO` do `.env` (publicador e
  `kit-crise.sh`). POST/DELETE com `Origin` de outro host recebem 403 (CSRF).
- `app/contas.py`: convites de uso único (7 dias; no banco só o hash do token), senha em `scrypt`, sessão em cookie
  `HttpOnly`/`SameSite=Lax`/`Secure` em https ou `*.ts.net` (30 dias, no banco só o hash), bloqueio de 15 min após
  10 erros por login/IP, mesmo erro para login inexistente e senha errada. O IP do limite (`api._ip`): o nginx manda
  quem falou com ele (`X-Real-IP`) e o `X-Forwarded-For` como chegou, sem acrescentar; o backend só usa o cabeçalho
  (o último valor) quando o vizinho é um proxy da instalação (`PROXIES_CONFIAVEIS`, padrão `caddy,tailscale`, nomes
  resolvidos pelo DNS do Docker), que põem o IP real; senão vale o vizinho. Antes valia o primeiro valor, e na rede
  local cada tentativa podia inventar um IP. Chaves vencidas saem de `_tentativas`. **Aparelho conhecido** (OWASP,
  "device cookies"): entrar ou aceitar convite grava o cookie `sentinela_aparelho` (1 ano, `HttpOnly`,
  `SameSite=Strict`, só em `/api/conta`; no banco, tabela `aparelhos`, só o hash, até 20 por pessoa, sai com a conta).
  Com ele válido para aquele login, as tentativas contam só no balde do aparelho (`aparelho:<hash>`), e não nos de
  login e IP: errar a senha de alguém 10 vezes a cada 15 min não tranca mais o dono do lado de fora. O aparelho tem
  o próprio limite de 10 erros. Sair não apaga o cookie. Primeiro administrador:
  `docker compose exec backend python -m app.contas primeiro-admin` (só sem usuários).
- Frontend: `src/conta.tsx` (barreira em `App`, `/convite/<token>`, Pessoas em `#pessoas` só para admin, Sair na
  lateral); 401 em qualquer consulta dispara `EVENTO_SESSAO` e volta à tela de entrar; o service worker nunca guarda
  `/api/conta/*` e sair apaga as cópias da API do aparelho.
- Acesso de fora: Tailscale Funnel (`docker compose --profile publico up -d`, `publico/funnel.json`, `TS_AUTHKEY`),
  endereço fixo `https://<TS_NOME>.<rede>.ts.net` sem domínio; `SENTINELA_URL` monta os links de convite. Em VPS com
  IP público: perfil `vps` (Caddy, `publico/Caddyfile`, HTTPS Let's Encrypt em `DOMINIO`, que pode ser
  `<ip-com-traços>.sslip.io`), com `PORTA=127.0.0.1:8080` para o nginx ficar só atrás do Caddy. O cookie sai Secure
  porque o `Host` bate com `SENTINELA_URL` (`_https` em `api.py`), sem depender de `X-Forwarded-Proto`.
- Nos testes, `conftest` desliga o login (`config.EXIGIR_LOGIN = False`); os testes de contas ligam.
- Instalação (`#instalacao`, só administrador; `app/instalacao.py`, `componentes/Instalacao.tsx`): configuração que não é
  segredo e que só o backend lê (`config.INSTALACAO_CAMPOS`: posição aproximada, raio do radar, intervalos, tópico ntfy
  global, endereço público) fica na tabela `instalacao` por cima do `.env`. O `config.py` aplica o banco uma vez, ao
  importar (os módulos fazem `from .config import X`), então salvar só grava e "Aplicar agora" reinicia o backend
  (`POST /api/instalacao/reiniciar`: encerra o processo e o Docker sobe de novo). Tudo ou nada na gravação; latitude e
  longitude andam juntas; número vazio volta ao padrão. Segredos (`CASAS_CHAVE`, `SENTINELA_INTERNO`, chaves de API,
  credencial do Firebase) e o que outros containers leem (Firebase, vigia, Drive, porta, HD) continuam no `.env`: a
  tabela vai nas réplicas. Nos testes, `SENTINELA_LER_INSTALACAO=0` (conftest) impede ler o banco da máquina.
- Casa por pessoa (U2, `app/casas.py`): uma casa por conta, ponto cifrado (AES-256-GCM, associado ao id da conta) com
  `CASAS_CHAVE` do `.env`, que não vai nas réplicas — perdê-la obriga a recadastrar as casas. Rotas `GET/PUT/DELETE
  /api/conta/casa` só da própria conta (não existe rota para ver a casa de outra pessoa). Ciclo de casas em thread a cada
  `CASAS_INTERVALO_MIN` (30 min, cota grátis do TomTom): nível de cada contexto pelas mesmas funções por ponto do painel
  (`niveis_do_ponto`, cache por ponto) em `historico_casa` (30 dias); `/api/historico` devolve o da casa de quem está
  logado. O ciclo de 15 min do `.env` continua (card-base, aeronaves, rede), mas nunca preenche a casa de uma conta.
  Cada pessoa indica a própria casa; mudar de casa apaga o histórico antigo; remover a pessoa apaga casa e
  histórico. Painel: "Minha casa" na lateral (busca ou "estou em casa agora"), sempre conferida num mapa com marcador
  arrastável antes de salvar (`componentes/ConferirCasa.tsx`): "estou em casa agora" pede leitura nova de GPS
  (`pedirPreciso` em `useLocalizacao.ts`, alta precisão, `maximumAge: 0`) e avisa margem acima de 100 m; acima de 1 km
  diz que o aparelho não tem GPS (notebook: posição por IP/Wi-Fi). A busca dá o centro da rua ou do bairro (CEP:
  ViaCEP dá rua/bairro/cidade e o Nominatim é consultado por campos, `buscar_cep` em `app/lugares.py`; ruas homônimas
  na mesma cidade, comuns em conjuntos com ruas numeradas, são desempatadas por CEP, bairro e distância ao bairro); o mapa
  tem busca própria para levar o marcador até o endereço e fundo de ruas ou satélite até zoom 19
  (`criarMapaDetalhe` em `mapaBase.ts`). Sem lugar escolhido, o ponto efetivo é a casa (`fonte: "casa"`) quando não há
  posição do navegador ou quando ela tem margem acima de 1 km (`semGps` em `useLocalizacao.ts`: notebook/computador
  sem GPS, posição de internet); nesse caso "estou em casa agora" também some, e resta a busca. "ver minha casa" usa o lugar com `casa: true` e a faixa diz "Vendo sua casa".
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
  ativação (a senha não fica gravada em lugar nenhum: só em memória até o primeiro reload). O pacote fica só na memória
  do backend: é montado na partida, a cada ciclo de casas, ao ativar o Modo Rua e ao salvar ou remover a casa de quem já
  ativou (`_remontar_pacote` em `api.py` → `pacotes.pedir_montagem`). Uma montagem por vez (`_montando`): pedidos em
  rajada viram no máximo uma montagem a mais, e quem desliga o Modo Rua durante uma montagem não volta à publicação
  (a lista final é conferida contra o banco). O ciclo de casas monta o pacote de cada pessoa
  com casa e chave (`crise.montar` no ponto da casa, separado em estado/pontos) no formato v3: `SNT3` | pública efêmera
  (65) | iv | AES-GCM(gzip(JSON)), chave = HKDF-SHA256(ECDH, sal = pública efêmera, info `sentinela-v3`); conteúdo igual
  repete os bytes (304). Publicação: `/api/publicacao/usuarios.tar` (publicador, chave interna) → Firebase
  `/u/<id_publico>/{estado.bin, pontos.bin, chave.json}`; local `/crise/u/...` → `/api/pacote/{id}/{arquivo}`, só para o
  dono (outra pessoa recebe 404) ou o publicador. No celular, `cofre.js` (`abrirChaveV3`, v3 em `abrir`) e
  `rua/app.js` (`idPessoal`: `?u=<id>` fica no aparelho e sai do endereço; chave lembrada por `u:<id>`). Interoperabilidade
  Python↔navegador testada com fixture gerada pelo backend (`frontend/src/teste/v3/`, `v3.test.js`).
  **Assinatura (v4, 12/2026)**: a cifra v3 dá sigilo, não origem (com a pública da pessoa, que está em `chave.json`,
  qualquer um com escrita no Firebase montaria um `estado.bin` que abre). O servidor tem uma chave ECDSA P-256
  (`pacotes.assinante`, tabela `assinante` no banco, para ir nas réplicas) e publica `SNT4` = v3 + assinatura r‖s de 64
  bytes sobre `sentinela-v4-assinatura\0` | id | `\0` | arquivo | `\0` | bytes. A chave de verificação chega ao celular
  presa à senha: o painel cifra a privada com AAD = `sentinela-v4-chave-do-servidor:` | pública do servidor
  (`gerarChave`), `chave.json` leva essa pública em `assinatura`, e trocá-la faz a senha certa não abrir
  (`abrirChaveV4`). O celular confere com `conferir` em `abrirTudo` e fixa a chave por pasta (`rua-assinatura`); fixada,
  pacote `SNT3` ou `chave.json` sem `assinatura` não abrem (`MSG_ASSINATURA`, nunca "senha errada"). Conta anterior:
  segue `SNT3` até o próximo login no painel, que cifra o mesmo par de novo com a AAD (`renovarAssinatura` em
  `ativarSePreciso`; chave lembrada no celular continua valendo). Limites: um aparelho que nunca fixou a chave e recebe
  o `chave.json` antigo (sem AAD) guardado por quem atacou ainda abre um pacote forjado; o `vigia.bin` por pessoa
  (`vigia_pessoas.py`, roda fora do servidor, sem a chave) segue v3 sem assinatura. Testes: `test_pacotes.py`,
  `v4.test.js` (fixture do backend em `frontend/src/teste/v4/`) e `v4App.test.js` (fluxo do Modo Rua). O pacote da casa
  do servidor (`CRISE_SENHA`, v2) e o kit do pendrive continuam. Pendente (U4b): vigia na nuvem por pessoa.
