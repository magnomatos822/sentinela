#!/bin/sh
# Configura o Google Drive criptografado para o espelho do Sentinela (uma vez so). Rode num computador com navegador
# (Linux ou WSL), na pasta do projeto:
#   sh backup/configurar-drive.sh
# 1. Abre a autorizacao do Google: abra o link que aparecer no navegador (o retorno vem em http://127.0.0.1:53682;
#    no WSL o Windows repassa). Escopo drive.file: o rclone so enxerga o que ele mesmo criar.
# 2. Pede a senha da criptografia (digitada aqui, nao aparece na tela). GUARDE-A FORA DO COMPUTADOR: sem ela a copia
#    do Drive nao pode ser lida. A configuracao fica em backup/rclone/rclone.conf (fora do git).
# Servidor sem navegador (VPS): rode aqui e copie o rclone.conf para backup/rclone/ do servidor (scp), chmod 600.
set -e
cd "$(dirname "$0")/.."
mkdir -p backup/rclone
EU="$(id -u):$(id -g)"
# o compose cria a pasta como root na primeira subida: devolve ao usuario (pelo proprio docker, sem sudo)
[ -w backup/rclone ] || docker run --rm -v "$(pwd)/backup:/b" --entrypoint chown rclone/rclone:1.68 "$EU" /b/rclone
# como o usuario, nao root: o rclone.conf fica legivel por voce (chmod 600 abaixo e copia para o servidor)
RC="docker run --rm -it --network host --user $EU -e HOME=/tmp -v $(pwd)/backup/rclone:/config/rclone rclone/rclone:1.68"
if ! $RC listremotes | grep -q '^gdrive:'; then
  echo ">> Autorizacao do Google Drive (abra o link que aparecer no navegador)"
  $RC config create gdrive drive scope drive.file
fi
printf "Senha da criptografia: "; stty -echo; read SENHA; stty echo; echo
printf "Repita a senha: "; stty -echo; read SENHA2; stty echo; echo
[ "$SENHA" = "$SENHA2" ] || { echo "As senhas nao conferem."; exit 1; }
[ ${#SENHA} -ge 12 ] || { echo "Use pelo menos 12 caracteres."; exit 1; }
printf "Senha do sal (outra senha, tambem guardada fora do computador): "; stty -echo; read SAL; stty echo; echo
docker run --rm -i --user "$EU" -e HOME=/tmp -e SENHA="$SENHA" -e SAL="$SAL" -v "$(pwd)/backup/rclone:/config/rclone" --entrypoint /bin/sh rclone/rclone:1.68 -c \
  'rclone config create sentinela-cripto crypt remote gdrive:sentinela-backup filename_encryption standard \
   directory_name_encryption true password "$SENHA" password2 "$SAL" --obscure >/dev/null'
unset SENHA SENHA2 SAL
chmod 600 backup/rclone/rclone.conf
echo ">> Pronto. Teste: docker run --rm -v $(pwd)/backup/rclone:/config/rclone rclone/rclone:1.68 lsd sentinela-cripto:"
echo ">> Reinicie o espelho: docker compose restart rclone"
