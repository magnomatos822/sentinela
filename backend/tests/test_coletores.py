import json
import math

from app import aeronaves as av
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
    monkeypatch.setattr(av, "get_json", lambda u, timeout=None: {"ac": aeronaves()})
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

    def falsa(u, timeout=None):
        chamadas.append(u)
        if "adsb.lol" in u:
            raise OSError("fora")
        return {"aircraft": []}

    monkeypatch.setattr(av, "get_json", falsa)
    r = coletores.col_voos(con_vazia)
    assert len(chamadas) == 2 and r["radar"]["ac"] == [] and r["dados"]["n"] == 0
    # o ponto da reserva sai arredondado (~1 km), como manda a regra de privacidade
    la, lo, nm = round(CASA_LAT, 2), round(CASA_LON, 2), coletores.RAIO_NM
    assert sorted(chamadas) == sorted([f"https://api.adsb.lol/v2/point/{la}/{lo}/{nm}",
                                       f"https://opendata.adsb.fi/api/v2/lat/{la}/lon/{lo}/dist/{nm}"])
    assert r["dados"]["fontes"] == "adsb.fi"
    assert (r["radar"]["fontes"], r["radar"]["falhas"]) == (["adsb.fi"], ["adsb.lol: OSError"])  # foto do radar
    textos = [d["t"] for d in r["detalhes"]]
    assert any(t.startswith("Fontes: adsb.fi (redes comunitárias") for t in textos)
    assert "Sem resposta de adsb.lol (OSError): número pode estar menor que o real" in textos


def test_col_voos_linha_de_base_so_da_mesma_combinacao_de_fontes(monkeypatch, con_vazia):
    from datetime import timedelta
    agora = coletores.agora()
    # 12 amostras antigas, de quando so a adsb.lol via a regiao (sem "fontes") e 12 de outra combinacao:
    # nenhuma pode virar linha de base, senao 0 aeronaves agora dispara "trafego muito abaixo do normal"
    for i in range(12):
        ts = (agora - timedelta(days=1 + i)).isoformat()
        con_vazia.execute("INSERT INTO leituras VALUES(?,?,?,?,?)",
                          (ts, "voos", 0, "", json.dumps({"n": 40, "hora": agora.hour})))
        con_vazia.execute("INSERT INTO leituras VALUES(?,?,?,?,?)",
                          (ts, "voos", 0, "", json.dumps({"n": 40, "hora": agora.hour, "fontes": "adsb.lol"})))
    monkeypatch.setattr(av, "get_json", lambda u, timeout=None: {"ac": []})
    r = coletores.col_voos(con_vazia)
    assert r["nivel"] == 0 and r["dados"]["fontes"] == "adsb.lol+adsb.fi"
    assert any(d["t"].startswith("Formando linha de base (0/") for d in r["detalhes"])
    # com amostras da mesma combinacao a regra volta a valer
    for i in range(12):
        con_vazia.execute("INSERT INTO leituras VALUES(?,?,?,?,?)",
                          ((agora - timedelta(days=1 + i)).isoformat(), "voos", 0, "",
                           json.dumps({"n": 40, "hora": agora.hour, "fontes": "adsb.lol+adsb.fi"})))
    r = coletores.col_voos(con_vazia)
    assert r["nivel"] == 1 and any(d["t"].startswith("Tráfego muito abaixo") for d in r["detalhes"])


def test_limiares_dos_coletores_json(monkeypatch):
    def falsa(u):
        if "noaa-scales" in u:
            return {"0": {"R": {"Scale": "1"}, "S": {"Scale": None}, "G": {"Scale": "3"}}}
        if "k-index" in u:
            return [["t", "Kp"], ["2026-11-10", "5.3"]]
        if "air-quality" in u:
            return {"current": {"pm2_5": 40, "pm10": 50, "us_aqi": 110}}
        raise AssertionError(u)

    monkeypatch.setattr(coletores, "get_json", falsa)
    # economia por blocos (app/economia.py, testada em test_economia.py): aqui so a montagem do coletor
    monkeypatch.setattr(coletores.economia, "para_ponto", lambda la, lo: {
        "tudo_falhou": False, "nivel": 1, "motivos": ["dólar -2.4% no dia: pressão em combustível e importados"], "erros": {},
        "recomendacoes": [], "macro": {"dolar": {"valor": 5.61, "variacao_dia": -2.4}}, "pagamentos": None, "cesta": None})
    eco = coletores.col_economia()
    assert (eco["nivel"], eco["resumo"]) == (1, "Dólar R$ 5.61 (-2.40% no dia) · pagamentos normais")
    assert eco["detalhes"][0]["t"].startswith("Dólar -2.4% no dia") and eco["dados"] == {"bid": 5.61, "pct": -2.4}
