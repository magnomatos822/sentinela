import json
import threading

import pytest
from fastapi.testclient import TestClient

from app import config, embarcacoes as emb
from app.api import Monitor, create_app

SANTOS = (-23.98, -46.30)


class Relogio:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def msg(tipo, mmsi, corpo, nome="", t="2026-11-11 23:03:19.123 +0000 UTC"):
    return {"MessageType": tipo, "MetaData": {"MMSI": mmsi, "ShipName": nome, "time_utc": t}, "Message": {tipo: corpo}}


def pos(mmsi, la, lo, sog=0.0, cog=90.0, status=0, tipo="PositionReport", **kw):
    corpo = {"Latitude": la, "Longitude": lo, "Sog": sog, "Cog": cog, "TrueHeading": 511, "Valid": True, **kw}
    if tipo == "PositionReport":
        corpo["NavigationalStatus"] = status
    return msg(tipo, mmsi, corpo)


@pytest.fixture
def r(monkeypatch):
    monkeypatch.setattr(config, "AISSTREAM_KEY", "")   # nenhum teste abre conexao de verdade
    return emb.Rastreador(relogio=Relogio())


def test_categorias_do_ais():
    assert [emb.categoria(t) for t in (30, 36, 37, 60, 70, 79, 84, 52, 31, 40, 0, None)] == [
        "pesca", "recreio", "recreio", "passageiros", "carga", "carga", "tanque", "servico", "servico", "outro", None, None]


def test_processar_posicao_dados_estaticos_e_lista(r):
    r.processar(pos(710000001, -23.99, -46.30, sog=12.3, cog=200, status=0))
    r.processar(msg("ShipStaticData", 710000001, {"Name": "MSC TESTE@@@@", "Type": 71, "Destination": "BRSSZ   "}))
    r.processar(pos(710000002, -23.97, -46.29, sog=0.1, status=1))
    r.processar(pos(710000003, -23.95, -46.31, sog=102.3, cog=360, tipo="StandardClassBPositionReport"))
    r.processar(msg("StaticDataReport", 710000003, {"ReportA": {"Name": "VELEIRO"}, "ReportB": {"Valid": True, "ShipType": 36}}))
    r.processar(pos(970123456, -23.98, -46.31, status=14))                    # AIS-SART
    r.processar(pos(710000009, -25.5, -46.3))                                 # ~170 km: fora do raio
    r.processar(pos(710000010, 91, 181))                                      # "sem posicao" do AIS
    r.processar({"MessageType": "Interrogation", "MetaData": {"MMSI": 1}})    # tipo nao assinado
    lst = r.listar(*SANTOS)
    assert [n["mmsi"] for n in lst] == ["970123456", "710000001", "710000002", "710000003"]   # socorro primeiro, depois distancia
    sart, carga, fundeado, veleiro = lst
    assert sart["socorro"] == "AIS-SART (busca e salvamento)" and sart["status"] == "SINAL DE SOCORRO"
    assert (carga["nome"], carga["categoria"], carga["destino"], carga["sog"], carga["rumo"], carga["status"], carga["parado"]) == \
        ("MSC TESTE", "carga", "BRSSZ", 12.3, 200, "navegando (motor)", False)
    assert fundeado["status"] == "fundeado" and fundeado["parado"] is True
    assert (veleiro["nome"], veleiro["categoria"], veleiro["sog"], veleiro["rumo"], veleiro["parado"]) == ("VELEIRO", "recreio", None, None, False)
    assert carga["quando"].isoformat() == "2026-11-11T23:03:19+00:00"


def test_expira_sem_posicao_nova(r):
    r.processar(pos(710000001, -23.99, -46.30))
    r._relogio.t += config.EMB_EXPIRA_S - 60
    r.processar(msg("ShipStaticData", 710000001, {"Name": "X", "Type": 70}))   # so dado estatico: nao renova a posicao
    assert r.listar(*SANTOS)[0]["idade_min"] == config.EMB_EXPIRA_S // 60 - 1
    r._relogio.t += 120
    assert r.listar(*SANTOS) == [] and "710000001" in r.navios                  # posicao velha some da lista...
    r._relogio.t += config.EMB_EXPIRA_S
    r.listar(*SANTOS)
    assert r.navios == {}                                                       # ...e o registro some depois


def test_areas_arredondadas_assinatura_e_poda(r, monkeypatch):
    assert r.pedir(-23.9812, -46.3021) == 1000.0
    v0 = r.versao
    r._relogio.t += 300
    assert r.pedir(-23.97, -46.29) == 1000.0 and r.versao == v0          # mesma celula de 0,1 grau: nada muda
    versao, sub = r.assinatura("CHAVE")
    assert sub["APIKey"] == "CHAVE" and sub["FilterMessageTypes"] == emb.TIPOS_MSG
    [[s, o], [n, l]] = sub["BoundingBoxes"][0]
    assert (s, n) == (round(-24.0 - 38 / 111, 3), round(-24.0 + 38 / 111, 3)) and o < -46.3 < l   # centro arredondado, nao o ponto
    r.pedir(-3.72, -38.50)
    assert len(r.assinatura("CHAVE")[1]["BoundingBoxes"]) == 2 and r.versao > versao
    r._relogio.t += config.EMB_AREA_TTL_S + 1                            # ninguem mais pediu: as areas saem
    assert r.assinatura("CHAVE")[1] is None
    monkeypatch.setattr(emb, "EMB_MAX_AREAS", 2)
    for i in range(4):
        r._relogio.t += 1
        r.pedir(-20 + i, -40)
    assert sorted(r.areas) == [(-18.0, -40.0), (-17.0, -40.0)]           # ficam as pedidas mais recentemente


class WsFalso:
    def __init__(self, mensagens, rastreador, ao_acabar):
        self.mensagens, self.r, self.ao_acabar, self.enviadas = list(mensagens), rastreador, ao_acabar, []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def send(self, texto):
        self.enviadas.append(json.loads(texto))

    def recv(self, timeout=None):
        if self.mensagens:
            m = self.mensagens.pop(0)
            return m() if callable(m) else json.dumps(m)
        self.ao_acabar()
        raise TimeoutError()


def test_laco_assina_le_reassina_e_erro_sem_vazar_chave(r, monkeypatch):
    monkeypatch.setattr(config, "AISSTREAM_KEY", "SEGREDO")
    r.INTERVALO_ASSINATURA_S = 0                                               # sem esperar 1 s entre envios
    parar = threading.Event()
    r.pedir(*SANTOS)
    conexoes = []

    def nova_area():
        r.pedir(-3.72, -38.50)
        return json.dumps(pos(710000001, -23.99, -46.30))

    def conectar(url, **kw):
        assert url == emb.URL and kw["compression"] == "deflate"
        ws = WsFalso([pos(710000002, -23.97, -46.29), nova_area], r, parar.set)
        conexoes.append(ws)
        return ws
    r._conectar = conectar
    r.laco(parar)
    env = conexoes[0].enviadas
    assert len(env) == 2 and env[0]["APIKey"] == "SEGREDO" and len(env[0]["BoundingBoxes"]) == 1
    assert len(env[1]["BoundingBoxes"]) == 2                                   # area nova: reassinou na mesma conexao
    assert set(r.navios) == {"710000001", "710000002"} and r.conectado is False

    def recusa(url, **kw):
        return WsFalso([{"error": "Api Key Is Not Valid"}], r, parar.set)
    parar.clear()
    r._conectar = recusa
    monkeypatch.setattr(parar, "wait", lambda s: parar.set())
    r.laco(parar)
    assert r.erro == "aisstream: Api Key Is Not Valid" and "SEGREDO" not in r.erro

    def cai(url, **kw):
        raise OSError("SEGREDO na mensagem")
    parar.clear()
    r._conectar = cai
    r.laco(parar)
    assert r.erro == "aisstream indisponível (OSError)"                         # so o tipo do erro, nunca a mensagem


def test_para_ponto_e_rota(r, monkeypatch):
    assert emb.para_ponto(*SANTOS, r=r) == {"ativo": False, "raio_km": config.EMB_RAIO_KM, "navios": []}
    monkeypatch.setattr(config, "AISSTREAM_KEY", "SEGREDO")
    r._thread = type("Viva", (), {"is_alive": lambda self: True})()            # finge a thread: sem conexao de verdade
    r.processar(pos(710000001, -23.99, -46.30))
    r.processar(msg("ShipStaticData", 710000001, {"Name": "A", "Type": 80}))
    r.processar(pos(710000002, -23.97, -46.29))
    p = emb.para_ponto(*SANTOS, r=r)
    assert (p["ativo"], p["total"], p["por_categoria"], p["minutos_coletando"]) == (True, 2, {"tanque": 1, "desconhecido": 1}, 0)
    r._relogio.t += 400
    assert emb.para_ponto(*SANTOS, r=r)["minutos_coletando"] == 6
    monkeypatch.setattr(emb, "rastreador", r)
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/embarcacoes?lat=-23.98&lon=-46.30").json()
    assert j["ativo"] is True and j["navios"][0]["mmsi"] == "710000001" and "SEGREDO" not in json.dumps(j)
