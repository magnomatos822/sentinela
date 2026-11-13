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
`CRISE_SENHA`, e o publica em `https://<projeto>.web.app`. A página pede a senha e decifra no próprio celular, por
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
4. Rode `docker compose up -d`. Em até 15 min, o rodapé da Visão geral mostra "Página de crise HH:MM", com o link.
5. Opcional: em "Hosting" > menu ⋮ > "Configurações de armazenamento de versões", mantenha só as últimas 10 versões.

Para trocar a senha, mude `CRISE_SENHA` e rode `docker compose up -d`. A próxima publicação já usa a senha nova.

## Modo Rua (no celular, fora de casa)

Abra `https://<projeto>.web.app/rua/` no celular e adicione à tela inicial. Use a mesma `CRISE_SENHA` e marque "lembrar
neste aparelho" se quiser abrir sem digitar numa emergência. A página mostra:

- o que está acontecendo (apagão regional, greve de transporte, avisos, chuva forte);
- quanto falta para escurecer;
- a distância e a direção até em casa;
- os pontos seguros mais perto;
- os botões de SMS para a família e os guias do que fazer.

Abra a página uma vez com internet: depois disso ela funciona sem rede. Salve os contatos da família na própria página
(eles ficam só no aparelho).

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
