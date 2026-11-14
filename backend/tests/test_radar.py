"""Cloudflare Radar: casamento do estado por geometria, detector de queda de trafego (mesmo dia da semana e hora),
alertas prontos, bloco do card e diagnostico do Modo Rua. Respostas reais gravadas em 13/11/2026 (fixtures/radar)."""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app import radar, rua
from app.config import AMARELO

FIX = Path(__file__).parent / "fixtures" / "radar"
FORTALEZA = (-3.72, -38.54)


def fixture(nome):
    return json.loads((FIX / f"{nome}.json").read_text())["result"]


def serie(nome):
    s = fixture(nome)["serie_0"]
    return list(s["timestamps"]), [float(v) for v in s["values"]]


def depois_do_fim(ts):
    return datetime.fromisoformat(ts[-1].replace("Z", "+00:00")) + timedelta(hours=1, minutes=5)


def test_estado_casado_pela_geometria():
    geo = fixture("geolocations_br")["geolocations"]
    assert radar.casar_regiao(geo, "BR-CE") == {"geoId": "3402362", "nome": "Ceara"}
    sp = radar.casar_regiao(geo, "BR-SP")
    assert sp and sp["nome"] == "Sao Paulo"
    assert radar.casar_regiao(geo, "PT-11") is None


def test_serie_real_normal_nao_alarma():
    ts, v = serie("serie_ce")
    r = radar.avaliar_serie(ts, v, agora=depois_do_fim(ts))
    assert r["queda"] is False and r["horas_abaixo"] == 0 and 0.9 <= r["razao"] <= 1.1
    assert r["pior_7d"] >= 0.88 and len(r["grafico"]) == 48
    assert r["grafico"][-1]["normal"] is not None


def test_queda_de_2_horas_alarma_e_de_1_hora_nao():
    ts, v = serie("serie_brisanet_ce")
    agora = depois_do_fim(ts)
    um = v[:-1] + [v[-1] * 0.5]
    assert radar.avaliar_serie(ts, um, agora=agora)["queda"] is False          # 1 h so: pode ser ruido
    dois = v[:-2] + [v[-2] * 0.5, v[-1] * 0.6]
    r = radar.avaliar_serie(ts, dois, agora=agora)
    assert r["queda"] is True and r["horas_abaixo"] == 2 and r["razao"] <= 0.7
    assert r["desde"] == datetime.fromisoformat(ts[-2].replace("Z", "+00:00")).isoformat()


def test_hora_incompleta_fica_fora_e_madrugada_nao_conta():
    ts, v = serie("serie_ce")
    no_meio = datetime.fromisoformat(ts[-1].replace("Z", "+00:00")) + timedelta(minutes=20)
    r = radar.avaliar_serie(ts, v[:-1] + [v[-1] * 0.1], agora=no_meio)
    assert r["ultima_hora"] == datetime.fromisoformat(ts[-2].replace("Z", "+00:00")).isoformat()   # a hora em curso nao entra
    baixo = [x * 0.1 for x in v]                                                # trafego normal muito baixo
    r = radar.avaliar_serie(ts, baixo[:-2] + [0.0, 0.0], agora=depois_do_fim(ts))
    assert r["queda"] is False and r["base_baixa"] is True and r["razao"] is None


def test_alertas_prontos():
    quedas = fixture("outages")["annotations"]
    anomalias = fixture("anomalias")["trafficAnomalies"]
    a = radar.ler_alertas(quedas, anomalias, asns_relevantes={15378})
    tipos = {x["tipo"] for x in a}
    assert tipos == {"queda", "anomalia"}
    assert any(x["tipo"] == "anomalia" and x["sua_operadora"] for x in a)       # TELE2 (AS15378) e "relevante" aqui
    assert all(x.get("causa") in (None, "POWER_OUTAGE", "TECHNICAL_PROBLEM", "CABLE_CUT", "GOVERNMENT_DIRECTED", "WEATHER") or x["tipo"] == "anomalia" for x in a)
    assert [x["inicio"] for x in a] == sorted((x["inicio"] for x in a), reverse=True)


@pytest.fixture
def radar_simulado(monkeypatch):
    monkeypatch.setattr(radar, "CLOUDFLARE_RADAR_TOKEN", "teste")
    monkeypatch.setattr(radar, "asn_de_casa", lambda: {"asn": 28126, "nome": "Brisanet"})
    pedidos = []
    ts_ce, v_ce = serie("serie_ce")
    ts_br, v_br = serie("serie_brisanet_ce")
    estado = {"queda_brisanet": False}

    def get(caminho, params, token=None):
        pedidos.append((caminho, params))
        if caminho == "geolocations":
            return fixture("geolocations_br")
        if caminho == "http/top/ases":
            return fixture("top_ases_ce")
        if caminho == "http/timeseries":
            if params.get("asn") == 28126:
                vals = v_br[:-2] + [v_br[-2] * 0.5, v_br[-1] * 0.5] if estado["queda_brisanet"] else v_br
                return {"serie_0": {"timestamps": ts_br, "values": [str(x) for x in vals]}}
            return {"serie_0": {"timestamps": ts_ce, "values": [str(x) for x in v_ce]}}
        if caminho == "annotations/outages":
            return {"annotations": []}
        if caminho == "traffic_anomalies":
            return {"trafficAnomalies": []}
        raise AssertionError(caminho)
    monkeypatch.setattr(radar, "_get", get)
    agora = depois_do_fim(ts_ce)
    real = radar.avaliar_serie
    monkeypatch.setattr(radar, "avaliar_serie", lambda timestamps, valores, **k: real(timestamps, valores, agora=agora, **k))
    return pedidos, estado


def test_bloco_normal_com_operadoras_do_estado(radar_simulado):
    pedidos, _ = radar_simulado
    t = radar.trafego(*FORTALEZA)
    assert t["cobertura"] and t["estado"] == "Ceará" and t["iso"] == "BR-CE"
    nomes = [o["nome"][:8] for o in t["operadoras"]]
    assert nomes[0] == "BRISANET" and len(t["operadoras"]) == 5
    assert t["operadoras"][0]["casa"] is True and t["operadoras"][0]["fatia"] == 20.6
    assert radar.motivos(t) == []
    geo_ids = {p.get("geoId") for c, p in pedidos if c == "http/timeseries"}
    assert geo_ids == {"3402362"}                                               # tudo dentro do estado do usuario
    por_operadora = [p for c, p in pedidos if c == "http/timeseries" and "asn" in p]
    assert por_operadora and all("location" not in p for p in por_operadora)   # o Radar recusa location + asn


def test_queda_na_operadora_de_casa_vira_amarelo_e_reforca_o_apagao(radar_simulado):
    _, estado = radar_simulado
    estado["queda_brisanet"] = True
    t = radar.trafego(*FORTALEZA)
    m = radar.motivos(t)
    assert len(m) == 1 and m[0][0] == AMARELO
    assert m[0][1].startswith("BRISANET SERVICOS DE TELECOMUNICACOES S.A (sua internet de casa): tráfego 50% do normal em Ceará há 2 h")
    energia = {"cobertura": True, "queda": 2, "area_nome": "Nordeste", "razao_pct": 60, "ultimo": None}
    d = rua.diagnostico(energia=energia, regional={"regional": []}, avisos_ativos=[], cidade={"itens": []}, serie=[], radar=t)
    assert d["situacao"] == "apagao_regional" and d["guias"] == ["apagao"]          # IODA normal, mas o Radar viu a queda
    assert any(i["tipo"] == "trafego" and i["fonte"] == "Cloudflare Radar" for i in d["itens"])
    d = rua.diagnostico(energia={"cobertura": True}, regional={"regional": []}, avisos_ativos=[], cidade={"itens": []}, serie=[], radar=t)
    assert d["guias"] == ["sem_sinal"]                                              # so internet: guia de sem sinal


def test_operadora_pequena_de_casa_usa_limiar_mais_duro(radar_simulado, monkeypatch):
    _, estado = radar_simulado
    monkeypatch.setattr(radar, "asn_de_casa", lambda: {"asn": 7738, "nome": "V tal"})   # fora das maiores do estado
    t = radar.trafego(*FORTALEZA)
    casa = next(o for o in t["operadoras"] if o["casa"])
    assert casa["fatia"] is None and casa["limiar"] == 0.5
    assert all(o["limiar"] == 0.7 for o in t["operadoras"] if not o["casa"])


def test_vigia_nao_usa_a_operadora_da_maquina_do_github(radar_simulado):
    t = radar.trafego(*FORTALEZA, incluir_casa=False)
    assert not any(o["casa"] for o in t["operadoras"])


def test_sem_token_fora_de_cobertura_e_queda_nacional(monkeypatch):
    assert radar.trafego(*FORTALEZA) == {"ativo": False}                       # conftest: sem token
    monkeypatch.setattr(radar, "CLOUDFLARE_RADAR_TOKEN", "teste")
    assert radar.trafego(0.0, -30.0) == {"ativo": True, "cobertura": False}     # oceano: sem estado
    nacional = {"cobertura": True, "estado": "X", "estado_trafego": {}, "operadoras": [],
                "alertas": [{"tipo": "queda", "ativa": True, "alcance": "NATIONWIDE", "causa": "POWER_OUTAGE", "sua_operadora": False}]}
    assert radar.motivos(nacional) == [(AMARELO, "queda de internet confirmada pelo Cloudflare Radar (power outage)")]
    regional_fora = {**nacional, "alertas": [{"tipo": "queda", "ativa": True, "alcance": "REGIONAL", "sua_operadora": False}]}
    assert radar.motivos(regional_fora) == []                                   # outro estado: so contexto
