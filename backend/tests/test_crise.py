import pytest
from fastapi.testclient import TestClient

from app import config, crise
from app.api import Monitor, create_app

FORTALEZA = (-3.72, -38.54)


@pytest.fixture(autouse=True)
def rua_sem_rede(monkeypatch):
    """A parte do Modo Rua tem testes proprios (test_rua.py); aqui ela nao consulta IODA nem Overpass."""
    monkeypatch.setattr(crise.rua, "montar", lambda la, lo: {"casa": {"lat": la, "lon": lo}, "diagnostico": None, "pontos": None})


def test_cifrar_e_decifrar_ida_e_volta():
    dados = {"lugar": "Fortaleza (CE)", "acentos": "ção ñ €", "n": [1, 2]}
    p = crise.cifrar(dados, "senha-forte-123", iteracoes=1000)
    assert set(p) == {"v", "kdf", "iter", "sal", "iv", "dados"} and p["kdf"] == "PBKDF2-SHA256" and p["iter"] == 1000
    assert "Fortaleza" not in str(p)                                         # nada legivel no pacote
    assert crise.decifrar(p, "senha-forte-123") == dados
    with pytest.raises(Exception):
        crise.decifrar(p, "senha-errada-123")                                # GCM recusa: senha errada nao mostra nada
    assert crise.cifrar(dados, "senha-forte-123", iteracoes=1000)["sal"] != p["sal"]   # sal e iv novos a cada vez
    with pytest.raises(ValueError, match="12 caracteres"):
        crise.cifrar(dados, "curta")


def test_sal_da_instalacao_e_estavel_e_o_iv_muda():
    s1 = crise.sal_da_instalacao()
    assert len(s1) == 16 and crise.sal_da_instalacao() == s1                    # guardado ao lado do banco (temporario)
    a = crise.cifrar({"x": 1}, "senha-forte-123", iteracoes=1000, sal=s1)
    b = crise.cifrar({"x": 1}, "senha-forte-123", iteracoes=1000, sal=s1)
    assert a["sal"] == b["sal"] and a["iv"] != b["iv"] and a["dados"] != b["dados"]


def test_tabela_de_emergencia_bem_formada():
    """Cada pais com codigo ISO de 2 letras, nomes preenchidos e numeros so com digitos (e espacos); UE inteira no 112."""
    import re
    for pais, lista in crise.EMERGENCIA.items():
        assert re.fullmatch(r"[A-Z]{2}", pais) and lista, pais
        for nome, numero in lista:
            assert nome.strip() and re.fullmatch(r"\d[\d ]*", numero), (pais, nome, numero)
        assert len({n for _, n in lista}) == len(lista), pais          # sem numero repetido no mesmo pais
    ue = ("AT", "BE", "BG", "HR", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HU", "IE", "IT", "LT", "LU", "LV",
          "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK")
    assert all(any(n == "112" for _, n in crise.EMERGENCIA[p]) for p in ue)
    assert crise.EMERGENCIA["EC"] == [("Emergências (ECU 911)", "911")]   # 101/102/131 desativados no Equador
    assert [n for _, n in crise.EMERGENCIA["CL"]] == ["131", "133", "132"]


def test_montar_isola_falhas_e_traz_emergencia(monkeypatch):
    def cai(*a, **k):
        raise TimeoutError()
    for mod in (crise.avisos, crise.tempo, crise.saude, crise.riscos, crise.mar, crise.infraestrutura, crise.noticias):
        monkeypatch.setattr(mod, "para_ponto", cai)
    monkeypatch.setattr(crise.infraestrutura, "servicos_ponto", lambda la, lo: {"pendente": True})
    monkeypatch.setattr(crise.local, "nome_municipio", lambda c: {"nome": "Fortaleza", "uf": "CE", "uf_nome": "Ceará"})
    r = crise.montar(lat=FORTALEZA[0], lon=FORTALEZA[1])
    assert r["lugar"] == "Fortaleza (CE)" and r["ponto"] == {"lat": -3.72, "lon": -38.54}
    assert r["tempo"] == {"erro": "indisponível (TimeoutError)"} and r["avisos"]["erro"].startswith("indisponível")
    assert r["tempo"] == {"erro": "indisponível (TimeoutError)"} and r["infraestrutura"]["erro"].startswith("indisponível")
    assert r["servicos"]["pendente"] is True and r["geral"] is None      # sem estado e sem cards: sem nivel
    assert {"nome": "SAMU", "numero": "192"} in r["emergencia"] and {"nome": "Defesa Civil", "numero": "199"} in r["emergencia"]
    assert crise.montar(lat=38.72, lon=-9.14)["emergencia"][0] == {"nome": "Emergência", "numero": "112"}   # Lisboa
    assert r["pais"] == "BR"                                                    # Modo Rua: numeros do pais onde a pessoa esta
    assert r["emergencia_paises"]["US"] == [{"nome": "Emergências", "numero": "911"}]
    assert {"nome": "SAMU", "numero": "192"} in r["emergencia_paises"]["BR"]


def test_rota_exige_senha_e_devolve_pacote(monkeypatch):
    monkeypatch.setattr(crise, "montar", lambda estado=None: {"ok": True})
    monkeypatch.setattr(config, "CRISE_ITERACOES", 1000)
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    monkeypatch.setattr(config, "CRISE_SENHA", "")
    assert c.get("/api/relatorio-crise").status_code == 503
    monkeypatch.setattr(config, "CRISE_SENHA", "senha-forte-123")
    p = c.get("/api/relatorio-crise").json()
    assert crise.decifrar(p, "senha-forte-123") == {"ok": True}


def test_geral_sem_estado_usa_o_maior_nivel_dos_cards(monkeypatch):
    monkeypatch.setattr(crise, "_tempo", lambda la, lo: {"nivel": 0, "motivos": []})
    monkeypatch.setattr(crise, "_saude", lambda la, lo: {"nivel": 1, "motivos": ["calor alto"]})
    for f in ("_avisos", "_riscos", "_mar", "_infra", "_noticias", "_servicos"):
        monkeypatch.setattr(crise, f, lambda la, lo: None)
    assert crise.montar(lat=FORTALEZA[0], lon=FORTALEZA[1])["geral"] == 1


def test_pacote_leva_o_que_o_modo_rua_cruza_adiante(monkeypatch):
    """Avisos que comecam depois (so os que atingem a casa), sensacao/UV/codigo por dia e o nivel numerico da dengue."""
    aviso = lambda ev, atinge: {"evento": ev, "severidade": "Perigo", "grau": 2, "inicio": "2026-11-14T12:00:00Z",
                                "fim": "2026-11-15T12:00:00Z", "riscos": ["Alagamentos."], "instrucoes": [], "atinge": atinge}
    monkeypatch.setattr(crise.avisos, "para_ponto", lambda la, lo: {"cobertura": True, "fonte": "INMET", "ativos": [],
        "proximos": [aviso("Chuvas Intensas", True), aviso("Vendaval", False)]})
    a = crise._avisos(*FORTALEZA)
    assert [x["evento"] for x in a["proximos"]] == ["Chuvas Intensas"] and a["ativos"] == []
    assert "atinge" not in a["proximos"][0] and a["proximos"][0]["riscos"] == ["Alagamentos."]

    dia = {"dia": "2026-11-14", "condicao": "Chuva", "codigo": 63, "min": 24, "max": 31, "sensacao_max": 42, "chuva": 55,
           "chuva_prob": 90, "rajada": 50, "uv_max": 11, "neve": 0}
    monkeypatch.setattr(crise.tempo, "para_ponto", lambda la, lo: {"nivel": 1, "motivos": [], "agora": {"temp": 29, "sensacao": 33,
        "condicao": "Nublado"}, "dias": [dia]})
    monkeypatch.setattr(crise.tempo, "resumo", lambda t: "29 °C")
    assert crise._tempo(*FORTALEZA)["dias"] == [{k: v for k, v in dia.items() if k != "neve"}]
