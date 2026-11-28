"""Pagina Instalacao: configuracao que nao e segredo, no banco por cima do .env, aplicada ao reiniciar."""
import pytest
from fastapi.testclient import TestClient

from app import config, instalacao
from app.api import ADMIN, Monitor, create_app


def test_converter_valida_tipo_limite_e_formato():
    assert config.converter_instalacao("CASA_LAT", "-3,72") == -3.72          # virgula decimal
    assert config.converter_instalacao("INTERVALO_MIN", "20") == 20
    for chave, ruim, msg in [("CASA_LAT", "100", "entre -90 e 90"), ("INTERVALO_MIN", "2", "entre 5 e 120"),
                             ("INTERVALO_MIN", "15.5", "inteiro"), ("RADAR_KM", "abc", "número"),
                             ("NTFY_TOPIC", "tem espaço", "formato"), ("SENTINELA_URL", "http://inseguro", "formato")]:
        with pytest.raises(ValueError, match=msg):
            config.converter_instalacao(chave, ruim)
    assert config.converter_instalacao("SENTINELA_URL", "https://sentinela.exemplo.ts.net") == "https://sentinela.exemplo.ts.net"
    assert config.converter_instalacao("NTFY_TOPIC", "") == ""                # vazio desliga
    with pytest.raises(ValueError, match="desconhecido"):
        config.converter_instalacao("CASAS_CHAVE", "x")                        # segredo nao e campo da pagina


def test_salvar_listar_pendente_e_voltar_ao_padrao():
    c = instalacao.con()
    lista = instalacao.listar(c)
    assert lista["pendente"] is False and {x["chave"] for x in lista["campos"]} == {cp[0] for cp in config.INSTALACAO_CAMPOS}
    r = instalacao.salvar(c, {"RADAR_KM": "80", "CASA_LAT": "-5.1", "CASA_LON": "-42.8"}, "admin")
    radar = next(x for x in r["campos"] if x["chave"] == "RADAR_KM")
    assert radar["salvo"] == 80 and radar["por"] == "admin" and radar["pendente"] is True   # so vale ao reiniciar
    assert r["pendente"] is True
    with pytest.raises(instalacao.ErroInstalacao, match="vão juntas"):         # tirar so a longitude
        instalacao.salvar(c, {"CASA_LON": ""}, "admin")
    with pytest.raises(instalacao.ErroInstalacao, match="entre 5"):             # tudo ou nada
        instalacao.salvar(c, {"INTERVALO_MIN": "30", "RADAR_KM": "1"}, "admin")
    assert "INTERVALO_MIN" not in instalacao.salvos(c)
    r = instalacao.salvar(c, {"CASA_LAT": "", "CASA_LON": ""}, "admin")          # as duas voltam ao padrao
    assert next(x for x in r["campos"] if x["chave"] == "CASA_LAT")["salvo"] is None
    r = instalacao.voltar_padrao(c, ["RADAR_KM"])
    assert r["pendente"] is False
    c.close()


def test_config_aplica_o_banco_por_cima_do_env(monkeypatch):
    c = instalacao.con()
    instalacao.salvar(c, {"RADAR_KM": "80", "NTFY_TOPIC": "meu-topico"}, "admin")
    c.execute("INSERT INTO instalacao VALUES('INTERVALO_MIN', '999', 'x', 'x')")   # valor que ficou invalido: ignorado
    c.commit()
    c.close()
    for chave in ("RADAR_KM", "NTFY_TOPIC", "INTERVALO_MIN"):
        monkeypatch.setattr(config, chave, getattr(config, chave))             # restaura depois do teste
    monkeypatch.setattr(config, "INSTALACAO_APLICADA", {})
    monkeypatch.setenv("SENTINELA_LER_INSTALACAO", "1")
    config._aplicar_instalacao()
    assert config.RADAR_KM == 80 and config.NTFY_TOPIC == "meu-topico"
    assert config.INTERVALO_MIN == config.INSTALACAO_PADRAO["INTERVALO_MIN"]
    assert config.INSTALACAO_APLICADA == {"RADAR_KM": 80.0, "NTFY_TOPIC": "meu-topico"}
    monkeypatch.setenv("SENTINELA_LER_INSTALACAO", "0")                         # testes nao leem o banco
    monkeypatch.setattr(config, "RADAR_KM", 50.0)
    config._aplicar_instalacao()
    assert config.RADAR_KM == 50.0


def test_rotas_so_do_administrador_e_reiniciar(monkeypatch):
    assert "/api/instalacao/reiniciar".startswith(ADMIN) and "/api/instalacao".startswith(ADMIN)
    saidas = []
    monkeypatch.setattr(instalacao, "reiniciar", lambda: saidas.append(1))
    cli = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    assert len(cli.get("/api/instalacao").json()["campos"]) == len(config.INSTALACAO_CAMPOS)
    r = cli.put("/api/instalacao", json={"valores": {"RADAR_KM": "70"}})
    assert r.status_code == 200 and next(x for x in r.json()["campos"] if x["chave"] == "RADAR_KM")["salvo"] == 70
    assert cli.put("/api/instalacao", json={"valores": {"RADAR_KM": "1"}}).status_code == 422
    assert cli.post("/api/instalacao/padrao", json={"chaves": ["CASAS_CHAVE"]}).status_code == 422
    assert cli.post("/api/instalacao/padrao", json={"chaves": ["RADAR_KM"]}).status_code == 200
    assert cli.post("/api/instalacao/reiniciar").json()["ok"] is True and saidas == [1]


def test_reiniciar_encerra_depois_de_responder():
    saiu = []
    t = instalacao.reiniciar(sair=saiu.append, atraso_s=0)
    import time
    for _ in range(50):
        if saiu:
            break
        time.sleep(0.01)
    assert saiu == [3] and t is None
