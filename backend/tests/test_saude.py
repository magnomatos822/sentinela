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


def mpx(pontos):
    """[(data, casos, mortes)] -> resposta da OMS (mais nova primeiro, como pede o $orderby)."""
    total = sum(c for _, c, _ in pontos)
    return {"value": [{"DATE": d, "NEW_CONF_CASES": c, "NEW_CONF_DEATHS": m, "TOTAL_CONF_CASES": 15000 + total,
                       "TOTAL_CONF_DEATHS": 19} for d, c, m in sorted(pontos, reverse=True)]}


def test_mpox_semanal_mensal_comparacao_e_sem_registro(monkeypatch):
    from datetime import date, timedelta
    urls = []
    ult = date(2026, 10, 26)
    semanas = [((ult - timedelta(weeks=i)).isoformat(), 10 if i >= 13 else 30, 1 if i == 0 else 0) for i in range(40)]
    monkeypatch.setattr(saude, "get_json", lambda u: urls.append(u) or mpx(semanas))
    r = saude.mpox(*FORTALEZA, agora=AGORA)
    assert "ISO3%20eq%20'BRA'" in urls[0] and "lat" not in urls[0]                 # so o pais sai daqui
    assert (r["pais"], r["cadencia"], r["sem_registro"], r["atraso_dias"]) == ("Brasil", "semanal", False, 15)
    assert r["ultimo"] == {"data": "2026-10-26", "casos": 30, "mortes": 1}
    assert (r["recentes"], r["anteriores"], r["compara_dias"]) == (13 * 30, 13 * 10, 91)  # 13 semanas x 13 anteriores
    assert r["serie"][0]["t"] == semanas[-1][0] and len(r["serie"]) == 40           # 40 semanas cabem em 12 meses
    assert saude.mpox(*FORTALEZA, agora=AGORA) == r and len(urls) == 1              # cache por pais
    # mensal hoje (semanal em 2022): a cadencia vem dos ultimos intervalos; pouco historico = sem comparacao
    cache.limpar(disco=True)
    meses = [("2022-08-01", 50, 0), ("2022-08-08", 40, 0), ("2026-07-15", 79, 0), ("2026-08-15", 51, 0),
             ("2026-09-15", 34, 0), ("2026-10-15", 0, 0)]
    monkeypatch.setattr(saude, "get_json", lambda u: mpx(meses))
    p = saude.mpox(*LISBOA, agora=AGORA)
    assert (p["pais"], p["cadencia"], p["recentes"]) == ("Portugal", "mensal", 85)
    assert p["anteriores"] == 79                                                    # 15/07 cai nos 91 dias anteriores
    assert [s["t"] for s in p["serie"]] == ["2026-07-15", "2026-08-15", "2026-09-15", "2026-10-15"]
    assert p["estado"] is None and p["erro_estado"] is None                         # fora do Brasil nem tenta o Sinan
    assert r["estado"] is None and r["erro_estado"] == "e-SUS Sinan indisponível (ConnectionError)"   # conftest: sem rede
    cache.limpar(disco=True)
    monkeypatch.setattr(saude, "get_json", lambda u: {"value": []})
    assert saude.mpox(*LISBOA, agora=AGORA) == {"cobertura": True, "pais": "Portugal", "sem_registro": True,
                                                "erro_pais": None, "estado": None, "erro_estado": None}
    assert saude.mpox(0.0, -30.0) == {"cobertura": False, "pais": None}             # oceano: sem pais
    assert "mpox" not in saude.motivos_por_bloco({"mpox": r})                        # informativo: nao vira motivo
    monkeypatch.setattr(saude, "get_json", lambda u: (_ for _ in ()).throw(TimeoutError()))
    with pytest.raises(RuntimeError, match="OMS indisponível"):                      # as duas fontes fora: erro do bloco
        saude.mpox(*FORTALEZA, agora=AGORA)


SINAN_CAB = ('"classi_fin";"sg_uf";"sg_uf_not";"id_municip";dt_notific;"co_uf_res";"id_mn_resi";"nu_idade_n";'
             'dt_sin_pri;"evolucao"\n')


def sinan_zip(linhas, ano):
    """[(classe, uf_res, municipio6, notificacao dd/mm/aaaa, sintomas dd/mm/aaaa, evolucao)] -> zip do e-SUS Sinan."""
    import io as _io
    import zipfile as _zip
    texto = SINAN_CAB + "".join(f'"{c}";"X";"X";"0";{n};"{u}";"{m}";"30";{s};"{e}"\n' for c, u, m, n, s, e in linhas)
    buf = _io.BytesIO()
    with _zip.ZipFile(buf, "w") as z:
        z.writestr(f"MPX_{ano}_OPENDATASUS.csv", texto.encode("utf-8-sig"))
    return buf.getvalue()


def test_mpox_por_estado_e_municipio_pelo_sinan(monkeypatch):
    agora = datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc)
    a2026 = [("1", "23", "230440", "09/09/2026", "05/09/2026", "2"),     # Fortaleza, confirmado (ultimos 91 dias)
             ("3", "23", "230765", "01/08/2026", "", "4"),               # outro municipio do CE, provavel, sem sintoma
             ("1", "23", "230440", "10/04/2026", "02/04/2026", "1"),     # Fortaleza, obito por mpox (91 dias antes)
             ("2", "23", "230440", "01/09/2026", "30/08/2026", "9"),     # descartado: fora
             ("1", "35", "355030", "01/09/2026", "28/08/2026", "2"),     # SP: outro estado
             ("1", "23", "230440", "", "", "2")]                         # sem data nenhuma: fora
    a2025 = [("1", "23", "230440", "20/12/2025", "15/12/2025", "2"),     # dentro dos 12 meses
             ("1", "23", "230440", "01/06/2025", "28/05/2025", "2")]     # fora dos 12 meses
    arq = {"2026": sinan_zip(a2026, 2026), "2025": sinan_zip(a2025, 2025)}
    urls = []
    monkeypatch.setattr(saude, "http_get", lambda u: urls.append(u) or arq[u.split("MPX_")[1][:4]])
    monkeypatch.setattr(saude.local, "nome_municipio", lambda c: {"nome": "Fortaleza", "uf": "CE", "uf_nome": "Ceará"})
    e = saude.mpox_estado(*FORTALEZA, agora)
    assert sorted(u.split("/")[-1] for u in urls) == ["MPX_2025_OPENDATASUS.csv.zip", "MPX_2026_OPENDATASUS.csv.zip"]
    assert (e["uf"], e["uf_nome"], e["ate"], e["atraso_dias"]) == ("CE", "Ceará", "2026-09-09", 79)
    assert (e["confirmados_12m"], e["provaveis_12m"], e["obitos_12m"]) == (3, 1, 1)
    assert (e["recentes"], e["anteriores"]) == (2, 1)                                # 11/06–09/09 x 12/03–10/06
    assert e["municipio"] == {"nome": "Fortaleza", "casos_12m": 3}
    assert len(e["serie"]) == 52 and e["serie"][-1] == {"t": "2026-09-07", "casos": 0}
    assert {"t": "2026-08-31", "casos": 1} in e["serie"]                             # sintomas em 05/09 (sabado)
    # ano atual ainda nao publicado (janeiro): usa o anterior; sem ele, nao compara
    cache.limpar(disco=True)
    def so_2025(u):
        if "2026" in u:
            raise ConnectionError("403")
        return arq["2025"]
    monkeypatch.setattr(saude, "http_get", so_2025)
    e = saude.mpox_estado(*FORTALEZA, agora)
    assert e["ate"] == "2025-12-20" and e["confirmados_12m"] == 2
    cache.limpar(disco=True)
    monkeypatch.setattr(saude, "http_get", lambda u: arq["2026"] if "2026" in u else (_ for _ in ()).throw(ConnectionError()))
    e = saude.mpox_estado(*FORTALEZA, agora)
    assert e["confirmados_12m"] == 2 and e["anteriores"] == 1                        # sem 2025: dez/2025 some; mar–jun cabe em 2026
    cache.limpar(disco=True)
    fev = sinan_zip([("1", "23", "230440", "10/02/2026", "05/02/2026", "2")], 2026)
    monkeypatch.setattr(saude, "http_get", lambda u: fev if "2026" in u else (_ for _ in ()).throw(ConnectionError()))
    e = saude.mpox_estado(*FORTALEZA, agora)
    assert e["ate"] == "2026-02-10" and e["recentes"] == 1 and e["anteriores"] is None   # janela anterior cai em 2025
    assert saude.mpox_estado(*LISBOA, agora) is None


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
    # o observatorio municipal e o SIVEP tambem caem (conftest: sem rede) e so desligam o proprio bloco
    assert r["erros"] == {"respiratorios": "indisponível (TimeoutError)", "calor_oficial": "indisponível (ConnectionError)",
                          "srag": "indisponível (ConnectionError)"}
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
