"""Vigia na nuvem (R2): diagnostico gerado fora de casa, cifrado com a senha e o sal da casa."""
import base64
import json
from datetime import datetime, timedelta, timezone

import pytest

from app import config, crise, rua, vigia

AGORA = datetime(2026, 11, 13, 12, 0, tzinfo=timezone.utc)
SAL = base64.b64encode(bytes(range(16))).decode()


@pytest.fixture
def fontes(monkeypatch):
    monkeypatch.setattr(vigia.infraestrutura, "energia", lambda la, lo: {"cobertura": True, "queda": 2, "area_nome": "Nordeste",
                                                                         "razao_pct": 41, "ultimo": AGORA - timedelta(minutes=15)})
    monkeypatch.setattr(vigia.conectividade, "regional_para", lambda la, lo: {"regional": [{"nome": "Ceará", "estado": "queda"}]})
    monkeypatch.setattr(vigia.avisos, "para_ponto", lambda la, lo: {"fonte": "INMET", "ativos": [
        {"evento": "Tempestade", "severidade": "Perigo", "grau": 2, "atinge": True},
        {"evento": "Longe", "severidade": "Perigo", "grau": 2, "atinge": False}]})

    def cai(*a, **k):
        raise TimeoutError()
    monkeypatch.setattr(vigia.noticias, "cidade", cai)              # fonte fora: so desliga a propria parte
    monkeypatch.setattr(vigia.tempo, "para_ponto", lambda la, lo: {"serie": []})


def test_montar_cruza_fontes_e_isola_falha(fontes):
    r = vigia.montar(-3.72, -38.54, agora=AGORA)
    d = r["diagnostico"]
    assert r["origem"] == "vigia" and r["gerado"] == AGORA.isoformat()
    assert d["situacao"] == "apagao_regional" and d["fontes_fora"] == ["notícias da cidade"]
    assert [i["tipo"] for i in d["itens"]] == ["energia", "aviso", "internet"]     # so o aviso que atinge a casa
    assert d["itens"][1]["fonte"] == "INMET"


def test_principal_grava_vigia_cifrado_com_o_sal_da_casa(fontes, monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("CASA_LAT", "-3.7171")
    monkeypatch.setenv("CASA_LON", "-38.5359")
    monkeypatch.setenv("CRISE_SAL", SAL)
    monkeypatch.setattr(config, "CRISE_SENHA", "senha-forte-do-teste")
    monkeypatch.setattr(config, "CRISE_ITERACOES", 1000)
    assert vigia.principal(["--saida", str(tmp_path / "site")]) == 0
    conteudo = (tmp_path / "site" / "vigia.bin").read_bytes()
    assert conteudo[:4] == b"SNT2" and conteudo[8:24] == bytes(range(16))   # mesmo sal: o celular reaproveita a chave
    assert b"Nordeste" not in conteudo
    assert crise.decifrar_v2(conteudo, "senha-forte-do-teste")["diagnostico"]["situacao"] == "apagao_regional"
    saida = capsys.readouterr().out
    assert "situacao=apagao_regional" in saida and "-3.7" not in saida   # log sem coordenadas


def test_principal_sem_configuracao(monkeypatch, tmp_path):
    monkeypatch.delenv("CASA_LAT", raising=False)
    assert vigia.principal(["--saida", str(tmp_path)]) == 2
    with pytest.raises(SystemExit):
        vigia.principal([])                                          # sem --saida nem --publicar
    monkeypatch.setenv("CASA_LAT", "-3.7")
    monkeypatch.setenv("CASA_LON", "-38.5")
    monkeypatch.setattr(config, "CRISE_SENHA", "")
    assert vigia.principal(["--saida", str(tmp_path)]) == 2


def test_crise_sal_do_ambiente(monkeypatch):
    monkeypatch.setenv("CRISE_SAL", SAL)
    assert crise.sal_da_instalacao() == bytes(range(16))
    monkeypatch.setenv("CRISE_SAL", base64.b64encode(b"curto").decode())
    with pytest.raises(ValueError, match="16 bytes"):
        crise.sal_da_instalacao()


def test_endereco_do_vigia_no_pacote(monkeypatch):
    for nome in ("infraestrutura", "avisos", "noticias", "tempo", "conectividade"):
        mod = getattr(rua, nome)
        for f in ("para_ponto", "regional_para"):
            if hasattr(mod, f):
                monkeypatch.setattr(mod, f, lambda *a, **k: None)
    monkeypatch.setattr(rua, "pontos", lambda la, lo: {"lista": []})
    monkeypatch.setattr(rua, "VIGIA_SITE", "sentinela-vigia")
    assert rua.montar(-3.72, -38.54)["vigia_url"] == "https://sentinela-vigia.web.app/vigia.bin"
    monkeypatch.setattr(rua, "VIGIA_SITE", "")
    assert rua.montar(-3.72, -38.54)["vigia_url"] is None


def test_publicar_pela_api_rest(fontes, monkeypatch, capsys):
    monkeypatch.setenv("CASA_LAT", "-3.7171")
    monkeypatch.setenv("CASA_LON", "-38.5359")
    monkeypatch.setenv("CRISE_SAL", SAL)
    monkeypatch.setenv("VIGIA_SITE", "sentinela-vigia")
    monkeypatch.setenv("FIREBASE_SA_JSON", json.dumps({"client_email": "x@y"}))
    monkeypatch.setattr(config, "CRISE_SENHA", "senha-forte-do-teste")
    monkeypatch.setattr(config, "CRISE_ITERACOES", 1000)
    chamadas = []
    monkeypatch.setattr(vigia.firebase_hosting, "publicar",
                        lambda site, arquivos, sa, cab: chamadas.append((site, list(arquivos), sa, cab)) or {"enviados": 1, "bytes_enviados": 500})
    assert vigia.principal(["--publicar"]) == 0
    site, nomes, sa, cab = chamadas[0]
    assert (site, nomes, sa["client_email"]) == ("sentinela-vigia", ["/vigia.bin"], "x@y")
    assert cab[0]["headers"]["Access-Control-Allow-Origin"] == "*"
    assert "publicado (1 arquivo(s), 500 bytes enviados)" in capsys.readouterr().out
    monkeypatch.setenv("VIGIA_SITE", "Site Invalido!")
    assert vigia.principal(["--publicar"]) == 2
