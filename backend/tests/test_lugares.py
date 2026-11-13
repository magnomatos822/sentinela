"""Busca de lugares ("ver outro lugar"): Nominatim simulado, cache por texto, limites e falhas."""
from fastapi.testclient import TestClient

from app import lugares
from app.api import Monitor, create_app

RESPOSTA = [
    {"lat": "-8.0584933", "lon": "-34.8848193", "name": "Recife", "display_name": "Recife, Região Metropolitana do Recife, Pernambuco, Brasil",
     "addresstype": "city", "address": {"city": "Recife", "state": "Pernambuco", "country": "Brasil"}},
    {"lat": "38.7077507", "lon": "-9.1365919", "name": "Lisboa", "display_name": "Lisboa, Portugal", "addresstype": "city",
     "address": {"city": "Lisboa", "country": "Portugal"}},
    {"lat": "x", "lon": "1"},                                    # sem coordenada valida: sai
]


def test_ler_monta_nome_curto():
    r = lugares.ler(RESPOSTA)
    assert [x["nome"] for x in r] == ["Recife, Pernambuco, Brasil", "Lisboa, Portugal"]
    assert r[0]["lat"] == -8.05849 and r[0]["tipo"] == "city"
    assert lugares.ler({"erro": 1}) == []
    assert len(lugares.ler([RESPOSTA[0], {**RESPOSTA[0], "addresstype": "municipality"}])) == 1   # mesmo nome: um so


def test_busca_com_cache_e_limites(monkeypatch):
    urls = []
    monkeypatch.setattr(lugares, "get_json", lambda u: urls.append(u) or RESPOSTA)
    monkeypatch.setattr(lugares, "_respeitar_limite", lambda: None)
    assert lugares.buscar("  Recife ")[0]["nome"] == "Recife, Pernambuco, Brasil"
    assert "q=Recife" in urls[0] and "lat=" not in urls[0]      # so o texto sai do servidor
    lugares.buscar("RECIFE")                                     # mesmo texto normalizado: cache
    assert len(urls) == 1
    for ruim in ("", "a", "x" * 121):
        try:
            lugares.buscar(ruim)
            assert False, ruim
        except ValueError:
            pass


def test_rota(monkeypatch):
    monkeypatch.setattr(lugares, "_respeitar_limite", lambda: None)
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    monkeypatch.setattr(lugares, "get_json", lambda u: RESPOSTA)
    j = c.get("/api/buscar-lugar", params={"q": "Lisboa"}).json()
    assert j["lugares"][1]["nome"] == "Lisboa, Portugal"
    assert c.get("/api/buscar-lugar", params={"q": "a"}).status_code == 422

    def cai(u):
        raise TimeoutError()
    monkeypatch.setattr(lugares, "get_json", cai)
    assert c.get("/api/buscar-lugar", params={"q": "Lugar Novo"}).status_code == 503


def test_limite_de_1_por_segundo(monkeypatch):
    dormiu = []
    monkeypatch.setattr(lugares.time, "sleep", lambda s: dormiu.append(s))
    lugares._ultima[0] = lugares.time.monotonic()
    lugares._respeitar_limite()
    assert dormiu and 0 < dormiu[0] <= 1.0
