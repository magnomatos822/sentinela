#!/bin/sh
# A cada CRISE_INTERVALO_S: baixa /api/relatorio-crise (ja cifrado) e publica pagina + retrato no Firebase Hosting.
# Estado em /status/firebase.json (lido por /api/backup). Sem projeto ou credencial: so registra "nao_configurado".
INTERVALO="${CRISE_INTERVALO_S:-900}"
export GOOGLE_APPLICATION_CREDENTIALS=/cred/firebase-sa.json
status() {
  agora=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  ok=$(cat /status/firebase_ultimo_ok 2>/dev/null || echo "")
  printf '{"estado":"%s","mensagem":"%s","ultima_tentativa":"%s","ultimo_ok":"%s","endereco":"%s"}\n' \
    "$1" "$2" "$agora" "$ok" "${FIREBASE_PROJETO:+https://$FIREBASE_PROJETO.web.app}" > /status/firebase.json.tmp
  mv /status/firebase.json.tmp /status/firebase.json
}
while true; do
  if [ -z "$FIREBASE_PROJETO" ] || [ ! -s /cred/firebase-sa.json ]; then
    status "nao_configurado" "defina FIREBASE_PROJETO e ponha a chave em backup/gcp/firebase-sa.json"
  else
    rm -rf /tmp/pub && cp -r /site/modelo /tmp/pub
    # vigia na nuvem (R2): a pagina pode ler https://$VIGIA_SITE.web.app/vigia.json (so ID de site valido)
    if echo "$VIGIA_SITE" | grep -Eq '^[a-z0-9][a-z0-9-]{1,62}$'; then
      sed "s#connect-src 'self'#connect-src 'self' https://$VIGIA_SITE.web.app#" /site/firebase.modelo.json > /site/firebase.json
    else
      cp /site/firebase.modelo.json /site/firebase.json
    fi
    if ! wget -q -T 60 -O /tmp/pub/retrato.json http://backend:8000/api/relatorio-crise; then
      status "erro" "backend nao entregou o retrato (CRISE_SENHA definida?)"
    elif cd /site && firebase deploy --only hosting --project "$FIREBASE_PROJETO" --non-interactive \
          --config firebase.json --public /tmp/pub >/tmp/deploy.log 2>&1; then
      date -u +%Y-%m-%dT%H:%M:%SZ > /status/firebase_ultimo_ok
      status "ok" ""
    else
      status "erro" "$(grep -iE 'error|erro' /tmp/deploy.log | tail -n 1 | tr -d '"\\' | cut -c1-200)"
    fi
  fi
  sleep "$INTERVALO"
done
