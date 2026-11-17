from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app import banco
from app.api import Monitor, create_app

ATE = datetime(2026, 11, 12, 10, 30, tzinfo=timezone.utc)


def gravar(con, quando, vetor, nivel):
    con.execute("INSERT INTO leituras VALUES(?,?,?,?,?)", (quando.isoformat(), vetor, nivel, "", "{}"))


def test_blocos_de_3h_com_o_maior_nivel():
    con = banco.db()
    gravar(con, ATE - timedelta(hours=1), "saude", 0)
    gravar(con, ATE - timedelta(minutes=20), "saude", 1)       # mesmo bloco (09:00-12:00): fica o maior
    gravar(con, ATE - timedelta(hours=4), "saude", 2)          # bloco anterior
    gravar(con, ATE - timedelta(days=9), "saude", 2)           # fora dos 7 dias
    gravar(con, ATE - timedelta(hours=1), "outro", 2)          # card desconhecido: ignorado
    gravar(con, ATE - timedelta(hours=1), "clima", None)
    con.commit()
    h = banco.historico_niveis(con, ["saude", "clima"], dias=7, ate=ATE)
    assert h["inicio"] == datetime(2026, 11, 5, 9, 0, tzinfo=timezone.utc) and h["bloco_h"] == 3 and h["blocos"] == 57
    assert h["niveis"]["saude"][-1] == 1 and h["niveis"]["saude"][-2] == 2 and h["niveis"]["saude"][0] is None
    assert set(h["niveis"]) == {"saude", "clima"} and all(v is None for v in h["niveis"]["clima"])
    con.close()


def test_rota():
    con = banco.db()
    gravar(con, datetime.now(timezone.utc) - timedelta(minutes=5), "saude", 1)
    con.commit()
    con.close()
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/historico").json()
    # 5 min atras cai no bloco anterior logo depois da virada (09:00, 12:00...): olha os dois ultimos
    assert j["bloco_h"] == 3 and 1 in j["niveis"]["saude"][-2:] and "noticias" in j["niveis"] and "lat" in j["ponto"]
    assert c.get("/api/historico?dias=99").status_code == 422
