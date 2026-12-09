"""Cabos submarinos de internet que chegam perto do usuario (Submarine Cable Map, TeleGeography, CC BY-NC-SA 3.0).

A fonte da onde cada cabo chega a terra (ponto de chegada), o ano em que entrou em operacao e os outros pontos que
ele liga; NAO diz se o cabo esta funcionando. Por isso o bloco e contexto (de onde vem a internet da regiao) e nunca
muda o nivel; a queda de trafego medida continua com o Cloudflare Radar e o IODA. Pontos de chegada a ate
CABOS_RAIO_KM (no maximo CABOS_PONTOS); sem nenhum no raio (interior, pais sem costa), o mais proximo, com a distancia.
Coordenadas do usuario nao saem do servidor: o arquivo de pontos e baixado inteiro e o recorte e feito aqui.
"""
from . import cache
from .config import CABOS_CACHE_S, CABOS_PONTOS, CABOS_RAIO_KM
from .util import dist_km, get_json

PONTOS = "https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json"
PONTO = "https://www.submarinecablemap.com/api/v3/landing-point/{id}.json"


def _pontos():
    """[[id, nome, lat, lon]] de todos os pontos de chegada (~1.900; o GeoJSON tem 360 KB, a lista guardada e menor)."""
    def buscar():
        saida = []
        for f in get_json(PONTOS, 30).get("features") or []:
            p, g = f.get("properties") or {}, (f.get("geometry") or {}).get("coordinates") or []
            if p.get("id") and len(g) == 2 and not p.get("is_tbd"):
                saida.append([p["id"], p.get("name") or p["id"], round(g[1], 4), round(g[0], 4)])
        if not saida:
            raise ValueError("Submarine Cable Map sem pontos de chegada")
        return saida
    return cache.obter(("cabos_pontos",), CABOS_CACHE_S, buscar, disco=True, velho_max=cache.SEMPRE)


def _ponto(ident):
    return cache.obter(("cabos_ponto", ident), CABOS_CACHE_S, lambda: get_json(PONTO.format(id=ident), 30),
                       disco=True, velho_max=cache.SEMPRE)


def pais_do_ponto(nome):
    return nome.rsplit(", ", 1)[-1] if ", " in nome else nome


def cabos(lat, lon, janela="24h"):
    pontos = _pontos()
    nomes = {p[0]: p[1] for p in pontos}
    perto = sorted(((dist_km(lat, lon, la, lo), i, n) for i, n, la, lo in pontos), key=lambda x: x[0])
    escolhidos = [x for x in perto if x[0] <= CABOS_RAIO_KM][:CABOS_PONTOS] or perto[:1]
    saida, unicos = [], set()
    for km, ident, nome in escolhidos:
        d = _ponto(ident)
        proprio = d.get("country") or pais_do_ponto(nome)
        lista = []
        for c in d.get("cables") or []:
            outros = [nomes.get(x, x) for x in c.get("landing_points") or [] if x != ident]
            paises = sorted({pais_do_ponto(n) for n in outros} - {proprio})
            lista.append({"id": c.get("id"), "nome": c.get("name") or c.get("id"), "ano": c.get("rfs_year"),
                          "planejado": bool(c.get("is_planned")), "paises": paises,
                          "nacional": not paises and bool(outros)})
            if not c.get("is_planned"):
                unicos.add(c.get("id"))
        lista.sort(key=lambda c: (c["planejado"], -(c["ano"] or 0)))
        saida.append({"id": ident, "nome": d.get("name") or nome, "pais": proprio, "km": round(km), "cabos": lista})
    return {"raio_km": CABOS_RAIO_KM, "no_raio": bool(escolhidos) and escolhidos[0][0] <= CABOS_RAIO_KM,
            "pontos": saida, "em_operacao": len(unicos)}
