"""Medido em terra na regiao: confirma (ou nao) o que o satelite ve.

- METAR dos aeroportos (aviationweather.gov, global, sem chave): rajada, trovoada (TS, VCTS), chuva forte (+RA, +SHRA,
  +TSRA), nuvem de tempestade (CB) ou cumulo crescendo (TCU). A consulta vai por uma caixa arredondada a 1 grau (a
  posicao do usuario nao sai daqui com precisao), em cache de 10 min.
- Pluviometros do Cemaden (Brasil, por UF; ja usados no card Riscos): chuva da ultima hora. A fonte nao da a posicao da
  estacao, so o municipio: a distancia e pelo centro do municipio (local.centro_municipio).
Limiares de rajada e chuva: a regua dos avisos do INMET (config.py, ESTACOES_*).
"""
import math
import re
import time

from . import cache, local, riscos
from .config import (ESTACOES_CACHE_S, ESTACOES_CHUVA_1H_MM, ESTACOES_MAX_IDADE_S, ESTACOES_METAR_URL, ESTACOES_RAIO_KM,
                     ESTACOES_RAJADA_KMH, VERDE)
from .util import dist_km, get_json, nivel_por

KT = 1.852


def _caixa(lat, lon, km=ESTACOES_RAIO_KM):
    """Caixa arredondada para fora em graus inteiros: a mesma para todo mundo perto (e o que vai a fonte)."""
    d = km / 111
    dlo = d / max(0.2, math.cos(math.radians(lat)))
    return (math.floor(lat - d), math.floor(lon - dlo), math.ceil(lat + d), math.ceil(lon + dlo))


def ler_metar(x, agora):
    """Uma observacao METAR (JSON da aviationweather.gov) -> estacao no formato comum, ou None se velha/estranha."""
    t = x.get("obsTime")
    if not isinstance(t, (int, float)) or agora - t > ESTACOES_MAX_IDADE_S or x.get("lat") is None:
        return None
    bruto = x.get("rawOb") or ""
    tempo = str(x.get("wxString") or "")
    fenomenos = []
    trovoada = "TS" in tempo
    if trovoada:
        fenomenos.append("trovoada" if re.search(r"(^|\s)[+-]?TS", tempo) else "trovoada perto")
    if re.search(r"\+(TS|SH)?RA", tempo):
        fenomenos.append("chuva forte")
    elif re.search(r"(^|\s)-?(TS|SH)?RA", tempo):
        fenomenos.append("chuva")
    if re.search(r"\d{3}CB\b", bruto):
        fenomenos.append("nuvem de tempestade (CB)")
    elif re.search(r"\d{3}TCU\b", bruto):
        fenomenos.append("nuvens crescendo (TCU)")
    rajada = x.get("wgst")
    return {"fonte": "METAR", "nome": f"Aeroporto {x.get('icaoId')}", "lat": x["lat"], "lon": x["lon"], "t": t,
            "rajada_kmh": round(rajada * KT) if isinstance(rajada, (int, float)) else None,
            "vento_kmh": round(x["wspd"] * KT) if isinstance(x.get("wspd"), (int, float)) else None,
            "chuva_1h": None, "trovoada": trovoada, "chuva_forte": "chuva forte" in fenomenos, "fenomenos": fenomenos}


def metar(lat, lon, agora, buscar=None):
    caixa = _caixa(lat, lon)
    bruto = cache.obter(("metar", *caixa), ESTACOES_CACHE_S,
                        lambda: (buscar or get_json)(ESTACOES_METAR_URL.format(bbox=",".join(str(v) for v in caixa))), ttl_falha=300)
    lista = [ler_metar(x, agora) for x in bruto if isinstance(x, dict)] if isinstance(bruto, list) else []
    mais_novo = {}
    for e in filter(None, lista):   # a fonte manda as ultimas 2 h: fica a mais nova de cada aeroporto
        if e["nome"] not in mais_novo or e["t"] > mais_novo[e["nome"]]["t"]:
            mais_novo[e["nome"]] = e
    return list(mais_novo.values())


def cemaden(lat, lon, agora):
    """Pluviometros das UFs da regiao com chuva na ultima hora (posicao = centro do municipio)."""
    d = ESTACOES_RAIO_KM / 111
    ufs = {local.uf(lat + a * d, lon + b * d / max(0.2, math.cos(math.radians(lat))))
           for a, b in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1), (0.7, 0.7), (0.7, -0.7), (-0.7, 0.7), (-0.7, -0.7))}
    saida = []
    for uf in filter(None, ufs):
        try:
            todas = riscos._estacoes(uf)
        except Exception:
            continue
        for x in todas:
            mm = riscos._mm(x.get("acc1hr"))
            t = riscos._leitura(x.get("datahoraUltimovalor"))
            if mm <= 0 or not t or agora - t.timestamp() > ESTACOES_MAX_IDADE_S:
                continue
            centro = local.centro_municipio(x.get("codibge"))
            if not centro:
                continue
            saida.append({"fonte": "Cemaden", "nome": f"Pluviômetro em {(x.get('cidade') or '').strip().title()}", "lat": centro[0],
                          "lon": centro[1], "t": t.timestamp(), "rajada_kmh": None, "vento_kmh": None, "chuva_1h": mm,
                          "trovoada": False, "chuva_forte": mm >= ESTACOES_CHUVA_1H_MM[0], "fenomenos": [], "aprox": True})
    return saida


def nivel_estacao(e):
    """Nivel do que a estacao mede agora (regua do INMET para rajada e chuva; trovoada so Atencao)."""
    n = VERDE
    if e.get("rajada_kmh") is not None:
        n = max(n, nivel_por(e["rajada_kmh"], ESTACOES_RAJADA_KMH))
    if e.get("chuva_1h") is not None:
        n = max(n, nivel_por(e["chuva_1h"], ESTACOES_CHUVA_1H_MM))
    if e.get("trovoada") or e.get("chuva_forte"):
        n = max(n, 1)
    return n


def frase(e):
    partes = list(e["fenomenos"])
    if e.get("rajada_kmh"):
        partes.append(f"rajada de {e['rajada_kmh']} km/h")
    if e.get("chuva_1h"):
        partes.append(f"{e['chuva_1h']:.0f} mm na última hora")
    return ", ".join(partes)


def para_ponto(lat, lon, agora=None, buscar_metar=None):
    """Estacoes ate ESTACOES_RAIO_KM do ponto com o que medem agora; as que medem algo vem primeiro."""
    agora = agora or time.time()
    lista, erros = [], []
    for nome, fn in (("METAR", lambda: metar(lat, lon, agora, buscar_metar)), ("Cemaden", lambda: cemaden(lat, lon, agora))):
        try:
            lista += fn()
        except Exception as e:
            erros.append(f"{nome}: {type(e).__name__}")
    saida = []
    for e in lista:
        km = dist_km(lat, lon, e["lat"], e["lon"])
        if km <= ESTACOES_RAIO_KM:
            e = {**e, "km": round(km, 1), "nivel": nivel_estacao(e), "texto": frase(e)}
            saida.append(e)
    saida.sort(key=lambda e: (-e["nivel"], not e["texto"], e["km"]))
    return {"lista": saida[:15], "erros": erros}
