"""Aeronaves ao vivo perto de um ponto, com a rota programada de cada voo.

O ADS-B nao transmite plano de voo; a origem/destino vem de uma base publica por indicativo
(vrs-standing-data.adsb.lol), que pode estar desatualizada. Por isso cada rota leva `plausivel`:
o rumo atual precisa apontar (mais ou menos) para o destino.

Referencia de aeroporto do radar: o mais proximo do ponto pedido, do dataset OurAirports
(app/dados/aeroportos.json, licenca ODbL, https://ourairports.com/data/) — nunca um aeroporto fixo.
"""
import json
import math
import re
import threading
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .config import (ADSB_TIMEOUT_PRINCIPAL, AERONAVES_CACHE_S, RAIO_NM, ROTA_APROXIMACAO, ROTA_DESVIO_MAX,
                     ROTAS_TTL_S, TIMEOUT)
from .util import agora, dist_km, get_json

# (nome, url, timeout). Consultadas juntas e unidas (ver `unir`); mesmo formato readsb nas duas.
# A airplanes.live saiu em 11/2026 (403 fixo: exige cadastro).
FONTES = (("adsb.lol", "https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}", ADSB_TIMEOUT_PRINCIPAL),
          ("adsb.fi", "https://opendata.adsb.fi/api/v2/lat/{lat}/lon/{lon}/dist/{nm}", TIMEOUT))
URL_ROTA = "https://vrs-standing-data.adsb.lol/routes/{p}/{cs}.json"
ARQUIVO_AEROPORTOS = Path(__file__).parent / "dados" / "aeroportos.json"
INDICATIVO = re.compile(r"^[A-Z0-9]{3,8}$")

_trava = threading.Lock()
_cache_vivo = {}   # (lat, lon, nm) -> (instante, [aeronaves cruas])
_cache_rota = {}   # indicativo -> (expira_em, rota crua ou None)
_aeroportos = None
ROTA_FALHA_TTL_S = 300  # base fora do ar: tenta de novo logo


def _carregar_aeroportos():
    global _aeroportos
    if _aeroportos is None:
        _aeroportos = json.loads(ARQUIVO_AEROPORTOS.read_text(encoding="utf-8"))
    return _aeroportos


def aeroporto_proximo(lat, lon):
    """Aeroporto mais proximo do ponto (nome, lat, lon), ou None se o dataset esta vazio."""
    aps = _carregar_aeroportos()
    if not aps:
        return None
    a = min(aps, key=lambda p: dist_km(lat, lon, p["la"], p["lo"]))
    rotulo = a["n"] + (f" ({a['a']})" if a.get("a") else "")
    return {"nome": rotulo, "lat": a["la"], "lon": a["lo"]}


def rumo_graus(lat1, lon1, lat2, lon2):
    """Rumo inicial (0 = norte, sentido horario) de 1 para 2."""
    la1, la2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(la2)
    x = math.cos(la1) * math.sin(la2) - math.sin(la1) * math.cos(la2) * math.cos(dl)
    return math.degrees(math.atan2(y, x)) % 360


def desvio(a, b):
    return abs((a - b + 180) % 360 - 180)


def _motivo(e):
    """Motivo curto da falha de uma fonte (o card corta a mensagem em 80 caracteres)."""
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code}"
    r = getattr(e, "reason", e)
    if isinstance(r, TimeoutError):  # inclui o handshake TLS que estoura o tempo
        return "tempo esgotado"
    return type(r).__name__ if isinstance(r, BaseException) else str(r)[:30]


def _idade(a):
    """Segundos desde a ultima posicao (ou mensagem) da aeronave; sem informacao conta como a mais velha."""
    for k in ("seen_pos", "seen"):
        if isinstance(a.get(k), (int, float)):
            return a[k]
    return math.inf


def unir(listas):
    """Une as aeronaves de varias redes pelo hex ICAO, ficando com a posicao mais recente de cada uma.

    Cada rede comunitaria tem os seus receptores: numa regiao uma ve o que a outra nao ve (11/2026, a adsb.lol
    perdeu a cobertura em volta de um ponto onde a adsb.fi ainda via voos). Sem hex nao da para casar: entra como esta."""
    por_hex, sem_hex = {}, []
    for ac in listas:
        for a in ac:
            h = str(a.get("hex") or "").strip().lower()
            if not h:
                sem_hex.append(a)
            elif h not in por_hex or _idade(a) < _idade(por_hex[h]):
                por_hex[h] = a
    return list(por_hex.values()) + sem_hex


def _uma_fonte(url, timeout):
    d = get_json(url, timeout)
    return d.get("ac") or d.get("aircraft") or []


def baixar(lat, lon, nm):
    """Aeronaves cruas de todas as redes de FONTES (em paralelo, unidas pelo hex) num raio em milhas nauticas.

    Coordenadas arredondadas (~1 km) antes de sair. Devolve (aeronaves, fontes que responderam, falhas
    "nome: motivo"). Uma rede fora do ar nao derruba as outras; se todas falham, o erro traz o motivo de cada uma."""
    lat, lon = round(lat, 2), round(lon, 2)
    with ThreadPoolExecutor(max_workers=len(FONTES)) as ex:
        tarefas = [(nome, ex.submit(_uma_fonte, url.format(lat=lat, lon=lon, nm=nm), timeout))
                   for nome, url, timeout in FONTES]
    listas, fontes, falhas = [], [], []
    for nome, t in tarefas:
        try:
            listas.append(t.result())
            fontes.append(nome)
        except Exception as e:
            falhas.append(f"{nome}: {_motivo(e)}")
    if not fontes:
        raise RuntimeError("; ".join(falhas))
    return unir(listas), fontes, falhas


def buscar_ao_vivo(lat, lon, raio_km):
    """(aeronaves cruas, fontes, falhas) perto do ponto, como em `baixar`, reaproveitadas por AERONAVES_CACHE_S."""
    chave = (round(lat, 2), round(lon, 2), min(RAIO_NM, math.ceil(raio_km / 1.852) + 1))
    with _trava:
        c = _cache_vivo.get(chave)
        if c and time.monotonic() - c[0] < AERONAVES_CACHE_S:
            return c[1]
    res = baixar(*chave)
    with _trava:
        _cache_vivo.clear()  # so o ultimo ponto consultado interessa
        _cache_vivo[chave] = (time.monotonic(), res)
    return res


def rota_crua(indicativo):
    """Lista de aeroportos da rota (>= 2) na base publica, ou None. Guarda o resultado, inclusive a falta."""
    if not INDICATIVO.match(indicativo):
        return None
    with _trava:
        c = _cache_rota.get(indicativo)
        if c and time.monotonic() < c[0]:
            return c[1]
    ttl = ROTAS_TTL_S
    try:
        d = get_json(URL_ROTA.format(p=indicativo[:2], cs=indicativo))
        aps = [{"iata": a.get("iata") or "", "icao": a.get("icao") or "", "cidade": a.get("location") or "",
                "lat": float(a["lat"]), "lon": float(a["lon"])} for a in d.get("_airports") or []]
        rota = aps if len(aps) >= 2 else None
    except urllib.error.HTTPError as e:
        rota = None  # 404: indicativo sem rota na base
        if e.code != 404:
            ttl = ROTA_FALHA_TTL_S
    except Exception:
        rota, ttl = None, ROTA_FALHA_TTL_S
    with _trava:
        _cache_rota[indicativo] = (time.monotonic() + ttl, rota)
    return rota


def escolher_trecho(aps, lat, lon):
    """Em rotas com escala (A-B-C), o trecho em que a aeronave esta: menor desvio do caminho direto."""
    return min(zip(aps, aps[1:]),
               key=lambda od: dist_km(od[0]["lat"], od[0]["lon"], lat, lon)
               + dist_km(lat, lon, od[1]["lat"], od[1]["lon"])
               - dist_km(od[0]["lat"], od[0]["lon"], od[1]["lat"], od[1]["lon"]))


def em_aproximacao(km_destino, alt):
    """Perto do destino o rumo muda muito (circuito, vetoracao), entao ele nao serve para conferir a rota."""
    km_max, ft_max = ROTA_APROXIMACAO
    return km_destino < 15 or (km_destino < km_max and isinstance(alt, (int, float)) and alt < ft_max)


def montar_rota(aps, lat, lon, rumo, alt=None):
    if not aps:
        return None
    origem, destino = escolher_trecho(aps, lat, lon)
    plausivel = None
    if isinstance(rumo, (int, float)):
        km_destino = dist_km(lat, lon, destino["lat"], destino["lon"])
        plausivel = (em_aproximacao(km_destino, alt)
                     or desvio(rumo, rumo_graus(lat, lon, destino["lat"], destino["lon"])) <= ROTA_DESVIO_MAX)
    return {"origem": origem, "destino": destino, "plausivel": plausivel}


def listar(lat, lon, raio_km):
    ac, fontes, falhas = buscar_ao_vivo(lat, lon, raio_km)
    perto = []
    for a in ac:
        if not isinstance(a.get("lat"), (int, float)) or not isinstance(a.get("lon"), (int, float)):
            continue
        km = dist_km(lat, lon, a["lat"], a["lon"])
        if km <= raio_km:
            perto.append((km, a))
    indicativos = {str(a.get("flight") or "").strip().upper() for _, a in perto} - {""}
    with ThreadPoolExecutor(8) as ex:
        rotas = dict(zip(indicativos, ex.map(rota_crua, indicativos)))
    saida = []
    for km, a in sorted(perto, key=lambda x: x[0]):
        cs = str(a.get("flight") or "").strip().upper()
        rumo = a.get("track")
        saida.append({
            "id": cs or str(a.get("r") or a.get("hex") or "?").strip(),
            "tipo": str(a.get("t") or ""), "matricula": str(a.get("r") or ""),
            "lat": a["lat"], "lon": a["lon"], "km": km,
            "alt": a.get("alt_baro"), "rumo": rumo, "gs": a.get("gs"),
            "vs": a.get("baro_rate"), "squawk": str(a.get("squawk") or ""),
            "emerg": str(a.get("squawk")) in ("7500", "7600", "7700"),
            "rota": montar_rota(rotas.get(cs), a["lat"], a["lon"], rumo, a.get("alt_baro")),
        })
    return {"hora": agora().isoformat(timespec="seconds"), "centro": {"lat": lat, "lon": lon},
            "raio_km": raio_km, "aeroporto": aeroporto_proximo(lat, lon), "ac": saida,
            "fontes": fontes, "falhas": falhas}
