import math
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, coletores, mar
from app.api import Monitor, create_app
from app.config import LARANJA, AMARELO, VERDE, VERMELHO

FUSO = timezone(timedelta(hours=-3))
AGORA = datetime(2026, 11, 10, 15, 0, tzinfo=timezone.utc)  # 12:00 local


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    cache.limpar(disco=True)
    monkeypatch.setattr(mar.local, "dist_costa_km", lambda lat, lon: 2.4)


def dados(horas=120, onda=lambda i: 1.2, mare=lambda i: 1.2 * math.sin(2 * math.pi * i / 12.42), com_mare=True):
    """Resposta falsa do Open-Meteo: horario local (UTC-3) a partir de 09/11 00:00, como o past_days=1."""
    ini = datetime(2026, 11, 9, 0, 0)
    tempos = [(ini + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(horas)]
    d_mar = {"latitude": -3.625, "longitude": -38.375, "timezone": "America/Fortaleza", "utc_offset_seconds": -10800,
             "hourly": {"time": tempos, "wave_height": [onda(i) for i in range(horas)], "wave_direction": [70] * horas,
                        "wave_period": [5.5] * horas, "swell_wave_height": [0.5] * horas, "swell_wave_direction": [60] * horas,
                        "swell_wave_period": [9] * horas, "wind_wave_height": [0.9] * horas,
                        "sea_level_height_msl": [mare(i) if com_mare else None for i in range(horas)],
                        "sea_surface_temperature": [29.5] * horas, "ocean_current_velocity": [0.5] * horas,
                        "ocean_current_direction": [310] * horas}}
    d_vento = {"hourly": {"time": tempos, "wind_speed_10m": [20.0] * horas, "wind_gusts_10m": [35.0] * horas,
                          "wind_direction_10m": [100] * horas},
               "daily": {"time": ["2026-11-09", "2026-11-10"], "sunrise": ["2026-11-09T05:09", "2026-11-10T05:09"],
                         "sunset": ["2026-11-09T17:26", "2026-11-10T17:26"]}}
    return d_mar, d_vento


def test_fase_da_lua_em_datas_conhecidas():
    idade, nome = mar.fase_lua(datetime(2024, 1, 11, 11, 57, tzinfo=timezone.utc))   # lua nova
    assert idade < 0.3 or idade > 29.2 and nome == "Lua nova"
    idade, nome = mar.fase_lua(datetime(2024, 1, 25, 17, 54, tzinfo=timezone.utc))   # lua cheia
    assert abs(idade - 14.77) < 0.6 and nome == "Lua cheia"
    assert mar.sizigia(datetime(2024, 1, 25, 0, 0, tzinfo=timezone.utc))["ativa"] is True
    assert mar.sizigia(datetime(2024, 1, 18, 0, 0, tzinfo=timezone.utc))["ativa"] is False   # quarto crescente


def test_extremos_interpolam_entre_as_horas():
    t0 = datetime(2026, 1, 1, tzinfo=timezone.utc)
    periodo, fase = 12.42, 0.3                       # mare semidiurna; pico verdadeiro em 0.3 + 12.42/4 = 3.405 h
    tempos = [t0 + timedelta(hours=i) for i in range(30)]
    niveis = [math.sin(2 * math.pi * (i - fase) / periodo) for i in range(30)]
    ext = mar.extremos(tempos, niveis)
    primeiro = ext[0]
    assert primeiro["tipo"] == "alta" and abs(primeiro["altura"] - 1.0) < 0.02
    assert abs((primeiro["t"] - (t0 + timedelta(hours=3.405))).total_seconds()) < 8 * 60   # < 8 min (hora cheia erraria 24 min)
    assert [e["tipo"] for e in ext[:4]] == ["alta", "baixa", "alta", "baixa"]


def test_montar_litoral_janela_mares_e_sol():
    m = mar.montar(-3.72, -38.54, *dados(), AGORA)
    assert m["litoral"] and m["costa_km"] == 2.4 and 15 < m["celula_km"] < 25
    assert m["serie"][0]["t"] == AGORA - timedelta(hours=24) and m["serie"][-1]["t"] == AGORA + timedelta(hours=72)
    assert len(m["serie"]) == 97 and m["agora"]["t"] == AGORA  # 24 h atras; a frente >= 72 h (ressaca e preamares)
    assert m["agora"]["vento"] == 20.0 and m["agora"]["agua"] == 29.5
    assert all(x["t"] >= AGORA for x in m["proximas_mares"]) and len(m["proximas_mares"]) == 4
    assert m["amplitude_hoje"] == pytest.approx(2.4, abs=0.05)
    assert m["sol"]["nascer"].strftime("%H:%M") == "05:09" and m["sol"]["nascer"].utcoffset() == timedelta(hours=-3)


def test_nao_litoral_sem_mare_ou_longe_da_costa(monkeypatch):
    assert mar.montar(-30.03, -51.23, *dados(com_mare=False), AGORA)["litoral"] is False   # lagoa: ondas sem mare
    monkeypatch.setattr(mar.local, "dist_costa_km", lambda lat, lon: 22.8)
    m = mar.montar(-3.885, -38.649, *dados(), AGORA)                                     # celula fantasma no interior
    assert m == {"litoral": False, "costa_km": 22.8}


def test_ressaca_e_avanco_do_mar():
    def nivel(onda, data=AGORA):
        m = mar.montar(-3.72, -38.54, *dados(onda=onda), data)
        return mar.avaliar(m, data)
    assert nivel(lambda i: 1.2)[0] == VERDE
    n, mot = nivel(lambda i: 2.6)
    assert n == AMARELO and mot[0] == "ressaca: ondas de até 2.6 m nas próximas 24 h"
    assert nivel(lambda i: 4.1)[0] == LARANJA   # previsao: no maximo Alerta
    # 10/11/2026 e lua nova (sizigia): onda de 2.2 m junto da preamar -> avanco do mar
    n, mot = nivel(lambda i: 2.2)
    assert n == AMARELO and any(t.startswith("risco de avanço do mar: ondas de 2.2 m com maré alta de sizígia") for t in mot)
    quarto = datetime(2026, 11, 17, 15, 0, tzinfo=timezone.utc)                         # quarto crescente: sem sizigia
    m = mar.montar(-3.72, -38.54, *dados(onda=lambda i: 2.2, horas=300), quarto)
    assert not any("avanço" in t for t in mar.avaliar(m, quarto)[1])


def test_janela_de_7_dias_pede_mais_dados():
    assert mar.janela_horas("24h") == (24, 72) and mar.janela_horas("7d") == (168, 168)


def test_url_da_janela_de_7_dias(monkeypatch):
    urls = []
    d_mar, d_vento = dados()
    monkeypatch.setattr(mar, "get_json", lambda u: urls.append(u) or (d_mar if "marine" in u else d_vento))
    r = mar.para_ponto(-3.72, -38.54, janela="7d")
    assert all("past_days=7&forecast_days=8" in u for u in urls) and r["janela"] == "7d"


def test_para_ponto_arredonda_e_guarda(monkeypatch):
    urls = []
    d_mar, d_vento = dados()
    monkeypatch.setattr(mar, "get_json", lambda u: urls.append(u) or (d_mar if "marine" in u else d_vento))
    r = mar.para_ponto(-3.717123, -38.535987)
    assert (r["lat"], r["lon"]) == (-3.72, -38.54) and all("latitude=-3.72&longitude=-38.54" in u for u in urls)
    mar.para_ponto(-3.7171, -38.5359)
    assert len(urls) == 2  # mar + vento uma vez so: cache


def test_resumo_coletor_e_api(monkeypatch):
    d_mar, d_vento = dados()
    monkeypatch.setattr(mar, "get_json", lambda u: d_mar if "marine" in u else d_vento)
    monkeypatch.setattr(mar, "datetime", type("DT", (datetime,), {"now": staticmethod(lambda tz=None: AGORA)}))
    r = coletores.col_mar()
    assert r["nivel"] == VERDE and r["resumo"].startswith("ondas 1.2 m · ") and r["resumo"].endswith("água 30 °C · maré de sizígia")
    assert any(d["t"].startswith("Amplitude da maré hoje: 2.4") for d in r["detalhes"])
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/mar?lat=-3.7171&lon=-38.5359").json()
    assert j["litoral"] and len(j["serie"]) == 97 and j["sizigia"]["fase"] == "Lua nova" and j["janela"] == "24h"
    monkeypatch.setattr(mar, "get_json", lambda u: dados(com_mare=False)[0] if "marine" in u else d_vento)
    cache.limpar(disco=True)
    j = c.get("/api/mar?lat=-15.79&lon=-47.88").json()
    assert j["litoral"] is False and j["serie"] == [] and j["nivel"] == VERDE
    assert coletores.col_mar()["nivel"] is None  # longe do mar: SEM DADOS, nao pesa no nivel geral
