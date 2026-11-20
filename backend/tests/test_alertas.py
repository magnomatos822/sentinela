"""Alertas por pessoa (U3): topico aleatorio por conta, aviso so quando o nivel sobe, minimo, volta ao normal,
mensagem sem localizacao e rotas so da propria conta."""
import base64

import pytest
from fastapi.testclient import TestClient

from app import alertas, casas, config, contas
from app.api import Monitor, create_app
from app.config import AMARELO, VERDE, VERMELHO

SENHA = "senha-muito-forte-1"


@pytest.fixture(autouse=True)
def chave(monkeypatch):
    monkeypatch.setattr(config, "CASAS_CHAVE", base64.urlsafe_b64encode(bytes(range(32))).decode())


def conexao():
    return alertas.con(casas.con())


def test_topico_aleatorio_unico_e_trocavel():
    c = conexao()
    a = alertas.ativar(c, 1)
    b = alertas.ativar(c, 2)
    assert a["topico"].startswith("sentinela-") and len(a["topico"]) > 30 and a["topico"] != b["topico"]
    assert a["link"] == f"https://ntfy.sh/{a['topico']}" and a["nivel_min"] == AMARELO
    assert alertas.ativar(c, 1)["topico"] == a["topico"]                     # reativar nao troca
    assert alertas.trocar_topico(c, 1)["topico"] != a["topico"]
    assert alertas.desativar(c, 1)["ativo"] is False
    with pytest.raises(ValueError):
        alertas.definir_minimo(c, 1, 0)
    c.close()


def test_avisa_so_quando_sobe_respeita_minimo_e_volta_ao_normal():
    c = conexao()
    alertas.ativar(c, 1)
    alertas.ativar(c, 2, nivel_min=VERMELHO)
    enviados = []
    env = lambda topico, titulo, corpo, prio, tags, abrir: enviados.append((topico, titulo, corpo, prio)) or True
    r = lambda g, **n: {"geral": g, "niveis": n, "nome": "Casa da Mãe"}
    assert alertas.processar(c, {1: r(VERDE), 2: r(VERDE)}, env) == []
    assert alertas.processar(c, {1: r(AMARELO, clima=1, riscos=1, saude=0), 2: r(AMARELO, clima=1)}, env) == [1]   # 2 so quer vermelho
    t, titulo, corpo, prio = enviados[-1]
    assert titulo == "Sentinela · Casa da Mãe: Atenção" and corpo == "Atenção na sua casa: Tempo, Riscos naturais. Abra o Sentinela para ver o motivo." and prio == 3
    assert alertas.processar(c, {1: r(AMARELO, clima=1)}, env) == []          # continua amarelo: nao repete
    assert alertas.processar(c, {1: r(VERMELHO, avisos=VERMELHO), 2: r(VERMELHO, avisos=VERMELHO)}, env) == [1, 2]
    assert enviados[-1][1:] == ("Sentinela · Casa da Mãe: Perigo", "Perigo na sua casa: Alertas oficiais. Abra o Sentinela para ver o motivo.", 5)
    assert enviados[-1][3] == 5
    assert alertas.processar(c, {1: r(VERDE), 2: r(AMARELO)}, env) == [1]     # 1 voltou ao normal; 2 baixou mas nao normalizou
    assert enviados[-1][1] == "Sentinela · Casa da Mãe: normal"
    assert alertas.processar(c, {1: r(None)}, env) == []                      # fonte fora: nao conta como mudanca
    c.close()


def test_desativado_nao_envia_mas_acompanha_o_nivel():
    c = conexao()
    alertas.ativar(c, 1)
    alertas.desativar(c, 1)
    env = lambda *a: pytest.fail("nao devia enviar")
    alertas.processar(c, {1: {"geral": AMARELO, "niveis": {}, "nome": "Casa"}}, env)
    alertas.ativar(c, 1)
    assert alertas.processar(c, {1: {"geral": AMARELO, "niveis": {}, "nome": "Casa"}}, lambda *a: True) == []   # ja estava amarelo
    c.close()


def test_mensagem_sem_localizacao():
    titulo, corpo, _, _ = alertas.mensagem("Casa", VERMELHO, {"riscos": VERMELHO, "clima": AMARELO})
    assert "Riscos naturais" in corpo and "Tempo" not in corpo
    assert not any(ch.isdigit() for ch in corpo)                              # sem coordenadas


def test_ciclo_de_casas_dispara_alerta(monkeypatch):
    c = contas.con()
    conv = contas.criar_convite(c)
    uid = contas.aceitar_convite(c, conv["token"], "maria", "Maria", SENHA)
    c.close()
    k = conexao()
    casas.salvar(k, uid, "Casa", -8.05, -34.88)
    alertas.ativar(k, uid)
    k.close()
    enviados = []
    real = alertas.processar
    monkeypatch.setattr(alertas, "processar", lambda c, d, enviar_fn=None: real(c, d, lambda *a: enviados.append(a) or True))
    casas.coletar(niveis=lambda la, lo: {"clima": VERMELHO})
    assert enviados and enviados[0][1] == "Sentinela · Casa: Perigo"


def test_rotas_so_da_propria_conta(monkeypatch):
    monkeypatch.setattr(config, "EXIGIR_LOGIN", True)
    contas._tentativas.clear()
    app = create_app(Monitor(executar=lambda: None), iniciar_laco=False)

    def pessoa(login):
        c = contas.con()
        conv = contas.criar_convite(c)
        c.close()
        t = TestClient(app)
        t.post(f"/api/conta/convite/{conv['token']}", json={"login": login, "nome": login, "senha": SENHA})
        return t
    maria, joao = pessoa("maria"), pessoa("joao")
    assert maria.get("/api/conta/alertas").json()["ativo"] is False
    assert maria.post("/api/conta/alertas", json={"acao": "teste"}).status_code == 409
    a = maria.post("/api/conta/alertas", json={"acao": "ativar"}).json()
    assert a["ativo"] and a["topico"]
    assert joao.get("/api/conta/alertas").json()["topico"] is None             # joao nao ve o topico da maria
    assert maria.post("/api/conta/alertas", json={"acao": "minimo", "nivel_min": 2}).json()["nivel_min"] == 2
    assert maria.post("/api/conta/alertas", json={"acao": "minimo", "nivel_min": 7}).status_code == 422
    monkeypatch.setattr(alertas, "enviar", lambda *a: True)
    assert maria.post("/api/conta/alertas", json={"acao": "teste"}).json()["teste"] is True
    assert maria.post("/api/conta/alertas", json={"acao": "xyz"}).status_code == 422
    assert TestClient(app).get("/api/conta/alertas").status_code == 401


def test_tempestade_avisa_uma_vez_por_celula_e_respeita_o_minimo():
    from datetime import datetime, timezone
    from app.config import LARANJA
    c = contas.con()
    conv = contas.criar_convite(c)
    uid = contas.aceitar_convite(c, conv["token"], "ana", "Ana", SENHA)
    c.close()
    k = conexao()
    casas.salvar(k, uid, "Casa da Ana", -3.72, -38.54)
    alertas.ativar(k, uid)
    enviados = []
    env = lambda topico, titulo, corpo, prio, tags, abrir: enviados.append((titulo, corpo, prio)) or True
    t = lambda nivel, eta=35: {"cobertura": True, "nivel": nivel, "celulas": [{"id": "cel-1", "chega": True, "eta_min": eta,
                                                                              "intensidade": "forte", "salto": True}]}
    agora = datetime(2026, 11, 20, 18, 0, tzinfo=timezone.utc)
    assert alertas.processar_tempestade(k, avaliar=lambda la, lo: t(AMARELO), enviar_fn=env, agora=agora) == []   # Atencao: nao
    assert alertas.processar_tempestade(k, avaliar=lambda la, lo: t(LARANJA), enviar_fn=env, agora=agora) == [uid]
    assert enviados[-1] == ("Sentinela · Casa da Ana: tempestade",
                            "Tempestade forte com raios chega na sua casa em ~35 min (raios aumentando). Recolha o que pode voar e abrigue-se.", 4)
    assert not any(ch.isdigit() for ch in enviados[-1][1].replace("35", ""))   # nada de coordenada no texto
    assert alertas.processar_tempestade(k, avaliar=lambda la, lo: t(LARANJA, 20), enviar_fn=env, agora=agora) == []   # mesma celula
    alertas.definir_minimo(k, uid, VERMELHO)
    k.execute("DELETE FROM alertas_tempestade")
    assert alertas.processar_tempestade(k, avaliar=lambda la, lo: t(LARANJA), enviar_fn=env, agora=agora) == []   # so quer Perigo
    assert alertas.processar_tempestade(k, avaliar=lambda la, lo: t(VERMELHO), enviar_fn=env, agora=agora) == [uid]
    assert enviados[-1][2] == 5
    k.close()
