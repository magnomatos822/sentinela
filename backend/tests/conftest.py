import sqlite3

import pytest

from app import config


@pytest.fixture(autouse=True)
def db_temporario(tmp_path, monkeypatch):
    """Nenhum teste toca no banco real: cada um ganha um sentinela.db vazio."""
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "sentinela.db"))
    monkeypatch.setattr(config, "NTFY_TOPIC", "")
    from app import cache
    cache.limpar()   # memoria limpa; o disco (memoria.db) ja e um arquivo novo por teste (DB_PATH temporario)
    yield
    cache.limpar()


@pytest.fixture
def con_vazia():
    con = sqlite3.connect(":memory:")
    con.execute("CREATE TABLE leituras(ts TEXT, vetor TEXT, nivel INTEGER, resumo TEXT, dados TEXT)")
    yield con
    con.close()
