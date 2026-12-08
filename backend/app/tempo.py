"""Tempo e clima no ponto do usuario, em qualquer lugar do mundo (AGENTS.md).

Fonte global e sem chave: Open-Meteo Forecast (modelos nacionais combinados), com timezone=auto, ou seja, o fuso
vem da posicao. Agora + series horarias na janela pedida + proximos dias + UV (o UV e informativo).
O nivel olha as proximas TEMPO_AVALIA_H horas: chuva e neve do dia, rajada, calor, frio extremo e granizo.
"""
import math
from datetime import datetime, timedelta, timezone

from . import ambiente, cache
from .config import AMARELO, JANELAS, LIMIAR, TEMPO_AVALIA_H, TEMPO_CACHE_S, TEMPO_DIAS, TEMPO_GRANIZO, VERDE
from .util import get_json, nivel_por, previsao, reidratar_datas

PREVISAO = "https://api.open-meteo.com/v1/forecast"
ATUAL = ("temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,"
         "pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day")
HORARIO = ("temperature_2m,apparent_temperature,precipitation_probability,precipitation,snowfall,weather_code,"
           "wind_speed_10m,wind_gusts_10m,uv_index")
DIARIO = ("weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,"
          "precipitation_sum,precipitation_probability_max,snowfall_sum,wind_gusts_10m_max,uv_index_max,sunrise,sunset")

# Codigo de tempo WMO (Open-Meteo) -> (descricao, icone). Icones: limpo, parcial, nublado, nevoa, chuva, trovoada, neve
CONDICOES = {
    0: ("Céu limpo", "limpo"), 1: ("Predomínio de sol", "limpo"), 2: ("Parcialmente nublado", "parcial"),
    3: ("Nublado", "nublado"), 45: ("Nevoeiro", "nevoa"), 48: ("Nevoeiro com geada", "nevoa"),
    51: ("Garoa fraca", "chuva"), 53: ("Garoa", "chuva"), 55: ("Garoa forte", "chuva"),
    56: ("Garoa congelante", "chuva"), 57: ("Garoa congelante forte", "chuva"),
    61: ("Chuva fraca", "chuva"), 63: ("Chuva moderada", "chuva"), 65: ("Chuva forte", "chuva"),
    66: ("Chuva congelante", "chuva"), 67: ("Chuva congelante forte", "chuva"),
    71: ("Neve fraca", "neve"), 73: ("Neve moderada", "neve"), 75: ("Neve forte", "neve"), 77: ("Grãos de neve", "neve"),
    80: ("Pancadas de chuva fracas", "chuva"), 81: ("Pancadas de chuva", "chuva"), 82: ("Pancadas de chuva fortes", "chuva"),
    85: ("Pancadas de neve", "neve"), 86: ("Pancadas de neve fortes", "neve"),
    95: ("Trovoada", "trovoada"), 96: ("Trovoada com granizo", "trovoada"), 99: ("Trovoada com granizo forte", "trovoada"),
}



def condicao(codigo):
    if not isinstance(codigo, (int, float)):
        return None, None
    return CONDICOES.get(int(codigo), ("Condição desconhecida", "nublado"))


def _num(v):
    return v if isinstance(v, (int, float)) else None


def buscar(lat, lon, janela="24h"):
    passado_h, futuro_h = JANELAS[janela]
    passado_d = math.ceil(passado_h / 24)
    futuro_d = max(math.ceil(futuro_h / 24) + 1, TEMPO_DIAS + 1)
    return get_json(f"{PREVISAO}?latitude={lat}&longitude={lon}&current={ATUAL}&hourly={HORARIO}&daily={DIARIO}"
                    f"&past_days={passado_d}&forecast_days={futuro_d}&timezone=auto")


def montar(d, agora, janela="24h"):
    fuso = timezone(timedelta(seconds=d.get("utc_offset_seconds") or 0))
    hora = lambda s: datetime.fromisoformat(s).replace(tzinfo=fuso)
    c = d.get("current") or {}
    h = d.get("hourly") or {}
    tempos = [hora(t) for t in h.get("time") or []]
    col = lambda k: list(h.get(k) or []) + [None] * (len(tempos) - len(h.get(k) or []))
    passado_h, futuro_h = JANELAS[janela]
    ini, fim = agora - timedelta(hours=passado_h), agora + timedelta(hours=futuro_h)
    horas = [{"t": t, "temp": _num(te), "sensacao": _num(se), "chuva_prob": _num(pp), "chuva": _num(pr), "neve": _num(sn),
              "codigo": _num(co), "vento": _num(ve), "rajada": _num(ra), "uv": _num(uv)}
             for t, te, se, pp, pr, sn, co, ve, ra, uv in zip(tempos, col("temperature_2m"), col("apparent_temperature"),
                                                               col("precipitation_probability"), col("precipitation"),
                                                               col("snowfall"), col("weather_code"), col("wind_speed_10m"),
                                                               col("wind_gusts_10m"), col("uv_index"))]
    serie = [p for p in horas if ini <= p["t"] <= fim]
    hoje = agora.astimezone(fuso).date()
    perto = min(horas, key=lambda p: abs((p["t"] - agora).total_seconds())) if horas else {}
    uv, uv_amanha = ambiente.uv_do_dia(tempos, col("uv_index"), hoje, perto.get("uv"))

    desc, icone = condicao(c.get("weather_code"))
    atual = {"temp": _num(c.get("temperature_2m")), "sensacao": _num(c.get("apparent_temperature")),
             "umidade": _num(c.get("relative_humidity_2m")), "chuva": _num(c.get("precipitation")),
             "nuvens": _num(c.get("cloud_cover")), "pressao": _num(c.get("pressure_msl")),
             "vento": _num(c.get("wind_speed_10m")), "vento_dir": _num(c.get("wind_direction_10m")),
             "rajada": _num(c.get("wind_gusts_10m")), "dia": c.get("is_day") != 0, "codigo": _num(c.get("weather_code")),
             "condicao": desc, "icone": icone}

    dd = d.get("daily") or {}
    get = lambda k, i: (dd.get(k) or [])[i] if i < len(dd.get(k) or []) else None
    dias = []
    for i, dia in enumerate(dd.get("time") or []):
        if dia < hoje.isoformat() or len(dias) >= TEMPO_DIAS:
            continue
        desc_d, icone_d = condicao(get("weather_code", i))
        nascer, por = get("sunrise", i), get("sunset", i)
        dias.append({"dia": dia, "codigo": _num(get("weather_code", i)), "condicao": desc_d, "icone": icone_d,
                     "max": _num(get("temperature_2m_max", i)), "min": _num(get("temperature_2m_min", i)),
                     "sensacao_max": _num(get("apparent_temperature_max", i)),
                     "sensacao_min": _num(get("apparent_temperature_min", i)),
                     "chuva": _num(get("precipitation_sum", i)), "chuva_prob": _num(get("precipitation_probability_max", i)),
                     "neve": _num(get("snowfall_sum", i)), "rajada": _num(get("wind_gusts_10m_max", i)),
                     "uv_max": _num(get("uv_index_max", i)),
                     "nascer": hora(nascer) if nascer else None, "por": hora(por) if por else None})
    hoje_d = dias[0] if dias and dias[0]["dia"] == hoje.isoformat() else None
    sol = {"nascer": hoje_d["nascer"], "por": hoje_d["por"]} if hoje_d and hoje_d["nascer"] and hoje_d["por"] else None
    return {"fuso": d.get("timezone"), "agora": atual, "serie": serie, "proximas": [p for p in horas if agora < p["t"]],
            "dias": dias, "uv": uv, "uv_amanha": uv_amanha, "sol": sol}


def _quando(dia, hoje):
    if dia == hoje.isoformat():
        return "hoje"
    if dia == (hoje + timedelta(days=1)).isoformat():
        return "amanhã"
    return datetime.fromisoformat(dia).strftime("%d/%m")


def avaliar(m, agora):
    """(nivel, motivos) para as proximas TEMPO_AVALIA_H horas no ponto."""
    proximas = m.pop("proximas")
    fuso = proximas[0]["t"].tzinfo if proximas else timezone.utc  # fuso do local (timezone=auto)
    hoje = agora.astimezone(fuso).date()
    fim = agora + timedelta(hours=TEMPO_AVALIA_H)
    prox = [p for p in proximas if p["t"] <= fim]
    dias = [x for x in m["dias"] if x["dia"] <= fim.astimezone(fuso).date().isoformat()]
    motivos = []

    def regra(valor, par, texto, invertido=False):
        if valor is None:
            return
        n = nivel_por(-valor, tuple(-x for x in par)) if invertido else nivel_por(valor, par)
        n = previsao(n)   # tudo aqui e previsao: no maximo Alerta
        if n > VERDE:
            motivos.append((n, texto))

    chuva = max(dias, key=lambda x: x["chuva"] or 0, default=None)
    if chuva and chuva["chuva"]:
        regra(chuva["chuva"], LIMIAR["chuva_dia_mm"], f"chuva de até {chuva['chuva']:.0f} mm prevista ({_quando(chuva['dia'], hoje)})")
    neve = max(dias, key=lambda x: x["neve"] or 0, default=None)
    if neve and neve["neve"]:
        regra(neve["neve"], LIMIAR["neve_dia_cm"], f"neve de até {neve['neve']:.0f} cm prevista ({_quando(neve['dia'], hoje)})")
    rajadas = [p for p in prox if p["rajada"] is not None]
    if rajadas:
        r = max(rajadas, key=lambda p: p["rajada"])
        regra(r["rajada"], LIMIAR["rajada_kmh"],
              f"rajadas de até {r['rajada']:.0f} km/h ({_quando(r['t'].date().isoformat(), hoje)} {r['t'].strftime('%H:%M')})")
    sens = [p for p in prox if p["sensacao"] is not None]
    if sens:
        q = max(sens, key=lambda p: p["sensacao"])
        regra(q["sensacao"], LIMIAR["sensacao_c"], f"calor extremo: sensação de {q['sensacao']:.0f} °C ({_quando(q['t'].date().isoformat(), hoje)})")
        f = min(sens, key=lambda p: p["sensacao"])
        regra(f["sensacao"], LIMIAR["frio_c"], f"frio extremo: sensação de {f['sensacao']:.0f} °C ({_quando(f['t'].date().isoformat(), hoje)})",
              invertido=True)
    granizo = next((p for p in prox if p["codigo"] in TEMPO_GRANIZO), None)
    if granizo:
        motivos.append((AMARELO, f"trovoada com granizo prevista ({_quando(granizo['t'].date().isoformat(), hoje)} "
                                 f"{granizo['t'].strftime('%H:%M')})"))
    nivel = max((n for n, _ in motivos), default=VERDE)
    return nivel, [t for _, t in sorted(motivos, key=lambda x: -x[0])]


def para_ponto(lat, lon, janela="24h", agora=None):
    lat, lon = round(lat, 2), round(lon, 2)  # ~1 km para a fonte externa (AGENTS.md, regra 7)
    chave = ("tempo", lat, lon, janela)
    if agora is not None:  # relogio fixo: calcula e grava para as proximas consultas
        return cache.guardar(chave, TEMPO_CACHE_S, _calcular(lat, lon, janela, agora), disco=True, velho_max=cache.SEMPRE)
    # app/cache.py: memoria + disco (some reinicio); com a fonte fora, o ultimo bom vem com `velho_de` (memoria de crise).
    # No disco as datas viram texto: reidratar devolve datetime para quem faz conta com elas.
    v, meta = cache.obter_meta(chave, TEMPO_CACHE_S, lambda: _calcular(lat, lon, janela, datetime.now(timezone.utc)),
                               disco=True, velho_max=cache.SEMPRE, renovar=True)
    v = reidratar_datas(v)
    if meta["velho"]:
        v = {**v, "velho_de": datetime.fromtimestamp(meta["gravado"], timezone.utc).isoformat()}
    return v


def _calcular(lat, lon, janela, agora):
    m = montar(buscar(lat, lon, janela), agora, janela)
    nivel, motivos = avaliar(m, agora)
    saida = {"lat": lat, "lon": lon, "janela": janela, **m, "nivel": nivel, "motivos": motivos, "atualizado": agora}
    return saida


def resumo(r):
    a = r.get("agora") or {}
    partes = []
    if a.get("temp") is not None:
        partes.append(f"{a['temp']:.0f} °C" + (f" ({a['condicao'].lower()})" if a.get("condicao") else ""))
    if a.get("sensacao") is not None and a.get("temp") is not None and abs(a["sensacao"] - a["temp"]) >= 2:
        partes.append(f"sensação {a['sensacao']:.0f} °C")
    hoje = (r.get("dias") or [None])[0]
    if hoje and hoje.get("max") is not None and hoje.get("min") is not None:
        partes.append(f"hoje {hoje['min']:.0f}–{hoje['max']:.0f} °C")
    if hoje and hoje.get("chuva_prob") is not None:
        partes.append(f"chuva {hoje['chuva_prob']:.0f}%")
    return " · ".join(partes) or "Sem previsão do tempo para este ponto"
