from datetime import datetime, timedelta, timezone

import pytest

from app import cache, ambiente as amb
from app import config
from app.config import LARANJA, AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 10, 15, 0, tzinfo=timezone.utc)

def _ar_horario():
    """4 dias horarios em UTC-3 a partir de 09/11 00:00 (como past_days=1, forecast_days=3)."""
    ini = datetime(2026, 11, 9)
    tempos = [(ini + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(96)]
    aqi = [50 + (30 if i == 60 else 0) for i in range(96)]              # pico de 80 em 11/11 12:00 local
    uv = [max(0.0, 11.2 - abs(h % 24 - 11) * 2.2) if 6 <= h % 24 <= 17 else 0.0 for h in range(96)]
    uv[24 + 11] = 11.2                                                 # 10/11 11:00: maximo de hoje
    uv[48 + 12] = 9.0; uv[48 + 11] = 9.4                               # 11/11: maximo de amanha 9.4
    uv = [min(u, 9.4) if 48 <= i < 72 else u for i, u in enumerate(uv)]
    return {"time": tempos, "us_aqi": aqi, "pm2_5": [10.0] * 96, "uv_index": uv}


AR = {"timezone": "America/Fortaleza", "utc_offset_seconds": -10800,
      "current": {"us_aqi": 53, "european_aqi": 30, "pm2_5": 10.0, "pm10": 18.2, "ozone": 44.0, "nitrogen_dioxide": 1.0,
                  "sulphur_dioxide": 0.3, "carbon_monoxide": 146.0, "dust": 4.0, "uv_index": 0.0,
                  "grass_pollen": None, "birch_pollen": 12.4},
      "hourly": _ar_horario()}
RIO = {"daily": {"time": ["2026-11-10", "2026-11-11", "2026-11-12"], "river_discharge": [100, 250, 420],
                 "river_discharge_median": [110, 120, 130]}}
USGS = {"features": [
    {"properties": {"mag": 4.8, "place": "50 km W of X", "time": int(datetime(2026, 11, 10, 9, tzinfo=timezone.utc).timestamp() * 1000),
                    "url": "https://earthquake.usgs.gov/e/1"}, "geometry": {"coordinates": [-38.9, -3.7, 10]}},
    {"properties": {"mag": 3.0, "place": "longe", "time": int(datetime(2026, 11, 5, tzinfo=timezone.utc).timestamp() * 1000)},
     "geometry": {"coordinates": [-40.0, -5.0, 10]}}]}


def falsa(respostas):
    def get_json(u):
        for trecho, r in respostas.items():
            if trecho in u:
                if isinstance(r, Exception):
                    raise r
                return r
        raise AssertionError(f"URL inesperada: {u}")
    return get_json


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    cache.limpar(disco=True)
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "")


def test_ar_aqi_poluentes_e_polen_sem_uv(monkeypatch):
    monkeypatch.setattr(amb, "get_json", falsa({"air-quality": AR}))
    a = amb.ar(-3.72, -38.54, agora=AGORA)
    assert (a["aqi"], a["categoria"], a["cor"]) == (53, "Moderado", "#ffff00")
    pm25 = a["poluentes"][0]
    assert (pm25["nome"], pm25["ref_oms"], pm25["pct"]) == ("PM2.5", 15, 67)
    assert a["dominante"] == "PM2.5"                       # maior % da diretriz da OMS (PM10 18.2/45 = 40%)
    assert "uv" not in a                                   # UV passou para o card Tempo (app/tempo.py)


def test_uv_do_dia_hoje_e_amanha():
    h = AR["hourly"]
    fuso = timezone(timedelta(hours=-3))
    tempos = [datetime.fromisoformat(t).replace(tzinfo=fuso) for t in h["time"]]
    uv, amanha = amb.uv_do_dia(tempos, h["uv_index"], AGORA.astimezone(fuso).date(), 6.1)
    assert (uv["agora"], uv["max"], uv["hora_max"], uv["categoria"]) == (6.1, 11.2, "11:00", "Extremo")
    assert len(uv["horas"]) == 24                          # so as horas de hoje (no fuso do local)
    assert amanha == {"max": 9.4, "categoria": "Muito alto", "cor": "#e53210"}


def test_ar_janelas_24h_e_7_dias_e_pico(monkeypatch):
    urls = []
    resp = falsa({"air-quality": AR})
    monkeypatch.setattr(amb, "get_json", lambda u: urls.append(u) or resp(u))
    a = amb.ar(-3.72, -38.54, agora=AGORA)                 # padrao 24 h; 12:00 local de 10/11
    assert a["serie"][0]["t"] == AGORA - timedelta(hours=24) and a["serie"][-1]["t"] == AGORA + timedelta(hours=24)
    assert len(a["serie"]) == 49 and "past_days=1&forecast_days=2" in urls[-1]
    a7 = amb.ar(-3.72, -38.54, agora=AGORA, janela="7d")
    assert "past_days=7&forecast_days=6" in urls[-1]       # previsao do ar ate 5 dias
    assert a7["pico"] == a["pico"]                         # o pico continua sendo o das proximas 48 h
    assert a["serie"][0]["t"].utcoffset() == timedelta(hours=-3)
    assert (a["pico"]["aqi"], a["pico"]["categoria"]) == (80, "Moderado")
    assert a["pico"]["t"] == datetime(2026, 11, 11, 12, tzinfo=timezone(timedelta(hours=-3)))
    assert a["polen"] == [{"nome": "Bétula", "valor": 12}]  # so especies com dado


def test_rios_nao_se_aplica_e_pico(monkeypatch):
    monkeypatch.setattr(amb, "get_json", falsa({"flood": {"daily": {}}}))
    assert amb.rios(-15.8, -47.9) is None
    monkeypatch.setattr(amb, "get_json", falsa({"flood": RIO}))
    r = amb.rios(-3.7, -38.5)
    assert (r["pico_m3s"], r["pico_dia"], r["fator"], r["relevante"]) == (420, "2026-11-12", 3.2, True)


def test_rios_7_dias_atras_e_pico_so_da_previsao(monkeypatch):
    urls = []
    serie = {"daily": {"time": ["2026-11-03", "2026-11-09", "2026-11-10", "2026-11-11"], "river_discharge": [900, 100, 150, 120],
                       "river_discharge_median": [100, 100, 100, 100]}}
    monkeypatch.setattr(amb, "get_json", lambda u: urls.append(u) or serie)
    r = amb.rios(-3.7, -38.5, agora=AGORA)
    assert "past_days=7&forecast_days=7" in urls[0]
    assert (r["hoje"], r["pico_dia"], r["pico_m3s"], r["fator"]) == ("2026-11-10", "2026-11-10", 150, 1.5)  # os 900 ja passaram
    assert len(r["serie"]) == 4


def test_sismos_distancia_e_idade(monkeypatch):
    monkeypatch.setattr(amb, "get_json", falsa({"earthquake": USGS}))
    s = amb.sismos(-3.72, -38.54, agora=AGORA)
    assert [(x["mag"], x["horas"]) for x in s] == [(4.8, 6.0), (3.0, 135.0)]
    assert 35 < s[0]["km"] < 45 and s[0]["link"] == "https://earthquake.usgs.gov/e/1" and s[1]["link"] is None
    assert (s[0]["prof"], s[1]["prof"]) == (10, 10)


def test_sismos_profundidade_ausente_ou_negativa(monkeypatch):
    d = {"features": [{"properties": {"mag": 4.0, "time": 1}, "geometry": {"coordinates": [-38.9, -3.7]}},
                      {"properties": {"mag": 4.1, "time": 1}, "geometry": {"coordinates": [-38.9, -3.7, -0.4]}}]}
    monkeypatch.setattr(amb, "get_json", falsa({"earthquake": d}))
    assert [x["prof"] for x in amb.sismos(-3.72, -38.54, agora=AGORA)] == [None, 0]


AGORA_FOGO = datetime(2026, 11, 10, 20, 0, tzinfo=timezone.utc)
CAB = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,frp\n"


def firms_falso(monkeypatch, por_fonte):
    """por_fonte: {"VIIRS_NOAA21_NRT": "linhas csv" | Exception}; fonte ausente = cabecalho sem focos."""
    pedidos = []

    def http_get(u):
        fonte = u.split("/")[7]  # .../api/area/csv/CHAVE/FONTE/caixa/1
        pedidos.append(fonte)
        r = por_fonte.get(fonte, "")
        if isinstance(r, Exception):
            raise r
        return (CAB + r).encode()
    monkeypatch.setattr(amb, "http_get", http_get)
    return pedidos


def test_fogo_sem_chave_fora_do_brasil_fica_inativo():
    f = amb.fogo(38.72, -9.14)   # Lisboa: sem chave do FIRMS e sem cobertura do SIPAM
    assert (f["ativo"], f["focos"], f["satelites"]) == (False, 0, [])


def sipam_falso(monkeypatch, focos=None, erro=None):
    """get_json falso so para o Painel do Fogo; registra as URLs chamadas."""
    chamadas = []

    def get_json(u, *a, **k):
        if "painel-do-fogo" in u:
            chamadas.append(u)
            if erro:
                raise erro
            return focos or []
        raise AssertionError(f"get_json inesperado: {u}")
    monkeypatch.setattr(amb, "get_json", get_json)
    return chamadas


FOCO_SIPAM = {"geom": {"coordinates": [-38.55, -3.75]}, "acq_date": "2026-11-10", "acq_time": "1900",
              "confidence": "h", "frp": 42.0}


def test_fogo_no_brasil_confirma_com_sipam_quando_firms_vazio(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    firms_falso(monkeypatch, {"VIIRS_NOAA21_NRT": "", "VIIRS_NOAA20_NRT": "", "MODIS_NRT": TimeoutError()})
    chamadas = sipam_falso(monkeypatch, [FOCO_SIPAM])
    f = amb.fogo(-3.7, -38.5, agora=AGORA_FOGO)
    assert "horas=24" in chamadas[0]                      # FIRMS vazio: reserva de 24 h
    assert f["focos"] == 1 and f["satelites"] == ["VIIRS NOAA-21", "VIIRS NOAA-20", "SIPAM (BDQueimadas)"]
    assert f["ultima_deteccao"] == "2026-11-10T19:00:00+00:00"


def test_fogo_sipam_complementa_as_ultimas_3h_e_dedupa(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    firms_falso(monkeypatch, {"VIIRS_NOAA21_NRT": "-3.751,-38.552,330,0.4,0.4,2026-11-10,1855,N,VIIRS,n\n"})
    chamadas = sipam_falso(monkeypatch, [FOCO_SIPAM])     # o mesmo foco (~0,1 km), mesmo dia
    f = amb.fogo(-3.7, -38.5, agora=AGORA_FOGO)
    assert "horas=3" in chamadas[0]                       # com FIRMS cheio: so o que ele ainda nao publicou
    assert f["focos"] == 1                                # dedup (~1 km, mesmo dia) conta uma vez


def test_fogo_reserva_sipam_quando_firms_e_modis_fora(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    firms_falso(monkeypatch, {"VIIRS_NOAA21_NRT": TimeoutError(), "VIIRS_NOAA20_NRT": TimeoutError(),
                              "MODIS_NRT": TimeoutError()})
    chamadas = sipam_falso(monkeypatch, [FOCO_SIPAM])
    f = amb.fogo(-3.7, -38.5, agora=AGORA_FOGO)
    assert "horas=24" in chamadas[0] and f["focos"] == 1 and f["satelites"] == ["SIPAM (BDQueimadas)"]


def test_fogo_fora_do_brasil_nao_consulta_o_sipam(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    firms_falso(monkeypatch, {})
    chamadas = sipam_falso(monkeypatch, [FOCO_SIPAM])
    f = amb.fogo(38.72, -9.14, agora=AGORA_FOGO)
    assert chamadas == [] and f["focos"] == 0 and "SIPAM" not in f["satelites"]


def test_fogo_sem_chave_no_brasil_usa_sipam(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "")
    chamadas = sipam_falso(monkeypatch, [FOCO_SIPAM])
    f = amb.fogo(-3.7, -38.5, agora=AGORA_FOGO)
    assert "horas=24" in chamadas[0] and f["ativo"] and f["focos"] == 1


def test_fogo_junta_noaa21_e_noaa20_sem_repetir(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    mesmo = "-3.751,-38.552,330,0.4,0.4,2026-11-10,{h},N,VIIRS,n\n"
    pedidos = firms_falso(monkeypatch, {
        "VIIRS_NOAA21_NRT": mesmo.format(h="1630") + "-5.00,-38.50,310,0.4,0.4,2026-11-10,1630,N,VIIRS,l\n",  # longe
        "VIIRS_NOAA20_NRT": mesmo.format(h="1720") + "-3.80,-38.60,320,0.4,0.4,2026-11-10,1720,N,VIIRS,h\n",
    })
    f = amb.fogo(-3.7, -38.5, agora=AGORA_FOGO)
    assert sorted(set(pedidos)) == ["VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"]   # MODIS so como reserva
    assert len(pedidos) == 4                                                  # 2 consultas por satelite (limite de 5 dias)
    assert f["focos"] == 2 and f["mais_perto_km"] == 8.1                  # o foco repetido conta uma vez
    assert f["satelites"] == ["VIIRS NOAA-21", "VIIRS NOAA-20"]
    assert f["ultima_deteccao"] == "2026-11-10T17:20:00+00:00"
    assert [(i["km"], i["focos"]) for i in f["incendios"]] == [(8.1, 1), (15.7, 1)]          # dois fogos separados (~8 km)


def test_fogo_reserva_modis_quando_viirs_vazio_ou_fora(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    pedidos = firms_falso(monkeypatch, {"MODIS_NRT": "-3.75,-38.55,330,1,1,2026-11-10,1400,T,MODIS,80\n"})
    f = amb.fogo(-3.7, -38.5, agora=AGORA_FOGO)
    assert pedidos[-1] == "MODIS_NRT" and f["focos"] == 1
    assert f["satelites"] == ["VIIRS NOAA-21", "VIIRS NOAA-20", "MODIS"]  # os VIIRS responderam, so vazios
    pedidos = firms_falso(monkeypatch, {"VIIRS_NOAA21_NRT": TimeoutError(), "VIIRS_NOAA20_NRT": TimeoutError()})
    f = amb.fogo(-3.7, -38.5)
    assert f["satelites"] == ["MODIS"] and f["focos"] == 0 and f["ultima_deteccao"] is None


def test_fogo_ultimas_24h_de_verdade_e_tendencia_de_7_dias(monkeypatch):
    """O FIRMS conta dias UTC inteiros: logo apos a meia-noite UTC, "1 dia" volta vazio. Pede 8 e filtra."""
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    urls = []
    csv_ = CAB + ("-3.75,-38.55,330,0.4,0.4,2026-11-10,1630,N,VIIRS,n\n"      # 7h35 antes: conta
                  "-3.76,-38.56,330,0.4,0.4,2026-11-09,1700,N,VIIRS,n\n")    # 31 h antes: fica de fora
    monkeypatch.setattr(amb, "http_get", lambda u: urls.append(u) or csv_.encode())
    f = amb.fogo(-3.7, -38.5, agora=datetime(2026, 11, 11, 0, 5, tzinfo=timezone.utc))  # 00:05 UTC
    assert f["focos"] == 1 and f["ultima_deteccao"] == "2026-11-10T16:30:00+00:00"
    # a API do FIRMS aceita no maximo 5 dias por consulta: 5 recentes + 3 a partir de 04/11 (8 dias UTC)
    assert sorted(u.split("/", 9)[9] for u in urls) == ["3/2026-11-04"] * 2 + ["5"] * 2
    assert [d["dia"] for d in f["por_dia"]] == [f"2026-11-{d:02d}" for d in range(5, 12)]
    assert {d["dia"]: d["focos"] for d in f["por_dia"]}["2026-11-09"] == 1   # o de 31 h atras entra na tendencia


def test_agrupar_focos_vizinhos_viram_um_incendio():
    f = lambda la, lo, km, c="n", frp=2.0: {"lat": la, "lon": lo, "km": km, "confianca": c, "frp": frp}
    # 3 pixels vizinhos (~400 m) + um fogo a ~5 km dali + uma ponte: C liga A e B so por ligacao simples
    focos = [f(-3.90, -38.40, 22.1), f(-3.9036, -38.40, 22.5, "h", 5.5), f(-3.9072, -38.40, 23.0, "l", None),
             f(-3.95, -38.40, 27.0)]
    inc = amb.agrupar_focos(focos)
    assert [(i["km"], i["focos"], i["frp"], i["confianca"]) for i in inc] == [(22.1, 3, 7.5, "alta"), (27.0, 1, 2.0, "nominal")]
    assert inc[0]["lat"] == -3.904 and inc[0]["lon"] == -38.4
    ponte = amb.agrupar_focos([f(0, 0, 1), f(0, 0.025, 2), f(0, 0.0125, 3)])   # A e B a 2,8 km; C no meio liga os dois
    assert len(ponte) == 1 and ponte[0]["focos"] == 3
    assert amb.agrupar_focos([]) == []


def test_confianca_viirs_e_modis():
    assert [amb._confianca(c) for c in ("l", "n", "h", "H", "85", "40", "10", "", "x")] == [0, 1, 2, 2, 2, 1, 0, 1, 1]


def test_fogo_todas_as_fontes_fora_vira_erro_do_bloco(monkeypatch):
    monkeypatch.setattr(config, "FIRMS_MAP_KEY", "CHAVE")
    firms_falso(monkeypatch, {f: TimeoutError() for f in ("VIIRS_NOAA21_NRT", "VIIRS_NOAA20_NRT", "MODIS_NRT")})
    with pytest.raises(TimeoutError):
        amb.fogo(-3.7, -38.5)


def test_regras_dos_blocos():
    assert amb.consolidar([]) == (VERDE, [])
    assert amb.motivos_ar({"aqi": 120, "categoria": "Insalubre para sensíveis"})[0][0] == AMARELO
    assert amb.motivos_ar({"aqi": 155, "categoria": "Insalubre"}) == [(LARANJA, "ar insalubre (AQI 155)")]   # EPA: insalubre = Alerta
    assert amb.motivos_ar({"aqi": 210, "categoria": "Muito insalubre"})[0][0] == VERMELHO
    assert amb.motivos_ar({"aqi": 40, "categoria": "Bom", "uv": {"max": 13}}) == []   # UV so informativo (decisao do usuario)
    rio = {"fator": 3.2, "pico_m3s": 420, "pico_dia": "2026-11-12"}
    assert amb.motivos_rios(rio)[0][0] == AMARELO
    assert amb.motivos_rios({**rio, "pico_m3s": 0.4}) == []                           # corrego: fator alto, vazao irrelevante
    perto = {"mag": 4.8, "km": 40, "horas": 6}
    assert amb.motivos_sismos([perto])[0][0] == AMARELO
    assert amb.motivos_sismos([{**perto, "mag": 6.2, "km": 250}])[0][0] == VERMELHO
    assert amb.motivos_sismos([{**perto, "horas": 48}]) == []                         # antigo
    inc = lambda km, n=1: {"km": km, "focos": n}
    assert amb.motivos_fogo({"ativo": True, "incendios": [inc(22.1, 3)]}) == []            # um fogo na borda: contexto
    assert amb.motivos_fogo({"ativo": True, "incendios": [inc(8.4, 2), inc(20)]}) == [(AMARELO, "incêndio a 8 km (2 foco(s), 24 h)")]
    assert amb.motivos_fogo({"ativo": True, "incendios": [inc(12 + k) for k in range(5)]}) == \
        [(AMARELO, "5 incêndios a até 25 km (24 h)")]
    assert amb.motivos_fogo({"ativo": False, "incendios": [inc(1)]}) == []
    assert amb.consolidar([(AMARELO, "b"), (VERMELHO, "a")]) == (VERMELHO, ["a", "b"])


def test_consultar_falha_isolada_cache_arredondamento_e_tudo_fora():
    urls, chamadas = [], {"n": 0}
    def ok(lat, lon, janela):
        urls.append((lat, lon, janela)); chamadas["n"] += 1
        return {"v": 1}
    def quebra(lat, lon, janela):
        raise TimeoutError()
    avaliar = lambda r: (VERDE, [])
    r = amb.consultar("teste", -3.717123, -38.535987, "24h", {"a": ok, "b": quebra}, avaliar)
    assert (r["lat"], r["lon"]) == (-3.72, -38.54) and urls == [(-3.72, -38.54, "24h")]   # so ~1 km vai para fora
    assert r["a"] == {"v": 1} and r["b"] is None and r["erros"] == {"b": "indisponível (TimeoutError)"}
    amb.consultar("teste", -3.7171, -38.5359, "24h", {"a": ok, "b": quebra}, avaliar)
    assert chamadas["n"] == 1                                                          # cache por card, ponto e janela
    tudo = amb.consultar("outro", -3.72, -38.54, "24h", {"b": quebra, "c": quebra}, avaliar, opcionais=("c",))
    assert tudo["tudo_falhou"] and not cache.padrao.tem(("card", "outro", -3.72, -38.54, "24h"))


def test_memoria_de_crise_devolve_o_ultimo_card_com_a_data(monkeypatch):
    blocos_ok = {"a": lambda la, lo, j: {"v": 1}, "b": lambda la, lo, j: {"v": 2}}
    r = amb.consultar("crise", -3.72, -38.54, "24h", blocos_ok, lambda r: (0, []))
    assert r["velho_de"] is None and r["a"] == {"v": 1}
    cache.limpar()                                                       # reinicio: so o disco sobra
    real = cache.padrao._relogio
    monkeypatch.setattr(cache.padrao, "_relogio", lambda: real() + 3 * 86400)   # 3 dias depois, prazo vencido

    def cai(la, lo, j):
        raise TimeoutError()
    r = amb.consultar("crise", -3.72, -38.54, "24h", {"a": cai, "b": cai}, lambda r: (0, []))
    assert r["a"] == {"v": 1} and r["velho_de"] is not None and r["tudo_falhou"] is False   # internet fora: ultimo card bom
    parcial = amb.consultar("crise", -3.72, -38.54, "24h", {"a": cai, "b": lambda la, lo, j: {"v": 9}}, lambda r: (0, []))
    assert parcial["b"] == {"v": 9} and parcial["velho_de"] is None      # uma fonte de pe: dado novo, sem memoria de crise
    cache.limpar(disco=True)
    nada = amb.consultar("crise", -3.72, -38.54, "24h", {"a": cai, "b": cai}, lambda r: (0, []))
    assert nada["tudo_falhou"] is True and nada["velho_de"] is None      # sem nada guardado: diz que tudo falhou
