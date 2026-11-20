"""Onde ja alagou (app/alagamentos.py): historico proprio, camadas oficiais por municipio, rota e efeito na tempestade."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app import alagamentos, raios, rua
from app.api import Monitor, create_app

FIX = Path(__file__).parent / "fixtures" / "alagamentos"
CASA = (-3.7171, -38.5359)
PIRAMBU = (-3.709, -38.56)
AGORA = datetime(2026, 11, 20, 15, 0, tzinfo=timezone.utc)


def norte(p, m):
    return [p[0] + m / 110_570, p[1]]


def vias(*ocorrencias):
    return {"ativo": True, "lista": [{"categoria": 11, "de": de, "para": para, "vias": [], "descricao": "Alagamento",
                                      "linha": [norte(p, -20), p if isinstance(p, list) else list(p), norte(p, 20)]}
                                     for p, de, para in ocorrencias] + [{"categoria": 8, "linha": [list(CASA)]}]}


def oficial(monkeypatch, dentro=True):
    monkeypatch.setattr(alagamentos.local, "municipio", lambda la, lo: {"codigo": "2304400"} if dentro else {"codigo": "3550308"})
    arquivos = {f["url"]: FIX / ("pirambu.geojson" if "pirambu" in f["url"] else "lagamar.geojson") for f in alagamentos.ALAGAMENTO_FONTES}
    return lambda url: json.loads(arquivos[url].read_text())


def test_funde_a_150_m_e_conta_dias_distintos(monkeypatch):
    monkeypatch.setattr(alagamentos.local, "municipio", lambda la, lo: None)
    assert alagamentos.registrar(vias((CASA, "Rua A", "Rua B")), AGORA) == 1
    assert alagamentos.registrar(vias((norte(CASA, 100), "Rua A", "Rua B")), AGORA + timedelta(hours=1)) == 0   # mesmo dia
    assert alagamentos.registrar(vias((norte(CASA, 80), None, None)), AGORA + timedelta(days=2)) == 0          # outro dia
    assert alagamentos.registrar(vias((norte(CASA, 400), "Rua C", None)), AGORA) == 1                         # longe: outro ponto
    assert alagamentos.registrar({"lista": [{"categoria": 8, "linha": [list(CASA)]}]}, AGORA) == 0
    p = alagamentos.perto(*CASA)["pontos"]
    assert [(x["rua"], x["vezes"]) for x in p] == [("Rua A → Rua B", 2), ("Rua C", 1)]
    assert p[0]["ultimo"].startswith("2026-11-22") and p[0]["primeiro"].startswith("2026-11-20")


def test_camadas_oficiais_so_dentro_da_cobertura(monkeypatch):
    buscar = oficial(monkeypatch)
    r = alagamentos.perto(*CASA, buscar=buscar)
    assert r["cobertura_oficial"] and r["nota"] is None
    assert len([p for p in r["pontos"] if p["oficial"]]) == 13 and len(r["areas"]) == 2
    assert r["fontes"] == ["Prefeitura de Fortaleza (PIRF ZEIS, UECE 2019)"]
    assert all(len(a["poligono"]) > 3 and -4 < a["poligono"][0][0] < -3 for a in r["areas"])   # [lat, lon]
    fora = alagamentos.perto(-23.55, -46.63, buscar=oficial(monkeypatch, dentro=False))
    assert not fora["cobertura_oficial"] and fora["pontos"] == [] and "Sem camada oficial" in fora["nota"]


def test_efeito_e_pacote_do_modo_rua(monkeypatch):
    oficial(monkeypatch)
    alagamentos.cache.obter(("alagamento_oficial", "fortaleza-pirambu"), 60,
                            lambda: alagamentos.ler_geojson(alagamentos.ALAGAMENTO_FONTES[0], json.loads((FIX / "pirambu.geojson").read_text())))
    alagamentos.cache.obter(("alagamento_oficial", "fortaleza-lagamar"), 60, lambda: {"pontos": [], "areas": []})
    alagamentos.registrar(vias((norte(CASA, 300), "Av. X", None)), AGORA)
    alagamentos.registrar(vias((norte(CASA, 300), "Av. X", None)), AGORA + timedelta(days=1))
    assert alagamentos.efeito(*CASA, 2) == "Já alagou perto: 1 ponto a até 2 km (ex.: Av. X, 2 vezes); evite ruas baixas e passagens sob viadutos."
    assert alagamentos.efeito(-23.55, -46.63, 2) is None
    c = alagamentos.compacto(*CASA)
    assert c["pontos"][0] == {"lat": c["pontos"][0]["lat"], "lon": c["pontos"][0]["lon"], "rua": "Av. X", "vezes": 2,
                              "ultimo": "2026-11-21", "oficial": False}
    assert sum(p["oficial"] for p in c["pontos"]) == 13


def test_tempestade_chegando_cita_onde_ja_alagou(monkeypatch):
    from test_raios import AGORA as T, FORTALEZA, vindo
    monkeypatch.setattr(alagamentos.local, "municipio", lambda la, lo: None)
    alagamentos.registrar(vias((norte(FORTALEZA, 500), "Rua Baixa", None)), AGORA)
    v = raios.Vigia(relogio=lambda: T)
    v.raios = vindo(30, 0, -30, 0)
    r = raios.para_ponto(*FORTALEZA, v=v, agora=T)
    assert r["celulas"] and r["celulas"][0]["chega"]
    assert any(e.startswith("Já alagou perto: 1 ponto a até 2 km (ex.: Rua Baixa, 1 vez)") for e in r["efeitos"])
    assert not any(e.startswith("Já alagou") for e in raios.para_ponto(-3.0, -38.54, v=v, agora=T)["efeitos"])


def test_ciclo_grava_e_rota(monkeypatch):
    monkeypatch.setattr(alagamentos.local, "municipio", lambda la, lo: None)
    monkeypatch.setattr(rua.infraestrutura, "para_ponto", lambda la, lo: {"vias": vias((list(CASA), "Rua D", None))})
    monkeypatch.setattr(rua, "pontos", lambda la, lo: {"lista": [], "pendente": False, "erro": None, "raio_km": 3})
    for nome in ("avisos", "noticias", "tempo", "conectividade", "ambiente"):
        monkeypatch.setattr(rua, nome, None)
    m = rua.montar(*CASA)
    assert m["pontos"]["alagou"]["pontos"][0]["rua"] == "Rua D"
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get(f"/api/alagamentos?lat={CASA[0]}&lon={CASA[1]}").json()
    assert j["pontos"][0]["rua"] == "Rua D" and j["cobertura_oficial"] is False
