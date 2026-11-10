import math

from app import coletores
from app.config import CASA_LAT, CASA_LON

KX = 111.32 * math.cos(math.radians(CASA_LAT))
KY = 110.57


def em(dn_km, de_km):
    return CASA_LAT + dn_km / KY, CASA_LON + de_km / KX


def aeronaves():
    pos = {"NORTE20": em(20, 0), "LESTE30": em(0, 30), "BORDA49": em(-35, -34.6), "FORA60": em(60, 0),
           "SOLO": (-3.7763, -38.5326), "EMERG": em(-10, 10), "SEMRUMO": em(5, -15)}
    ac = []
    for k, (la, lo) in pos.items():
        a = {"hex": k.lower(), "flight": k + "  ", "lat": la, "lon": lo, "alt_baro": 12850,
             "track": 90, "gs": 300, "t": "B738"}
        if k == "SOLO":
            a["alt_baro"] = "ground"
        if k == "EMERG":
            a["squawk"] = "7700"
        if k == "SEMRUMO":
            del a["track"], a["gs"]
        ac.append(a)
    ac.append({"hex": "semlat", "alt_baro": 3000})
    ac.append({"hex": "latstr", "lat": "abc", "lon": "x"})
    return ac


def test_col_voos_radar(monkeypatch, con_vazia):
    monkeypatch.setattr(coletores, "get_json", lambda u: {"ac": aeronaves()})
    r = coletores.col_voos(con_vazia)
    km = {p["id"]: p["km"] for p in r["radar"]["ac"]}
    assert set(km) == {"NORTE20", "LESTE30", "BORDA49", "SOLO", "EMERG", "SEMRUMO"}
    assert abs(km["NORTE20"] - 20) < 0.2 and abs(km["LESTE30"] - 30) < 0.2 and 49 < km["BORDA49"] < 50
    assert [p["km"] for p in r["radar"]["ac"]] == sorted(km.values())
    emerg = {p["id"]: p["emerg"] for p in r["radar"]["ac"]}
    assert emerg["EMERG"] and not emerg["NORTE20"]
    assert r["nivel"] == 1 and "radar" not in r["dados"]
    assert r["dados"]["n"] == 8  # 9 no total menos a do solo; as sem posicao tambem contam como no ar
    assert any("7700" in d["t"] for d in r["detalhes"])


def test_col_voos_api_reserva(monkeypatch, con_vazia):
    chamadas = []

    def falsa(u):
        chamadas.append(u)
        if "adsb.lol" in u:
            raise OSError("fora")
        return {"aircraft": []}

    monkeypatch.setattr(coletores, "get_json", falsa)
    r = coletores.col_voos(con_vazia)
    assert len(chamadas) == 2 and r["radar"]["ac"] == [] and r["dados"]["n"] == 0


def test_limiares_dos_coletores_json(monkeypatch):
    def falsa(u):
        if "awesomeapi" in u:
            return {"USDBRL": {"pctChange": "-2.4", "bid": "5.61"}}
        if "noaa-scales" in u:
            return {"0": {"R": {"Scale": "1"}, "S": {"Scale": None}, "G": {"Scale": "3"}}}
        if "k-index" in u:
            return [["t", "Kp"], ["2026-11-10", "5.3"]]
        if "air-quality" in u:
            return {"current": {"pm2_5": 40, "pm10": 50, "us_aqi": 110}}
        return {"current": {"temperature_2m": 31, "apparent_temperature": 42, "wind_gusts_10m": 30,
                            "relative_humidity_2m": 50},
                "daily": {"precipitation_sum": [3, 60], "wind_gusts_10m_max": [40, 70],
                          "apparent_temperature_max": [38, 40]}}

    monkeypatch.setattr(coletores, "get_json", falsa)
    eco = coletores.col_economia()
    assert (eco["nivel"], eco["resumo"]) == (1, "Dólar R$ 5.61 (-2.40 % no dia)")
    esp = coletores.col_espaco()
    assert esp["nivel"] == 1 and esp["dados"] == {"R": 1, "S": 0, "G": 3, "Kp": 5.3}
    assert coletores.col_ar()["nivel"] == 1                    # PM2.5 40 >= 35
    assert coletores.col_clima()["nivel"] == 1                 # chuva 60 mm, rajada 70, sensacao 42


def test_feeds(monkeypatch):
    rss = b"""<rss><channel>
      <item><title>Aviso de Tempestade - Fortaleza</title><link>https://inmet/1</link>
            <description>Ceara grande perigo</description></item>
      <item><title>Aviso Sul</title><link>https://inmet/2</link><description>RS</description></item>
      <item><title>Drought in Brazil</title><link>https://gdacs/1</link><alertlevel>Red</alertlevel>
            <country>Brazil</country></item>
    </channel></rss>"""
    monkeypatch.setattr(coletores, "http_get", lambda u: rss)
    inmet = coletores.col_inmet()
    assert inmet["nivel"] == 2 and inmet["detalhes"] == [{"t": "Aviso de Tempestade - Fortaleza", "u": "https://inmet/1"}]
    gdacs = coletores.col_desastres()
    assert gdacs["nivel"] == 2 and gdacs["detalhes"][0]["t"] == "[VERMELHO] Drought in Brazil"
