"""Publicacao no Firebase Hosting pela API REST, sem Node nem firebase-tools (fase T6).

Usa so a biblioteca padrao e `cryptography` (para assinar o token da conta de servico). Fluxo da API v1beta1:
versao nova (com cabecalhos) -> populateFiles (sha256 de cada arquivo gzip) -> envio so dos que o Firebase ainda nao
tem -> finalizar -> release. Arquivo que nao mudou nao trafega: o Firebase ja o tem pelo hash.

Credencial: JSON da conta de servico com o papel "Firebase Hosting Admin" (o mesmo de backup/gcp/firebase-sa.json).
"""
import base64
import gzip
import hashlib
import json
import time
import urllib.parse
import urllib.request

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

API = "https://firebasehosting.googleapis.com/v1beta1"
TOKEN = "https://oauth2.googleapis.com/token"
ESCOPO = "https://www.googleapis.com/auth/firebase.hosting"


def _b64url(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def jwt_conta_servico(sa, agora=None):
    """JWT RS256 assinado com a chave da conta de servico (troca por um token de acesso de 1 h)."""
    agora = int(agora or time.time())
    cab = {"alg": "RS256", "typ": "JWT", "kid": sa.get("private_key_id")}
    corpo = {"iss": sa["client_email"], "scope": ESCOPO, "aud": TOKEN, "iat": agora, "exp": agora + 3600}
    base = f"{_b64url(json.dumps(cab).encode())}.{_b64url(json.dumps(corpo).encode())}"
    chave = serialization.load_pem_private_key(sa["private_key"].encode(), password=None)
    return f"{base}.{_b64url(chave.sign(base.encode(), padding.PKCS1v15(), hashes.SHA256()))}"


def _req(url, metodo="GET", corpo=None, token=None, tipo="application/json", http=urllib.request.urlopen):
    dados = corpo if isinstance(corpo, (bytes, type(None))) else json.dumps(corpo).encode()
    cab = {"Content-Type": tipo}
    if token:
        cab["Authorization"] = f"Bearer {token}"
    with http(urllib.request.Request(url, data=dados, method=metodo, headers=cab), timeout=60) as r:
        texto = r.read()
    return json.loads(texto) if texto else {}


def token_acesso(sa, http=urllib.request.urlopen):
    form = urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                   "assertion": jwt_conta_servico(sa)}).encode()
    return _req(TOKEN, "POST", form, tipo="application/x-www-form-urlencoded", http=http)["access_token"]


def gzip_deterministico(conteudo):
    """Mesmo conteudo -> mesmos bytes (mtime=0): o hash nao muda e o Firebase nao pede o envio de novo."""
    return gzip.compress(conteudo, compresslevel=9, mtime=0)


def publicar(site, arquivos, sa, cabecalhos=None, http=urllib.request.urlopen):
    """arquivos = {"/caminho": bytes}. Publica uma versao nova do site com exatamente esses arquivos.
    Devolve {"versao", "enviados" (quantos arquivos trafegaram), "bytes_enviados"}."""
    token = token_acesso(sa, http=http)
    config = {"headers": cabecalhos or []}
    versao = _req(f"{API}/sites/{site}/versions", "POST", {"config": config}, token, http=http)["name"]
    compactos = {caminho: gzip_deterministico(b) for caminho, b in arquivos.items()}
    hashes_ = {caminho: hashlib.sha256(g).hexdigest() for caminho, g in compactos.items()}
    resp = _req(f"{API}/{versao}:populateFiles", "POST", {"files": hashes_}, token, http=http)
    faltam = set(resp.get("uploadRequiredHashes") or [])
    enviados = bytes_ = 0
    for caminho, h in hashes_.items():
        if h in faltam:
            _req(f"{resp['uploadUrl']}/{h}", "POST", compactos[caminho], token, tipo="application/octet-stream", http=http)
            faltam.discard(h)
            enviados += 1
            bytes_ += len(compactos[caminho])
    _req(f"{API}/{versao}?update_mask=status", "PATCH", {"status": "FINALIZED"}, token, http=http)
    _req(f"{API}/sites/{site}/releases?versionName={urllib.parse.quote(versao, safe='/')}", "POST", {}, token, http=http)
    return {"versao": versao, "enviados": enviados, "bytes_enviados": bytes_}
