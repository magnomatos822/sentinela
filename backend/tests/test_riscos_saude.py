from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, ambiente, coletores, config, conectividade as cn, riscos, saude, tempo
from app.api import Monitor, create_app
from app.config import AMARELO, VERDE, VERMELHO

GDACS = b"""<rss xmlns:gdacs="http://www.gdacs.org" xmlns:georss="http://www.georss.org/georss"><channel>
 <item><title>Red drought in Northeast Brazil</title><link>https://gdacs/1</link><gdacs:alertlevel>Red</gdacs:alertlevel>
  <gdacs:eventtype>DR</gdacs:eventtype><georss:point>-8.0 -40.0</georss:point><gdacs:bbox>-45 -35 -12 -2</gdacs:bbox>
  <gdacs:iso3>BRA</gdacs:iso3><gdacs:country>Brazil</gdacs:country></item>
 <item><title>Orange flood near Recife</title><link>https://gdacs/2</link><gdacs:alertlevel>Orange</gdacs:alertlevel>
  <gdacs:eventtype>FL</gdacs:eventtype><georss:point>-8.06 -34.88</georss:point><gdacs:bbox>-35.5 -34.5 -8.5 -7.5</gdacs:bbox>
  <gdacs:iso3>BRA</gdacs:iso3><gdacs:country>Brazil</gdacs:country></item>
 <item><title>Orange cyclone in Philippines</title><link>https://gdacs/3</link><gdacs:alertlevel>Orange</gdacs:alertlevel>
  <gdacs:eventtype>TC</gdacs:eventtype><georss:point>13.0 123.0</georss:point><gdacs:bbox>118 128 8 18</gdacs:bbox>
  <gdacs:iso3>PHL</gdacs:iso3><gdacs:country>Philippines</gdacs:country></item>
 <item><title>Green earthquake far</title><link>https://gdacs/4</link><gdacs:alertlevel>Green</gdacs:alertlevel>
  <gdacs:eventtype>EQ</gdacs:eventtype><georss:point>35 139</georss:point><gdacs:bbox>137 141 33 37</gdacs:bbox></item>
 <item><title>Orange drought in Europe</title><link>https://gdacs/5</link><gdacs:alertlevel>Orange</gdacs:alertlevel>
  <gdacs:eventtype>DR</gdacs:eventtype><georss:point>48 10</georss:point><gdacs:bbox>-5 30 36 60</gdacs:bbox>
  <gdacs:iso3>DEU</gdacs:iso3><gdacs:country>Germany, France, Italy, Spain, Poland</gdacs:country></item>
</channel></rss>"""

OMS = {"value": [
    {"Title": "Dengue - Brazil", "PublicationDateAndTime": "2026-11-01T00:00:00Z", "ItemDefaultUrl": "/2026-DON700"},
    {"Title": "Ebola - Democratic Republic of the Congo", "PublicationDateAndTime": "2026-11-06T00:00:00Z", "ItemDefaultUrl": "/2026-DON701"},
    {"Title": "Cholera - Brazil", "PublicationDateAndTime": "2026-08-01T00:00:00Z", "ItemDefaultUrl": "/2026-DON600"},
]}
AGORA = datetime(2026, 11, 10, 15, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    cache.limpar(disco=True)
    cache.limpar(disco=True)
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "")


def test_desastres_perto_por_area_e_distancia(monkeypatch):
    monkeypatch.setattr(riscos, "http_get", lambda u: GDACS)
    d = riscos.desastres(-3.72, -38.54)   # Fortaleza: dentro da area da seca, longe (~630 km) da cheia de Recife
    assert [(e["tipo"], e["alerta"], e["na_area"], e["seu_pais"]) for e in d["perto"]] == [("Seca", "VERMELHO", True, True)]
    assert [e["tipo"] for e in d["mundo"]] == ["Inundação", "Ciclone tropical"]  # no seu pais primeiro; verde longe fica fora
    assert d["mundo"][0]["seu_pais"] is True and d["mundo_total"] == 2   # seca laranja na Europa: lenta e longe, fica fora
    assert d["perto"][0]["caixa"] == [-45.0, -35.0, -12.0, -2.0] and (d["perto"][0]["lat"], d["perto"][0]["lon"]) == (-8.0, -40.0)
    assert d["perto"][0]["codigo"] == "DR"
    de = riscos.desastres(52.52, 13.40)   # Berlim: a seca da Europa e da sua area
    assert [e["pais"] for e in de["perto"]] == ["Germany, France, Italy +2"]
    assert riscos.paises_curto("A, B, C") == "A, B, C" and riscos.paises_curto("") == ""
    n, mot = riscos.avaliar({"desastres": d})
    assert n == VERMELHO and mot == ["alerta vermelho do GDACS: seca (você está na área do evento)"]
    r = riscos.desastres(-8.2, -35.0)     # Recife: a cheia esta a ~20 km e tambem dentro da seca
    assert [e["alerta"] for e in r["perto"]] == ["VERMELHO", "LARANJA"]


def test_surtos_do_seu_pais_e_recentes(monkeypatch):
    monkeypatch.setattr(saude, "get_json", lambda u: OMS)
    s = saude.surtos(-3.72, -38.54, agora=AGORA)
    assert s["pais"] == "Brasil"
    assert [(x["titulo"], x["seu_pais"], x["recente"]) for x in s["lista"]] == [
        ("Dengue - Brazil", True, True), ("Cholera - Brazil", True, False), ("Ebola - Democratic Republic of the Congo", False, True)]
    assert saude.motivos_surtos(s) == [(AMARELO, "surto recente no seu país (OMS): Dengue - Brazil")]
    k = saude.surtos(-4.32, 15.31, agora=AGORA)   # Kinshasa
    assert [x["titulo"] for x in k["lista"] if x["seu_pais"]] == ["Ebola - Democratic Republic of the Congo"]


def test_cards_coletores_e_rotas(monkeypatch):
    monkeypatch.setattr(riscos, "http_get", lambda u: GDACS)
    monkeypatch.setattr(riscos, "get_json", lambda u: [])                              # Cemaden sem estacoes
    cache.limpar(disco=True)
    monkeypatch.setattr(saude, "get_json", lambda u: [] if "info.dengue" in u else {"value": []} if "FLUMART" in u else {"estoque": []} if "bnafar" in u else OMS)
    monkeypatch.setattr(tempo, "get_json", lambda u: {"utc_offset_seconds": 0, "current": {}, "hourly": {"time": []}, "daily": {"time": []}})
    monkeypatch.setattr(ambiente, "get_json", lambda u: [] if "painel-do-fogo" in u else
                        {"features": []} if "earthquake" in u else
                        {"daily": {}} if "flood" in u else {"current": {"us_aqi": 40, "pm2_5": 8.0}, "hourly": {}, "utc_offset_seconds": 0})
    r = coletores.col_riscos()
    assert r["nivel"] == VERMELHO and r["resumo"] == "0 sismo(s) em 24 h · nenhum incêndio a até 25 km · 1 alerta(s) GDACS perto de você"
    assert r["detalhes"][0]["t"].startswith("Alerta vermelho do GDACS: seca")
    s = coletores.col_saude()
    assert s["nivel"] == AMARELO and s["resumo"].startswith("Ar bom (AQI 40) · ")
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/riscos?lat=-3.7171&lon=-38.5359").json()
    assert j["desastres"]["perto"][0]["na_area"] is True and j["fogo"]["ativo"] is True and j["fogo"]["focos"] == 0 and j["rios"] is None
    j = c.get("/api/saude-local?lat=-3.7171&lon=-38.5359").json()
    assert j["ar"]["aqi"] == 40 and j["surtos"]["lista"][0]["seu_pais"] is True
    assert c.get("/api/saude").json()["ok"] is True                                    # healthcheck continua no lugar
    assert c.get("/api/riscos?janela=30d").status_code == 422


def test_clima_espacial_na_conectividade(monkeypatch):
    def falsa(u):
        if "noaa-scales" in u:
            return {"0": {"R": {"Scale": "1"}, "S": {"Scale": None}, "G": {"Scale": "4"}}}
        return [["t", "Kp"], ["2026-11-10", "7.3"]]
    monkeypatch.setattr(cn, "get_json", falsa)
    e = cn.espaco()
    assert (e["r"], e["s"], e["g"], e["kp"], e["nivel"]) == (1, 0, 4, 7.3, VERMELHO)
    assert e["impacto"].startswith("GPS/GNSS e rádio HF")
    m = {"ts": "", "destinos": [{"nome": "a", "ms": 10, "perda": 0, "erro": None}] * 3, "dns": {"ok": 2, "total": 2, "ms": 5, "falhas": []}}
    assert cn.nivel_conectividade(m, [], None, e) == VERMELHO        # tempestade geomagnetica G4 pesa no card
    assert cn.nivel_conectividade(m, [], None, {**e, "nivel": VERDE}) == VERDE
