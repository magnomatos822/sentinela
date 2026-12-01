import time
import urllib.error

import pytest
from fastapi.testclient import TestClient

from app import aeronaves as av
from app.api import Monitor, create_app
from app.config import CASA_LAT, CASA_LON

GRU = {"iata": "GRU", "icao": "SBGR", "location": "São Paulo", "lat": -23.436, "lon": -46.473}
FOR = {"iata": "FOR", "icao": "SBFZ", "location": "Fortaleza", "lat": -3.776, "lon": -38.533}
REC = {"iata": "REC", "icao": "SBRF", "location": "Recife", "lat": -8.126, "lon": -34.923}


@pytest.fixture(autouse=True)
def caches_limpos():
    av._cache_vivo.clear()
    av._cache_rota.clear()


class Falsa:
    """get_json falso: responde por trecho da URL e registra as chamadas."""

    def __init__(self, rotas=None, ac=None):
        self.rotas, self.ac, self.urls = rotas or {}, ac or [], []

    def __call__(self, u, timeout=None):
        self.urls.append(u)
        if "/routes/" in u:
            cs = u.rsplit("/", 1)[1][:-5]
            r = self.rotas.get(cs)
            if isinstance(r, Exception):
                raise r
            if r is None:
                raise urllib.error.HTTPError(u, 404, "Not Found", {}, None)
            return {"_airports": r}
        return {"ac": self.ac}


def test_rumo_e_desvio():
    assert av.rumo_graus(0, 0, 1, 0) == pytest.approx(0, abs=1e-6)
    assert av.rumo_graus(0, 0, 0, 1) == pytest.approx(90, abs=1e-6)
    assert av.rumo_graus(0, 0, -1, 0) == pytest.approx(180, abs=1e-6)
    assert av.desvio(350, 10) == 20 and av.desvio(10, 350) == 20 and av.desvio(0, 180) == 180


def test_rota_crua_cache_e_indicativo_invalido(monkeypatch):
    f = Falsa(rotas={"TAM3506": [GRU, FOR]})
    monkeypatch.setattr(av, "get_json", f)
    r = av.rota_crua("TAM3506")
    assert [a["iata"] for a in r] == ["GRU", "FOR"] and r[1]["cidade"] == "Fortaleza"
    assert av.rota_crua("TAM3506") == r and len(f.urls) == 1  # cache
    assert f.urls[0] == "https://vrs-standing-data.adsb.lol/routes/TA/TAM3506.json"
    assert av.rota_crua("../x") is None and av.rota_crua("ab") is None and len(f.urls) == 1


def test_rota_crua_404_guarda_6h_e_falha_de_rede_5min(monkeypatch):
    f = Falsa(rotas={"XAPET": None, "GLO1": OSError("rede")})
    monkeypatch.setattr(av, "get_json", f)
    agora = time.monotonic()
    assert av.rota_crua("XAPET") is None and av.rota_crua("GLO1") is None
    assert av._cache_rota["XAPET"][0] - agora == pytest.approx(av.ROTAS_TTL_S, abs=5)
    assert av._cache_rota["GLO1"][0] - agora == pytest.approx(av.ROTA_FALHA_TTL_S, abs=5)


def test_rota_plausivel():
    aps = [{**GRU, "cidade": ""}, {**FOR, "cidade": ""}]
    ao_norte = av.montar_rota(aps, -5.0, -39.0, 20)    # ao sul de FOR, indo para o norte
    assert ao_norte["destino"]["iata"] == "FOR" and ao_norte["plausivel"] is True
    assert av.montar_rota(aps, -5.0, -39.0, 200)["plausivel"] is False
    assert av.montar_rota(aps, -5.0, -39.0, None)["plausivel"] is None
    assert av.montar_rota(aps, -3.80, -38.55, 270)["plausivel"] is True  # a menos de 15 km: pousando
    assert av.montar_rota(None, 0, 0, 0) is None


def test_rota_em_aproximacao_baixa_e_perto_do_destino():
    aps = [{**GRU, "cidade": ""}, {**FOR, "cidade": ""}]
    # caso real: TAM3506 a ~20 km de FOR, a 3650 ft, rumo 25 (manobrando) -> plausivel
    assert av.montar_rota(aps, -3.79, -38.71, 25, 3650)["plausivel"] is True
    # mesmo lugar e rumo, mas em cruzeiro: nao e aproximacao, vale o rumo
    assert av.montar_rota(aps, -3.79, -38.71, 200, 35000)["plausivel"] is False
    # baixo mas longe (60 km): vale o rumo
    assert av.montar_rota(aps, -4.30, -38.53, 180, 5000)["plausivel"] is False
    # altitude desconhecida ou "ground" nao conta como aproximacao fora dos 15 km
    assert av.montar_rota(aps, -3.79, -38.71, 200, None)["plausivel"] is False
    assert av.montar_rota(aps, -3.79, -38.71, 200, "ground")["plausivel"] is False


def test_rota_com_escala_escolhe_o_trecho():
    aps = [GRU, FOR, REC]
    o, d = av.escolher_trecho(aps, -12.0, -42.0)   # entre GRU e FOR
    assert (o["iata"], d["iata"]) == ("GRU", "FOR")
    o, d = av.escolher_trecho(aps, -6.0, -36.5)    # entre FOR e REC
    assert (o["iata"], d["iata"]) == ("FOR", "REC")


def test_listar_raio_ordem_rota_e_cache(monkeypatch):
    ac = [
        {"hex": "a", "flight": "TAM3506 ", "lat": CASA_LAT - 0.2, "lon": CASA_LON, "track": 0, "gs": 300,
         "alt_baro": 5000, "t": "A320", "r": "PR-XYZ", "baro_rate": -800},
        {"hex": "b", "flight": "XAPET", "lat": CASA_LAT + 0.05, "lon": CASA_LON, "track": 131, "alt_baro": 45000},
        {"hex": "c", "flight": "LONGE", "lat": CASA_LAT + 2, "lon": CASA_LON},
        {"hex": "d", "alt_baro": 3000},                                   # sem posicao
        {"hex": "e", "lat": CASA_LAT, "lon": CASA_LON + 0.1, "squawk": "7700", "alt_baro": "ground"},
    ]
    f = Falsa(rotas={"TAM3506": [GRU, FOR]}, ac=ac)
    monkeypatch.setattr(av, "get_json", f)
    r = av.listar(-3.717123, -38.535987, 50)
    assert [x["id"] for x in r["ac"]] == ["XAPET", "e", "TAM3506"]
    assert "Pinto Martins" in r["aeroporto"]["nome"]  # referencia do ponto, nao fixa
    assert "https://api.adsb.lol/v2/point/-3.72/-38.54/28" in f.urls  # arredondado; 50 km = 27 nm + 1
    tam = r["ac"][2]
    assert tam["rota"]["destino"]["iata"] == "FOR" and tam["rota"]["plausivel"] is True
    assert (tam["matricula"], tam["vs"], tam["tipo"]) == ("PR-XYZ", -800, "A320")
    assert r["ac"][0]["rota"] is None and r["ac"][1]["emerg"] is True
    n = len(f.urls)
    av.listar(-3.717123, -38.535987, 50)
    assert len(f.urls) == n  # ao vivo e rotas vieram do cache


def test_listar_segue_com_adsb_fi_quando_adsb_lol_estoura_o_tempo(monkeypatch):
    chamadas = {}

    def falsa(u, timeout=None):
        chamadas[u] = timeout
        if "adsb.lol/v2" in u:
            raise urllib.error.URLError(TimeoutError("_ssl.c:1018: The handshake operation timed out"))
        return {"aircraft": [{"hex": "x", "lat": CASA_LAT, "lon": CASA_LON}]}

    monkeypatch.setattr(av, "get_json", falsa)
    r = av.listar(-3.717123, -38.535987, 50)
    assert [a["id"] for a in r["ac"]] == ["x"]
    assert (r["fontes"], r["falhas"]) == (["adsb.fi"], ["adsb.lol: tempo esgotado"])  # o radar mostra isso
    assert av.listar(-3.717123, -38.535987, 50)["fontes"] == ["adsb.fi"]  # do cache, com as fontes
    assert chamadas["https://api.adsb.lol/v2/point/-3.72/-38.54/28"] == av.ADSB_TIMEOUT_PRINCIPAL
    # arredondado, no formato da adsb.fi
    assert chamadas["https://opendata.adsb.fi/api/v2/lat/-3.72/lon/-38.54/dist/28"] == av.TIMEOUT


def test_unir_pelo_hex_fica_com_a_posicao_mais_recente():
    lol = [{"hex": "E49889", "lat": 1, "seen_pos": 5}, {"hex": "aaa111", "lat": 2}, {"lat": 9}]
    fi = [{"hex": "e49889", "lat": 3, "seen_pos": 0.1}, {"hex": "aaa111", "lat": 4, "seen": 1},
          {"hex": "bbb222", "lat": 5}, {"hex": "", "lat": 8}]
    r = av.unir([lol, fi])
    por = {a.get("hex", "").lower(): a["lat"] for a in r if a.get("hex")}
    assert por == {"e49889": 3, "aaa111": 4, "bbb222": 5}  # sem idade conta como a mais velha
    assert sorted(a["lat"] for a in r if not a.get("hex")) == [8, 9]  # sem hex nao casa: entram as duas
    assert len(r) == 5


def test_baixar_junta_as_redes_e_avisa_a_que_falhou(monkeypatch):
    def ambas(u, timeout=None):
        if "adsb.lol" in u:
            return {"ac": [{"hex": "a"}, {"hex": "b"}]}
        return {"aircraft": [{"hex": "b"}, {"hex": "c"}]}

    monkeypatch.setattr(av, "get_json", ambas)
    ac, fontes, falhas = av.baixar(1.234, 5.678, 100)
    assert sorted(a["hex"] for a in ac) == ["a", "b", "c"] and fontes == ["adsb.lol", "adsb.fi"] and falhas == []

    def so_lol(u, timeout=None):
        if "adsb.fi" in u:
            raise urllib.error.HTTPError(u, 429, "Too Many Requests", {}, None)
        return {"ac": [{"hex": "a"}]}

    monkeypatch.setattr(av, "get_json", so_lol)
    assert av.baixar(1.234, 5.678, 100) == ([{"hex": "a"}], ["adsb.lol"], ["adsb.fi: HTTP 429"])


def test_listar_erro_traz_o_motivo_de_cada_fonte(monkeypatch):
    def falsa(u, timeout=None):
        if "adsb.lol" in u:
            raise urllib.error.URLError(TimeoutError("handshake"))
        raise urllib.error.HTTPError(u, 403, "Forbidden", {}, None)

    monkeypatch.setattr(av, "get_json", falsa)
    with pytest.raises(RuntimeError) as erro:
        av.listar(CASA_LAT, CASA_LON, 50)
    assert str(erro.value) == "adsb.lol: tempo esgotado; adsb.fi: HTTP 403"


def test_motivo_curto():
    assert av._motivo(TimeoutError("timed out")) == "tempo esgotado"
    assert av._motivo(urllib.error.URLError(ConnectionRefusedError())) == "ConnectionRefusedError"
    assert av._motivo(urllib.error.URLError("nome nao resolvido")) == "nome nao resolvido"
    assert av._motivo(ValueError("json")) == "ValueError"


def test_aeroporto_proximo_segue_o_ponto():
    perto = av.aeroporto_proximo(CASA_LAT, CASA_LON)
    assert "Pinto Martins" in perto["nome"] and perto["nome"].endswith("(FOR)")
    sp = av.aeroporto_proximo(-23.436, -46.473)
    assert sp["nome"] != perto["nome"] and av.dist_km(-23.436, -46.473, sp["lat"], sp["lon"]) < 5
    assert "Heathrow" in av.aeroporto_proximo(51.47, -0.45)["nome"]  # dataset global


def test_api_aeronaves(monkeypatch):
    chamadas = []
    monkeypatch.setattr(av, "listar", lambda lat, lon, raio: chamadas.append((lat, lon, raio)) or
                        {"hora": "2026-11-17T13:00:00+00:00", "centro": {"lat": lat, "lon": lon}, "raio_km": raio,
                         "aeroporto": av.aeroporto_proximo(lat, lon), "ac": []})
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/aeronaves").json()
    assert chamadas[-1] == (CASA_LAT, CASA_LON, 50) and "Pinto Martins" in j["aeroporto"]["nome"]
    assert (j["fontes"], j["falhas"]) == ([], [])  # campos novos com padrao: resposta sem eles continua valida
    assert c.get("/api/aeronaves?lat=-3.8&lon=-38.6&raio_km=30").status_code == 200
    assert chamadas[-1] == (-3.8, -38.6, 30)
    assert c.get("/api/aeronaves?raio_km=500").status_code == 422
    assert c.get("/api/aeronaves?lat=95").status_code == 422

    def quebra(*a):
        raise OSError("fora")
    monkeypatch.setattr(av, "listar", quebra)
    r = c.get("/api/aeronaves")
    assert r.status_code == 502 and r.json()["detail"] == "fonte ADS-B indisponível (OSError)"
