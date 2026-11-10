import pytest
from fastapi.testclient import TestClient

from app import local
from app.api import Monitor, create_app
from app.config import CASA_LAT, CASA_LON


@pytest.mark.parametrize("lat,lon,codigo", [
    (-3.7171, -38.5359, "BR"),   # Fortaleza
    (-3.738, -38.44, "BR"),      # Praia do Futuro: litoral
    (38.72, -9.14, "PT"), (40.71, -74.0, "US"), (35.68, 139.69, "JP"), (48.86, 2.35, "FR"),
    (59.91, 10.75, "NO"),        # Noruega e Franca nao tem ISO_A2 no Natural Earth: vem do ISO_A2_EH
    (-29.6, 28.2, "LS"),         # Lesoto: enclave (buraco no poligono da Africa do Sul)
    (-33.87, 151.21, "AU"),
])
def test_pais(lat, lon, codigo):
    assert local.pais(lat, lon)["codigo"] == codigo


def test_oceano_sem_pais():
    assert local.pais(0, -30) is None


def test_poligono_com_buraco():
    quadrado = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    buraco = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]
    assert local.dentro_poligono(2, 2, [quadrado, buraco])
    assert not local.dentro_poligono(5, 5, [quadrado, buraco])
    assert not local.dentro_poligono(11, 5, [quadrado])


def test_api_local():
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/local").json()
    assert (j["lat"], j["lon"], j["fonte"], j["pais"]["codigo"]) == (CASA_LAT, CASA_LON, "padrao", "BR")
    j = c.get("/api/local?lat=38.72&lon=-9.14").json()
    assert j["fonte"] == "usuario" and j["pais"] == {"codigo": "PT", "nome": "Portugal"}
    assert c.get("/api/local?lat=0&lon=-30").json()["pais"] is None
    assert c.get("/api/local?lat=95&lon=0").status_code == 422
    assert c.get("/api/local?lat=10").json()["fonte"] == "padrao"  # so lat: usa a reserva
