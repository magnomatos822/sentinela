"""Casa por pessoa (U2): ponto cifrado, isolamento entre contas, migracao do .env, ciclo de casas e historico."""
import base64
import sqlite3

import pytest
from fastapi.testclient import TestClient

from app import casas, config, contas
from app.api import Monitor, create_app

SENHA = "senha-muito-forte-1"
CHAVE = base64.urlsafe_b64encode(bytes(range(32))).decode()


@pytest.fixture(autouse=True)
def chave(monkeypatch):
    monkeypatch.setattr(config, "CASAS_CHAVE", CHAVE)


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setattr(config, "EXIGIR_LOGIN", True)
    contas._tentativas.clear()
    return create_app(Monitor(executar=lambda: None), iniciar_laco=False)


def pessoa(app, login, admin=False):
    c = contas.con()
    conv = contas.criar_convite(c, admin=admin)
    c.close()
    t = TestClient(app)
    assert t.post(f"/api/conta/convite/{conv['token']}", json={"login": login, "nome": login.title(), "senha": SENHA}).status_code == 200
    return t


def test_ponto_cifrado_e_amarrado_a_conta():
    c = casas.con()
    casas.salvar(c, 7, "Minha casa", -3.7171, -38.5359)
    blob = c.execute("SELECT ponto FROM casas WHERE usuario_id=7").fetchone()[0]
    assert b"-3.71" not in bytes(blob) and b"38.53" not in bytes(blob)       # no banco, so cifra
    assert casas.obter(c, 7)["lat"] == pytest.approx(-3.7171)
    with pytest.raises(Exception):
        casas.decifrar_ponto(blob, 8)                                         # cifra de uma conta nao abre como de outra
    c.close()


def test_chave_trocada_vale_como_sem_casa_e_recadastro_sobrescreve(monkeypatch):
    c = casas.con()
    casas.salvar(c, 1, "Casa", -3.72, -38.54)
    monkeypatch.setattr(config, "CASAS_CHAVE", base64.urlsafe_b64encode(bytes(range(1, 33))).decode())   # chave nova
    assert casas.obter(c, 1) is None                    # nao estoura: o painel mostra "Onde fica sua casa?"
    assert casas.todas(c) == []
    assert casas.salvar(c, 1, "Casa", -3.73, -38.53)["lat"] == -3.73   # recadastro com a chave nova
    assert len(casas.todas(c)) == 1
    c.close()


def test_sem_chave_ou_ponto_invalido(monkeypatch):
    c = casas.con()
    with pytest.raises(casas.ErroCasa, match="fora do mapa"):
        casas.salvar(c, 1, "x", 95, 0)
    monkeypatch.setattr(config, "CASAS_CHAVE", "")
    with pytest.raises(casas.ErroCasa, match="ainda não foi ativado neste servidor") as e:
        casas.salvar(c, 1, "x", 1, 1)
    assert "CASAS_CHAVE" not in str(e.value) and ".env" not in str(e.value)   # detalhe de instalacao so no log
    for ruim in ("curta", "!!!nao-e-base64!!!"):
        monkeypatch.setattr(config, "CASAS_CHAVE", ruim)
        with pytest.raises(casas.ErroCasa, match="problema de configuração") as e:
            casas.salvar(c, 1, "x", 1, 1)
        assert "CASAS_CHAVE" not in str(e.value)
    c.close()


def test_cada_um_ve_so_a_propria_casa(app):
    maria, joao = pessoa(app, "maria"), pessoa(app, "joao")
    assert maria.get("/api/conta/casa").json() == {"casa": None}
    r = maria.put("/api/conta/casa", json={"nome": "  Casa   da Maria ", "lat": -8.05, "lon": -34.88})
    assert r.status_code == 200 and r.json()["casa"]["nome"] == "Casa da Maria"
    assert joao.get("/api/conta/casa").json() == {"casa": None}               # joao nao ve a casa da maria
    joao.put("/api/conta/casa", json={"nome": "Casa", "lat": -3.72, "lon": -38.54})
    assert maria.get("/api/conta/casa").json()["casa"]["lat"] == -8.05
    assert maria.put("/api/conta/casa", json={"lat": 999, "lon": 0}).status_code == 422
    assert TestClient(app).get("/api/conta/casa").status_code == 401         # anonimo
    maria.delete("/api/conta/casa")
    assert maria.get("/api/conta/casa").json() == {"casa": None}


def test_admin_sem_casa_precisa_indicar_o_ponto(monkeypatch):
    c = contas.con()
    conv = contas.criar_convite(c, admin=True)
    uid = contas.aceitar_convite(c, conv["token"], "magno", "Magno", SENHA)
    c.close()
    import app.banco as banco
    b = banco.db()
    from app.util import agora
    b.execute("INSERT INTO leituras VALUES(?,?,?,?,?)", (agora().isoformat(), "clima", 1, "x", "{}"))
    b.commit()
    b.close()
    c = casas.con()
    assert casas.migrar_admin(c) is None
    assert casas.obter(c, uid) is None
    assert all(v is None for v in casas.historico(c, uid, ["clima"])["niveis"]["clima"])
    c.close()


def test_primeiro_admin_comeca_sem_casa(app):
    adm = pessoa(app, "magno", admin=True)
    assert adm.get("/api/conta/casa").json() == {"casa": None}
    assert pessoa(app, "maria").get("/api/conta/casa").json() == {"casa": None}   # convidada comum comeca sem casa


def test_ciclo_de_casas_e_historico_por_pessoa(app):
    maria, joao = pessoa(app, "maria"), pessoa(app, "joao")
    maria.put("/api/conta/casa", json={"lat": -8.05, "lon": -34.88})
    joao.put("/api/conta/casa", json={"lat": -3.72, "lon": -38.54})
    pontos = []

    def niveis(lat, lon):
        pontos.append((lat, lon))
        return {"clima": 2 if lat < -5 else 0, "riscos": None, "avisos": 0}
    r = casas.coletar(niveis=niveis)
    assert sorted(r.values()) == [0, 2] and len(pontos) == 2
    hm = maria.get("/api/historico").json()
    hj = joao.get("/api/historico").json()
    assert hm["ponto"] == {"lat": -8.05, "lon": -34.88} and 2 in hm["niveis"]["clima"]
    assert 2 not in hj["niveis"]["clima"]                                     # o historico de um nao vaza para o outro
    maria.put("/api/conta/casa", json={"lat": -9.0, "lon": -35.0})            # mudou de casa: historico antigo sai
    assert 2 not in maria.get("/api/historico").json()["niveis"]["clima"]


def test_remover_pessoa_apaga_casa_e_historico(app):
    adm = pessoa(app, "magno", admin=True)
    maria = pessoa(app, "maria")
    maria.put("/api/conta/casa", json={"lat": -8.05, "lon": -34.88})
    casas.coletar(niveis=lambda la, lo: {"clima": 1})
    mid = next(u["id"] for u in adm.get("/api/conta/usuarios").json()["usuarios"] if u["login"] == "maria")
    adm.delete(f"/api/conta/usuarios/{mid}")
    c = casas.con()
    assert c.execute("SELECT COUNT(*) FROM casas WHERE usuario_id=?", (mid,)).fetchone()[0] == 0
    assert c.execute("SELECT COUNT(*) FROM historico_casa WHERE usuario_id=?", (mid,)).fetchone()[0] == 0
    c.close()


def test_niveis_do_ponto_isola_fonte_fora(monkeypatch):
    from app import avisos, economia, infraestrutura, conectividade, mar, riscos, saude, tempo

    def cai(*a, **k):
        raise TimeoutError()
    monkeypatch.setattr(avisos, "para_ponto", lambda la, lo: {"nivel": 1})
    monkeypatch.setattr(tempo, "para_ponto", cai)
    monkeypatch.setattr(mar, "para_ponto", lambda la, lo: {"litoral": False, "nivel": 0})
    monkeypatch.setattr(riscos, "para_ponto", lambda la, lo: {"nivel": 0, "tudo_falhou": True})
    monkeypatch.setattr(saude, "para_ponto", lambda la, lo: {"nivel": 0})
    monkeypatch.setattr(infraestrutura, "para_ponto", lambda la, lo: {"nivel": 0})
    monkeypatch.setattr(conectividade, "regional_para", lambda la, lo: {"regional": [{"estado": "queda"}]})
    monkeypatch.setattr(economia, "para_ponto", lambda la, lo: {"nivel": 0})
    n = casas.niveis_do_ponto(-3.72, -38.54)
    assert n == {"avisos": 1, "clima": None, "mar": None, "riscos": None, "saude": 0, "conectividade": 1, "economia": 0}
