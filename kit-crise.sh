#!/bin/sh
# Kit de crise para o pendrive (ou qualquer pasta), quando voce quiser:
#   ./kit-crise.sh /mnt/e            (pendrive montado no WSL; ex.: sudo mount -t drvfs E: /mnt/e)
# Grava em <pasta>/sentinela-kit-AAAAMMDD-HHMM/:
#   pagina/      retrato de crise da casa (abre com dois cliques em pagina/index.html, sem internet; pede CRISE_SENHA)
#   bancos/      memoria.db e sentinela.db (copias consistentes, conferidas com integrity_check)
#   RESTAURAR.md como recolocar os bancos num Sentinela e como ler sem ele
#   SHA256SUMS   para conferir se nada foi corrompido no pendrive
set -e
DEST="$1"
[ -n "$DEST" ] && [ -d "$DEST" ] || { echo "uso: ./kit-crise.sh <pasta do pendrive>  (a pasta precisa existir)"; exit 1; }
cd "$(dirname "$0")"
PORTA=$(grep -E '^PORTA=' .env 2>/dev/null | cut -d= -f2 | tr -d '\r"' || true)
PORTA=${PORTA:-8080}
KIT="$DEST/sentinela-kit-$(date +%Y%m%d-%H%M)"
mkdir -p "$KIT/pagina" "$KIT/bancos"

echo ">> copias consistentes dos bancos"
docker compose exec -T backend python - <<'PY'
import os, sqlite3
os.makedirs("/tmp/kit", exist_ok=True)
for nome in ("memoria", "sentinela"):
    origem, destino = sqlite3.connect(f"/data/{nome}.db"), sqlite3.connect(f"/tmp/kit/{nome}.db")
    origem.backup(destino)            # copia consistente mesmo com o Sentinela gravando
    destino.close(); origem.close()
    c = sqlite3.connect(f"/tmp/kit/{nome}.db")
    assert c.execute("pragma integrity_check").fetchone()[0] == "ok", nome
    c.close()
PY
docker compose cp backend:/tmp/kit/memoria.db "$KIT/bancos/memoria.db"
docker compose cp backend:/tmp/kit/sentinela.db "$KIT/bancos/sentinela.db"
docker compose exec -T backend rm -rf /tmp/kit

echo ">> retrato de crise (criptografado com CRISE_SENHA)"
cp -r crise/public/. "$KIT/pagina/"
rm -f "$KIT/pagina/sw.js"         # arquivo local nao usa service worker
INTERNO=$(grep -E '^SENTINELA_INTERNO=' .env 2>/dev/null | cut -d= -f2-)   # a API exige login; o kit usa a chave interna
curl -sf -m 120 -H "X-Sentinela-Interno: $INTERNO" "http://localhost:$PORTA/api/relatorio-crise" -o "$KIT/pagina/retrato.json" \
  || { echo "!! o backend nao entregou o retrato (CRISE_SENHA definida no .env?)"; exit 1; }
{ printf 'window.RETRATO = '; cat "$KIT/pagina/retrato.json"; printf ';\n'; } > "$KIT/pagina/retrato.js"
sed -i 's|<script type="module" src="inicio.js"></script>|<script src="retrato.js"></script><script type="module" src="inicio.js"></script>|' "$KIT/pagina/index.html"

cp backup/README.md "$KIT/RESTAURAR.md"
cat > "$KIT/LEIA-ME.txt" <<TXT
Kit de crise do Sentinela - gerado em $(date '+%d/%m/%Y %H:%M')

1. Retrato da casa: abra pagina/index.html no navegador (dois cliques; funciona sem internet).
   Digite a senha do retrato de crise (CRISE_SENHA). Sem a senha, o arquivo e ilegivel.
2. Bancos: bancos/memoria.db (memoria de crise) e bancos/sentinela.db (leituras e historico).
   Sao SQLite comuns: abrem em qualquer leitor de SQLite. Para recolocar num Sentinela, veja RESTAURAR.md.
3. Confira a integridade: sha256sum -c SHA256SUMS (dentro desta pasta).
TXT
( cd "$KIT" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS )
sync
echo ">> pronto: $KIT ($(du -sh "$KIT" | cut -f1))"
