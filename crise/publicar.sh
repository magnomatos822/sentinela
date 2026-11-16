#!/bin/sh
# A cada CRISE_INTERVALO_S: baixa os pacotes pessoais ja cifrados (v3) e, se configurado, o retrato global v2,
# gera manifesto.json (hash de cada arquivo do app: o celular so baixa o que mudou) e publica no Firebase Hosting.
# O firebase-tools so envia arquivos com hash novo; dados iguais saem byte a byte iguais (304 no celular).
# Estado em /status/firebase.json (lido por /api/backup), com o tamanho de cada parte. Sem projeto ou credencial: so
# registra "nao_configurado".
INTERVALO="${CRISE_INTERVALO_S:-900}"
TRIGGER="${PUBLICACAO_TRIGGER:-/status/publicacao-pendente}"
export GOOGLE_APPLICATION_CREDENTIALS=/cred/firebase-sa.json
TAMANHOS="{}"
status() {
  agora=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  ok=$(cat /status/firebase_ultimo_ok 2>/dev/null || echo "")
  printf '{"estado":"%s","mensagem":"%s","ultima_tentativa":"%s","ultimo_ok":"%s","endereco":"%s","tamanhos":%s}\n' \
    "$1" "$2" "$agora" "$ok" "${FIREBASE_PROJETO:+https://$FIREBASE_PROJETO.web.app}" "$TAMANHOS" > /status/firebase.json.tmp
  mv /status/firebase.json.tmp /status/firebase.json
}
bytes() { wc -c < "$1" | tr -d ' '; }
manifesto() {
  # {"arquivos": {"caminho": "hash curto"}}: tudo o que o service worker guarda (dados e o proprio sw.js ficam fora)
  cd /tmp/pub || return 1
  printf '{"arquivos":{'
  find . -type f ! -name sw.js ! -name manifesto.json ! -name '*.bin' ! -name retrato.json ! -path './u/*' ! -path './rua/vendor/*' | sed 's#^\./##' | sort | \
    while read -r f; do printf '"%s":"%s",' "$f" "$(sha256sum "$f" | cut -c1-16)"; done | sed 's/,$//'
  printf '}}\n'
}
proximo=0
while true; do
  agora_epoch=$(date +%s)
  if [ "$agora_epoch" -lt "$proximo" ] && [ ! -f "$TRIGGER" ]; then
    sleep 5
    continue
  fi
  marca=$(cat "$TRIGGER" 2>/dev/null || echo "")
  if [ -z "$FIREBASE_PROJETO" ] || [ ! -s /cred/firebase-sa.json ]; then
    status "nao_configurado" "defina FIREBASE_PROJETO e ponha a chave em backup/gcp/firebase-sa.json"
  else
    rm -rf /tmp/pub && cp -r /site/modelo /tmp/pub
    # vigia na nuvem (R2): a pagina pode ler https://$VIGIA_SITE.web.app/vigia.bin (so ID de site valido)
    if echo "$VIGIA_SITE" | grep -Eq '^[a-z0-9][a-z0-9-]{1,62}$'; then
      sed "s#connect-src 'self'#connect-src 'self' https://$VIGIA_SITE.web.app#" /site/firebase.modelo.json > /site/firebase.json
    else
      cp /site/firebase.modelo.json /site/firebase.json
    fi
    estado_ok=0
    # O retrato global v2 e legado; o Modo Rua pessoal nao depende de CRISE_SENHA.
    if wget -q -T 60 --header="X-Sentinela-Interno: $SENTINELA_INTERNO" -O /tmp/pub/estado.bin http://backend:8000/api/publicacao/estado.bin \
       && wget -q -T 60 --header="X-Sentinela-Interno: $SENTINELA_INTERNO" -O /tmp/pub/pontos.bin http://backend:8000/api/publicacao/pontos.bin; then
      estado_ok=1
    else
      rm -f /tmp/pub/estado.bin /tmp/pub/pontos.bin
    fi
    usuarios_ok=0
    # U4: pacote de cada pessoa (u/<id>/estado.bin, pontos.bin, chave.json), ja cifrado com a chave publica dela.
    if wget -q -T 120 --header="X-Sentinela-Interno: $SENTINELA_INTERNO" -O /tmp/usuarios.tar http://backend:8000/api/publicacao/usuarios.tar \
       && tar -xf /tmp/usuarios.tar -C /tmp/pub 2>/dev/null; then
      usuarios_ok=1
    fi
    if [ "$estado_ok" -eq 1 ] || [ "$usuarios_ok" -eq 1 ]; then
      manifesto > /tmp/pub/manifesto.json
      codigo=$(find /tmp/pub -type f ! -name '*.bin' -exec cat {} + | wc -c | tr -d ' ')
      estado_bytes=0; pontos_bytes=0
      [ -f /tmp/pub/estado.bin ] && estado_bytes=$(bytes /tmp/pub/estado.bin)
      [ -f /tmp/pub/pontos.bin ] && pontos_bytes=$(bytes /tmp/pub/pontos.bin)
      TAMANHOS=$(printf '{"estado":%s,"pontos":%s,"codigo":%s,"arquivos":%s}' "$estado_bytes" \
        "$pontos_bytes" "$codigo" "$(find /tmp/pub -type f | wc -l | tr -d ' ')")
      if cd /site && firebase deploy --only hosting --project "$FIREBASE_PROJETO" --non-interactive \
            --config firebase.json --public /tmp/pub >/tmp/deploy.log 2>&1; then
        date -u +%Y-%m-%dT%H:%M:%SZ > /status/firebase_ultimo_ok
        status "ok" ""
        if [ -n "$marca" ] && [ "$(cat "$TRIGGER" 2>/dev/null || echo "")" = "$marca" ]; then
          rm -f "$TRIGGER"
        fi
      else
        status "erro" "$(grep -iE 'error|erro' /tmp/deploy.log | tail -n 1 | tr -d '"\\' | cut -c1-200)"
      fi
    else
      status "erro" "backend nao entregou nenhum pacote pessoal ou retrato global"
    fi
  fi
  proximo=$(( $(date +%s) + INTERVALO ))
done
