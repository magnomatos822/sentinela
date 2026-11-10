"""Pais a partir de lat/lon, sem servico externo (a posicao do usuario nao sai do servidor).

Fronteiras: Natural Earth 1:50m (dominio publico), reduzidas a codigo ISO-2, nome e coordenadas com
3 casas em app/dados/paises.json. Pontos no litoral podem cair fora do contorno simplificado; por isso,
fora de qualquer pais, vale o mais proximo ate MARGEM_KM.
"""
import json
import math
import threading
from pathlib import Path

from .util import dist_km

ARQUIVO = Path(__file__).parent / "dados" / "paises.json"
MARGEM_KM = 30

_trava = threading.Lock()
_paises = None  # [(codigo, nome, [(bbox, aneis), ...])]


def _carregar():
    global _paises
    with _trava:
        if _paises is None:
            dados = json.loads(ARQUIVO.read_text(encoding="utf-8"))
            _paises = []
            for p in dados:
                polys = []
                for aneis in p["p"]:
                    xs = [x for x, _ in aneis[0]]
                    ys = [y for _, y in aneis[0]]
                    polys.append(((min(xs), min(ys), max(xs), max(ys)), aneis))
                _paises.append((p["c"], p["n"], polys))
    return _paises


def dentro_anel(lon, lat, anel):
    """Ray casting: o ponto esta dentro do anel (lista de [lon, lat])?"""
    dentro = False
    j = len(anel) - 1
    for i in range(len(anel)):
        xi, yi = anel[i]
        xj, yj = anel[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def dentro_poligono(lon, lat, aneis):
    """Primeiro anel e o contorno; os demais sao buracos (lagos, enclaves)."""
    return dentro_anel(lon, lat, aneis[0]) and not any(dentro_anel(lon, lat, b) for b in aneis[1:])


def pais(lat, lon):
    """{"codigo": "BR", "nome": "Brasil"} ou None (oceano, Antartida sem codigo...)."""
    paises = _carregar()
    for cod, nome, polys in paises:
        for (x0, y0, x1, y1), aneis in polys:
            if x0 <= lon <= x1 and y0 <= lat <= y1 and dentro_poligono(lon, lat, aneis):
                return {"codigo": cod, "nome": nome}
    # litoral: o pais com vertice mais proximo, se estiver perto
    folga = MARGEM_KM / 111 / max(0.2, math.cos(math.radians(lat)))
    melhor = (MARGEM_KM, None)
    for cod, nome, polys in paises:
        for (x0, y0, x1, y1), aneis in polys:
            if x0 - folga <= lon <= x1 + folga and y0 - folga <= lat <= y1 + folga:
                for x, y in aneis[0]:
                    d = dist_km(lat, lon, y, x)
                    if d < melhor[0]:
                        melhor = (d, {"codigo": cod, "nome": nome})
    return melhor[1]
