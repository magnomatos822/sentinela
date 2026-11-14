"""Vigia na nuvem por pessoa (U4b).

O job recebe apenas pontos e ids em ``VIGIA_PESSOAS_JSON``. Busca a chave
publica de cada pacote, calcula o diagnostico no ponto e publica ``vigia.bin``
cifrado com v3. A senha e a chave privada nunca saem do aparelho.
"""
import argparse
import base64
import json
import os
import re
import sys
import urllib.request

from cryptography.hazmat.primitives.asymmetric import ec

from . import config, firebase_hosting, pacotes, vigia

ID = re.compile(r"[A-Za-z0-9]{8,40}\Z")
SITE = re.compile(r"[a-z0-9][a-z0-9-]{1,62}\Z")
CABECALHOS = [{"glob": "**", "headers": {
    "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache",
    "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer"}}]


def _b64(s):
    try:
        return base64.b64decode(s, validate=True)
    except Exception as e:
        raise ValueError("chave pública inválida") from e


def entradas(texto=None):
    texto = os.environ.get("VIGIA_PESSOAS_JSON", "") if texto is None else texto
    try:
        dados = json.loads(texto)
    except (TypeError, json.JSONDecodeError) as e:
        raise ValueError("VIGIA_PESSOAS_JSON deve ser uma lista JSON") from e
    if not isinstance(dados, list) or not dados:
        raise ValueError("VIGIA_PESSOAS_JSON deve ser uma lista não vazia")
    out = []
    vistos = set()
    for item in dados:
        if not isinstance(item, dict) or not ID.fullmatch(str(item.get("id", ""))):
            raise ValueError("cada pessoa precisa de id alfanumérico entre 8 e 40 caracteres")
        ident = item["id"]
        if ident in vistos:
            raise ValueError("id repetido em VIGIA_PESSOAS_JSON")
        try:
            lat, lon = float(item["lat"]), float(item["lon"])
        except (KeyError, TypeError, ValueError) as e:
            raise ValueError(f"ponto inválido para {ident}") from e
        if not -90 <= lat <= 90 or not -180 <= lon <= 180:
            raise ValueError(f"ponto inválido para {ident}")
        vistos.add(ident)
        out.append({"id": ident, "lat": lat, "lon": lon})
    return out


def _chave_publica(entrada, site, http=urllib.request.urlopen):
    url = f"https://{site}.web.app/u/{entrada['id']}/chave.json"
    with http(urllib.request.Request(url), timeout=30) as resposta:
        corpo = json.loads(resposta.read())
    try:
        pub = _b64(corpo["publica"])
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), pub)
    except (KeyError, ValueError, TypeError) as e:
        raise ValueError(f"chave pública inválida para {entrada['id']}") from e
    return pub


def montar(entrada, site, http=urllib.request.urlopen):
    dados = vigia.montar(entrada["lat"], entrada["lon"])
    return pacotes.cifrar_v3(dados, _chave_publica(entrada, site, http=http))


def principal(argv=None, http=urllib.request.urlopen):
    parser = argparse.ArgumentParser(description="Vigia cifrado por pessoa")
    parser.add_argument("--publicar", action="store_true", help="publica no site VIGIA_PESSOAS_SITE")
    args = parser.parse_args(argv)
    if not args.publicar:
        parser.error("use --publicar")
    site = os.environ.get("VIGIA_PESSOAS_SITE", "")
    origem = config.FIREBASE_PROJETO
    if not SITE.fullmatch(site) or not SITE.fullmatch(origem):
        print("vigia-pessoas: defina FIREBASE_PROJETO e VIGIA_PESSOAS_SITE", file=sys.stderr)
        return 2
    try:
        pessoas = entradas()
    except ValueError as e:
        print(f"vigia-pessoas: {e}", file=sys.stderr)
        return 2
    arquivos = {}
    falhas = 0
    for pessoa in pessoas:
        try:
            arquivos[f"/u/{pessoa['id']}/vigia.bin"] = montar(pessoa, origem, http=http)
        except Exception as e:
            falhas += 1
            print(f"vigia-pessoas: pessoa {pessoa['id']} indisponível ({type(e).__name__})", file=sys.stderr)
    if not arquivos:
        print("vigia-pessoas: nenhuma pessoa pronta", file=sys.stderr)
        return 1
    credencial = os.environ.get("FIREBASE_SA_JSON", "")
    try:
        conta = json.loads(credencial)
        resultado = firebase_hosting.publicar(site, arquivos, conta, CABECALHOS, http=http)
    except (json.JSONDecodeError, KeyError, ValueError) as e:
        print(f"vigia-pessoas: credencial ou publicação inválida ({type(e).__name__})", file=sys.stderr)
        return 2
    print(f"vigia-pessoas: publicado={len(arquivos)} falhas={falhas} enviados={resultado['enviados']}")
    return 0


if __name__ == "__main__":
    sys.exit(principal())
