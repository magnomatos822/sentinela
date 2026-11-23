"""Medicao na costa (marégrafos IOC e tsunami NOAA) com amostras reais de 23/11/2026, sem rede."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app import cache, maregrafos, mar, tsunami
from app.config import MAR_MAREGRAFO_MIN_H

FIX = Path(__file__).parent / "fixtures" / "costa"
AGORA = datetime(2026, 11, 23, 14, 35, tzinfo=timezone.utc)
FORTALEZA = (-3.72, -38.54)


def ler(nome):
    return (FIX / nome).read_bytes()


def ioc_fake(url):
    return json.loads(ler("ioc_estacoes.json") if "stationlist" in url else ler("ioc_fort.json"))


def ndbc_fake(url):
    if "PAAQ" in url:
        return ler("tsunami_paaq.xml")
    if "PHEB" in url:
        return ler("tsunami_pheb.xml")
    if "activestations" in url:
        return ler("ndbc_estacoes.xml")
    return ler("ndbc_42407.dart")


# --- marégrafos -----------------------------------------------------------------------------------------------------
def test_estacao_mais_proxima_pula_parada_e_respeita_o_raio():
    lista = maregrafos.ler_estacoes(json.loads(ler("ioc_estacoes.json")))
    assert len({e["codigo"] for e in lista}) == len(lista)                      # uma por codigo
    assert maregrafos.mais_proxima(*FORTALEZA, lista, AGORA)["codigo"] == "fort"
    belem = (-1.45, -48.50)                                                     # o marégrafo de Belem parou em 2024
    assert maregrafos.mais_proxima(*belem, lista, AGORA) is None
    assert maregrafos.mais_proxima(-15.79, -47.88, lista, AGORA) is None        # Brasilia: nenhum a ate 50 km


def test_serie_horaria_usa_o_sensor_de_nivel_e_compara_com_o_modelo():
    sensor, obs, ultimo = maregrafos.horaria(json.loads(ler("ioc_fort.json")))
    assert sensor == "rad"                                                       # radar, nunca a bateria
    assert ultimo[0] == datetime(2026, 11, 23, 14, 30, tzinfo=timezone.utc) and 4 < ultimo[1] < 7
    assert len(obs) >= 24
    # modelo com outro zero (nivel medio) mas a mesma forma: medido = previsto
    modelo = [{"t": h, "mare": v - 5.1} for h, v in obs]
    dif, n = maregrafos.comparar(obs, modelo, AGORA)
    assert dif == 0 and n >= MAR_MAREGRAFO_MIN_H
    # o mar medido 30 cm acima do previsto na ultima hora
    i = max(k for k, (h, _) in enumerate(obs) if h <= AGORA)                    # ultima hora que ja passou
    modelo[i] = {**modelo[i], "mare": modelo[i]["mare"] - 0.3}
    assert 0.25 <= maregrafos.comparar(obs, modelo, AGORA)[0] <= 0.3
    # poucas horas em comum: nao compara
    dif, n = maregrafos.comparar(obs, modelo[-5:], AGORA)
    assert dif is None and n < MAR_MAREGRAFO_MIN_H


def test_bloco_do_marégrafo_cobertura_e_falha(monkeypatch):
    monkeypatch.setattr(maregrafos, "get_json", ioc_fake)
    b = maregrafos.para_ponto(*FORTALEZA, [], AGORA)
    assert b["cobertura"] and b["estacao"]["codigo"] == "fort" and b["estacao"]["km"] < 10
    assert b["diferenca_m"] is None and b["serie"] and b["fonte"].startswith("IOC")
    assert maregrafos.para_ponto(-15.79, -47.88, [], AGORA) == {"fonte": maregrafos.FONTE, "cobertura": False, "raio_km": 50}
    cache.limpar(disco=True)
    monkeypatch.setattr(maregrafos, "get_json", lambda u: (_ for _ in ()).throw(ConnectionError("fora")))
    assert maregrafos.para_ponto(*FORTALEZA, [], AGORA)["erro"] == "ConnectionError"


# --- tsunami --------------------------------------------------------------------------------------------------------
def test_mensagens_oficiais_com_categoria_coordenadas_e_distancia(monkeypatch):
    msgs = tsunami.ler_feed(ler("tsunami_pheb.xml"), "PTWC")
    assert msgs[0]["regiao"] == "Vanuatu Region" and msgs[0]["categoria"] == "Informação" and msgs[0]["magnitude"] == 6.5
    assert (msgs[0]["lat"], msgs[0]["lon"]) == (-13.546, 172.279) and msgs[0]["link"].startswith("https://www.tsunami.gov/")
    monkeypatch.setattr(tsunami, "http_get", ndbc_fake)
    b = tsunami.para_ponto(*FORTALEZA, AGORA)
    assert {m["centro"] for m in b["mensagens"]} == {"NTWC", "PTWC"} and all(m["km"] > 10000 for m in b["mensagens"])
    assert b["mensagens"] == sorted(b["mensagens"], key=lambda m: m["t"], reverse=True)
    # 24 h depois as mensagens saem
    cache.limpar(disco=True)
    assert tsunami.para_ponto(*FORTALEZA, AGORA + timedelta(hours=30))["mensagens"] == []


def test_dart_mais_proximas_e_modo_evento(monkeypatch):
    monkeypatch.setattr(tsunami, "http_get", ndbc_fake)
    b = tsunami.para_ponto(*FORTALEZA, AGORA)
    # so as do Atlantico: a 32401 (Chile) e mais perto que a 41420, mas e de outro oceano
    assert b["bacia"] == "Atlântico" and [d["id"] for d in b["dart"]] == ["42407", "41421", "41420"]
    assert all(d["evento"] is False and d["ultima"] == "2026-11-23T12:00:00+00:00" for d in b["dart"])
    linhas = tsunami.ler_dart("2026 11 23 13 01 15 3 4496.70\n2026 11 23 12 00 00 1 4496.59\n")
    assert linhas[0][1] == 3
    cache.limpar(disco=True)
    monkeypatch.setattr(tsunami, "leitura_dart", lambda i: [("2026-11-23T13:01:15+00:00", 3, 4496.7)])
    assert all(d["evento"] for d in tsunami.para_ponto(*FORTALEZA, AGORA)["dart"])


def test_bacia_de_cidades_costeiras_dos_tres_oceanos():
    atlantico = {"Fortaleza": (-3.72, -38.54), "Rio Grande": (-32.03, -52.10), "Buenos Aires": (-34.6, -58.4), "Colón": (9.36, -79.9),
                 "Limón": (9.99, -83.03), "Veracruz": (19.2, -96.1), "Miami": (25.76, -80.19), "Nova York": (40.7, -74.0),
                 "Lisboa": (38.7, -9.14), "Cidade do Cabo": (-33.9, 18.4), "Tel Aviv": (32.08, 34.78), "Dacar": (14.7, -17.4)}
    pacifico = {"Lima": (-12.05, -77.04), "Valparaíso": (-33.05, -71.62), "Antofagasta": (-23.65, -70.4), "Guayaquil": (-2.2, -79.9),
                "Buenaventura": (3.88, -77.03), "Cidade do Panamá": (8.98, -79.52), "Puntarenas": (9.98, -84.83),
                "Acapulco": (16.85, -99.9), "Los Angeles": (34.05, -118.24), "Honolulu": (21.3, -157.86), "Tóquio": (35.68, 139.76),
                "Sydney": (-33.87, 151.21), "Cairns": (-16.92, 145.77), "Manila": (14.6, 120.98)}
    indico = {"Durban": (-29.86, 31.02), "Mombaça": (-4.04, 39.67), "Mumbai": (19.08, 72.88), "Perth": (-31.95, 115.86),
              "Darwin": (-12.46, 130.84), "Phuket": (7.88, 98.39), "Banda Aceh": (5.55, 95.32)}
    for nome, oceano in [*[(n, "atlantico") for n in atlantico], *[(n, "pacifico") for n in pacifico], *[(n, "indico") for n in indico]]:
        lat, lon = {**atlantico, **pacifico, **indico}[nome]
        assert (nome, tsunami.bacia(lat, lon)) == (nome, oceano)
    # DARTs da amostra: as do Caribe sao do Atlantico; Chile e Panama-oeste, do Pacifico
    assert [tsunami.bacia(*p) for p in [(15.276, -68.191), (23.433, -67.386), (-20.611, -73.394), (4.979, -90.793)]] == \
        ["atlantico", "atlantico", "pacifico", "pacifico"]


def test_fonte_fora_nao_derruba_o_bloco(monkeypatch):
    b = tsunami.para_ponto(*FORTALEZA, AGORA)                                  # conftest: sem rede
    assert b["mensagens"] == [] and b["dart"] == [] and set(b["erros"]) == {"NTWC", "PTWC", "DART"}


def test_card_mar_junta_a_medicao_sem_mudar_o_nivel(monkeypatch):
    from tests.test_mar import dados
    d_mar, d_vento = dados()
    monkeypatch.setattr(mar, "get_json", lambda u: d_mar if "marine" in u else d_vento)
    monkeypatch.setattr(mar.local, "dist_costa_km", lambda lat, lon: 2.4)
    monkeypatch.setattr(maregrafos, "get_json", ioc_fake)
    monkeypatch.setattr(tsunami, "http_get", ndbc_fake)
    r = mar.para_ponto(*FORTALEZA, agora=AGORA)
    assert r["maregrafo"]["estacao"]["codigo"] == "fort" and r["tsunami"]["dart"]
    sem = mar._calcular(*FORTALEZA, "24h", AGORA)
    assert (r["nivel"], r["motivos"]) == (sem["nivel"], sem["motivos"])       # medicao e contexto, nunca nivel
    # longe do mar: nada de medicao
    monkeypatch.setattr(mar.local, "dist_costa_km", lambda lat, lon: 900)
    cache.limpar(disco=True)
    assert "maregrafo" not in mar.para_ponto(-15.79, -47.88, agora=AGORA)


def test_rota_da_api_devolve_os_blocos(monkeypatch):
    from fastapi.testclient import TestClient
    from app.api import Monitor, create_app
    from tests.test_mar import dados
    d_mar, d_vento = dados()
    monkeypatch.setattr(mar, "get_json", lambda u: d_mar if "marine" in u else d_vento)
    monkeypatch.setattr(mar.local, "dist_costa_km", lambda lat, lon: 2.4)
    monkeypatch.setattr(maregrafos, "get_json", ioc_fake)
    monkeypatch.setattr(tsunami, "http_get", ndbc_fake)
    monkeypatch.setattr(mar, "datetime", type("DT", (datetime,), {"now": staticmethod(lambda tz=None: AGORA)}))   # relogio fixo
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/mar?lat=-3.72&lon=-38.54").json()
    assert j["maregrafo"]["estacao"]["codigo"] == "fort" and j["tsunami"]["bacia"] == "Atlântico" and len(j["tsunami"]["dart"]) == 3

