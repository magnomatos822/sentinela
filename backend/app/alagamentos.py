"""Onde ja alagou: historico proprio + camadas oficiais por municipio.

- Historico proprio: cada leitura de vias do TomTom feita pelos ciclos do servidor (ponto do .env e casas, em
  rua.montar) grava as ocorrencias de alagamento (categoria 11). Pontos a ate ALAG_FUNDIR_M viram um so; `dias` conta
  dias distintos em que alagou. Guarda a posicao do incidente publico, nunca a do usuario (regra 7).
- Camadas oficiais (ALAGAMENTO_FONTES): GeoJSON por municipio, so dentro da cobertura (codigo IBGE, regra 3).
"""
import math
import sqlite3
from datetime import datetime, timezone

from . import cache, config, local
from .config import ALAG_FUNDIR_M, ALAG_OFICIAL_CACHE_S, ALAG_RAIO_KM, ALAG_RUA_MAX, ALAGAMENTO_FONTES
from .util import dist_km, get_json

FONTE_PROPRIA = "Histórico do Sentinela (alagamentos do TomTom)"


def _con(con=None):
    c = con or sqlite3.connect(config.DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("""CREATE TABLE IF NOT EXISTS alagamentos(id INTEGER PRIMARY KEY, fonte TEXT, lat REAL, lon REAL, rua TEXT,
        primeiro TEXT, ultimo TEXT, dias INTEGER)""")
    c.execute("CREATE INDEX IF NOT EXISTS i_alag ON alagamentos(lat, lon)")
    return c


def _caixa(lat, km):
    d = km / 111
    return d, d / max(0.2, math.cos(math.radians(lat)))


def _rua(x):
    nomes = [n for n in (x.get("de"), x.get("para")) if n]
    return " → ".join(nomes) if nomes else (", ".join(x.get("vias") or []) or x.get("descricao"))


def registrar(vias, agora=None, con=None):
    """Grava os alagamentos de uma leitura de vias (infraestrutura.vias). Devolve quantos pontos novos."""
    lista = [x for x in (vias or {}).get("lista") or [] if x.get("categoria") == 11 and x.get("linha")]
    if not lista:
        return 0
    agora = agora or datetime.now(timezone.utc)
    hoje = agora.date().isoformat()
    c = _con(con)
    novos = 0
    try:
        for x in lista:
            lat, lon = x["linha"][len(x["linha"]) // 2]
            d, dlo = _caixa(lat, ALAG_FUNDIR_M / 1000)
            perto = [r for r in c.execute("SELECT * FROM alagamentos WHERE fonte='tomtom' AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
                                          (lat - d, lat + d, lon - dlo, lon + dlo))
                     if dist_km(lat, lon, r["lat"], r["lon"]) * 1000 <= ALAG_FUNDIR_M]
            if perto:
                r = min(perto, key=lambda r: dist_km(lat, lon, r["lat"], r["lon"]))
                dias = r["dias"] + (1 if r["ultimo"][:10] != hoje else 0)
                c.execute("UPDATE alagamentos SET ultimo=?, dias=?, rua=COALESCE(rua, ?) WHERE id=?",
                          (agora.isoformat(), dias, _rua(x), r["id"]))
            else:
                c.execute("INSERT INTO alagamentos(fonte, lat, lon, rua, primeiro, ultimo, dias) VALUES('tomtom',?,?,?,?,?,1)",
                          (round(lat, 5), round(lon, 5), _rua(x), agora.isoformat(), agora.isoformat()))
                novos += 1
        c.commit()
    finally:
        if con is None:
            c.close()
    return novos


def _proprios(lat, lon, raio_km, con=None):
    d, dlo = _caixa(lat, raio_km)
    c = _con(con)
    try:
        linhas = c.execute("SELECT * FROM alagamentos WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
                           (lat - d, lat + d, lon - dlo, lon + dlo)).fetchall()
    finally:
        if con is None:
            c.close()
    saida = []
    for r in linhas:
        km = dist_km(lat, lon, r["lat"], r["lon"])
        if km <= raio_km:
            saida.append({"lat": r["lat"], "lon": r["lon"], "rua": r["rua"], "vezes": r["dias"], "primeiro": r["primeiro"],
                          "ultimo": r["ultimo"], "fonte": FONTE_PROPRIA, "oficial": False, "km": round(km, 2)})
    return saida


def ler_geojson(f, j):
    """GeoJSON (EPSG:4326) -> pontos e areas (anel externo de cada poligono, [lat, lon])."""
    pontos, areas = [], []
    for x in (j or {}).get("features") or []:
        g = x.get("geometry") or {}
        tipo, coords = g.get("type"), g.get("coordinates") or []
        if tipo == "Point":
            tipo, coords = "MultiPoint", [coords]
        if tipo == "MultiPoint":
            pontos += [{"lat": round(y, 5), "lon": round(lo, 5), "rua": f["nome"], "fonte": f["fonte"], "ano": f["ano"],
                        "oficial": True} for lo, y, *_ in coords]
        elif tipo in ("Polygon", "MultiPolygon"):
            for pol in ([coords] if tipo == "Polygon" else coords):
                if pol and pol[0]:
                    areas.append({"poligono": [[round(y, 5), round(lo, 5)] for lo, y, *_ in pol[0]], "nome": f["nome"],
                                  "fonte": f["fonte"], "ano": f["ano"]})
    return {"pontos": pontos, "areas": areas}


def fontes_para(lat, lon):
    m = local.municipio(lat, lon)
    codigo = str(m["codigo"]) if m else None
    return [f for f in ALAGAMENTO_FONTES if codigo in f["ibge"]]


def _oficiais(lat, lon, raio_km, buscar=None):
    pontos, areas, erros = [], [], []
    for f in fontes_para(lat, lon):
        try:
            camada = cache.obter(("alagamento_oficial", f["id"]), ALAG_OFICIAL_CACHE_S,
                                 lambda f=f: ler_geojson(f, (buscar or get_json)(f["url"])), disco=True, velho_max=cache.SEMPRE)
        except Exception as e:
            erros.append(f"{f['nome']}: {type(e).__name__}")
            continue
        for p in camada["pontos"]:
            km = dist_km(lat, lon, p["lat"], p["lon"])
            if km <= raio_km:
                pontos.append({**p, "km": round(km, 2)})
        for a in camada["areas"]:
            km = min(dist_km(lat, lon, y, x) for y, x in a["poligono"])
            if km <= raio_km:
                areas.append({**a, "km": round(km, 2)})
    return pontos, areas, erros


def perto(lat, lon, raio_km=ALAG_RAIO_KM, con=None, buscar=None):
    """Onde ja alagou ate raio_km do ponto: historico proprio + camadas oficiais da cidade (se houver)."""
    proprios = _proprios(lat, lon, raio_km, con)
    pontos_of, areas, erros = _oficiais(lat, lon, raio_km, buscar)
    pontos = sorted(proprios, key=lambda p: (-p["vezes"], p["km"])) + sorted(pontos_of, key=lambda p: p["km"])
    oficial = bool(fontes_para(lat, lon))
    return {"pontos": pontos[:300], "areas": sorted(areas, key=lambda a: a["km"])[:50],
            "fontes": sorted({p["fonte"] for p in pontos} | {a["fonte"] for a in areas}),
            "cobertura_oficial": oficial, "raio_km": raio_km, "erros": erros,
            "nota": None if oficial else "Sem camada oficial de alagamentos para sua cidade: só o histórico que o Sentinela grava a cada chuva."}


def efeito(lat, lon, km, con=None):
    """Frase "ja alagou perto" para a tempestade (ou None)."""
    r = perto(lat, lon, km, con)
    n = len(r["pontos"]) + len(r["areas"])
    if not n:
        return None
    ex = next((p for p in r["pontos"] if p.get("vezes")), None) or (r["pontos"] or [None])[0]
    exemplo = ""
    if ex and ex.get("rua"):
        exemplo = f" (ex.: {ex['rua']}" + (f", {ex['vezes']} vez{'es' if ex['vezes'] > 1 else ''}" if ex.get("vezes") else "") + ")"
    elif r["areas"]:
        exemplo = f" (ex.: {r['areas'][0]['nome']})"
    return f"Já alagou perto: {n} ponto{'s' if n > 1 else ''} a até {km:g} km{exemplo}; evite ruas baixas e passagens sob viadutos."


def compacto(lat, lon, con=None):
    """Para o Modo Rua (vai no pontos.bin, muda devagar): os mais frequentes perto da casa, so o necessario."""
    r = perto(lat, lon, ALAG_RAIO_KM, con)
    pontos = [{"lat": p["lat"], "lon": p["lon"], "rua": p.get("rua"), "vezes": p.get("vezes"),
               "ultimo": (p.get("ultimo") or "")[:10] or None, "oficial": p["oficial"]} for p in r["pontos"]]
    for a in r["areas"]:
        ys, xs = [q[0] for q in a["poligono"]], [q[1] for q in a["poligono"]]
        pontos.append({"lat": round(sum(ys) / len(ys), 5), "lon": round(sum(xs) / len(xs), 5), "rua": a["nome"], "vezes": None,
                       "ultimo": None, "oficial": True})
    return {"pontos": pontos[:ALAG_RUA_MAX], "fontes": r["fontes"]}
