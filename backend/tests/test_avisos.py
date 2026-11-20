import json
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, avisos as av
from app import coletores
from app.api import Monitor, create_app
from app.config import LARANJA, AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 10, 15, 0, tzinfo=timezone.utc)  # 12:00 em Brasilia
FORTALEZA = (-3.7171, -38.5359)
QUADRADO_FOR = {"type": "Polygon", "coordinates": [[[-38.7, -3.9], [-38.3, -3.9], [-38.3, -3.5], [-38.7, -3.5], [-38.7, -3.9]]]}
QUADRADO_GO = {"type": "Polygon", "coordinates": [[[-50, -17], [-48, -17], [-48, -15], [-50, -15], [-50, -17]]]}
QUADRADO_PERTO = {"type": "Polygon", "coordinates": [[[-38.2, -4.2], [-37.9, -4.2], [-37.9, -3.9], [-38.2, -3.9], [-38.2, -4.2]]]}


def inmet_item(id_, descricao, sev, poligono, inicio="2026-11-10 00:01", fim="2026-11-10 23:59", **k):
    return {"id": id_, "descricao": descricao, "severidade": sev, "aviso_cor": "#FFFE00",
            "poligono": json.dumps(poligono), "inicio": inicio, "fim": fim, "estados": "Ceará",
            "mesorregioes": "Metropolitana de Fortaleza", "riscos": ["Chuva forte. "], "instrucoes": ["Evite áreas de risco."], **k}


@pytest.fixture(autouse=True)
def cache_limpo():
    cache.limpar(disco=True)


def servir_inmet(monkeypatch, hoje, futuro=()):
    monkeypatch.setattr(av, "get_json", lambda u: {"hoje": list(hoje), "futuro": list(futuro)})


def test_inmet_atinge_por_poligono_e_nao_por_texto(monkeypatch):
    servir_inmet(monkeypatch, [
        inmet_item(1, "Acumulado de Chuva", "Perigo Potencial", QUADRADO_FOR),
        # o caso do bug antigo: aviso de Goias cujo texto citava o Ceara
        inmet_item(2, "Tempestade", "Perigo", QUADRADO_GO, mesorregioes="Centro Goiano (Ceará citado no texto)"),
        inmet_item(3, "Ventos", "Perigo", QUADRADO_PERTO),
    ])
    r = av.para_ponto(*FORTALEZA, agora=AGORA)
    assert r["fonte"] == "INMET" and r["cobertura"] and r["pais"]["codigo"] == "BR"
    ids = [(a["id"], a["atinge"]) for a in r["ativos"]]
    assert ids == [("inmet-1", True), ("inmet-3", False)]          # o de Goias (~1300 km) so conta
    assert r["longe_no_pais"] == 1 and r["nivel"] == AMARELO
    a = r["ativos"][0]
    assert (a["grau"], a["cor"], a["riscos"], a["inicio"]) == (1, "#FFFE00", ["Chuva forte."], "2026-11-10T00:01:00-03:00")
    assert r["ativos"][1]["distancia_km"] > 0


def test_inmet_expirados_e_proximos(monkeypatch):
    servir_inmet(monkeypatch, [inmet_item(1, "Baixa Umidade", "Perigo", QUADRADO_FOR, inicio="2026-11-05 00:00", fim="2026-11-08 19:00")],
                 [inmet_item(2, "Chuva", "Grande Perigo", QUADRADO_FOR, inicio="2026-11-11 00:00", fim="2026-11-11 23:59")])
    r = av.para_ponto(*FORTALEZA, agora=AGORA)
    assert r["ativos"] == [] and [a["id"] for a in r["proximos"]] == ["inmet-2"]
    assert r["nivel"] == VERDE  # o futuro (mesmo Grande Perigo) ainda nao muda o nivel


def test_nivel_por_grau():
    a = lambda g, atinge=True: {"grau": g, "atinge": atinge}
    assert av.nivel([]) == VERDE and av.nivel([a(3, False), a(None, None) if False else a(0)]) == VERDE
    # INMET/CAP: Perigo Potencial (moderado) -> Atencao, Perigo (severo) -> Alerta, Grande Perigo (extremo) -> Perigo
    assert av.nivel([a(1)]) == AMARELO and av.nivel([a(2)]) == LARANJA and av.nivel([a(1), a(3)]) == VERMELHO
    assert av.nivel([a(3, None)]) == VERDE  # sem area desenhada nao muda o nivel


def test_duplicados_sao_unidos(monkeypatch):
    servir_inmet(monkeypatch, [inmet_item(1, "Chuva", "Perigo", QUADRADO_FOR), inmet_item(1, "Chuva", "Perigo", QUADRADO_FOR),
                               inmet_item(9, "Chuva", "Perigo", QUADRADO_FOR)])  # outro id, mesmo conteudo
    assert len(av.para_ponto(*FORTALEZA, agora=AGORA)["ativos"]) == 1


CAP = """<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>es-1</identifier>
 <info><language>en-GB</language><event>Coastal warning</event><severity>Severe</severity></info>
 <info><language>es-ES</language><event>Aviso de costeros</event><severity>Severe</severity>
  <onset>2026-11-10T10:00:00+01:00</onset><expires>2026-11-11T10:00:00+01:00</expires>
  <headline>Aviso naranja. Costa - Menorca</headline><description>Olas de 4 m.</description>
  <instruction>Evite la costa.</instruction><web>https://www.aemet.es/avisos</web>
  <area><areaDesc>Costa - Menorca</areaDesc><polygon>39.8,3.8 39.8,4.4 40.1,4.4 40.1,3.8 39.8,3.8</polygon></area>
  <area><areaDesc>Circulo</areaDesc><circle>40.42,-3.70 5</circle></area>
 </info></alert>"""


def test_ler_cap_idioma_poligono_lat_lon_e_circulo():
    a = av.ler_cap(CAP.encode())
    assert (a["evento"], a["grau"], a["fonte"], a["link"]) == ("Aviso de costeros", 2, "WMO", "https://www.aemet.es/avisos")
    assert a["poligonos"][0][0][0] == [3.8, 39.8]          # CAP e "lat,lon"; aqui vira [lon, lat]
    assert a["area"] == "Costa - Menorca; Circulo" and len(a["poligonos"][1][0]) == 33
    assert av.relacao(40.42, -3.69, a["poligonos"])[0] is True       # dentro do circulo de 5 km (Madri)
    assert av.relacao(39.95, 4.05, a["poligonos"]) == (True, 0.0)    # Menorca


def test_wmo_filtra_pais_e_respeita_orcamento(monkeypatch):
    lista = {"items": [{"url": "es-aemet-es/a.xml", "expires": "2026-11-11 10:00:00"},
                       {"capURL": "es-aemet-es/b.xml", "expires": "2026-11-11 10:00:00"},
                       {"url": "ar-smn-es/c.xml", "expires": "2026-11-11 10:00:00"}]}
    pedidos = []
    monkeypatch.setattr(av, "get_json", lambda u: lista)
    monkeypatch.setattr(av, "http_get", lambda u: pedidos.append(u) or CAP.encode())
    r = av.para_ponto(39.95, 4.05, agora=AGORA)  # Menorca, Espanha
    assert r["fonte"] == "WMO" and r["pais"]["codigo"] == "ES" and r["pendentes"] == 0
    assert sorted(pedidos) == ["https://severeweather.wmo.int/v2/cap-alerts/es-aemet-es/a.xml",
                               "https://severeweather.wmo.int/v2/cap-alerts/es-aemet-es/b.xml"]  # so os da Espanha
    assert r["ativos"][0]["atinge"] is True and r["nivel"] == av.nivel_aviso(r["ativos"][0]["grau"])
    av.para_ponto(39.95, 4.05, agora=AGORA)
    assert len(pedidos) == 2  # CAP fica no cache ate expirar


def test_wmo_sem_avisos_do_pais_tem_nota(monkeypatch):
    monkeypatch.setattr(av, "get_json", lambda u: {"items": []})
    r = av.para_ponto(35.68, 139.69, agora=AGORA)  # Toquio
    assert r["fonte"] == "WMO" and r["cobertura"] and r["nota"].startswith("Nenhum aviso do seu país")


def test_nws_atinge_pela_fonte_e_cache_intacto(monkeypatch):
    feat = {"geometry": None, "properties": {"id": "us-1", "event": "Flood Warning", "severity": "Extreme",
                                             "onset": "2026-11-10T09:00:00-06:00", "ends": None,
                                             "expires": "2026-11-10T20:00:00-06:00", "areaDesc": "Harris",
                                             "headline": "Flood Warning", "description": "Rio subindo.",
                                             "instruction": "Saia de áreas baixas.", "@id": "https://api.weather.gov/alerts/us-1"}}
    urls = []
    monkeypatch.setattr(av, "get_json", lambda u: urls.append(u) or {"features": [feat]})
    for _ in range(2):  # a segunda vem do cache e precisa continuar "atinge"
        r = av.para_ponto(29.7604, -95.3698, agora=AGORA)
        assert r["fonte"] == "NWS" and r["ativos"][0]["atinge"] is True and r["nivel"] == VERMELHO
    assert urls == ["https://api.weather.gov/alerts/active?point=29.76,-95.37"]  # arredondado (~1 km)


def test_sem_pais_e_fonte_fora(monkeypatch):
    r = av.para_ponto(0, -30, agora=AGORA)
    assert (r["fonte"], r["cobertura"], r["nivel"]) == (None, False, VERDE)

    def quebra(u):
        raise TimeoutError()
    monkeypatch.setattr(av, "get_json", quebra)
    r = av.para_ponto(*FORTALEZA, agora=AGORA)
    assert r["erro"] == "INMET indisponível (TimeoutError)" and r["nivel"] == VERDE
    assert r["cobertura"] is True  # a fonte existe, so esta fora do ar


def test_distancia_e_ate_a_borda_nao_ate_o_vertice():
    # retangulo comprido: vertices a ~550 km, mas o lado de baixo passa a ~22 km do ponto (0, 0)
    ret = [[[-5, 0.2], [5, 0.2], [5, 3], [-5, 3], [-5, 0.2]]]
    atinge, d = av.relacao(0, 0, [ret])
    assert atinge is False and 21 < d < 23
    assert av.relacao(1, 0, [ret]) == (True, 0.0)


def test_simplificar_mantem_fechamento():
    anel = [[i * 0.001, 0.0] for i in range(1000)] + [[0.0, 0.0]]
    s = av.simplificar(anel, maximo=100)
    assert len(s) <= 102 and s[-1] == [0.0, 0.0]


def test_col_avisos_e_api(monkeypatch):
    # o coletor usa o relogio real: congela no dia da fixture (o aviso vale ate 10/11 23:59)
    monkeypatch.setattr(av, "datetime", type("DT", (datetime,), {"now": staticmethod(lambda tz=None: AGORA)}))
    servir_inmet(monkeypatch, [inmet_item(1, "Acumulado de Chuva", "Perigo Potencial", QUADRADO_FOR),
                               inmet_item(2, "Tempestade", "Perigo", QUADRADO_GO)])
    r = coletores.col_avisos()
    assert r["nivel"] == AMARELO and r["resumo"] == "1 aviso(s) ativo(s) na sua localização · fonte INMET"
    assert r["detalhes"][0]["t"].startswith("Acumulado de Chuva · Perigo Potencial · até 2026-")
    assert r["detalhes"][-1]["t"] == "1 aviso(s) em outras regiões do país"
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/avisos").json()
    assert j["fonte"] == "INMET" and j["pais"]["codigo"] == "BR"
    assert c.get("/api/avisos?lat=0&lon=-30").json()["cobertura"] is False
    assert c.get("/api/avisos?lat=95&lon=0").status_code == 422
