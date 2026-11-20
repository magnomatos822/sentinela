"""Radar de chuva (app/chuva_radar.py): lista de quadros da RainViewer com cache; formato estranho nunca vira HTML/URL ruim."""
from fastapi.testclient import TestClient

from app import chuva_radar
from app.api import Monitor, create_app

RESPOSTA = {"version": "2.0", "generated": 1763650000, "host": "https://tilecache.rainviewer.com",
            "radar": {"past": [{"time": 1763649000, "path": "/v2/radar/1763649000"}, {"time": 1763649600, "path": "/v2/radar/1763649600"},
                               {"time": "x", "path": "/v2/radar/ruim"}, {"time": 1, "path": "https://outro/x"}, {"time": 2, "path": "/../x"}]}}


def test_le_quadros_validos_e_rejeita_o_resto():
    r = chuva_radar.ler(RESPOSTA)
    assert r["host"] == "https://tilecache.rainviewer.com" and r["zoom_max"] == 7 and r["fonte"] == "Radar: RainViewer"
    assert r["quadros"] == [{"t": 1763649000, "caminho": "/v2/radar/1763649000"}, {"t": 1763649600, "caminho": "/v2/radar/1763649600"}]
    assert chuva_radar.ler({"host": "javascript:x", "radar": RESPOSTA["radar"]})["quadros"] == []
    assert chuva_radar.ler(None)["quadros"] == [] and chuva_radar.ler({"host": "http://x"})["host"] is None


def test_rota_usa_cache(monkeypatch):
    chamadas = []
    monkeypatch.setattr(chuva_radar, "get_json", lambda u, t=None: chamadas.append(u) or RESPOSTA)
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/radar-chuva").json()
    assert len(j["quadros"]) == 2 and j["velho"] is False
    c.get("/api/radar-chuva")
    assert chamadas == [chuva_radar.URL]   # a segunda veio do cache
