"""Mar e costa no ponto do usuario: mare, ondas e swell, vento costeiro, corrente, agua e sol (AGENTS.md); e o que e
medido na costa: nivel do mar no marégrafo mais proximo (app/maregrafos.py) e tsunami (app/tsunami.py).

Fontes globais e sem chave: Open-Meteo Marine (ondas, swell, corrente, agua e nivel do mar com mare) e
Open-Meteo Forecast (vento, nascer/por do sol). So existe no litoral: o modelo tem mare para o ponto E ele
esta a ate MAR_LITORAL_KM da costa (Natural Earth). So ondas nao basta (lagoas como o Guaiba tem ondas e nao
tem mare); so mare tambem nao (o modelo devolve mare em celulas ate ~25 km para dentro do continente).
A mare do modelo e aproximada (resolucao horaria, horarios refinados por interpolacao); para navegacao
vale a tabua oficial (no Brasil, a da Marinha/DHN).
"""
import contextvars
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import ambiente, cache, local, maregrafos, tsunami
from .config import (AMARELO, JANELAS, MAR_AVANCO_MARE_FRACAO, MAR_AVANCO_ONDA_M, MAR_CACHE_S, MAR_LITORAL_KM,
                     MAR_MAX_FUTURO_H, MAR_RESSACA_M, MAR_SIZIGIA_DIAS, VERMELHO)
from .util import dist_km, get_json, previsao, reidratar_datas

MARINHO = "https://marine-api.open-meteo.com/v1/marine"
PREVISAO = "https://api.open-meteo.com/v1/forecast"
CAMPOS_MAR = ("wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,"
              "wind_wave_height,sea_level_height_msl,sea_surface_temperature,ocean_current_velocity,ocean_current_direction")

LUA_NOVA_REF = datetime(2000, 1, 6, 18, 14, tzinfo=timezone.utc)  # lua nova de referencia
MES_SINODICO = 29.530588853



# --- astronomia e mare -------------------------------------------------------------------------
def fase_lua(quando):
    """(idade em dias desde a lua nova, nome). Precisao de algumas horas: suficiente para sizigia."""
    idade = ((quando - LUA_NOVA_REF).total_seconds() / 86400) % MES_SINODICO
    nomes = [(1.85, "Lua nova"), (5.54, "Crescente"), (9.23, "Quarto crescente"), (12.92, "Crescente gibosa"),
             (16.61, "Lua cheia"), (20.30, "Minguante gibosa"), (23.99, "Quarto minguante"), (27.68, "Minguante"),
             (MES_SINODICO + 1, "Lua nova")]
    return idade, next(n for limite, n in nomes if idade < limite)


def sizigia(quando, dias=MAR_SIZIGIA_DIAS):
    """Ate `dias` da lua nova ou cheia: mares mais fortes (de sizigia)."""
    idade, nome = fase_lua(quando)
    dist = min(idade, abs(idade - MES_SINODICO / 2), MES_SINODICO - idade)
    return {"ativa": dist <= dias, "fase": nome, "dias_da_sizigia": round(dist, 1)}


def extremos(tempos, niveis):
    """Preamares e baixa-mares: maximos/minimos locais, com o horario refinado por uma parabola nos tres
    pontos horarios em volta (o modelo e horario; o extremo real cai entre as horas)."""
    saida = []
    for i in range(1, len(niveis) - 1):
        a, b, c = niveis[i - 1], niveis[i], niveis[i + 1]
        if None in (a, b, c) or not ((b > a and b >= c) or (b < a and b <= c)):
            continue
        den = a - 2 * b + c
        desloc = 0.5 * (a - c) / den if den else 0.0  # em horas, entre -0.5 e 0.5
        altura = b - 0.25 * (a - c) * desloc
        passo = tempos[i + 1] - tempos[i]
        saida.append({"t": tempos[i] + passo * desloc, "altura": round(altura, 2), "tipo": "alta" if b > a else "baixa"})
    return saida


# --- consulta -----------------------------------------------------------------------------------
def _hora(s, fuso):
    return datetime.fromisoformat(s).replace(tzinfo=fuso)


def janela_horas(janela):
    """(horas para tras, horas para frente). A frente o mar pede pelo menos 72 h mesmo na janela de 24 h: menos
    que isso esconderia a ressaca chegando e as preamares que a regra de avanco do mar olha."""
    passado_h, futuro_h = JANELAS[janela]
    return passado_h, min(max(futuro_h, 72), MAR_MAX_FUTURO_H)


def buscar(lat, lon, janela="24h"):
    passado_h, futuro_h = janela_horas(janela)
    passado_d, futuro_d = math.ceil(passado_h / 24), math.ceil(futuro_h / 24) + 1
    with ThreadPoolExecutor(2) as ex:
        f_mar = ex.submit(get_json, f"{MARINHO}?latitude={lat}&longitude={lon}&hourly={CAMPOS_MAR}"
                                    f"&past_days={passado_d}&forecast_days={futuro_d}&timezone=auto")
        f_vento = ex.submit(get_json, f"{PREVISAO}?latitude={lat}&longitude={lon}"
                                      f"&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m"
                                      f"&daily=sunrise,sunset&past_days={passado_d}&forecast_days={futuro_d}&timezone=auto")
        return f_mar.result(), f_vento.result()


def montar(lat, lon, d_mar, d_vento, agora, janela="24h"):
    h = d_mar.get("hourly") or {}
    fuso = timezone(timedelta(seconds=d_mar.get("utc_offset_seconds") or 0))
    tempos = [_hora(t, fuso) for t in h.get("time") or []]
    tem_mare = any(isinstance(v, (int, float)) for v in h.get("sea_level_height_msl") or [])
    costa_km = local.dist_costa_km(lat, lon)
    if not tem_mare or costa_km > MAR_LITORAL_KM:
        return {"litoral": False, "costa_km": costa_km}

    hv = d_vento.get("hourly") or {}
    vento = {_hora(t, fuso): (v, r, dr) for t, v, r, dr in zip(hv.get("time") or [], hv.get("wind_speed_10m") or [],
                                                               hv.get("wind_gusts_10m") or [], hv.get("wind_direction_10m") or [])}
    passado_h, futuro_h = janela_horas(janela)
    ini, fim = agora - timedelta(hours=passado_h), agora + timedelta(hours=futuro_h)
    get = lambda k, i: (h.get(k) or [None] * len(tempos))[i]
    serie = []
    for i, t in enumerate(tempos):
        if not ini <= t <= fim:
            continue
        v, r, dr = vento.get(t, (None, None, None))
        serie.append({"t": t, "mare": get("sea_level_height_msl", i), "onda": get("wave_height", i),
                      "onda_dir": get("wave_direction", i), "onda_periodo": get("wave_period", i),
                      "swell": get("swell_wave_height", i), "swell_dir": get("swell_wave_direction", i),
                      "swell_periodo": get("swell_wave_period", i), "onda_vento": get("wind_wave_height", i),
                      "vento": v, "rajada": r, "vento_dir": dr,
                      "corrente": get("ocean_current_velocity", i), "corrente_dir": get("ocean_current_direction", i),
                      "agua": get("sea_surface_temperature", i)})
    agora_ponto = min(serie, key=lambda p: abs((p["t"] - agora).total_seconds())) if serie else None

    mares = [m for m in extremos([p["t"] for p in serie], [p["mare"] for p in serie])]
    hoje = [m for m in mares if m["t"].date() == agora.astimezone(fuso).date()]
    altas, baixas = [m["altura"] for m in hoje if m["tipo"] == "alta"], [m["altura"] for m in hoje if m["tipo"] == "baixa"]
    daily = d_vento.get("daily") or {}
    sol = None
    for dia, nascer, por in zip(daily.get("time") or [], daily.get("sunrise") or [], daily.get("sunset") or []):
        if dia == agora.astimezone(fuso).date().isoformat():
            sol = {"nascer": _hora(nascer, fuso), "por": _hora(por, fuso)}
    return {
        "litoral": True,
        "costa_km": costa_km,
        "celula_km": round(dist_km(lat, lon, d_mar.get("latitude", lat), d_mar.get("longitude", lon)), 1),
        "fuso": d_mar.get("timezone"),
        "agora": agora_ponto,
        "serie": serie,
        "mares": mares,
        "proximas_mares": [m for m in mares if m["t"] >= agora][:4],
        "amplitude_hoje": round(max(altas) - min(baixas), 2) if altas and baixas else None,
        "sizigia": sizigia(agora),
        "sol": sol,
    }


def motivos_por_bloco(m, agora):
    """Fonte unica dos motivos, por bloco: ondas (ressaca nas proximas 24 h) e avanco do mar (onda alta + mare alta +
    sizigia). `avaliar` so junta."""
    if not m.get("litoral"):
        return {}
    ondas, avanco = [], []
    prox24 = [p for p in m["serie"] if agora <= p["t"] <= agora + timedelta(hours=24)]
    onda24 = max((p["onda"] for p in prox24 if isinstance(p["onda"], (int, float))), default=None)
    if onda24 is not None and onda24 >= MAR_RESSACA_M[1]:
        ondas.append((previsao(VERMELHO), f"ondas de até {onda24:.1f} m nas próximas 24 h"))   # previsao: no maximo Alerta
    elif onda24 is not None and onda24 >= MAR_RESSACA_M[0]:
        ondas.append((AMARELO, f"ressaca: ondas de até {onda24:.1f} m nas próximas 24 h"))
    futuras = [p for p in m["serie"] if p["t"] >= agora]
    preamar_max = max((p["mare"] for p in futuras if isinstance(p["mare"], (int, float))), default=None)
    if m["sizigia"]["ativa"] and preamar_max and preamar_max > 0:
        limite = MAR_AVANCO_MARE_FRACAO * preamar_max
        for niv, onda_min in ((previsao(VERMELHO), MAR_AVANCO_ONDA_M[1]), (AMARELO, MAR_AVANCO_ONDA_M[0])):
            hora = next((p for p in futuras if isinstance(p["onda"], (int, float)) and isinstance(p["mare"], (int, float))
                         and p["onda"] >= onda_min and p["mare"] >= limite), None)
            if hora:
                avanco.append((niv, f"risco de avanço do mar: ondas de {hora['onda']:.1f} m com maré alta de sizígia "
                                    f"({hora['t'].strftime('%d/%m %H:%M')})"))
                break
    return {"ondas": ondas, "avanco": avanco}


def avaliar(m, agora):
    """(nivel, motivos): a juncao de `motivos_por_bloco`, do mais grave para o menos."""
    return ambiente.consolidar(ambiente.juntar(motivos_por_bloco(m, agora)))


def para_ponto(lat, lon, agora=None, janela="24h"):
    lat, lon = round(lat, 2), round(lon, 2)  # ~1 km para as fontes externas (AGENTS.md, regra 7)
    chave = ("mar", lat, lon, janela)
    if agora is not None:  # relogio fixo: calcula e grava para as proximas consultas
        return medicao(cache.guardar(chave, MAR_CACHE_S, _calcular(lat, lon, janela, agora), disco=True, velho_max=cache.SEMPRE),
                       lat, lon, agora)
    # app/cache.py: memoria + disco (some reinicio); com a fonte fora, o ultimo bom vem com `velho_de` (memoria de crise).
    # No disco as datas viram texto: reidratar devolve datetime para quem faz conta com elas.
    v, meta = cache.obter_meta(chave, MAR_CACHE_S, lambda: _calcular(lat, lon, janela, datetime.now(timezone.utc)),
                               disco=True, velho_max=cache.SEMPRE, renovar=True)
    v = reidratar_datas(v)
    if meta["velho"]:
        v = {**v, "velho_de": datetime.fromtimestamp(meta["gravado"], timezone.utc).isoformat()}
    return medicao(v, lat, lon, datetime.now(timezone.utc))


def medicao(v, lat, lon, agora):
    """Junta ao card o que e medido na costa (cada fonte com o proprio cache): nivel do mar no marégrafo mais proximo e
    tsunami (mensagens oficiais e DART). So no litoral e so contexto: o nivel do card continua o de `avaliar`."""
    if not v.get("litoral"):
        return v
    # roda a cada consulta (fora do cache do card): as duas fontes em paralelo, levando o contexto da rota (cache.renovando)
    with ThreadPoolExecutor(2) as ex:
        f_mare = ex.submit(contextvars.copy_context().run, maregrafos.para_ponto, lat, lon, v.get("serie") or [], agora,
                           v.get("proximas_mares"))
        f_tsu = ex.submit(contextvars.copy_context().run, tsunami.para_ponto, lat, lon, agora)
    return {**v, "maregrafo": f_mare.result(), "tsunami": f_tsu.result()}


def _calcular(lat, lon, janela, agora):
    d_mar, d_vento = buscar(lat, lon, janela)
    m = montar(lat, lon, d_mar, d_vento, agora, janela)
    grupos = motivos_por_bloco(m, agora)
    nivel, motivos = ambiente.consolidar(ambiente.juntar(grupos))
    niveis, motivos_bloco = ambiente.detalhar(grupos)
    saida = {"lat": lat, "lon": lon, "janela": janela, **m, "nivel": nivel, "motivos": motivos, "atualizado": agora,
             "niveis": niveis, "motivos_bloco": motivos_bloco}
    return saida


def resumo(m):
    if not m.get("litoral"):
        return "Longe do mar: não se aplica"
    a = m["agora"] or {}
    partes = []
    if a.get("onda") is not None:
        partes.append(f"ondas {a['onda']:.1f} m")
    prox = m["proximas_mares"][0] if m["proximas_mares"] else None
    if prox:
        partes.append(f"{'preamar' if prox['tipo'] == 'alta' else 'baixa-mar'} {prox['t'].strftime('%H:%M')} ({prox['altura']:+.1f} m)")
    if a.get("agua") is not None:
        partes.append(f"água {a['agua']:.0f} °C")
    if m["sizigia"]["ativa"]:
        partes.append("maré de sizígia")
    return " · ".join(partes)
