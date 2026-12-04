"""Busca de lugares ("ver outro lugar"): Nominatim simulado, cache por texto, limites e falhas."""
from fastapi.testclient import TestClient

from app import lugares
from app.api import Monitor, create_app

RESPOSTA = [
    {"lat": "-8.0584933", "lon": "-34.8848193", "name": "Recife", "display_name": "Recife, Região Metropolitana do Recife, Pernambuco, Brasil",
     "addresstype": "city", "address": {"city": "Recife", "state": "Pernambuco", "country": "Brasil"}},
    {"lat": "38.7077507", "lon": "-9.1365919", "name": "Lisboa", "display_name": "Lisboa, Portugal", "addresstype": "city",
     "address": {"city": "Lisboa", "country": "Portugal"}},
    {"lat": "x", "lon": "1"},                                    # sem coordenada valida: sai
]


def test_ler_monta_nome_curto():
    r = lugares.ler(RESPOSTA)
    assert [x["nome"] for x in r] == ["Recife, Pernambuco, Brasil", "Lisboa, Portugal"]
    assert r[0]["lat"] == -8.05849 and r[0]["tipo"] == "city"
    assert lugares.ler({"erro": 1}) == []
    assert len(lugares.ler([RESPOSTA[0], {**RESPOSTA[0], "addresstype": "municipality"}])) == 1   # mesmo nome: um so


def test_busca_com_cache_e_limites(monkeypatch):
    urls = []
    monkeypatch.setattr(lugares, "get_json", lambda u: urls.append(u) or RESPOSTA)
    monkeypatch.setattr(lugares, "_respeitar_limite", lambda: None)
    assert lugares.buscar("  Recife ")[0]["nome"] == "Recife, Pernambuco, Brasil"
    assert "q=Recife" in urls[0] and "lat=" not in urls[0]      # so o texto sai do servidor
    lugares.buscar("RECIFE")                                     # mesmo texto normalizado: cache
    assert len(urls) == 1
    for ruim in ("", "a", "x" * 121):
        try:
            lugares.buscar(ruim)
            assert False, ruim
        except ValueError:
            pass


def test_rota(monkeypatch):
    monkeypatch.setattr(lugares, "_respeitar_limite", lambda: None)
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    monkeypatch.setattr(lugares, "get_json", lambda u: RESPOSTA)
    j = c.get("/api/buscar-lugar", params={"q": "Lisboa"}).json()
    assert j["lugares"][1]["nome"] == "Lisboa, Portugal"
    assert c.get("/api/buscar-lugar", params={"q": "a"}).status_code == 422

    def cai(u):
        raise TimeoutError()
    monkeypatch.setattr(lugares, "get_json", cai)
    assert c.get("/api/buscar-lugar", params={"q": "Lugar Novo"}).status_code == 503


def test_limite_de_1_por_segundo(monkeypatch):
    dormiu = []
    monkeypatch.setattr(lugares.time, "sleep", lambda s: dormiu.append(s))
    lugares._ultima[0] = lugares.time.monotonic()
    lugares._respeitar_limite()
    assert dormiu and 0 < dormiu[0] <= 1.0


VIACEP = {"cep": "50030-230", "logradouro": "Rua do Bom Jesus", "bairro": "Recife", "localidade": "Recife", "uf": "PE"}
RUA = [{"lat": "-8.0631", "lon": "-34.8711", "name": "Rua do Bom Jesus", "addresstype": "road",
        "address": {"road": "Rua do Bom Jesus", "city": "Recife", "state": "Pernambuco", "country": "Brasil"}}]
BAIRRO = [{"lat": "-8.0620", "lon": "-34.8720", "name": "Recife", "addresstype": "suburb", "address": {"city": "Recife"}}]


def test_cep_do_texto():
    assert lugares.cep_do_texto("50030-230") == ("50030230", None)
    assert lugares.cep_do_texto(" CEP 50030230 ") == ("50030230", None)
    assert lugares.cep_do_texto("50030-230, 123") == ("50030230", "123")
    assert lugares.cep_do_texto("50030.230 nº 45a") == ("50030230", "45a")
    for nao in ("Recife", "5003023", "Rua 50030-230", "500302301"):
        assert lugares.cep_do_texto(nao) is None, nao


def _simular(monkeypatch, viacep=VIACEP, rua=RUA, rua_numero=(), bairro=BAIRRO):
    urls = []

    def get(u):
        urls.append(u)
        if "viacep.com.br" in u:
            return viacep
        if "street=" in u:
            return list(rua_numero) if "street=123+" in u else rua
        return bairro
    monkeypatch.setattr(lugares, "get_json", get)
    monkeypatch.setattr(lugares, "_respeitar_limite", lambda: None)
    return urls


def test_cep_da_rua_e_bairro_com_nomes_do_viacep(monkeypatch):
    urls = _simular(monkeypatch)
    r = lugares.buscar("50030-230, 123")
    assert [x["tipo"] for x in r] == ["cep-rua", "cep-bairro"]
    assert r[0]["nome"] == "Rua do Bom Jesus, 123, Recife, Recife-PE" and r[0]["lat"] == -8.0631
    assert r[1]["nome"] == "Recife, Recife-PE (centro do bairro)"
    assert urls[0] == "https://viacep.com.br/ws/50030230/json/"
    assert any("street=123+Rua+do+Bom+Jesus" in u and "countrycodes=br" in u for u in urls)   # tenta com numero...
    assert any("street=Rua+do+Bom+Jesus&" in u for u in urls)                                   # ...e sem, se o OSM nao tem
    n = len(urls)
    lugares.buscar("CEP 50030230 123")                                                         # tudo em cache
    assert len(urls) == n


def test_cep_inexistente_ou_viacep_fora_cai_na_busca_comum(monkeypatch):
    urls = _simular(monkeypatch, viacep={"erro": "true"}, bairro=RESPOSTA)
    assert lugares.buscar("99999-999")[0]["nome"] == "Recife, Pernambuco, Brasil"
    assert "q=99999-999" in urls[-1]

    def cai(u):
        if "viacep" in u:
            raise TimeoutError()
        return RESPOSTA
    monkeypatch.setattr(lugares, "get_json", cai)
    assert lugares.buscar("88888-888")[0]["nome"] == "Recife, Pernambuco, Brasil"


def test_cep_geral_de_cidade_pequena(monkeypatch):
    _simular(monkeypatch, viacep={"logradouro": "", "bairro": "", "localidade": "Cidadezinha", "uf": "PI"}, bairro=BAIRRO)
    r = lugares.buscar("64000-000")
    assert [(x["nome"], x["tipo"]) for x in r] == [("Cidadezinha-PI (centro da cidade)", "cep-cidade")]


def _rua(lat, lon, bairro, cep):
    return {"lat": str(lat), "lon": str(lon), "display_name": f"Rua 10, {bairro}, Cidade, UF, {cep}, Brasil",
            "address": {"road": "Rua 10", "suburb": bairro, "city": "Cidade", "postcode": cep}}


HOMONIMAS = [_rua(-3.836, -38.524, "Bairro Longe", "99999-430"), _rua(-3.7717, -38.6139, "Conjunto A", "99999-001"),
             _rua(-3.7722, -38.6133, "Conjunto A", "99999-002")]
CONJUNTO = [{"lat": "-3.7715", "lon": "-38.6093", "name": "Conjunto A", "addresstype": "suburb", "address": {"city": "Cidade"}}]
VIACEP_CONJ = {"logradouro": "Rua 10", "bairro": "Conjunto A", "localidade": "Cidade", "uf": "UF"}


def test_rua_homonima_na_mesma_cidade_vence_o_mesmo_cep(monkeypatch):
    _simular(monkeypatch, viacep=VIACEP_CONJ, rua=HOMONIMAS, bairro=CONJUNTO)
    r = lugares.buscar("99999-001")
    assert (r[0]["tipo"], r[0]["lat"], r[0]["lon"]) == ("cep-rua", -3.7717, -38.6139)   # nao a primeira (outro bairro)
    assert "postcode" not in r[0] and "bairros" not in r[0]                           # so o que o painel usa sai na API


def test_escolher_por_bairro_depois_por_distancia():
    sem_cep = [{**x, "cep": ""} for x in lugares.enderecos(HOMONIMAS)]
    assert lugares.escolher(sem_cep, "99999-003", "Conjunto A")["lat"] == -3.7717      # mesmo bairro do ViaCEP
    sem_bairro = [{**x, "bairros": [], "texto": ""} for x in sem_cep]
    centro = {"lat": -3.7715, "lon": -38.6093}
    assert lugares.escolher(sem_bairro, "", "Outro", centro)["lat"] == -3.7722         # o mais perto do centro do bairro
    assert lugares.escolher(sem_bairro, "", "Outro") is None                           # varias e nada para desempatar
    assert lugares.escolher(sem_bairro[:1], "", "Outro")["lat"] == -3.836              # uma so: fica
    assert lugares.escolher([], "1", "x") is None
