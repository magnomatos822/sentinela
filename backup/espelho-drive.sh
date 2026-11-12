#!/bin/sh
# Espelha a replica do HD externo para o Google Drive (remote rclone "sentinela-cripto", criptografado) a cada
# DRIVE_INTERVALO_S segundos e grava o resultado em /status/drive.json (lido por /api/backup).
# Seguranca: so sincroniza se a marca SENTINELA_REPLICA existir na pasta do HD. Sem ela (HD desconectado, pasta vazia)
# um sync apagaria a copia do Drive. --max-delete limita o estrago de qualquer engano.
INTERVALO="${DRIVE_INTERVALO_S:-600}"
status() { # $1 = estado, $2 = mensagem
  agora=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  ok=$(cat /status/drive_ultimo_ok 2>/dev/null || echo "")
  printf '{"estado":"%s","mensagem":"%s","ultima_tentativa":"%s","ultimo_ok":"%s"}\n' "$1" "$2" "$agora" "$ok" > /status/drive.json.tmp
  mv /status/drive.json.tmp /status/drive.json
}
while true; do
  if ! rclone listremotes 2>/dev/null | grep -q '^sentinela-cripto:$'; then
    status "nao_configurado" "rode backup/configurar-drive.sh"
  elif [ ! -f /replica/SENTINELA_REPLICA ]; then
    status "sem_hd" "marca SENTINELA_REPLICA ausente: HD externo desconectado? nada foi enviado"
  elif rclone sync /replica/sentinela sentinela-cripto:sentinela --max-delete 500 --transfers 2 --checkers 4 \
        --contimeout 30s --timeout 120s --retries 3 --low-level-retries 5 2>/status/drive_erro.log; then
    date -u +%Y-%m-%dT%H:%M:%SZ > /status/drive_ultimo_ok
    status "ok" ""
  else
    status "erro" "$(tail -n 1 /status/drive_erro.log | tr -d '"\\' | cut -c1-200)"
  fi
  sleep "$INTERVALO"
done
