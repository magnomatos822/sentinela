"""Nivel do mar medido no marégrafo mais proximo (IOC/UNESCO Sea Level Station Monitoring Facility, VLIZ).

Rede global (~1.900 estacoes, leitura de minuto a minuto), sem chave; uso nao comercial (termos do site). A lista de
estacoes e baixada inteira e a mais proxima e escolhida aqui: a posicao do usuario nao sai do servidor (AGENTS.md,
regra 7). Estacao sem leitura ha mais de MAR_MAREGRAFO_PARADO_H horas e pulada.

Medido x previsto: o zero do marégrafo e o do modelo (Open-Meteo, nivel medio) sao diferentes, entao comparamos a
variacao de cada serie em torno da propria media nas horas em comum: "o mar esta X m acima/abaixo do previsto".
So contexto: nao existe limiar oficial para essa diferenca, entao ela nunca muda o nivel (AGENTS.md: nunca invente
limiar).
"""
from datetime import datetime, timedelta, timezone
from statistics import mean, median

from . import cache
from .config import IOC_LISTA_S, IOC_SERIE_S, MAR_MAREGRAFO_KM, MAR_MAREGRAFO_MIN_H, MAR_MAREGRAFO_PARADO_H
from .util import dist_km, get_json

IOC = "https://www.ioc-sealevelmonitoring.org/service.php"
FONTE = "IOC/UNESCO (marégrafos)"
# sensores de nivel, do preferido ao ultimo (radar, pressao, encoder, boia...); bateria e chaves ficam de fora
SENSORES = ("rad", "prs", "enc", "flt", "bub", "pwl", "wls", "ra2", "pr2", "prt", "aqu")


def _utc(s):
    """'2026-11-23 14:30:00(.000)' (UTC) -> datetime."""
    return datetime.strptime(s[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc) if s else None


def ler_estacoes(bruto):
    """Uma entrada por codigo (a lista repete a estacao por sensor), com a ultima leitura de qualquer sensor."""
    saida = {}
    for x in bruto or []:
        try:
            lat, lon = float(x["Lat"]), float(x["Lon"])
        except (KeyError, TypeError, ValueError):
            continue
        ultima = x.get("lasttime") or None
        atual = saida.get(x.get("Code"))
        if atual and (atual["ultima"] or "") >= (ultima or ""):
            continue
        saida[x.get("Code")] = {"codigo": x.get("Code"), "nome": (x.get("Location") or x.get("Code") or "").strip(),
                                "lat": lat, "lon": lon, "ultima": ultima}
    return list(saida.values())


def estacoes():
    return cache.obter(("ioc", "estacoes"), IOC_LISTA_S, lambda: ler_estacoes(get_json(f"{IOC}?query=stationlist&showall=a")),
                       disco=True, velho_max=cache.SEMPRE)


def mais_proxima(lat, lon, lista, agora, raio_km=MAR_MAREGRAFO_KM):
    """A estacao com leitura recente mais perto, ate raio_km; None se nao houver."""
    vivas = []
    for e in lista:
        u = _utc(e.get("ultima"))
        if u is None or agora - u > timedelta(hours=MAR_MAREGRAFO_PARADO_H):
            continue
        km = dist_km(lat, lon, e["lat"], e["lon"])
        if km <= raio_km:
            vivas.append((km, e))
    if not vivas:
        return None
    km, e = min(vivas, key=lambda x: x[0])
    return {**e, "km": round(km, 1)}


def serie_bruta(codigo, agora):
    ini, fim = agora - timedelta(hours=26), agora
    url = f"{IOC}?query=data&code={codigo}&timestart={ini:%Y-%m-%dT%H:%M}&timestop={fim:%Y-%m-%dT%H:%M}&format=json"
    return cache.obter(("ioc", "serie", codigo), IOC_SERIE_S, lambda: get_json(url))


def horaria(pontos):
    """(sensor, [(hora UTC, mediana do nivel)], ultimo ponto): o sensor preferido presente; a mediana por hora corta picos."""
    presentes = {p.get("sensor") for p in pontos or []}
    sensor = next((s for s in SENSORES if s in presentes), None)
    if not sensor:
        return None, [], None
    por_hora, ultimo = {}, None
    for p in pontos:
        if p.get("sensor") != sensor or not isinstance(p.get("slevel"), (int, float)):
            continue
        t = _utc(p.get("stime"))
        if t is None:
            continue
        h = (t + timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)   # hora mais proxima
        por_hora.setdefault(h, []).append(p["slevel"])
        if ultimo is None or t > ultimo[0]:
            ultimo = (t, p["slevel"])
    return sensor, sorted((h, median(v)) for h, v in por_hora.items()), ultimo


def comparar(obs, modelo, agora):
    """Diferenca (m) entre medido e previsto na hora em comum mais recente, cada serie em torno da propria media.
    None com menos de MAR_MAREGRAFO_MIN_H horas em comum. `modelo`: serie do mar.py ({"t": datetime, "mare"})."""
    prev = {}
    for p in modelo or []:
        t, m = p.get("t"), p.get("mare")
        if isinstance(t, datetime) and isinstance(m, (int, float)) and t <= agora:
            prev[t.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)] = m
    comuns = [(h, o, prev[h]) for h, o in obs if h in prev and agora - h <= timedelta(hours=25)]
    if len(comuns) < MAR_MAREGRAFO_MIN_H:
        return None, len(comuns)
    mo, mp = mean(o for _, o, _ in comuns), mean(p for _, _, p in comuns)
    _, o, p = comuns[-1]
    return round((o - mo) - (p - mp), 2), len(comuns)


def para_ponto(lat, lon, modelo, agora):
    """Bloco do card Mar e costa. Falha da fonte vira `erro`, nunca derruba o card."""
    try:
        est = mais_proxima(lat, lon, estacoes(), agora)
    except Exception as e:  # noqa: BLE001 - fonte externa: o card segue sem o bloco
        return {"fonte": FONTE, "erro": type(e).__name__}
    if not est:
        return {"fonte": FONTE, "cobertura": False, "raio_km": MAR_MAREGRAFO_KM}
    estacao = {"codigo": est["codigo"], "nome": est["nome"], "km": est["km"]}
    try:
        sensor, obs, ultimo = horaria(serie_bruta(est["codigo"], agora))
    except Exception as e:  # noqa: BLE001
        return {"fonte": FONTE, "cobertura": True, "estacao": estacao, "erro": type(e).__name__}
    if not obs:
        return {"fonte": FONTE, "cobertura": True, "estacao": estacao, "erro": "sem leitura de nível"}
    dif, n = comparar(obs, modelo, agora)
    return {"fonte": FONTE, "cobertura": True, "estacao": estacao, "sensor": sensor,
            "ultimo": {"t": ultimo[0].isoformat(), "nivel": round(ultimo[1], 3)},
            "serie": [{"t": h.isoformat(), "nivel": round(v, 3)} for h, v in obs if agora - h <= timedelta(hours=24)],
            "diferenca_m": dif, "comparadas_h": n}
