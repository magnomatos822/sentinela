"""Pais a partir de lat/lon, sem servico externo (a posicao do usuario nao sai do servidor).

Fronteiras: Natural Earth 1:50m (dominio publico), reduzidas a codigo ISO-2, nome e coordenadas com
3 casas em app/dados/paises.json. Pontos no litoral podem cair fora do contorno simplificado; por isso,
fora de qualquer pais, vale o mais proximo ate MARGEM_KM.

Estados/provincias (1o nivel): Natural Earth 1:10m admin-1 em app/dados/regioes.json, com o codigo ISO 3166-2
(ex.: BR-CE) e o `diss_me` do Natural Earth (a IODA usa o mesmo numero como ne_region_id).

Municipios do Brasil: malha do IBGE (qualidade intermediaria, simplificada a ~400 m) em app/dados/municipios.json,
com o codigo IBGE de 7 digitos (fontes brasileiras como o InfoDengue usam esse codigo).
"""
import json
import math
import threading
from pathlib import Path

from .util import dist_km

ARQUIVO = Path(__file__).parent / "dados" / "paises.json"
ARQUIVO_REGIOES = Path(__file__).parent / "dados" / "regioes.json"
ARQUIVO_MUNICIPIOS = Path(__file__).parent / "dados" / "municipios.json"
MARGEM_KM = 30

_trava = threading.Lock()
_paises = None  # [(codigo, info, [(bbox, aneis), ...])]; info = o que pais() devolve
_regioes = None  # mesmo formato; info = o que regiao() devolve
_municipios = None


def _poligonos(p):
    polys = []
    for aneis in p["p"]:
        xs = [x for x, _ in aneis[0]]
        ys = [y for _, y in aneis[0]]
        polys.append(((min(xs), min(ys), max(xs), max(ys)), aneis))
    return polys


def _carregar():
    global _paises
    with _trava:
        if _paises is None:
            dados = json.loads(ARQUIVO.read_text(encoding="utf-8"))
            _paises = []
            for p in dados:
                info = {"codigo": p["c"], "codigo3": p.get("c3") or "", "nome": p["n"], "nomes_en": p.get("e") or []}
                _paises.append((p["c"], info, _poligonos(p)))
    return _paises


def _carregar_regioes():
    global _regioes
    with _trava:
        if _regioes is None:
            dados = json.loads(ARQUIVO_REGIOES.read_text(encoding="utf-8"))
            _regioes = [(p["i"], {"codigo": p["i"], "pais": p["c"], "nome": p["n"], "ne": p["d"]}, _poligonos(p))
                        for p in dados]
    return _regioes


def _carregar_municipios():
    global _municipios
    with _trava:
        if _municipios is None:
            dados = json.loads(ARQUIVO_MUNICIPIOS.read_text(encoding="utf-8"))
            _municipios = [(p["i"], {"codigo": p["i"]}, _poligonos(p)) for p in dados]
    return _municipios


def _localizar(itens, lat, lon):
    """Item cujo poligono contem o ponto; senao o de vertice mais proximo ate MARGEM_KM (litoral simplificado)."""
    for cod, info, polys in itens:
        for (x0, y0, x1, y1), aneis in polys:
            if x0 <= lon <= x1 and y0 <= lat <= y1 and dentro_poligono(lon, lat, aneis):
                return dict(info)
    folga = MARGEM_KM / 111 / max(0.2, math.cos(math.radians(lat)))
    melhor = (MARGEM_KM, None)
    for cod, info, polys in itens:
        for (x0, y0, x1, y1), aneis in polys:
            if x0 - folga <= lon <= x1 + folga and y0 - folga <= lat <= y1 + folga:
                for x, y in aneis[0]:
                    d = dist_km(lat, lon, y, x)
                    if d < melhor[0]:
                        melhor = (d, dict(info))
    return melhor[1]


def municipio(lat, lon):
    """{"codigo": "2304400"} (IBGE) se o ponto esta num municipio do Brasil; senao None."""
    p = pais(lat, lon)
    no_retangulo = -34.0 <= lat <= 5.5 and -74.0 <= lon <= -28.5
    if (p or {}).get("codigo") != "BR" and not (p is None and no_retangulo):
        return None  # fora do Brasil nao carrega a malha; sem pais no retangulo (ilhas, ex.: Noronha) tenta o IBGE
    return _localizar(_carregar_municipios(), lat, lon)


UF_IBGE = {"11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI",
           "23": "CE", "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES",
           "33": "RJ", "35": "SP", "41": "PR", "42": "SC", "43": "RS", "50": "MS", "51": "MT", "52": "GO", "53": "DF"}


_centros = {}


def centro_municipio(codigo):
    """(lat, lon) aproximado do municipio (media do contorno do maior poligono), pela malha local; None se nao achar."""
    codigo = str(codigo)
    if codigo not in _centros:
        _centros[codigo] = None
        for cod, _, polys in _carregar_municipios():
            if str(cod) == codigo:
                (x0, y0, x1, y1), aneis = max(polys, key=lambda p: (p[0][2] - p[0][0]) * (p[0][3] - p[0][1]))
                anel = aneis[0]
                _centros[codigo] = (sum(y for _, y in anel) / len(anel), sum(x for x, _ in anel) / len(anel))
                break
    return _centros[codigo]


def uf(lat, lon):
    """Sigla da UF pelo codigo IBGE do municipio (os 2 primeiros digitos); None fora do Brasil."""
    m = municipio(lat, lon)
    return UF_IBGE.get(str(m["codigo"])[:2]) if m else None


IBGE_MUNICIPIO = "https://servicodados.ibge.gov.br/api/v1/localidades/municipios/{codigo}"


def nome_municipio(codigo):
    """Nome oficial e UF do municipio pela API de localidades do IBGE (so o codigo sai do servidor). Nao muda: fica no
    disco (app/cache.py) e serve mesmo com o IBGE fora do ar."""
    from . import cache
    from .util import get_json

    def buscar():
        d = get_json(IBGE_MUNICIPIO.format(codigo=codigo))
        uf = (((d.get("microrregiao") or {}).get("mesorregiao") or {}).get("UF") or {})
        return {"nome": d["nome"], "uf": uf.get("sigla"), "uf_nome": uf.get("nome")}
    codigo = str(codigo)
    return cache.obter(("ibge_municipio", codigo), 365 * 86400, buscar, disco=True, velho_max=cache.SEMPRE)


def regiao(lat, lon):
    """{"codigo": "BR-CE", "pais": "BR", "nome": "Ceará", "ne": 621} ou None (oceano, ilha muito pequena)."""
    return _localizar(_carregar_regioes(), lat, lon)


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


def dist_borda_km(lat, lon, anel):
    """Distancia do ponto a borda do anel (segmentos, nao vertices: lados longos ficam perto mesmo com vertices
    longe). Projecao plana local centrada no ponto; erro pequeno nas distancias que importam (< ~1000 km)."""
    kx, ky = 111.32 * math.cos(math.radians(lat)), 110.57
    pts = [((x - lon) * kx, (y - lat) * ky) for x, y in anel]
    melhor = math.inf
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        dx, dy = x2 - x1, y2 - y1
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy)))
        melhor = min(melhor, math.hypot(x1 + t * dx, y1 + t * dy))
    return melhor


def _poligonos_do_pais(lat, lon):
    for cod, info, polys in _carregar():
        for (x0, y0, x1, y1), aneis in polys:
            if x0 <= lon <= x1 and y0 <= lat <= y1 and dentro_poligono(lon, lat, aneis):
                return polys
    return None


def dist_costa_km(lat, lon):
    """Distancia ate a borda do pais em que o ponto esta (fora de qualquer pais: 0). Perto do mar e a
    distancia ate a costa; junto a fronteira terrestre tambem fica pequena, por isso so serve combinada com
    outra evidencia de mar (ex.: o modelo marinho ter dados para o ponto)."""
    polys = _poligonos_do_pais(lat, lon)
    if not polys:
        return 0.0
    folga = 2.0  # graus: so aneis com caixa a ate ~200 km entram na conta
    return round(min(dist_borda_km(lat, lon, aneis[0]) for (x0, y0, x1, y1), aneis in polys
                     if x0 - folga <= lon <= x1 + folga and y0 - folga <= lat <= y1 + folga), 1)


def pais(lat, lon):
    """{"codigo": "BR", "codigo3": "BRA", "nome": "Brasil", "nomes_en": ["Brazil", ...]} ou None (oceano...).
    nomes_en serve para casar com fontes que citam o pais em texto (ex.: titulos da OMS)."""
    return _localizar(_carregar(), lat, lon)
