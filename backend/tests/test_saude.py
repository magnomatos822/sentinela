from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, ambiente, riscos, saude, tempo
from app.api import Monitor, create_app
from app.config import LARANJA, AMARELO, VERMELHO

AGORA = datetime(2026, 11, 10, 15, 0, tzinfo=timezone.utc)
FORTALEZA, LISBOA = (-3.7319, -38.5267), (38.72, -9.14)


@pytest.fixture(autouse=True)
def limpo():
    cache.limpar(disco=True)
    cache.limpar(disco=True)


def semana(se, nivel=1, casos=90.0, ini_ms=1793491200000):
    return {"SE": se, "nivel": nivel, "casos_est": casos, "casos": 5, "p_inc100k": 3.5, "Rt": 0.89,
            "data_iniSE": ini_ms + (se - 202644) * 7 * 86400000, "municipio_nome": "Fortaleza"}


def infodengue(urls, por_doenca):
    def get_json(u):
        urls.append(u)
        if "info.dengue" in u:
            r = next(v for k, v in por_doenca.items() if f"disease={k}&" in u)
            if isinstance(r, Exception):
                raise r
            return r
        raise AssertionError(u)
    return get_json


def test_mosquitos_por_municipio_no_brasil_e_fora(monkeypatch):
    urls = []
    monkeypatch.setattr(saude, "get_json", infodengue(urls, {
        "dengue": [semana(202644, 3, 140.0), semana(202642, 2, 80.0), semana(202643, 2, 95.0)],   # fora de ordem
        "chikungunya": [semana(202644, 1, 4.0)], "zika": TimeoutError()}))
    m = saude.mosquitos(*FORTALEZA, agora=AGORA)
    assert m["cobertura"] and m["municipio"] == {"codigo": "2304400", "nome": "Fortaleza"}
    assert [(d["chave"], d["nivel"], d["nivel_nome"]) for d in m["doencas"]] == [("dengue", 3, "transmissão sustentada"), ("chikungunya", 1, "baixo")]
    d = m["doencas"][0]
    assert d["semana"] == "44/2026" and [x["casos"] for x in d["serie"]] == [80.0, 95.0, 140.0]
    assert m["sem_dados"] == ["Zika"]                                                # falhou: dito, nao escondido
    assert all("geocode=2304400" in u and "lat" not in u for u in urls)            # so o codigo do municipio sai daqui
    assert "ew_start=30&ew_end=46&ey_start=2026&ey_end=2026" in urls[0]
    assert saude.motivos_mosquitos(m) == [(LARANJA, "dengue com transmissão sustentada no seu município (InfoDengue, semana 44/2026)")]
    assert saude.motivos_mosquitos({"doencas": [{**d, "nivel": 2}]})[0] == (AMARELO, "dengue em atenção no seu município (InfoDengue, semana 44/2026)")
    m4 = {"doencas": [{**d, "nivel": 4}]}
    assert saude.motivos_mosquitos(m4)[0][0] == VERMELHO
    n = len(urls)
    assert saude.mosquitos(*LISBOA) == {"cobertura": False, "municipio": None, "doencas": [], "sem_dados": []} and len(urls) == n
    monkeypatch.setattr(saude, "get_json", infodengue([], {k: TimeoutError() for k in ("dengue", "chikungunya", "zika")}))
    with pytest.raises(TimeoutError):                                               # todas fora: erro do bloco
        saude.mosquitos(*FORTALEZA, agora=AGORA)


def flu(semanas):
    """[(inicio, [(amostras, influenza, vsr), ...por sistema de vigilancia])]"""
    linhas = []
    for i, (t, sistemas) in enumerate(semanas):
        for a, inf, vsr in sistemas:
            linhas.append({"ISO_WEEKSTARTDATE": t, "ISO_YEAR": 2026, "ISO_WEEK": 35 + i, "SPEC_PROCESSED_NB": a, "INF_ALL": inf, "RSV": vsr})
    return {"value": linhas}


def test_respiratorios_soma_sistemas_ignora_semana_incompleta_e_tendencia(monkeypatch):
    urls = []
    semanas = [(f"2026-09-{d:02d}", [(900, 18, 10), (100, 2, None)]) for d in (7, 14, 21)]          # 2%
    semanas += [("2026-09-28", [(1000, 80, 30)]), ("2026-10-05", [(1000, 120, 40)])]               # 8% e 12%
    semanas += [("2026-10-12", [(50, 20, 1)])]                                                     # chegando: 40% de 50
    monkeypatch.setattr(saude, "get_json", lambda u: urls.append(u) or flu(semanas))
    r = saude.respiratorios(*FORTALEZA, agora=AGORA)
    assert r["cobertura"] and r["pais"] == "Brasil" and "COUNTRY_CODE%20eq%20'BRA'" in urls[0]
    assert "ISO_WEEKSTARTDATE%20ge%202026-07-21" in urls[0]
    assert [s["positividade"] for s in r["semanas"]] == [2.0, 2.0, 2.0, 8.0, 12.0, 40.0]
    assert r["semanas"][0]["vsr"] == 10 and r["semanas"][-1]["completa"] is False
    assert r["ultima"]["t"] == "2026-10-05" and r["tendencia"] == "subindo"
    assert saude.respiratorios(0.0, -30.0)["cobertura"] is False                    # oceano: sem pais
    monkeypatch.setattr(saude, "get_json", lambda u: {"value": []})
    assert saude.respiratorios(*LISBOA)["cobertura"] is False                       # pais sem dados na FluNet


def tempo_falso(dias, uv=None):
    return lambda lat, lon, janela="24h": {"dias": dias, "uv": uv}


def dia(d, smax, smin=25.0, tmin=24.0):
    return {"dia": d, "sensacao_max": smax, "sensacao_min": smin, "min": tmin}


def test_calor_vem_do_card_tempo(monkeypatch):
    uv = {"max": 11.2, "hora_max": "11:00", "categoria": "Extremo", "cor": "#b567a4", "agora": 3, "orientacao": "", "horas": []}
    monkeypatch.setattr(tempo, "para_ponto", tempo_falso([dia("2026-11-10", 33.0, tmin=23.0), dia("2026-11-11", 35.0, tmin=23.5),
                                                          dia("2026-11-12", 30.0, tmin=22.0)], uv))
    c = saude.calor(*FORTALEZA)
    assert (c["risco"], c["categoria"], c["sensacao_max"], c["dia_sensacao"]) == (1, "moderado", 35.0, "2026-11-11")
    assert c["noite_min"] == 23.5 and c["uv"] == {"max": 11.2, "hora_max": "11:00", "categoria": "Extremo", "cor": "#b567a4"}
    assert saude.motivos_calor(c) == []
    monkeypatch.setattr(tempo, "para_ponto", tempo_falso([dia("2026-11-10", 34.0), dia("2026-11-11", 34.0, tmin=26.5), dia("2026-11-12", 30.0)]))
    c = saude.calor(*FORTALEZA)
    assert c["risco"] == 2 and saude.motivos_calor(c) == [(AMARELO, "calor alto para a saúde: noite sem alívio (26 °C)")]
    monkeypatch.setattr(tempo, "para_ponto", tempo_falso([dia("2026-11-10", 47.0)]))
    assert saude.motivos_calor(saude.calor(*FORTALEZA)) == [(LARANJA, "calor extremo para a saúde: sensação de até 47 °C")]   # previsao
    monkeypatch.setattr(tempo, "para_ponto", tempo_falso([dia("2026-11-10", 2.0, smin=-18.0, tmin=-10.0)]))
    c = saude.calor(*LISBOA)
    assert c["risco"] == 0 and saude.motivos_calor(c) == [(AMARELO, "frio intenso para a saúde: sensação de -18 °C")]


def ar(aqi=50, pm25=10.0, polen=()):
    return {"aqi": aqi, "categoria": "Bom" if aqi <= 50 else "Insalubre para sensíveis" if aqi < 151 else "Insalubre",
            "poluentes": [{"chave": "pm2_5", "nome": "PM2.5", "valor": pm25, "ref_oms": 15, "pct": 0}], "polen": list(polen)}


def test_fumaca_cruza_incendio_perto_com_pm25():
    inc = {"ativo": True, "incendios": [{"km": 6.1, "focos": 2}]}
    assert saude.fumaca({"ar": ar(pm25=48.0), "incendios": inc}) == {"provavel": True, "incendio_km": 6.1, "pm25": 48.0}
    assert saude.fumaca({"ar": ar(pm25=12.0), "incendios": inc})["provavel"] is False          # incendio sem fumaca no ar
    assert saude.fumaca({"ar": ar(pm25=60.0), "incendios": None})["provavel"] is False         # PM2.5 alto sem incendio
    n, mot = saude.avaliar({"ar": ar(pm25=48.0), "incendios": inc})
    assert n == AMARELO and mot == ["fumaça provável: incêndio a 6 km e PM2.5 48 µg/m³"]


def test_recomendacoes_integradas_e_ordenadas():
    r = {"ar": ar(aqi=120, pm25=50.0, polen=[{"nome": "Bétula", "valor": 80}]),
         "incendios": {"ativo": True, "incendios": [{"km": 9.0, "focos": 1}]},
         "calor": {"risco": 2, "categoria": "alto", "sensacao_max": 40.0, "noite_min": 26.0, "sensacao_min": 26.0,
                   "uv": {"max": 11.0, "hora_max": "11:00", "categoria": "Extremo", "cor": "#b567a4"}},
         "mosquitos": {"doencas": [{"nome": "Dengue", "nivel": 4, "nivel_nome": "epidemia"}, {"nome": "Zika", "nivel": 2, "nivel_nome": "atenção"}]},
         "respiratorios": {"tendencia": "subindo", "ultima": {"positividade": 14.0}},
         "surtos": {"lista": [{"titulo": "Dengue - Brazil", "seu_pais": True, "recente": True}]}}
    rec = saude.recomendacoes(r)
    assert rec[0] == {"grupo": "todos", "texto": "Dengue em epidemia no seu município: febre com dor no corpo ou manchas é motivo para "
                      "procurar atendimento; não se automedique.", "fonte": "InfoDengue", "card": "saude", "nivel": VERMELHO}
    textos = [x["texto"] for x in rec]
    assert textos[1].startswith("Fumaça provável (incêndio a 9 km)") and rec[1]["card"] == "riscos"
    assert any(t.startswith("Ar insalubre para sensíveis (AQI 120)") for t in textos)
    assert any(t.startswith("Calor alto: beba água") for t in textos) and any("à noite" in t for t in textos)
    assert any(t.startswith("UV 11 (extremo) com pico às 11:00") for t in textos)
    assert any(t.startswith("Condições favoráveis ao Aedes") for t in textos)
    assert any(t.startswith("Gripe em alta no país (14% dos testes)") for t in textos)
    assert any(t.startswith("Surto recente no seu país: Dengue - Brazil") for t in textos)
    assert any(t.startswith("Pólen alto (Bétula)") for t in textos)
    assert [x["nivel"] for x in rec] == sorted((x["nivel"] for x in rec), reverse=True)
    assert {x["card"] for x in rec} == {"saude", "riscos", "clima"}
    assert saude.recomendacoes({"ar": ar(), "calor": {"risco": 0, "categoria": "sem risco", "sensacao_min": 20.0, "uv": None}}) == []


def test_card_integrado_isola_falhas_e_rota(monkeypatch):
    def get_json(u):
        if "info.dengue" in u:
            return [semana(202644, 1)]
        if "FLUMART" in u:
            raise TimeoutError("FluNet fora")
        if "bnafar" in u:
            return {"estoque": []}
        return {"value": []}                                                          # OMS
    monkeypatch.setattr(saude, "get_json", get_json)
    monkeypatch.setattr(ambiente, "get_json", lambda u: {"current": {"us_aqi": 40, "pm2_5": 41.0}, "hourly": {}, "utc_offset_seconds": 0})
    monkeypatch.setattr(tempo, "para_ponto", tempo_falso([dia("2026-11-10", 36.0)]))
    monkeypatch.setattr(riscos, "para_ponto", lambda la, lo, j="24h": {"fogo": {"ativo": True, "incendios": [{"km": 12.0, "focos": 3}]}})
    r = saude.para_ponto(*FORTALEZA)
    # o observatorio municipal tambem cai (conftest: sem rede) e so desliga o proprio bloco: vale a regra generica
    assert r["erros"] == {"respiratorios": "indisponível (TimeoutError)", "calor_oficial": "indisponível (ConnectionError)"}
    assert r["respiratorios"] is None and r["calor_oficial"] is None
    assert r["fumaca"]["provavel"] and r["nivel"] == AMARELO and r["calor"]["risco"] == 1
    assert r["mosquitos"]["doencas"][0]["nivel_nome"] == "baixo"
    assert saude.resumo(r) == "Ar bom (AQI 40) · fumaça provável · calor moderado · dengue baixo"
    cache.limpar(disco=True)
    monkeypatch.setattr(riscos, "para_ponto", lambda *a, **k: (_ for _ in ()).throw(TimeoutError()))
    r = saude.para_ponto(*FORTALEZA)
    assert "incendios" in r["erros"] and r["fumaca"]["provavel"] is False and not r["tudo_falhou"]
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/saude-local?lat=-3.7319&lon=-38.5267").json()
    assert j["mosquitos"]["municipio"]["codigo"] == "2304400" and j["calor"]["categoria"] == "moderado"
    assert j["recomendacoes"][0]["card"] in ("saude", "clima") and "incendios" not in j       # dado do Riscos nao vaza na resposta


# --- medicamentos na rede municipal (BNAFAR/Horus) ------------------------------------------------
def linha(catmat, programa="AF", posicao="2026-11-08", validade="2027-06-30", cnes=5186366, municipio="FORTALEZA"):
    return {"codigo_cnes": cnes, "data_posicao_estoque": posicao, "codigo_catmat": catmat, "quantidade_estoque": 3.0,
            "data_validade": f"{validade} 00:00:00-03", "sigla_programa_saude": programa, "municipio": municipio}


def bnafar(linhas):
    def get_json(u):
        assert "codigo_municipio=230440" in u and "lat" not in u
        off = int(u.split("offset=")[1])
        return {"parametros": {}, "estoque": linhas[off:off + saude.BNAFAR_PAGINA]}
    return get_json


@pytest.fixture
def banco_tmp(monkeypatch, tmp_path):
    from app import config
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "t.db"))


def test_resumir_estoque_por_programa_posicao_vigente_e_vencimentos():
    hoje = datetime(2026, 11, 11, tzinfo=timezone.utc).date()
    linhas = [linha("A"), linha("A", validade="2026-11-20"), linha("B"), linha("C", "ODONTO"),            # AF: 2 produtos, 3 lotes, 1 vencendo
              linha("Z", "AF", posicao="2024-11-22", cnes=99)]                                            # residuo antigo de outra unidade
    r = saude.resumir_estoque(linhas, hoje)
    assert (r["posicao"], r["dias_desde_posicao"], r["unidades"], r["unidades_paradas"]) == ("2026-11-08", 3, 1, 1)
    assert [(p["sigla"], p["nome"], p["produtos"], p["lotes"], p["vencendo_30d"]) for p in r["programas"]] == \
        [("AF", "Farmácia básica", 2, 3, 1), ("ODONTO", "Odontologia", 1, 1, 0)]
    assert (r["produtos"], r["lotes"], r["vencendo_30d"], r["municipio_nome"]) == (3, 4, 1, "FORTALEZA")
    assert saude.resumir_estoque([], hoje) is None


def test_medicamentos_guarda_snapshot_compara_e_avisa_queda(monkeypatch, banco_tmp):
    agora1 = datetime(2026, 10, 20, 12, tzinfo=timezone.utc)
    antes = [linha(f"P{i}", "AF", posicao="2026-10-18") for i in range(10)] + [linha(f"O{i}", "ODONTO", posicao="2026-10-18") for i in range(4)]
    monkeypatch.setattr(saude, "get_json", bnafar(antes))
    m1 = saude.medicamentos(*FORTALEZA, agora=agora1)
    assert m1["reporta"] and m1["produtos"] == 14 and m1["variacao_pct"] is None and m1["posicao_anterior"] is None
    assert m1["municipio"] == {"codigo": "2304400", "nome": "FORTALEZA"} and [h["produtos"] for h in m1["historico"]] == [14]
    assert saude.motivos_medicamentos(m1) == []
    # 3 semanas depois: farmacia basica caiu de 10 para 7 produtos (-30%); odontologia subiu
    agora2 = datetime(2026, 11, 11, 12, tzinfo=timezone.utc)
    depois = [linha(f"P{i}", "AF") for i in range(7)] + [linha(f"O{i}", "ODONTO") for i in range(6)]
    monkeypatch.setattr(saude, "get_json", bnafar(depois))
    m2 = saude.medicamentos(*FORTALEZA, agora=agora2)
    af = next(p for p in m2["programas"] if p["sigla"] == "AF")
    assert (af["produtos"], af["produtos_antes"], af["variacao_pct"]) == (7, 10, -30.0)
    assert (m2["produtos"], m2["produtos_antes"], m2["variacao_pct"], m2["posicao_anterior"]) == (13, 14, -7.1, "2026-10-18")
    assert [h["produtos"] for h in m2["historico"]] == [14, 13]
    assert saude.motivos_medicamentos(m2) == [(AMARELO, "farmácia básica com 30% menos produtos em estoque que em 18/10 (7 produtos, posição de 08/11)")]
    m3 = saude.medicamentos(*FORTALEZA, agora=agora2)                     # mesma posicao de novo: nao duplica o snapshot
    assert [h["produtos"] for h in m3["historico"]] == [14, 13]
    rec = saude.recomendacoes({"medicamentos": m2})
    assert rec[0]["texto"].startswith("A rede municipal tem menos remédios em estoque do que há 3 semanas (posição de 08/11)")
    assert saude.resumo({"medicamentos": m2}) == "farmácia municipal com 7% menos produtos"


def test_medicamentos_fora_do_brasil_sem_envio_e_parado(monkeypatch, banco_tmp):
    assert saude.medicamentos(*LISBOA) == {"cobertura": False, "municipio": None, "reporta": False}
    monkeypatch.setattr(saude, "get_json", bnafar([]))
    assert saude.medicamentos(*FORTALEZA)["reporta"] is False
    monkeypatch.setattr(saude, "get_json", bnafar([linha("A", posicao="2026-09-01")]))
    m = saude.medicamentos(*FORTALEZA, agora=datetime(2026, 11, 11, tzinfo=timezone.utc))
    assert m["reporta"] is False and m["dias_desde_posicao"] == 71 and saude.motivos_medicamentos(m) == []


def test_medicamentos_pagina_a_consulta(monkeypatch, banco_tmp):
    muitas = [linha(f"P{i}") for i in range(saude.BNAFAR_PAGINA + 5)]
    urls = []
    real = bnafar(muitas)
    monkeypatch.setattr(saude, "get_json", lambda u: urls.append(u) or real(u))
    m = saude.medicamentos(*FORTALEZA, agora=datetime(2026, 11, 11, tzinfo=timezone.utc))
    assert m["produtos"] == saude.BNAFAR_PAGINA + 5 and len(urls) == 2 and "offset=10000" in urls[1]
