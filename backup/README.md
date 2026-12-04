# Cópias de segurança do Sentinela

Este guia é para quem precisa restaurar os dados do Sentinela numa emergência.

## O que é copiado e para onde

O Sentinela guarda seus dados em dois bancos dentro do volume `/data`:

- **`memoria.db`**: a memória de crise. É o último dado bom de cada fonte (cards, reservatórios, combustível, IBGE, OpenStreetMap…).
- **`sentinela.db`**: as leituras de 15 min, o histórico de conectividade e os snapshots de medicamentos.

Esses bancos vão para três lugares:

| Destino | Como chega lá | Frequência |
|---|---|---|
| HD externo | Litestream (`backup/litestream.yml`) | tempo real (segundos) |
| Google Drive (criptografado) | rclone (`backup/espelho-drive.sh`) espelha a pasta do HD | a cada `DRIVE_INTERVALO_S` (padrão: 10 min) |
| Pendrive | `./kit-crise.sh` (fase M4) | quando você quiser |

O estado das cópias aparece no rodapé da Visão geral e em `/api/backup`.

## Configurar o HD externo (uma vez)

1. Conecte o HD. No WSL, monte o disco (troque `D:` pela letra do HD no Windows):
   ```sh
   sudo mkdir -p /mnt/d && sudo mount -t drvfs D: /mnt/d
   ```
2. Crie a pasta da réplica e o arquivo-marca:
   ```sh
   mkdir -p /mnt/d/sentinela-replica && touch /mnt/d/sentinela-replica/SENTINELA_REPLICA
   ```
   **Por que o arquivo-marca existe:** se o HD estiver desconectado, a pasta fica vazia. Sem a marca, o espelho do Drive não envia nada; assim ele nunca "espelha o vazio" e apaga a cópia do Drive.
3. No `.env`, ponha `HD_EXTERNO_DIR=/mnt/d/sentinela-replica` e rode `docker compose up -d`.
4. Depois de reconectar o HD (ou de reiniciar o Windows), monte de novo (passo 1) e rode `docker compose restart litestream rclone backend`.

## Configurar o Google Drive (uma vez)

```sh
sh backup/configurar-drive.sh
```

O script faz duas coisas:

1. **Autorização do Google.** Ele mostra um link; abra no navegador do Windows e autorize. O acesso é só aos arquivos que o próprio rclone criar (`drive.file`).
2. **Duas senhas: a da criptografia e a do sal.**
   - **Guarde as duas fora do computador** (papel, cofre). Sem elas, a cópia do Drive não pode ser lida.
   - A configuração fica em `backup/rclone/rclone.conf`, que não vai para o git. Esse arquivo permite descriptografar a cópia, então proteja-o como uma senha.

Por fim, rode `docker compose restart rclone`.

## Página de crise na nuvem (Firebase Hosting, grátis e sem cartão)

A cada 15 min (`CRISE_INTERVALO_S`), o container `publicador` busca o retrato da casa, já criptografado com
`CRISE_SENHA`, e o publica em `https://<projeto>.web.app`. Alterações no pacote pessoal ou na residência sinalizam
o publicador imediatamente; o intervalo continua como redundância caso o sinal seja perdido. A página pede a senha e decifra no próprio celular, por
isso quem descobrir o endereço vê só bytes ilegíveis. Depois de aberta uma vez, ela funciona offline.

Para configurar, uma vez:

1. Em https://console.firebase.google.com, clique em "Criar projeto", fique no plano **Spark** (não ative o
   faturamento) e, no menu "Hosting", clique em "Começar". Você não precisa instalar nada no computador.
2. Em "Configurações do projeto" > "Contas de serviço" > "Gerenciar permissões da conta de serviço" (abre o Google
   Cloud IAM), crie uma conta de serviço com o papel **Firebase Hosting Admin**. Gere uma chave JSON e salve-a como
   `backup/gcp/firebase-sa.json`. Essa pasta fica fora do git.
3. No `.env`, defina:
   - `CRISE_SENHA`: pelo menos 12 caracteres. **Guarde a senha fora do computador**: é ela que você digita no celular.
   - `FIREBASE_PROJETO`: o ID do projeto, por exemplo `sentinela-abc12`.
4. Rode `docker compose up -d`. Após a primeira publicação, o rodapé da Visão geral mostra "Página de crise HH:MM", com o link.
5. Opcional: em "Hosting" > menu ⋮ > "Configurações de armazenamento de versões", mantenha só as últimas 10 versões.

Para trocar a senha, mude `CRISE_SENHA` e rode `docker compose up -d`. A próxima publicação já usa a senha nova.

## Modo Rua pessoal (no celular, fora de casa)

Ative o Modo Rua no painel depois de entrar na sua conta. Abra
`https://<projeto>.web.app/rua/` no celular e adicione à tela inicial. Entre com o login da sua conta; a própria
senha da conta abre o pacote pessoal. Não há uma segunda senha de emergência nem dependência de `CRISE_SENHA`.
Marque "lembrar neste aparelho" se quiser abrir sem digitar novamente. A página mostra:

- o que está acontecendo (apagão regional, greve de transporte, avisos, chuva forte);
- quanto falta para escurecer;
- a distância e a direção até em casa;
- os pontos seguros mais perto;
- os botões de SMS para a família e os guias do que fazer.

Abra a página uma vez com internet: depois disso ela funciona sem rede. Salve os contatos da família na própria página
(eles ficam só no aparelho).

## Vigia na nuvem (Modo Rua com a casa sem luz)

Num blecaute, o PC de casa para de publicar e o Modo Rua fica com o último dado. O vigia é um job grátis do GitHub
Actions (`.github/workflows/vigia.yml`). A cada 30 min, ele confere:

- energia (ONS);
- internet da região (IODA);
- avisos oficiais;
- notícias de crise da cidade;
- chuva forte prevista.

O resultado global legado é cifrado com `CRISE_SENHA` e publicado num **segundo site** do seu projeto Firebase. Esse
recurso é opcional e não é usado para abrir o Modo Rua pessoal. Para vigia por pessoa, use a seção abaixo: o resultado
é cifrado pela chave pública do pacote pessoal, sem senha no GitHub.

Para configurar, uma vez:

1. **Segundo site no Firebase.** No console do Firebase, abra "Hosting" e role até o fim da página. Clique em
   "Adicionar outro site" e escolha um ID, por exemplo `sentinela-vigia-abc12`. O ID precisa ser único no mundo todo.
2. **Arquivo `.env`.** Ponha `VIGIA_SITE=<o ID>` e rode `docker compose up -d --build backend publicador`. A página
   passa a saber onde buscar o vigia.
3. **Segredos no GitHub.** No repositório, abra "Settings" > "Secrets and variables" > "Actions".
   - Aba **Secrets**, cada um com "New repository secret":
     - `CASA_LAT` e `CASA_LON`: os mesmos valores do `.env`.
     - `CRISE_SENHA`: a mesma senha do `.env`.
     - `CRISE_SAL`: a saída de `docker compose exec backend base64 -w0 /data/crise_sal`. O sal não é segredo, mas sem
       ele o celular não reaproveita a chave lembrada.
     - `FIREBASE_SA_JSON`: o conteúdo inteiro de `backup/gcp/firebase-sa.json`. A mesma conta de serviço publica nos
       dois sites.
     - `CLOUDFLARE_RADAR_TOKEN` (opcional): o mesmo do `.env`. O vigia passa a ver queda de tráfego de internet no seu
       estado mesmo com a casa sem luz.
   - Aba **Variables**: `VIGIA_SITE`, o ID do passo 1.
4. **Enviar o workflow.** Faça commit e push de `.github/workflows/vigia.yml`. Depois, em "Actions" > "vigia", clique
   em "Run workflow" para o primeiro teste.
5. **Conferir.** `https://<o ID>.web.app/vigia.bin` deve baixar. É um arquivo cifrado, ilegível sem a senha.

**Custos e limites**

- **Repositório privado:** 2.000 min/mês grátis. O GitHub arredonda cada execução para 1 min; a cada 30 min, o vigia
  usa por volta de 1.450 min. Ele roda só com Python e `cryptography`, publica pela API do Firebase (sem Node) e baixa
  só a pasta `backend/app` do repositório.
- **Repositório público:** minutos ilimitados. O código fica visível, mas os dados e as coordenadas ficam nos secrets
  e no pacote cifrado. O log só mostra a situação e o número de itens.
- **Atraso:** o GitHub pode atrasar o agendamento em alguns minutos. A página mostra a idade do dado.
- **Repositório público sem nenhum commit por 60 dias:** o GitHub desliga o agendamento. Reative em "Actions".
- **Troca de senha:** se trocar `CRISE_SENHA` ou apagar `/data/crise_sal`, atualize os secrets no GitHub. Até lá, a
  página avisa "o vigia na nuvem usa outra senha ou outro sal".

### Vigia na nuvem por pessoa (U4b)

O vigia da casa usa o segredo do `.env`; para cada pessoa, o job separado `vigia-pessoas` busca somente a chave
pública do pacote v3, calcula o diagnóstico no ponto configurado e publica `u/<id>/vigia.bin` em outro site Firebase.
O arquivo é cifrado com ECDH pela chave pública do aparelho: a senha e a chave privada nunca entram no GitHub.

1. Crie um segundo site Firebase para os arquivos do vigia por pessoa e ponha o ID em `VIGIA_PESSOAS_SITE`
   (Variables).
2. Em `FIREBASE_PROJETO` (Secret), use o site que já publica os pacotes `/u/<id>/chave.json`.
3. Crie o secret `VIGIA_PESSOAS_JSON` como uma lista, por exemplo:
   `[{"id":"id-do-pacote","lat":-3.72,"lon":-38.54}]`.
   Os ids devem ser os `id_publico` exibidos na configuração do Modo Rua; arredonde os pontos a duas casas.
4. Defina `VIGIA_PESSOAS_ATIVO=1` (Variable) e execute o workflow manualmente. O pacote pessoal já publicado
   passa a apontar para `https://<VIGIA_PESSOAS_SITE>.web.app/u/<id>/vigia.bin`.

O workflow nunca escreve coordenadas no log; falhas são isoladas por pessoa. Para remover alguém, retire-a do
secret e publique novamente. O site de vigia deve conter apenas esses arquivos cifrados.

## Contas e acesso de fora (família e amigos)

O painel exige login. Só entra quem você convidar.

**Primeiro acesso (você, administrador):**

```sh
docker compose exec backend python -m app.contas primeiro-admin
```

Sem `ADMIN_SENHA`, abra o link que aparece (vale 24 h) e crie seu login e sua senha. Esse comando só funciona
enquanto não existe nenhuma conta. Para criar a conta diretamente por variável de ambiente, configure no `.env`:

```dotenv
ADMIN_LOGIN=admin
ADMIN_SENHA=uma-senha-forte-com-pelo-menos-10-caracteres
```

Depois execute o mesmo comando. A conta `admin` será criada como administradora e o banco guardará somente o hash
scrypt; a senha não aparece nos logs. `ADMIN_SENHA` só é usada quando ainda não existe usuário.

**Convidar alguém:** no painel, clique em "Pessoas" na barra lateral e depois em "Convidar alguém". Mande o link
para a pessoa; ele vale 7 dias e é de uso único. Em "Pessoas" você também remove quem não deve mais ter acesso, e a
pessoa perde o acesso na hora.

**Endereço público (Tailscale Funnel, grátis, sem cartão e sem domínio).** A família acessa pelo navegador, sem
instalar nada:

1. Crie uma conta grátis em https://tailscale.com (dá para entrar com Google, GitHub ou Microsoft).
2. No painel do Tailscale, abra "DNS" e ative **MagicDNS** e **HTTPS Certificates**.
3. Em "Access controls", confira se a política permite Funnel. Se não permitir, acrescente:
   `"nodeAttrs": [{"target": ["autogroup:member"], "attr": ["funnel"]}]`.
4. Em "Settings" > "Keys", gere uma **auth key**. No `.env`, ponha `TS_AUTHKEY=<a chave>` e, se quiser, `TS_NOME=sentinela`.
5. Rode `docker compose --profile publico up -d`. O endereço fica `https://sentinela.<sua-rede>.ts.net` (o nome da
   sua rede aparece no painel do Tailscale, em "DNS").
6. Ponha esse endereço no `.env` como `SENTINELA_URL=https://sentinela.<sua-rede>.ts.net` e rode
   `docker compose up -d backend`. Assim os links de convite já saem com o endereço público.

**Endereço público numa VPS (Caddy, HTTPS grátis, com ou sem domínio).** Use em vez do Tailscale quando o painel
roda num servidor com IP público. O HTTPS é obrigatório na prática: sem ele, o navegador bloqueia a localização e o
painel fica na posição aproximada.

1. No servidor (Debian/Ubuntu), instale o Docker pelo repositório oficial
   (https://docs.docker.com/engine/install/debian/) e o `rsync`.
2. Do seu computador, envie o projeto (sem dependências, builds nem banco local):

   ```sh
   rsync -az --exclude node_modules --exclude dist --exclude .venv --exclude .git \
     --exclude '/sentinela.db*' --exclude '/backup/replica-local/' --exclude '/backup/rclone/' --exclude '/backup/gcp/' \
     ./ root@<IP>:/opt/sentinela/
   ```

   Na primeira vez o `.env` vai junto. Nas próximas, acrescente `--exclude .env` para não apagar o que foi ajustado
   no servidor.
3. No `.env` **do servidor**, acrescente (troque o IP, com traços no lugar dos pontos, ou use seu domínio já
   apontado para o IP):

   ```dotenv
   DOMINIO=203-0-113-7.sslip.io
   SENTINELA_URL=https://203-0-113-7.sslip.io
   PORTA=127.0.0.1:8080
   ```

   `PORTA` assim deixa o painel acessível só pelo Caddy; as portas 80 e 443 precisam estar livres no firewall.
4. Suba (com 1 GB de RAM, sem Drive nem Firebase configurados, deixe `rclone` e `publicador` de fora):

   ```sh
   cd /opt/sentinela && docker compose --profile vps up -d --build backend frontend litestream caddy
   ```

   O Caddy pede o certificado sozinho em alguns segundos (`docker compose logs caddy`).
5. Crie o administrador com `docker compose exec backend python -m app.contas primeiro-admin` e abra o link.

Para atualizar: repita o `rsync` (com `--exclude .env`) e o comando do passo 4. Acesse sempre pelo endereço de
`DOMINIO`: `http://<IP>` redireciona para `https://<IP>`, que não tem certificado.

**Casa de cada pessoa.** Cada um cadastra a própria casa em "Minha casa", na barra lateral. A casa fica cifrada no
banco com a `CASAS_CHAVE` do `.env`, que foi gerada na instalação e **não vai nas cópias** (HD e Drive). Guarde essa
chave junto das outras senhas: sem ela, quem restaurar o banco precisa cadastrar as casas de novo.

**Alertas no celular.** Cada pessoa ativa em "Alertas" (barra lateral), instala o app ntfy (grátis, sem conta) e
assina o tópico que o painel mostra. Chega um aviso quando o nível da casa dela sobe e quando volta ao normal. Se você
também usa o `NTFY_TOPIC` do `.env`, vai receber em dobro: deixe só um.

**Modo Rua de cada pessoa.** Em "Estou fora de casa · Modo Rua" (barra lateral), cada pessoa cria a senha do
próprio Modo Rua. A chave nasce no navegador dela e o servidor nunca vê a senha: se ela esquecer, cria uma nova ali
mesmo. Depois, copie o link mostrado, abra no celular uma vez com internet e adicione à tela inicial. A página de
crise da casa do servidor (`CRISE_SENHA`) e o kit do pendrive continuam como antes.

Se a luz da sua casa acabar, o painel fica fora do ar para todos. A página de crise e o Modo Rua continuam no Firebase.

## Kit do pendrive (quando você quiser)

```sh
sudo mkdir -p /mnt/e && sudo mount -t drvfs E: /mnt/e      # troque E: pela letra do pendrive
./kit-crise.sh /mnt/e
```

O script grava `sentinela-kit-AAAAMMDD-HHMM/` com:

- `pagina/`: o retrato de crise da casa. Abra `index.html` com dois cliques; funciona sem internet e pede `CRISE_SENHA`.
- `bancos/`: cópias consistentes de `memoria.db` e `sentinela.db`.
- `RESTAURAR.md` (este guia), `LEIA-ME.txt` e `SHA256SUMS`.

Para conferir se nada foi corrompido no pendrive, rode `sha256sum -c SHA256SUMS` dentro da pasta do kit.

## Restaurar numa emergência

Pré-requisito: Docker em qualquer computador. Os comandos abaixo restauram para a pasta `./restaurado`.

**Do HD externo**

```sh
docker run --rm -v /mnt/d/sentinela-replica:/replica:ro -v "$PWD/restaurado:/saida" litestream/litestream:0.3.13 \
  restore -o /saida/memoria.db file:///replica/sentinela/memoria
docker run --rm -v /mnt/d/sentinela-replica:/replica:ro -v "$PWD/restaurado:/saida" litestream/litestream:0.3.13 \
  restore -o /saida/sentinela.db file:///replica/sentinela/leituras
```

Também dá para voltar a um instante específico dos últimos 7 dias: acrescente `-timestamp 2026-11-12T10:00:00Z` ao comando.

**Do Google Drive**

1. Descriptografe a cópia para uma pasta local. Isso exige o `rclone.conf` (ou as duas senhas, para recriá-lo com `configurar-drive.sh`):
   ```sh
   docker run --rm -v "$PWD/backup/rclone:/config/rclone" -v "$PWD/drive-local:/saida" rclone/rclone:1.68 \
     copy sentinela-cripto:sentinela /saida/sentinela
   ```
2. Restaure como no caso do HD, trocando `/mnt/d/sentinela-replica` por `$PWD/drive-local`.

**Recolocar no Sentinela**

```sh
docker compose stop backend litestream
docker run --rm -v sentinela_sentinela-data:/data -v "$PWD/restaurado:/r" alpine cp /r/memoria.db /r/sentinela.db /data/
docker compose up -d
```

**Ler os dados sem o Sentinela**

Os bancos restaurados são SQLite comuns e abrem em qualquer leitor de SQLite (por exemplo, o DB Browser for SQLite). Na tabela `cache`, a coluna `valor` guarda cada dado em JSON, e a coluna `gravado` tem a data em que foi guardado (epoch).
