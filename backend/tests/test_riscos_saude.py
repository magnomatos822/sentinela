from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, ambiente, coletores, config, conectividade as cn, riscos, saude, tempo
from app.api import Monitor, create_app
from app.config import AMARELO, LARANJA, VERDE, VERMELHO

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


GVP = """<?xml version="1.0" encoding="ISO-8859-1"?><rss version="2.0" xmlns:georss="http://www.georss.org/georss"><channel>
<item><title>Fuego (Guatemala) - Report for 12 November-18 November 2026 - Continuing Eruptive Activity</title>
<link>https://volcano.si.edu/reports_weekly.cfm</link><guid isPermaLink="true">https://volcano.si.edu/reports_weekly.cfm#vn_342090</guid>
<georss:point>14.4748 -90.8806</georss:point></item>
<item><title>Santa Maria (Guatemala) - Report for 12 November-18 November 2026 - New Unrest</title>
<link>https://volcano.si.edu/reports_weekly.cfm</link><guid>https://volcano.si.edu/reports_weekly.cfm#vn_342030</guid>
<georss:point>14.7570 -91.5520</georss:point></item>
<item><title>Semeru (Indonesia) - Report for 12 November-18 November 2026 - Other Observations</title>
<link>https://volcano.si.edu/reports_weekly.cfm</link><georss:point>-8.1080 112.9220</georss:point></item>
<item><title>Titulo fora do padrao</title><link>javascript:alert(1)</link><georss:point>14.5 -90.9</georss:point></item>
<item><title>Sem ponto (X) - Report for a - b</title></item>
</channel></rss>""".encode("latin-1")


def test_vulcoes_perto_so_contexto_e_sem_nivel(monkeypatch):
    chamadas = []
    monkeypatch.setattr(riscos, "http_get", lambda u: chamadas.append(u) or GVP)
    v = riscos.vulcoes(14.6, -90.5)   # Guatemala: tres vulcoes do relatorio a menos de 500 km, Semeru (Indonesia) longe
    assert [(x["nome"], x["status"]) for x in v["perto"]] == [
        ("Fuego", "Atividade eruptiva contínua"), ("Titulo fora do padrao", ""), ("Santa Maria", "Nova agitação")]
    assert v["total"] == 4   # o item sem ponto nao entra
    assert v["perto"][0]["link"] == "https://volcano.si.edu/volcano.cfm?vn=342090" and v["perto"][0]["pais"] == "Guatemala"
    assert v["perto"][1]["link"] is None   # esquema nao http: descartado
    assert all(x["km"] <= config.RISCOS_VULCAO_KM for x in v["perto"]) and v["perto"] == sorted(v["perto"], key=lambda x: x["km"])
    assert riscos.vulcoes(-3.72, -38.54)["perto"] == []   # Fortaleza: nenhum, e o feed global nao e baixado de novo
    assert len(chamadas) == 1
    assert riscos.avaliar({"vulcoes": v}) == riscos.avaliar({}) and riscos.motivos_por_bloco({"vulcoes": v}).get("vulcoes") is None
    assert "3 vulcão(ões) com atividade na semana a até 500 km" in riscos.resumo({"vulcoes": v})


def test_vulcoes_fonte_fora_levanta_erro_e_bloco_e_opcional(monkeypatch):
    def cai(u):
        raise OSError("sem rede")
    monkeypatch.setattr(riscos, "http_get", cai)
    with pytest.raises(OSError):
        riscos.vulcoes(0, 0)
    assert "vulcoes" in riscos.OPCIONAIS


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


class _RelogioFixo(datetime):
    """datetime.now() de app.saude parado em AGORA: os coletores nao recebem `agora`, e os surtos da OMS acima so sao
    "recentes" (30 dias) perto de 10/11/2026; com o relogio real o teste expirava em 01/12/2026."""
    @classmethod
    def now(cls, tz=None):
        return AGORA.astimezone(tz) if tz else AGORA.replace(tzinfo=None)


def test_cards_coletores_e_rotas(monkeypatch):
    monkeypatch.setattr(saude, "datetime", _RelogioFixo)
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
    bruto = cn.espaco()
    assert (bruto["r"], bruto["s"], bruto["g"], bruto["kp"]) == (1, 0, 4, 7.3) and "nivel" not in bruto  # global, sem nivel
    e = cn.espaco_no_ponto(bruto, 59.91, 10.75)                      # Oslo: G4 alcanca 45 graus geomagneticos
    assert e["faixa_g"] is True and e["nivel"] == VERMELHO and "alcança sua latitude" in e["impacto"]
    m = {"ts": "", "destinos": [{"nome": "a", "ms": 10, "perda": 0, "erro": None}] * 3, "dns": {"ok": 2, "total": 2, "ms": 5, "falhas": []}}
    assert cn.nivel_conectividade(m, [], None, e) == VERMELHO        # tempestade geomagnetica G4 pesa no card
    assert cn.nivel_conectividade(m, [], None, {**e, "nivel": VERDE}) == VERDE
    perto_equador = cn.espaco_no_ponto(bruto, -3.72, -38.54)         # Fortaleza: fora da faixa, so o efeito global de G4
    assert perto_equador["faixa_g"] is False and perto_equador["nivel"] == LARANJA
    assert "qualquer latitude" in perto_equador["impacto"]


def test_tempestade_g_pela_latitude_geomagnetica():
    assert abs(cn.latitude_geomagnetica(-3.72, -38.54)) < 10          # Nordeste do Brasil: perto do equador magnetico
    assert cn.latitude_geomagnetica(69.65, 18.96) > 60                # Tromso
    assert cn.latitude_geomagnetica(-77.85, 166.67) < -75             # McMurdo: sul conta pelo modulo
    g1 = {"r": 0, "s": 0, "g": 1, "kp": 4.67, "previsao_g": []}
    aqui = cn.espaco_no_ponto(g1, -3.72, -38.54)
    assert (aqui["nivel"], aqui["faixa_g"], aqui["efeito_g"]) == (VERDE, False, False)
    assert "sem efeito esperado" in aqui["impacto"] and "acima de 60°" in aqui["impacto"]
    assert cn.espaco_no_ponto(g1, 69.65, 18.96)["nivel"] == AMARELO   # G1 no norte da Noruega: Atencao
    assert cn.espaco_no_ponto(g1, -77.85, 166.67)["nivel"] == AMARELO
    assert cn.espaco_no_ponto({**g1, "g": 3}, -3.72, -38.54)["nivel"] == AMARELO  # G3: GPS/HF intermitentes no mundo todo
    assert cn.espaco_no_ponto({**g1, "g": 0, "r": 2}, -3.72, -38.54)["nivel"] == AMARELO  # R e S seguem a regua da NOAA
    calmo = cn.espaco_no_ponto({**g1, "g": 0}, -3.72, -38.54)
    assert calmo["nivel"] == VERDE and calmo["impacto"] is None
    assert cn.espaco_no_ponto(None, 0, 0) is None
    m = {"ts": "", "destinos": [{"nome": "a", "ms": 10, "perda": 0, "erro": None}] * 3, "dns": {"ok": 2, "total": 2, "ms": 5, "falhas": []}}
    assert cn.resumo(m, [], None, aqui).endswith("tempestade geomagnética G1 sem efeito aqui")  # visivel mesmo em Normal
    assert cn.resumo(m, [], None, cn.espaco_no_ponto(g1, 69.65, 18.96)).endswith("tempestade geomagnética G1")


def test_previsao_g_da_noaa(monkeypatch):
    def falsa(u):
        if "noaa-scales" in u:
            return {"0": {"G": {"Scale": "1"}}, "1": {"DateStamp": "2026-11-28", "G": {"Scale": "1"}},
                    "2": {"DateStamp": "2026-11-29", "G": {"Scale": "2"}}, "3": {"DateStamp": "2026-11-30", "G": {"Scale": None}}}
        return [{"time_tag": "2026-11-28T18:00:00", "Kp": 4.67}]
    monkeypatch.setattr(cn, "get_json", falsa)
    e = cn.espaco()
    assert e["kp"] == 4.67 and e["previsao_g"] == [{"data": "2026-11-28", "g": 1}, {"data": "2026-11-29", "g": 2},
                                                   {"data": "2026-11-30", "g": 0}]
