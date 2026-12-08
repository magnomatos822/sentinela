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
    assert c.stats["a"] == {"acertos": 1, "buscas": 6, "falhas": 0, "velhos": 0}


def test_disco_sobrevive_ao_reinicio_e_datas(c, tmp_path):
    from datetime import datetime, timezone
    quando = datetime(2026, 11, 12, 10, 0, tzinfo=timezone.utc)
    c.obter(("osm", -3.72), 3600, lambda: {"n": 3, "t": quando, "lista": (1, 2)}, disco=True)
    novo = mod.Cache(caminho=tmp_path / "m.db", relogio=c._relogio)          # "reiniciou": memoria vazia
    assert novo.obter(("osm", -3.72), 3600, lambda: pytest.fail("nao devia buscar"), disco=True) == \
        {"n": 3, "t": "2026-11-12T10:00:00+00:00", "lista": [1, 2]}
    assert novo.tem(("osm", -3.72))                                           # o acerto do disco sobe para a memoria
    assert c.obter(("x",), 60, lambda: {1, 2}, disco=True) == {1, 2}          # conjunto nao vira JSON: so memoria...
    assert c.estatisticas()["espacos"]["x"] == {"memoria": 1, "disco": 0, "acertos": 0, "buscas": 1, "falhas": 0, "velhos": 0}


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
