"""Interferencia de GPS perto do usuario, pelos avioes que transmitem ADS-B (metodo do GPSJam, gpsjam.org/faq).

Cada aviao informa a precisao da propria posicao (NACp). Com GPS bloqueado ou falsificado ela despenca; abaixo de
GPS_NACP_MIN (8 = erro maior que 0,05 milha nautica, o minimo da regra de ADS-B da FAA, 14 CFR 91.227) o aviao conta
como "GPS ruim". A area usa a formula do GPSJam, que tira 1 aviao ruim para nao acusar interferencia por causa de um
transponder so: 100 * (ruins - 1) / (bons + ruins), e a regua dele (2-10% media, acima de 10% alta), em GPS_PCT.
Entram so mensagens ADS-B de verdade (nao MLAT nem TIS-B, que nao trazem a precisao do aviao) e so avioes com
integridade declarada (SIL > 0): transponder com GPS sem certificacao informa NACp baixo o tempo todo.
Diferencas para o GPSJam: aqui e o retrato de agora num circulo de GPS_RAIO_KM (la, 24 h por hexagono), entao num
lugar com poucos voos a amostra e pequena e o card diz isso. Aviao em altitude ve mais interferencia que o chao, e
a fonte nao diz a causa (bloqueio, falsificacao, manobra, defeito).
"""
from . import aeronaves, cache
from .config import AMARELO, GPS_CACHE_S, GPS_MIN_AVIOES, GPS_NACP_MIN, GPS_PCT, GPS_RAIO_KM, VERDE
from .util import dist_km, nivel_por

FAIXAS = {VERDE: "baixa", AMARELO: "média"}   # nomes da regua do GPSJam; acima de AMARELO e "alta"


def _avioes(lat, lon):
    nm = int(GPS_RAIO_KM / 1.852) + 1
    # ~10 km: o mesmo retrato serve a vizinhos; aeronaves.baixar ainda arredonda para 2 casas antes de sair
    la, lo = round(lat, 1), round(lon, 1)
    return cache.obter(("gps_adsb", la, lo), GPS_CACHE_S, lambda: list(aeronaves.baixar(la, lo, nm)), ttl_falha=60)


def avaliar(avioes, lat, lon):
    """[aviao cru readsb] -> contagens e porcentagem do GPSJam; None na porcentagem com amostra pequena."""
    bons, ruins, ignorados = 0, [], 0
    for a in avioes:
        if not isinstance(a.get("lat"), (int, float)) or not isinstance(a.get("lon"), (int, float)):
            continue
        km = dist_km(lat, lon, a["lat"], a["lon"])
        if km > GPS_RAIO_KM:
            continue
        nacp, sil = a.get("nac_p"), a.get("sil")
        if not str(a.get("type") or "").startswith("adsb") or not isinstance(nacp, int) or (isinstance(sil, int) and sil == 0):
            ignorados += 1
            continue
        if nacp < GPS_NACP_MIN:
            ruins.append({"km": round(km), "alt": a.get("alt_baro"), "nacp": nacp,
                          "id": str(a.get("flight") or a.get("r") or a.get("hex") or "?").strip()})
        else:
            bons += 1
    total = bons + len(ruins)
    pct = round(max(0.0, 100 * (len(ruins) - 1) / total), 1) if total >= GPS_MIN_AVIOES else None
    return {"avioes": total, "bons": bons, "ruins": len(ruins), "ignorados": ignorados, "pct": pct,
            "lista": sorted(ruins, key=lambda r: r["km"])[:10]}


def interferencia(lat, lon, janela="24h"):
    avioes, fontes, falhas = _avioes(lat, lon)
    r = avaliar(avioes, lat, lon)
    nivel = nivel_por(r["pct"], GPS_PCT) if r["pct"] is not None else None
    return {**r, "raio_km": GPS_RAIO_KM, "nivel": nivel,
            "faixa": None if nivel is None else FAIXAS.get(nivel, "alta"), "fontes": fontes, "falhas": falhas}


def motivos(g):
    if not g or not g.get("nivel"):
        return []
    return [(g["nivel"], f"interferência de GPS {g['faixa']}: {g['ruins']} de {g['avioes']} aviões a até {g['raio_km']} km "
                         f"com posição imprecisa (ADS-B; régua do GPSJam)")]
