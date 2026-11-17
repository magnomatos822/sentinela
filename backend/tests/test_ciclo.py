import pytest
from app import ciclo
from app.banco import db
from app.util import R


@pytest.fixture(autouse=True)
def sem_registro_diario(monkeypatch):
    """O registro diario das tendencias (app/tendencias.py) tem testes proprios; aqui nao busca dados reais."""
    from app import tendencias
    monkeypatch.setattr(tendencias, "registrar_casa", lambda con, hoje=None: {})



def vetores(conectividade_nivel, economia_falha=False):
    def economia():
        if economia_falha:
            raise TimeoutError("lenta")
        return R(1, "dolar subiu")
    return [("conectividade", "Conectividade", lambda: R(conectividade_nivel, "ok"), False),
            ("voos", "Voos", lambda con: R(0, f"banco aberto: {con is not None}"), True),
            ("economia", "Câmbio", economia, False)]


def test_coletar_nivel_geral_e_gravacao(monkeypatch):
    monkeypatch.setattr(ciclo, "VETORES", vetores(2))
    res, geral, anterior = ciclo.coletar()
    assert geral == 2 and anterior is None
    assert res["voos"]["resumo"] == "banco aberto: True"
    con = db()
    linhas = con.execute("SELECT vetor, nivel FROM leituras ORDER BY vetor").fetchall()
    con.close()
    assert linhas == [("conectividade", 2), ("economia", 1), ("geral", 2), ("voos", 0)]


def test_coletar_fonte_falha_usa_ultimo_dado_bom(monkeypatch):
    monkeypatch.setattr(ciclo, "VETORES", vetores(0))
    ciclo.coletar()
    monkeypatch.setattr(ciclo, "VETORES", vetores(0, economia_falha=True))
    res, geral, anterior = ciclo.coletar()
    eco = res["economia"]
    assert eco["nivel"] is None and eco["resumo"].startswith("fonte indisponível (TimeoutError")
    assert eco["detalhes"][-1]["t"].endswith("Atenção - dolar subiu")
    assert geral == 0 and anterior == 1  # geral anterior era AMARELO (economia)


def test_notificar_titulo_sem_cidade_com_acento(monkeypatch):
    """Regra 1: nada de cidade fixa; o titulo leva o nivel, com acento em RFC 2047 (cabecalho HTTP e latin-1)."""
    import base64
    enviados = []

    class Resp:
        def close(self):
            pass
    monkeypatch.setattr(ciclo.config, "NTFY_TOPIC", "topico-teste")
    monkeypatch.setattr(ciclo.urllib.request, "urlopen", lambda req, timeout=None: enviados.append(req) or Resp())
    monkeypatch.setattr(ciclo, "VETORES", vetores(0))
    ciclo.notificar(1, {"conectividade": R(1, "x"), "voos": R(0, "y"), "economia": R(1, "z")})
    titulo = enviados[0].get_header("Title")
    assert titulo.startswith("=?UTF-8?B?") and base64.b64decode(titulo[10:-2]).decode() == "Sentinela: Atenção"
    assert "Fortaleza" not in titulo and enviados[0].data.decode().startswith("Nível: Atenção")


def test_notificar_sem_topico_nao_faz_nada(monkeypatch):
    chamou = []
    monkeypatch.setattr(ciclo.urllib.request, "urlopen", lambda *a, **k: chamou.append(a))
    monkeypatch.setattr(ciclo, "VETORES", vetores(0))
    ciclo.notificar(1, {"conectividade": R(1, "x"), "voos": R(0, "y"), "economia": R(1, "z")})
    assert chamou == []
