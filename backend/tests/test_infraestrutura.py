from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import ambiente, coletores, conectividade as cn, infraestrutura as inf
from app.api import Monitor, create_app
from app.config import AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 11, 15, 0, tzinfo=timezone.utc)
FORTALEZA, RECIFE, LISBOA = (-3.72, -38.54), (-8.05, -34.90), (38.72, -9.14)


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    ambiente._cache.clear()
    inf._cache.clear()
    monkeypatch.setattr(inf, "_agora", lambda: AGORA)


def carga(verif=lambda t: 3800.0, prog=lambda t: 3900.0, ate=AGORA):
    """Respostas falsas do ONS: pontos de 30 min de 10/11 00:00 a 12/11 03:00 UTC; a verificada vem 0 depois de `ate`."""
    ini = datetime(2026, 11, 10, 0, 0, tzinfo=timezone.utc)
    ts = [ini + timedelta(minutes=30 * i) for i in range(102)]
    iso = lambda t: t.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    v = [{"din_referenciautc": iso(t), "val_cargaglobal": verif(t) if t <= ate else 0} for t in ts]
    p = [{"din_referenciautc": iso(t), "val_cargaglobalprogramada": prog(t)} for t in ts]
    return v, p


EAR_CSV = ("id_subsistema;nom_subsistema;ear_data;ear_max_subsistema;ear_verif_subsistema_mwmes;ear_verif_subsistema_percentual\n"
           "NE;NORDESTE;2026-10-10;51616;34000;66.2\nN ;NORTE;2026-10-10;15596;8000;51.3\n"
           "NE;NORDESTE;2026-11-09;51616;31000;60.1\nNE;NORDESTE;2026-11-10;51616;31141;60.332\n"
           "N ;NORTE;2026-11-10;15596;3500;22.4\nSE;SUDESTE;2026-11-10;200339;110594;55.2034\n")


def reservatorio(nome, la, lo, pct, cap, data="10/11/2026"):
    return {"attributes": {"SAR_NM": nome, "SAR_NU_LATITUDE": la, "SAR_NU_LONGITUDE": lo, "SAR_NM_MUNICIPIO": "X",
                           "SAR_SG_UF": "CE", "SAR_QT_CAPACIDADE": cap, "SAR_VO_ULTIMA": cap and pct and cap * pct / 100,
                           "SAR_PC_VOLUME": pct, "SAR_NM_CLASSE": "Abaixo de 20%" if pct and pct < 20 else "Entre 20% e 40%",
                           "SAR_DT_ULTIMA_MEDICAO": data}}


NORDESTE = [reservatorio("GRANDE", -3.9, -38.6, 15.0, 1000.0),          # ~21 km
            reservatorio("PEQUENO", -3.8, -38.5, 40.0, 100.0),          # ~10 km
            reservatorio("PARADO", -3.75, -38.6, 90.0, 500.0, "01/03/2025"),  # medicao antiga: fora do agregado
            reservatorio("LONGE", -6.0, -38.5, 5.0, 5000.0)]            # ~250 km


def falsa(v, p, camadas=None, chamadas=None):
    camadas = {1: NORDESTE, 0: [], 3: []} if camadas is None else camadas

    def get_json(u):
        if chamadas is not None:
            chamadas.append(u)
        if "cargaverificada" in u:
            return v
        if "cargaprogramada" in u:
            return p
        for c, feats in camadas.items():
            if f"/FeatureServer/{c}/" in u:
                return {"features": feats}
        raise AssertionError(u)
    return get_json


def usar(monkeypatch, v=None, p=None, **kw):
    if v is None:
        v, p = carga()
    chamadas = []
    monkeypatch.setattr(inf, "get_json", falsa(v, p, chamadas=chamadas, **kw))
    monkeypatch.setattr(inf, "http_get", lambda u: EAR_CSV.encode())
    return chamadas


def test_queda_carga_so_com_queda_repentina():
    t = [AGORA - timedelta(minutes=30 * (12 - i)) for i in range(13)]
    serie = lambda *rs: list(zip(t[-len(rs):], rs))
    assert inf.queda_carga(serie(*[1.0] * 13)) == VERDE
    assert inf.queda_carga(serie(*[1.0] * 11, 0.82, 0.80)) == AMARELO
    assert inf.queda_carga(serie(*[1.0] * 11, 0.65, 0.60)) == VERMELHO
    assert inf.queda_carga(serie(*[1.0] * 12, 0.60)) == VERDE          # um ponto so nao basta
    assert inf.queda_carga(serie(*[0.84] * 13)) == VERDE               # previsao ruim o dia todo nao e apagao
    assert inf.queda_carga(serie(0.80, 0.79)) == VERDE                 # sem historico para comparar


def test_energia_na_uf_com_serie_e_ear(monkeypatch):
    chamadas = usar(monkeypatch)
    e = inf.energia(*FORTALEZA)
    assert (e["uf"], e["area"], e["area_nome"], e["por_subsistema"], e["subsistema"]) == ("CE", "CE", "Ceará", False, "Nordeste")
    assert (e["agora_mw"], e["programada_mw"], e["razao_pct"], e["ultimo"], e["parado"], e["queda"]) == (3800, 3900, 97, AGORA, False, VERDE)
    assert any("cod_areacarga=CE" in u and "dat_inicio=2026-11-09" in u and "dat_fim=2026-11-12" in u for u in chamadas)
    s = e["serie"]
    assert s[0]["t"] == AGORA - timedelta(hours=24) and s[-1]["t"] <= AGORA + timedelta(hours=24)
    assert s[-1]["verificada"] is None and s[-1]["programada"] == 3900.0            # futuro: so a programada
    assert e["ear"] == {"pct": 60.3, "data": "2026-11-10", "variacao_30d": -5.9, "subsistema": "Nordeste"}
    assert inf.motivos_energia(e) == [] and inf.resumo({"energia": e}) == "energia CE normal"


def test_energia_por_subsistema_queda_ear_baixo_e_fora(monkeypatch):
    queda = lambda t: 2500.0 if t >= AGORA - timedelta(minutes=30) else 3900.0
    usar(monkeypatch, *carga(verif=queda))
    e = inf.energia(-1.45, -48.49)                                    # Belem (PA): serie propria, subsistema Norte
    assert (e["area"], e["subsistema"], e["razao_pct"], e["queda"]) == ("PA", "Norte", 64, VERMELHO)
    m = inf.motivos_energia(e)
    assert m[0] == (VERMELHO, "carga de energia (Pará) em 64% da programada, queda repentina: possível apagão regional (ONS)")
    assert m[1] == (AMARELO, "energia armazenada no subsistema Norte em 22% (risco de racionamento, ONS)")
    inf._cache.clear()
    chamadas = usar(monkeypatch)
    e = inf.energia(*RECIFE)                                          # PE nao tem serie: subsistema NE
    assert (e["area"], e["area_nome"], e["por_subsistema"]) == ("NE", "Nordeste", True)
    assert any("cod_areacarga=NE" in u for u in chamadas)
    n = len(chamadas)
    assert inf.energia(*LISBOA) == {"cobertura": False} and len(chamadas) == n   # fora do Brasil nao consulta nada


def test_energia_parada_e_ear_fora_do_ar(monkeypatch):
    usar(monkeypatch, *carga(ate=AGORA - timedelta(hours=3)))
    def quebra(u):
        raise TimeoutError()
    monkeypatch.setattr(inf, "http_get", quebra)
    e = inf.energia(*FORTALEZA)
    assert e["parado"] is True and e["atraso_h"] == 3.0 and e["ear"] is None and e["erro_ear"] == "EAR indisponível (TimeoutError)"


def test_agua_raio_agregado_e_medicao_antiga(monkeypatch):
    usar(monkeypatch)
    a = inf.agua(*FORTALEZA)
    assert (a["cobertura"], a["raio_km"], a["total"], a["desatualizados"], a["copia_de"]) == (True, 100, 3, 1, None)
    assert [r["nome"] for r in a["reservatorios"]] == ["GRANDE", "PARADO", "PEQUENO"]   # maior capacidade primeiro
    assert a["agregado_pct"] == round((15 * 1000 + 40 * 100) / 1100, 1) and a["principal"] == "GRANDE"
    parado = a["reservatorios"][1]
    assert parado["atual"] is False and parado["data"] == "2025-03-01" and parado["idade_dias"] > 15
    assert inf.motivos_agua(a) == [(AMARELO, "reservatórios a até 100 km com 17% do volume (risco de racionamento de água, ANA)")]
    assert inf.agua(*LISBOA) == {"cobertura": False}


def test_agua_usa_copia_quando_a_ana_volta_vazia(monkeypatch):
    usar(monkeypatch)
    inf.agua(*FORTALEZA)                                              # grava a copia em disco
    inf._cache.clear()
    usar(monkeypatch, camadas={1: [], 0: [], 3: []})                 # servico sem dados (ja aconteceu)
    a = inf.agua(*FORTALEZA)
    assert a["total"] == 3 and a["copia_de"] == AGORA.isoformat()
    inf._cache.clear()
    inf._arquivo_ana().unlink()
    with pytest.raises(RuntimeError, match="nenhuma cópia"):
        inf.agua(*FORTALEZA)
    inf._cache.clear()
    usar(monkeypatch)
    assert inf.agua(-30.0, -51.2)["total"] == 0                      # Porto Alegre: nenhum reservatorio a 100 km
    assert inf.motivos_agua(inf.agua(-30.0, -51.2)) == []


def test_card_rota_e_coletor(monkeypatch):
    queda = lambda t: 2500.0 if t >= AGORA - timedelta(minutes=30) else 3900.0
    usar(monkeypatch, *carga(verif=queda))
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/infraestrutura?lat=-3.7171&lon=-38.5359").json()
    assert j["nivel"] == VERMELHO and j["energia"]["area"] == "CE" and j["agua"]["agregado_pct"] == 17.3
    assert j["motivos"][0].startswith("carga de energia (Ceará) em 64% da programada")
    assert c.get("/api/infraestrutura?janela=30d").status_code == 422
    r = inf.para_ponto(*FORTALEZA)
    assert inf.resumo(r) == "energia CE 64% da programada · reservatórios 17%"
    lisboa = inf.para_ponto(*LISBOA)
    assert lisboa["nivel"] == VERDE and inf.resumo(lisboa) == "energia e água: fontes só cobrem o Brasil"


def test_coletor_de_conectividade_soma_a_infraestrutura(monkeypatch):
    s = cn.Sonda(medir=lambda: {"ts": AGORA.isoformat(), "destinos": [{"nome": "d0", "ms": 10, "perda": 0, "erro": None}],
                                "etice": [], "dns": {"ok": 2, "total": 2, "ms": 5, "falhas": []}}, abrir_banco=None)
    monkeypatch.setattr(cn, "sonda", s)
    monkeypatch.setattr(cn, "regional_para", lambda la, lo: {"regional": [], "regional_em": None, "pais": None, "regiao": None,
                                                            "regiao_ioda": False, "cinturao_cobre": False})
    monkeypatch.setattr(cn, "ip_publico", lambda: None)
    monkeypatch.setattr(cn, "cinturao", lambda anterior: {"estado": None, "visibilidade": None})
    monkeypatch.setattr(cn, "espaco", lambda: None)
    monkeypatch.setattr(inf, "para_ponto", lambda la, lo, janela="24h": {
        "nivel": AMARELO, "motivos": ["reservatórios a até 100 km com 17% do volume"], "erros": {"energia": "indisponível (TimeoutError)"},
        "energia": None, "agua": {"cobertura": True, "agregado_pct": 17.0}})
    r = coletores.col_conectividade()
    assert r["nivel"] == AMARELO and r["resumo"] == "1/1 destinos · perda 0% · reservatórios 17%"
    t = [d["t"] for d in r["detalhes"]]
    assert "Infraestrutura: reservatórios a até 100 km com 17% do volume" in t
    assert "Infraestrutura: energia indisponível (TimeoutError)" in t

    def quebra(la, lo, janela="24h"):
        raise RuntimeError()
    monkeypatch.setattr(inf, "para_ponto", quebra)
    assert coletores.col_conectividade()["nivel"] == VERDE                  # infraestrutura fora nao derruba o card
