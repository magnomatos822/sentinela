import pytest
import threading

from fastapi.testclient import TestClient

from app.api import Monitor, create_app
from app.coletores import VETORES
from app.modelos import Estado
from app.util import R


@pytest.fixture(autouse=True)
def sem_registro_diario(monkeypatch):
    """O registro diario das tendencias (app/tendencias.py) tem testes proprios; aqui nao busca dados reais."""
    from app import tendencias
    monkeypatch.setattr(tendencias, "registrar_casa", lambda con, hoje=None: {})



def resultado(nivel_conect=0):
    res = {k: R(0, f"resumo {k} <b>cru</b>", [{"t": "linha"}, {"t": "link", "u": "https://x/1"}])
           for k, *_ in VETORES}
    res["conectividade"] = R(nivel_conect, "conn")
    res["economia"] = R(None, "fonte indisponível")
    res["voos"]["radar"] = {"hora": "12:00", "ac": [
        {"id": "GLO1", "tipo": "B738", "lat": -3.7, "lon": -38.5, "km": 3.2, "alt": 12850, "rumo": 90.5,
         "gs": 300, "emerg": False},
        {"id": "AZU2", "tipo": "", "lat": -3.77, "lon": -38.53, "km": 6.6, "alt": "ground", "rumo": None,
         "gs": None, "emerg": True}]}
    return res


def cliente(executar=lambda: (resultado(), 1), coletar_antes=True):
    m = Monitor(executar=executar, intervalo_s=3600)
    if coletar_antes:
        assert m.coletar()
    return TestClient(create_app(m, iniciar_laco=False)), m


def test_estado_503_antes_da_primeira_coleta():
    c, _ = cliente(coletar_antes=False)
    r = c.get("/api/estado")
    assert r.status_code == 503 and r.headers["retry-after"] == "10"
    assert c.get("/api/saude").json()["ok"] is True


def test_estado_formato_do_contrato():
    c, _ = cliente(executar=lambda: (resultado(nivel_conect=2), 1))
    r = c.get("/api/estado")
    assert r.status_code == 200
    j = r.json()
    Estado.model_validate(j)
    assert j["geral"] == 1 and j["rede"] == 2
    assert [s["codigo"] for s in j["setores"]] == [f"SEC-{i:02d}" for i in range(1, 10)]
    eco = next(s for s in j["setores"] if s["chave"] == "economia")
    assert eco["nivel"] is None and eco["rotulo"] == "SEM DADOS" and eco["radar"] is None
    voos = next(s for s in j["setores"] if s["chave"] == "voos")
    # aeroporto de referencia = o mais proximo do centro do radar (default dos testes: Fortaleza)
    assert voos["radar"]["raio_km"] == 50 and "Pinto Martins" in voos["radar"]["aeroporto"]["nome"]
    assert voos["radar"]["ac"][1]["alt"] == "ground" and voos["radar"]["ac"][0]["alt"] == 12850
    ins = next(s for s in j["setores"] if s["chave"] == "avisos")
    assert ins["resumo"] == "resumo avisos <b>cru</b>"  # texto cru: o React escapa
    assert ins["detalhes"] == [{"t": "linha", "u": None}, {"t": "link", "u": "https://x/1"}]


def test_coletar_trava_de_tempo():
    c, m = cliente()
    r = c.post("/api/coletar")
    assert r.status_code == 429 and int(r.headers["retry-after"]) <= 60
    m._ultima_tentativa -= 61
    assert c.post("/api/coletar").status_code == 200


def test_coletar_trava_de_concorrencia():
    liberar, entrou = threading.Event(), threading.Event()

    def lenta():
        entrou.set()
        liberar.wait(5)
        return resultado(), 0

    c, m = cliente(executar=lenta, coletar_antes=False)
    t = threading.Thread(target=m.coletar)
    t.start()
    entrou.wait(5)
    try:
        r = c.post("/api/coletar")
        assert r.status_code == 429 and r.json()["detail"] == "coleta em andamento"
        assert c.get("/api/saude").json()["coletando"] is True
    finally:
        liberar.set()
        t.join()
    assert c.get("/api/estado").status_code == 200


def test_falha_no_ciclo_mantem_ultimo_estado_e_vira_502():
    estado = {"falhar": False}

    def ex():
        if estado["falhar"]:
            raise RuntimeError("boom")
        return resultado(), 0

    c, m = cliente(executar=ex)
    antes = c.get("/api/estado").json()["atualizado_em"]
    estado["falhar"] = True
    m._ultima_tentativa -= 61
    assert c.post("/api/coletar").status_code == 502
    assert c.get("/api/estado").json()["atualizado_em"] == antes


def test_laco_coleta_e_agenda(monkeypatch):
    chamadas = []
    m = Monitor(executar=lambda: (chamadas.append(1), (resultado(), 0))[1], intervalo_s=3600)
    parar = threading.Event()
    t = threading.Thread(target=m.laco, args=(parar,))
    t.start()
    for _ in range(100):
        if m.proximo_ciclo:
            break
        threading.Event().wait(0.02)
    parar.set()
    t.join(2)
    assert chamadas == [1] and m.estado is not None and m.proximo_ciclo > m.ultimo_ciclo


def test_executar_notifica_so_quando_sobe(monkeypatch):
    from app import ciclo
    avisos = []
    monkeypatch.setattr(ciclo, "notificar", lambda g, res: avisos.append(g))
    for geral, anterior in ((1, 0), (1, 1), (0, 2), (2, None), (None, 0)):
        monkeypatch.setattr(ciclo, "coletar", lambda g=geral, a=anterior: ({}, g, a))
        ciclo.executar()
    assert avisos == [1, 2]
