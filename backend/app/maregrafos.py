"""Nivel do mar medido no marégrafo mais proximo (IOC/UNESCO Sea Level Station Monitoring Facility, VLIZ).

Rede global (~1.900 estacoes, leitura de minuto a minuto), sem chave; uso nao comercial (termos do site). A lista de
estacoes e baixada inteira e a mais proxima e escolhida aqui: a posicao do usuario nao sai do servidor (AGENTS.md,
regra 7). Estacao sem leitura ha mais de MAR_MAREGRAFO_PARADO_H horas e pulada.

Medido x previsto, so com medidas que resistem ao erro de horario do modelo (que chega a dezenas de minutos: em
Fortaleza, 11/2026, a mare medida vinha ~35 min depois da do modelo, e comparar hora a hora dava "50 cm abaixo" num dia
calmo): (1) o deslocamento de horario que melhor encaixa as duas curvas, cada uma em torno da propria media (os zeros
sao diferentes); (2) as proximas mares do modelo corrigidas por esse deslocamento; (3) a amplitude medida x prevista.
Elevacao persistente do nivel medio (sobre-elevacao) nao aparece aqui: pediria a media de semanas do proprio marégrafo.
So contexto: nada disso muda o nivel (nao ha limiar oficial).
"""
from datetime import datetime, timedelta, timezone
from statistics import mean, median

from . import cache
from .config import (IOC_LISTA_S, IOC_SERIE_S, MAR_ATRASO_MIN_MIN, MAR_ENCAIXE_AMP_MIN_M, MAR_ENCAIXE_MAX_MIN,
                     MAR_ENCAIXE_PASSO_MIN, MAR_ENCAIXE_RMS_FRACAO, MAR_MAREGRAFO_KM, MAR_MAREGRAFO_MIN_H, MAR_MAREGRAFO_PARADO_H)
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


def _interpolador(modelo):
    pts = sorted((p["t"].astimezone(timezone.utc), p["mare"]) for p in modelo or []
                 if isinstance(p.get("t"), datetime) and isinstance(p.get("mare"), (int, float)))

    def valor(t):
        for (a, va), (b, vb) in zip(pts, pts[1:]):
            if a <= t <= b:
                return va + (vb - va) * ((t - a) / (b - a) if b > a else 0)
        return None
    return valor, pts


def encaixe(obs, modelo, agora):
    """Deslocamento de horario entre medido e modelo: o L (min) em que medido(t) ~ modelo(t + L), cada serie em torno da
    propria media, nas ultimas 24 h. atraso_min = -L: positivo = a mare medida chega DEPOIS do horario do modelo.
    Devolve tambem as amplitudes e se o encaixe e bom o bastante para corrigir horario."""
    valor, pts = _interpolador(modelo)
    janela = [(t, o) for t, o in obs if timedelta(0) <= agora - t <= timedelta(hours=24)]
    if len(janela) < MAR_MAREGRAFO_MIN_H or not pts:
        return {"comparadas_h": len(janela)}
    melhor = None
    for lag in range(-MAR_ENCAIXE_MAX_MIN, MAR_ENCAIXE_MAX_MIN + 1, MAR_ENCAIXE_PASSO_MIN):
        pares = [(o, valor(t + timedelta(minutes=lag))) for t, o in janela]
        pares = [(o, m) for o, m in pares if m is not None]
        if len(pares) < MAR_MAREGRAFO_MIN_H:
            continue
        mo, mm = mean(o for o, _ in pares), mean(m for _, m in pares)
        rms = mean(((o - mo) - (m - mm)) ** 2 for o, m in pares) ** 0.5
        if melhor is None or rms < melhor[1]:
            melhor = (lag, rms)
    amp_med = max(o for _, o in janela) - min(o for _, o in janela)
    prev = [v for t, v in pts if janela[0][0] <= t <= janela[-1][0]]
    amp_prev = (max(prev) - min(prev)) if prev else None
    if melhor is None:
        return {"comparadas_h": len(janela), "amplitude_medida": round(amp_med, 2)}
    bom = amp_med >= MAR_ENCAIXE_AMP_MIN_M and melhor[1] <= MAR_ENCAIXE_RMS_FRACAO * amp_med
    return {"comparadas_h": len(janela), "atraso_min": -melhor[0], "erro_medio_m": round(melhor[1], 3), "encaixe_bom": bom,
            "amplitude_medida": round(amp_med, 2), "amplitude_prevista": round(amp_prev, 2) if amp_prev is not None else None}


def mares_corrigidas(proximas, atraso_min):
    """Proximas mares do modelo no horario provavel pelo marégrafo (modelo + atraso)."""
    saida = []
    for m in proximas or []:
        t = m.get("t")
        if isinstance(t, datetime):
            saida.append({"tipo": m["tipo"], "modelo": t.isoformat(), "provavel": (t + timedelta(minutes=atraso_min)).isoformat(),
                          "altura": m.get("altura")})
    return saida


def para_ponto(lat, lon, modelo, agora, proximas=None):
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
    enc = encaixe(obs, modelo, agora)
    corrige = enc.get("encaixe_bom") and abs(enc.get("atraso_min") or 0) >= MAR_ATRASO_MIN_MIN
    return {"fonte": FONTE, "cobertura": True, "estacao": estacao, "sensor": sensor,
            "ultimo": {"t": ultimo[0].isoformat(), "nivel": round(ultimo[1], 3)},
            "serie": [{"t": h.isoformat(), "nivel": round(v, 3)} for h, v in obs if agora - h <= timedelta(hours=24)],
            **enc, "mares_corrigidas": mares_corrigidas(proximas, enc["atraso_min"]) if corrige else []}
