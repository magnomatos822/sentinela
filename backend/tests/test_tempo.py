from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, coletores, tempo
from app.api import Monitor, create_app
from app.config import LARANJA, AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 10, 15, 0, tzinfo=timezone.utc)  # 12:00 em UTC-3


@pytest.fixture(autouse=True)
def limpo():
    cache.limpar(disco=True)


def previsao(offset_h=-3, fuso="America/Fortaleza", horas=216, temp=lambda i: 25 + 5 * ((i % 24) / 24),
             sensacao=None, rajada=lambda i: 30.0, codigo=lambda i: 2, chuva_dia=None, neve_dia=None):
    """Resposta falsa do Open-Meteo Forecast: horario local a partir de 09/11 00:00 (past_days=1), 9 dias."""
    ini = datetime(2026, 11, 9)
    tempos = [(ini + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(horas)]
    sensacao = sensacao or (lambda i: temp(i) + 2)
    uv = [max(0.0, 11.0 - abs(i % 24 - 11) * 2.0) if 6 <= i % 24 <= 17 else 0.0 for i in range(horas)]
    dias = [(ini + timedelta(days=k)).strftime("%Y-%m-%d") for k in range(horas // 24)]
    n = len(dias)
    return {
        "latitude": -3.72, "longitude": -38.54, "timezone": fuso, "utc_offset_seconds": offset_h * 3600,
        "current": {"temperature_2m": 29.4, "apparent_temperature": 33.1, "relative_humidity_2m": 70, "precipitation": 0.0,
                    "weather_code": 2, "cloud_cover": 40, "pressure_msl": 1011.2, "wind_speed_10m": 18.0,
                    "wind_direction_10m": 100, "wind_gusts_10m": 32.0, "is_day": 1},
        "hourly": {"time": tempos, "temperature_2m": [temp(i) for i in range(horas)],
                   "apparent_temperature": [sensacao(i) for i in range(horas)],
                   "precipitation_probability": [20] * horas, "precipitation": [0.0] * horas, "snowfall": [0.0] * horas,
                   "weather_code": [codigo(i) for i in range(horas)], "wind_speed_10m": [18.0] * horas,
                   "wind_gusts_10m": [rajada(i) for i in range(horas)], "uv_index": uv},
        "daily": {"time": dias, "weather_code": [61, 2] + [3] * (n - 2), "temperature_2m_max": [31.0] * n,
                  "temperature_2m_min": [24.0] * n, "apparent_temperature_max": [35.0] * n,
                  "apparent_temperature_min": [26.0] * n, "precipitation_sum": chuva_dia or [0.0] * n,
                  "precipitation_probability_max": [30] * n, "snowfall_sum": neve_dia or [0.0] * n,
                  "wind_gusts_10m_max": [40.0] * n, "uv_index_max": [11.0] * n,
                  "sunrise": [f"{d}T05:30" for d in dias], "sunset": [f"{d}T17:40" for d in dias]},
    }


def para(d, janela="24h"):
    m = tempo.montar(d, AGORA, janela)
    return m, tempo.avaliar(m, AGORA)


def test_montar_agora_janela_dias_uv_e_sol():
    m, (nivel, motivos) = para(previsao())
    a = m["agora"]
    assert (a["temp"], a["condicao"], a["icone"], a["vento_dir"], a["dia"]) == (29.4, "Parcialmente nublado", "parcial", 100, True)
    assert m["serie"][0]["t"] == AGORA - timedelta(hours=24) and m["serie"][-1]["t"] == AGORA + timedelta(hours=24)
    assert len(m["serie"]) == 49
    assert [d["dia"] for d in m["dias"]][:2] == ["2026-11-10", "2026-11-11"] and len(m["dias"]) == 7   # ontem fica de fora
    assert m["dias"][0]["condicao"] == "Parcialmente nublado"       # codigo do dia 10 (o 61 era do dia 9)
    assert m["sol"]["nascer"].strftime("%H:%M") == "05:30" and m["sol"]["nascer"].utcoffset() == timedelta(hours=-3)
    assert (m["uv"]["max"], m["uv"]["hora_max"], m["uv"]["agora"]) == (11.0, "11:00", 9.0)  # agora = 12:00 local
    assert m["uv_amanha"]["max"] == 11.0
    assert (nivel, motivos) == (VERDE, [])


def test_janela_de_7_dias_e_fuso_do_local():
    m, _ = para(previsao(offset_h=1, fuso="Europe/Oslo"), "7d")
    assert m["fuso"] == "Europe/Oslo" and m["serie"][0]["t"].utcoffset() == timedelta(hours=1)
    assert m["serie"][-1]["t"] - m["serie"][0]["t"] <= timedelta(days=14)
    assert m["dias"][0]["dia"] == "2026-11-10"                      # 15:00 UTC = 16:00 em Oslo, mesmo dia


def test_condicao_desconhecida_e_ausente():
    assert tempo.condicao(95) == ("Trovoada", "trovoada")
    assert tempo.condicao(42) == ("Condição desconhecida", "nublado")
    assert tempo.condicao(None) == (None, None)


def test_regras_de_nivel_nas_proximas_48_h():
    n, mot = para(previsao(chuva_dia=[200, 60, 0, 0, 120, 0, 0, 0, 0]))[1]     # 200 mm foi ontem; 120 mm so em 5 dias
    assert n == AMARELO and mot == ["chuva de até 60 mm prevista (hoje)"]
    n, mot = para(previsao(rajada=lambda i: 95.0 if i == 24 + 30 else 30.0))[1]   # 11/11 06:00 local
    assert n == LARANJA and mot == ["rajadas de até 95 km/h (amanhã 06:00)"]   # previsao: no maximo Alerta
    n, mot = para(previsao(sensacao=lambda i: 43.0 if i == 40 else 30.0))[1]
    assert n == AMARELO and mot[0].startswith("calor extremo: sensação de 43 °C")
    n, mot = para(previsao(temp=lambda i: -25.0, sensacao=lambda i: -32.0 if i == 50 else -22.0))[1]
    assert n == LARANJA and mot == ["frio extremo: sensação de -32 °C (amanhã)"]
    n, mot = para(previsao(neve_dia=[0, 0, 12, 0, 0, 0, 0, 0, 0]))[1]
    assert n == AMARELO and mot == ["neve de até 12 cm prevista (amanhã)"]
    n, mot = para(previsao(codigo=lambda i: 96 if i == 24 + 20 else 2))[1]     # 10/11 20:00 local
    assert n == AMARELO and mot == ["trovoada com granizo prevista (hoje 20:00)"]
    n, _ = para(previsao(rajada=lambda i: 95.0 if i == 24 + 12 + 49 else 30.0))[1]   # alem de 48 h: nao conta
    assert n == VERDE


def test_para_ponto_arredonda_guarda_e_url(monkeypatch):
    urls = []
    monkeypatch.setattr(tempo, "get_json", lambda u: urls.append(u) or previsao())
    r = tempo.para_ponto(-3.717123, -38.535987, agora=AGORA)
    assert (r["lat"], r["lon"]) == (-3.72, -38.54) and "latitude=-3.72&longitude=-38.54" in urls[0]
    assert "timezone=auto" in urls[0] and "past_days=1&forecast_days=8" in urls[0] and "proximas" not in r
    tempo.para_ponto(-3.7171, -38.5359)
    assert len(urls) == 1                                           # cache por ponto arredondado
    tempo.para_ponto(-3.7171, -38.5359, janela="7d")
    assert "past_days=7&forecast_days=8" in urls[1]


def test_resumo_coletor_e_api(monkeypatch):
    monkeypatch.setattr(tempo, "get_json", lambda u: previsao(chuva_dia=[0, 60, 0, 0, 0, 0, 0, 0, 0]))
    monkeypatch.setattr(tempo, "datetime", type("DT", (datetime,), {"now": staticmethod(lambda tz=None: AGORA)}))
    assert tempo.resumo(tempo.para_ponto(-3.72, -38.54, agora=AGORA)) == \
        "29 °C (parcialmente nublado) · sensação 33 °C · hoje 24–31 °C · chuva 30%"
    cache.limpar(disco=True)
    r = coletores.col_clima()
    assert r["nivel"] == AMARELO and r["detalhes"][0]["t"].startswith("Chuva de até 60 mm")
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/tempo?lat=-3.7171&lon=-38.5359").json()
    assert j["agora"]["condicao"] == "Parcialmente nublado" and len(j["dias"]) == 7 and j["uv"]["max"] == 11.0
    assert c.get("/api/tempo?lat=-3.7171&lon=-38.5359&janela=30d").status_code == 422


def test_memoria_de_crise_reinicio_e_fonte_fora(monkeypatch):
    from app import cache
    monkeypatch.setattr(tempo, "get_json", lambda u: previsao())
    # relogio fixo dentro do periodo da previsao simulada (o caminho de crise so passa por obter_meta sem `agora`)
    monkeypatch.setattr(tempo, "datetime", type("DT", (datetime,), {"now": staticmethod(lambda tz=None: AGORA)}))
    r = tempo.para_ponto(-3.72, -38.54)
    assert r.get("velho_de") is None
    cache.limpar()                                                       # reinicio: so o disco sobra
    real = cache.padrao._relogio
    monkeypatch.setattr(cache.padrao, "_relogio", lambda: real() + 3 * 3600)    # passou do prazo

    def cai(u):
        raise TimeoutError()
    monkeypatch.setattr(tempo, "get_json", cai)
    v = tempo.para_ponto(-3.72, -38.54)
    assert v["velho_de"] is not None and v["agora"]["temp"] == 29.4
    assert isinstance(v["sol"]["nascer"], datetime) and all(isinstance(p["t"], datetime) for p in v["serie"])  # datas de volta
    assert tempo.resumo(v).startswith("29 °C")
