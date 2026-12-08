import math
import threading
import time

import pytest
from fastapi.testclient import TestClient

from app import cache as mod
from app.api import Monitor, create_app


class Relogio:
    def __init__(self):
        self.t = 1_000_000.0

    def __call__(self):
        return self.t


@pytest.fixture
def c(tmp_path):
    return mod.Cache(caminho=tmp_path / "m.db", max_memoria=3, relogio=Relogio())


def test_prazo_memoria_e_limite(c):
    n = []
    assert c.obter(("a", 1), 60, lambda: n.append(1) or "v1") == "v1"
    assert c.obter(("a", 1), 60, lambda: n.append(1) or "outro") == "v1" and len(n) == 1
    c._relogio.t += 61
    assert c.obter(("a", 1), 60, lambda: "v2") == "v2"                       # venceu: busca de novo
    for i in range(2, 6):
        c.obter(("a", i), 60, lambda i=i: i)
    assert not c.tem(("a", 1)) and c.tem(("a", 5)) and len(c._mem) == 3     # sai a usada ha mais tempo
    assert c.stats["a"] == {"acertos": 1, "buscas": 6, "falhas": 0, "velhos": 0, "renovados": 0}


def test_disco_sobrevive_ao_reinicio_e_datas(c, tmp_path):
    from datetime import datetime, timezone
    quando = datetime(2026, 11, 12, 10, 0, tzinfo=timezone.utc)
    c.obter(("osm", -3.72), 3600, lambda: {"n": 3, "t": quando, "lista": (1, 2)}, disco=True)
    novo = mod.Cache(caminho=tmp_path / "m.db", relogio=c._relogio)          # "reiniciou": memoria vazia
    assert novo.obter(("osm", -3.72), 3600, lambda: pytest.fail("nao devia buscar"), disco=True) == \
        {"n": 3, "t": "2026-11-12T10:00:00+00:00", "lista": [1, 2]}
    assert novo.tem(("osm", -3.72))                                           # o acerto do disco sobe para a memoria
    assert c.obter(("x",), 60, lambda: {1, 2}, disco=True) == {1, 2}          # conjunto nao vira JSON: so memoria...
    assert c.estatisticas()["espacos"]["x"] == {"memoria": 1, "disco": 0, "acertos": 0, "buscas": 1, "falhas": 0, "velhos": 0, "renovados": 0}


def test_ultimo_bom_com_idade_e_falha_guardada(c):
    c.obter(("ana", 1), 60, lambda: ["reservatorio"], disco=True, velho_max=mod.SEMPRE)
    c._relogio.t += 3 * 86400
    chamadas = []

    def cai():
        chamadas.append(1)
        raise TimeoutError("fora")
    v, meta = c.obter_meta(("ana", 1), 60, cai, disco=True, velho_max=mod.SEMPRE, ttl_falha=600)
    assert v == ["reservatorio"] and meta["velho"] is True and meta["idade_s"] == 3 * 86400 and meta["erro"] == "TimeoutError"
    c.obter_meta(("ana", 1), 60, cai, disco=True, velho_max=mod.SEMPRE, ttl_falha=600)
    assert len(chamadas) == 1                                                 # falha guardada: nao martela a fonte
    with pytest.raises(TimeoutError):
        c.obter(("sem", 1), 60, cai, ttl_falha=600)                           # sem valor anterior: o erro sobe com o tipo
    with pytest.raises(TimeoutError):
        c.obter(("ana", 1), 60, cai, disco=True, velho_max=86400)             # mais velho que velho_max: nao serve
    assert c.stats["ana"]["velhos"] == 2


def test_uma_busca_por_vez(tmp_path):
    c = mod.Cache(caminho=tmp_path / "m.db")
    n, pronto = [], threading.Event()

    def lenta():
        n.append(1)
        pronto.wait(2)
        return "ok"
    ths = [threading.Thread(target=lambda: c.obter(("lenta",), 60, lenta)) for _ in range(5)]
    for t in ths:
        t.start()
    time.sleep(0.2)
    pronto.set()
    for t in ths:
        t.join(3)
    assert n == [1]


def test_chaves_por_ponto_nao_acumulam(c):
    for i in range(20):                                                       # 20 pontos diferentes, max_memoria=3
        c.obter(("p", i), 60, lambda: "ok")
        with pytest.raises(TimeoutError):
            c.obter(("q", i), 60, lambda: (_ for _ in ()).throw(TimeoutError()), ttl_falha=10)
        c._relogio.t += 11                                                    # a falha anterior ja venceu
    assert c._buscas == {}                                                    # trava de busca sai quando ninguem usa
    assert len(c._falhas) <= c.max_memoria + 1                                # falhas vencidas saem


def test_vencido_na_memoria_nao_le_o_disco(c, monkeypatch):
    c.obter(("d",), 60, lambda: 1, disco=True)
    c._relogio.t += 61
    lidas = []
    original = c._ler_disco
    monkeypatch.setattr(c, "_ler_disco", lambda t: lidas.append(t) or original(t))
    assert c.obter(("d",), 60, lambda: 2, disco=True) == 2
    assert lidas == []                                                        # memoria vencida = disco vencido


def test_agendar_pendente_e_resultado(tmp_path):
    c = mod.Cache(caminho=tmp_path / "m.db")
    liberar = threading.Event()
    v, meta = c.agendar(("osm", 1), 60, lambda: liberar.wait(2) and {"n": 1}, disco=True, velho_max=mod.SEMPRE, ttl_falha=600)
    assert v is None and meta["pendente"] is True
    assert c.agendar(("osm", 1), 60, lambda: pytest.fail("nao dispara de novo"), disco=True)[1]["pendente"] is True
    liberar.set()
    for _ in range(50):
        if c.tem(("osm", 1)):
            break
        time.sleep(0.05)
    v, meta = c.agendar(("osm", 1), 60, lambda: None, disco=True)
    assert v == {"n": 1} and meta["pendente"] is False


def test_limpeza_e_rota(c):
    c.obter(("a",), 60, lambda: 1, disco=True, velho_max=120)
    c.obter(("b",), 60, lambda: 2, disco=True, velho_max=mod.SEMPRE)
    e = c.estatisticas()
    assert e["espacos"]["a"]["disco"] == 1 and e["espacos"]["b"]["memoria"] == 1 and e["disco_bytes"] > 0
    c.limpar(disco=True)
    assert c.estatisticas()["espacos"] == {}
    j = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False)).get("/api/cache").json()
    assert "espacos" in j and j["arquivo"].endswith("memoria.db") and math.isfinite(j["max_memoria"])


def esperar_fundo(c):
    for _ in range(100):
        if not c.em_segundo_plano():
            return
        time.sleep(0.02)
    pytest.fail("busca em segundo plano nao terminou")


def test_renovar_so_vale_dentro_de_renovando(c):
    c.obter(("card", 1), 60, lambda: "v1", renovar=True)
    c._relogio.t += 61
    assert c.obter(("card", 1), 60, lambda: "v2", renovar=True) == "v2"   # ciclo, casas, vigia: busca na hora


def test_renovar_devolve_o_vencido_na_hora_e_busca_em_segundo_plano(c):
    c.obter(("card", 1), 60, lambda: "v1", disco=True, renovar=True)
    c._relogio.t += 100                                                   # venceu, mas ha menos de 3 x ttl
    liberar, n = threading.Event(), []

    def lenta():
        n.append(1)
        liberar.wait(2)
        return "v2"
    with mod.renovando():
        v, meta = c.obter_meta(("card", 1), 60, lenta, disco=True, renovar=True)
        assert v == "v1" and meta["renovando"] is True and meta["velho"] is False and meta["idade_s"] == 100
        v, _ = c.obter_meta(("card", 1), 60, lenta, disco=True, renovar=True)
        assert v == "v1"                                                  # uma renovacao por vez
    liberar.set()
    esperar_fundo(c)
    assert n == [1] and c.obter(("card", 1), 60, lambda: pytest.fail("ja renovou"), disco=True) == "v2"
    assert c.stats["card"]["renovados"] == 2


def test_renovar_depois_do_reinicio_le_o_disco(c, tmp_path):
    c.obter(("card", 1), 60, lambda: "v1", disco=True)
    c._relogio.t += 100
    novo = mod.Cache(caminho=tmp_path / "m.db", relogio=c._relogio)       # memoria vazia, card vencido no disco
    with mod.renovando():
        assert novo.obter(("card", 1), 60, lambda: "v2", disco=True, renovar=True) == "v1"
    esperar_fundo(novo)
    assert novo.obter(("card", 1), 60, lambda: pytest.fail("ja renovou"), disco=True) == "v2"


def test_renovar_alem_do_prazo_espera_a_busca(c):
    c.obter(("card", 1), 60, lambda: "v1", renovar=True)
    c._relogio.t += 3 * 60 + 1                                            # mais velho que CACHE_RENOVAR_X x ttl
    with mod.renovando():
        v, meta = c.obter_meta(("card", 1), 60, lambda: "v2", renovar=True)
    assert v == "v2" and "renovando" not in meta


def test_renovacao_que_falha_nao_derruba_e_tenta_de_novo(c):
    c.obter(("card", 1), 60, lambda: "v1", velho_max=mod.SEMPRE, renovar=True)
    c._relogio.t += 100
    n = []

    def cai():
        n.append(1)
        raise TimeoutError("fora")
    with mod.renovando():
        assert c.obter(("card", 1), 60, cai, velho_max=mod.SEMPRE, renovar=True) == "v1"
        esperar_fundo(c)
        assert c.obter(("card", 1), 60, cai, velho_max=mod.SEMPRE, renovar=True) == "v1"
        esperar_fundo(c)
    assert n == [1, 1]
    c._relogio.t += 3 * 60                                                # passou do prazo: memoria de crise, com a idade
    v, meta = c.obter_meta(("card", 1), 60, cai, velho_max=mod.SEMPRE)
    assert v == "v1" and meta["velho"] is True


def test_thread_nova_nao_herda_renovando(c):
    c.obter(("card", 1), 60, lambda: "v1", renovar=True)
    c._relogio.t += 100
    visto = []
    with mod.renovando():
        t = threading.Thread(target=lambda: visto.append(c.obter(("card", 1), 60, lambda: "v2", renovar=True)))
        t.start()
        t.join(2)
    assert visto == ["v2"]


def test_rotas_do_painel_ligam_renovando(monkeypatch):
    from app import api
    vistos = {}

    def espiao(nome):
        def fn(*a, **k):
            vistos[nome] = mod._renovar.get()
            raise RuntimeError("so espiando")
        return fn
    rotas = {"tempo": "/api/tempo", "saude": "/api/saude-local", "riscos": "/api/riscos", "mar": "/api/mar",
             "infraestrutura": "/api/infraestrutura", "economia": "/api/economia", "noticias": "/api/noticias",
             "tendencias": "/api/tendencias"}
    for nome in rotas:
        monkeypatch.setattr(getattr(api, nome), "para_ponto", espiao(nome))
    cli = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False), raise_server_exceptions=False)
    for url in rotas.values():
        cli.get(url)
    assert vistos == dict.fromkeys(rotas, True)
    assert mod._renovar.get() is False
