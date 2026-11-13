"""Busca de lugares por texto ("ver outro lugar" no painel): Nominatim (OpenStreetMap), global e sem chave.

So o texto digitado sai do servidor (nada da posicao do usuario). Politica de uso do Nominatim: no maximo 1 busca por
segundo, identificacao do cliente e sem autocompletar (o painel so busca ao clicar em "buscar"); o resultado fica 30
dias no disco por texto normalizado, e uma falha fica 10 min guardada para nao martelar o servico.
"""
import threading
import time
import urllib.parse

from . import cache
from .util import get_json, norm

NOMINATIM = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&accept-language=pt-BR&q={q}"
TTL_S = 30 * 86400
TEXTO_MAX = 120
_trava = threading.Lock()
_ultima = [0.0]


def _respeitar_limite():
    """No maximo 1 consulta por segundo ao Nominatim, entre todas as buscas do servidor."""
    with _trava:
        espera = 1.0 - (time.monotonic() - _ultima[0])
        if espera > 0:
            time.sleep(espera)
        _ultima[0] = time.monotonic()


def _rotulo(x):
    """Nome curto e legivel: lugar, cidade/estado e pais, sem repetir partes."""
    a = x.get("address") or {}
    principal = x.get("name") or (x.get("display_name") or "").split(",")[0]
    cidade = a.get("city") or a.get("town") or a.get("village") or a.get("municipality")
    estado = a.get("state")
    partes = []
    for p in (principal, cidade, estado, a.get("country")):
        if p and p not in partes:
            partes.append(p)
    return ", ".join(partes)


def ler(resposta):
    saida = []
    for x in resposta if isinstance(resposta, list) else []:
        try:
            lat, lon = float(x["lat"]), float(x["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        if any(s["nome"] == _rotulo(x) for s in saida):
            continue  # cidade e municipio com o mesmo nome (OSM tem os dois): um so
        saida.append({"nome": _rotulo(x), "completo": x.get("display_name"), "lat": round(lat, 5), "lon": round(lon, 5),
                      "tipo": x.get("addresstype") or x.get("type")})
    return saida


def buscar(texto):
    """[{nome, completo, lat, lon, tipo}] para o texto (vazio ou longo demais: ValueError)."""
    texto = " ".join((texto or "").split())
    if len(texto) < 2 or len(texto) > TEXTO_MAX:
        raise ValueError(f"digite de 2 a {TEXTO_MAX} caracteres")
    chave = norm(texto)

    def consultar():
        _respeitar_limite()
        return ler(get_json(NOMINATIM.format(q=urllib.parse.quote(texto))))
    return cache.obter(("nominatim", chave), TTL_S, consultar, disco=True, velho_max=cache.SEMPRE, ttl_falha=600)
