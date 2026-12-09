import os
import sqlite3

import pytest

os.environ.setdefault("SENTINELA_LER_INSTALACAO", "0")   # antes do import: o config.py nao le o banco real da maquina
from app import config  # noqa: E402


@pytest.fixture(autouse=True)
def db_temporario(tmp_path, monkeypatch):
    """Nenhum teste toca no banco real: cada um ganha um sentinela.db vazio."""
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "sentinela.db"))
    monkeypatch.setattr(config, "NTFY_TOPIC", "")
    monkeypatch.setattr(config, "EXIGIR_LOGIN", False)   # rotas testadas sem login; test_contas.py liga e confere
    from app import cache, observatorio

    def sem_rede(url, timeout=None):
        raise ConnectionError("teste sem rede: simule observatorio.http_get")
    monkeypatch.setattr(observatorio, "http_get", sem_rede)   # cards de Fortaleza nao consultam a prefeitura nos testes
    from app import ambiente

    def sem_sipam(url, *a, **k):
        raise ConnectionError("teste sem rede: simule ambiente.get_json para o SIPAM")
    monkeypatch.setattr(ambiente, "get_json", sem_sipam)   # Painel do Fogo so com fake (test_ambiente.py)
    from app import alertas

    def sem_ntfy(*a, **k):
        raise AssertionError("teste tentou enviar ao ntfy de verdade: passe enviar_fn")
    monkeypatch.setattr(alertas, "enviar", sem_ntfy)
    from app import maregrafos, tsunami

    def sem_costa(url, *a, **k):
        raise ConnectionError("teste sem rede: simule maregrafos.get_json / tsunami.http_get")
    monkeypatch.setattr(maregrafos, "get_json", sem_costa)   # marégrafos e tsunami so com fake (test_costa.py)
    monkeypatch.setattr(tsunami, "http_get", sem_costa)
    from app import infraestrutura, saude

    def sem_arquivo(url, *a, **k):
        raise ConnectionError("teste sem rede: simule saude.http_get (e-SUS Sinan) / infraestrutura.http_get (ONS)")
    monkeypatch.setattr(saude, "http_get", sem_arquivo)            # mpox por estado so com fake (test_saude.py)
    monkeypatch.setattr(infraestrutura, "http_get", sem_arquivo)   # quedas e EAR do ONS so com fake (test_infraestrutura.py)
    from app import srag
    monkeypatch.setattr(srag, "http_get", sem_arquivo)             # SIVEP-Gripe so com fake (test_srag.py)
    monkeypatch.setattr(srag, "_abrir", sem_arquivo)
    from app import cabos, gps
    monkeypatch.setattr(gps, "_avioes", sem_arquivo)               # interferencia de GPS so com fake (test_gps.py)
    monkeypatch.setattr(cabos, "get_json", sem_arquivo)            # cabos submarinos so com fake (test_gps.py)
    from app import conectividade
    get_json_real = conectividade.get_json

    def sem_noaa(url, *a, **k):
        if "swpc.noaa.gov" in url:
            raise ConnectionError("teste sem rede: simule conectividade.get_json ou conectividade.espaco")
        return get_json_real(url, *a, **k)
    monkeypatch.setattr(conectividade, "get_json", sem_noaa)   # clima espacial so com fake (test_riscos_saude.py)
    from app import radar
    monkeypatch.setattr(radar, "CLOUDFLARE_RADAR_TOKEN", "")   # Radar inativo nos testes (test_radar.py simula)
    cache.limpar()   # memoria limpa; o disco (memoria.db) ja e um arquivo novo por teste (DB_PATH temporario)
    yield
    cache.limpar()


@pytest.fixture
def con_vazia():
    con = sqlite3.connect(":memory:")
    con.execute("CREATE TABLE leituras(ts TEXT, vetor TEXT, nivel INTEGER, resumo TEXT, dados TEXT)")
    yield con
    con.close()
