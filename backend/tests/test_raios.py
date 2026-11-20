"""Tempestade se aproximando (app/raios.py): leitura GLM, celulas, trilhas, chegada, nivel, vigia e a rota."""
import io
import math
from datetime import datetime, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app import raios
from app.api import Monitor, create_app
from app.config import AMARELO, LARANJA, VERDE, VERMELHO

FIXTURE = next((Path(__file__).parent / "fixtures" / "glm").glob("*.nc"))
FORTALEZA = (-3.72, -38.54)
AGORA = 1_795_000_000.0


def deslocar(p, leste_km, norte_km):
    return (p[0] + norte_km / 110.57, p[1] + leste_km / (111.32 * math.cos(math.radians(p[0]))))


def celula(centro, t, n=30, espalho_km=4):
    """n raios em volta do centro, no instante t."""
    saida = []
    for i in range(n):
        ang = 2 * math.pi * i / n
        p = deslocar(centro, espalho_km * math.cos(ang) * (i % 3) / 2, espalho_km * math.sin(ang) * (i % 3) / 2)
        saida.append((t, p[0], p[1], 1e-14))
    return saida


def vindo(inicio_leste_km, inicio_norte_km, vel_leste_kmh, vel_norte_kmh, n_por_janela=(20, 25, 30, 35)):
    """Celula andando em linha reta nas ultimas 4 janelas de 10 min (a ultima termina agora)."""
    raios_ = []
    for k, n in enumerate(n_por_janela):
        t = AGORA - (len(n_por_janela) - 1 - k) * 600 - 60
        horas = (t - AGORA) / 3600
        c = deslocar(FORTALEZA, inicio_leste_km + vel_leste_kmh * horas, inicio_norte_km + vel_norte_kmh * horas)
        raios_ += celula(c, t, n)
    return raios_


def test_le_arquivo_real_com_e_sem_faixas():
    with open(FIXTURE, "rb") as f:
        r = raios.ler_raios(FIXTURE.name, leitor=f)
    assert len(r) > 50 and all(-60 < x[1] < 60 and -180 < x[2] < 0 for x in r)
    assert r[0][0] == raios.inicio_do_nome(FIXTURE.name).timestamp()
    dados = FIXTURE.read_bytes()

    class Resp(io.BytesIO):
        def __init__(self, corpo, cab):
            super().__init__(corpo)
            self.headers = cab
        def __enter__(self):
            return self
        def __exit__(self, *a):
            return False

    def abrir(req):
        faixa = req.headers.get("Range")
        if req.get_method() == "HEAD":
            return Resp(b"", {"Content-Length": str(len(dados))})
        ini, fim = (int(x) for x in faixa.split("=")[1].split("-"))
        return Resp(dados[ini:fim + 1], {})
    leitor = raios.LeitorFaixas("https://exemplo/x.nc", abrir=abrir)
    r2 = raios.ler_raios(FIXTURE.name, leitor=leitor)
    assert r2 == r
    assert leitor.baixado < len(dados) * 0.6   # so as variaveis de raio descem


def test_nome_do_arquivo_vira_hora():
    assert raios.inicio_do_nome("OR_GLM-L2-LCFA_G19_s20263242100200_e2026_c2026.nc") == datetime(2026, 11, 20, 21, 0, 20, tzinfo=timezone.utc)
    assert raios.inicio_do_nome("x.nc") is None


def test_agrupa_em_celulas_e_ignora_raio_solto():
    a = celula(deslocar(FORTALEZA, 40, 0), AGORA, 20)
    b = celula(deslocar(FORTALEZA, -60, 0), AGORA, 10)
    solto = [(AGORA, *deslocar(FORTALEZA, 0, 100), 0.0)]
    c = raios.agrupar(a + b + solto)
    assert [x["n"] for x in c] == [20, 10]
    assert 39 < raios.dist_km(*FORTALEZA, c[0]["lat"], c[0]["lon"]) < 41


def test_celula_vindo_chega_e_calcula_o_tempo():
    # a 40 km a leste, andando para oeste a 30 km/h: borda (raio + 5 km) chega em ~ (40 - raio - 5) / 30 h
    cel = raios.celulas_perto(vindo(40, 0, -30, 0), FORTALEZA, AGORA)
    assert len(cel) == 1
    c = cel[0]
    assert 27 <= c["vel_kmh"] <= 33 and raios.cardeal(c["rumo"]) == "O"
    ch = c["chegada"]
    assert ch["chega"] and ch["de"] == "L"
    esperado = (ch["dist_km"] - c["raio_km"] - 5) / 30 * 60
    assert abs(ch["eta_min"] - esperado) <= 3
    assert len(c["trilha"]) == 4


def test_celula_passando_ao_lado_nao_chega_e_nova_sem_direcao():
    lado = raios.celulas_perto(vindo(40, 40, -30, 0), FORTALEZA, AGORA)[0]["chegada"]
    assert not lado["chega"] and lado["eta_min"] is None and 30 < lado["menor_km"] < 45
    nova = celula(deslocar(FORTALEZA, 30, 0), AGORA - 60, 15)
    c = raios.celulas_perto(nova, FORTALEZA, AGORA)[0]
    assert c["vel_kmh"] is None and c["rumo"] is None and not c["chegada"]["chega"]


def test_salto_de_raios_e_intensidade():
    assert raios.intensidade({"taxa": 12, "taxas": [2, 2.5, 12]}) == ("forte", True)
    assert raios.intensidade({"taxa": 3, "taxas": [3, 3, 3]}) == ("moderada", False)
    assert raios.intensidade({"taxa": 1, "taxas": [1]}) == ("fraca", False)


def test_niveis():
    longe = raios.celulas_perto(vindo(120, 0, -30, 0), FORTALEZA, AGORA)
    assert raios.nivel_e_motivos(longe, None)[0] == VERDE                       # chega em > 2 h: ainda nao
    a_caminho = raios.celulas_perto(vindo(40, 0, -30, 0), FORTALEZA, AGORA)   # chega em ~62 min: Atencao
    assert raios.nivel_e_motivos(a_caminho, None)[0] == AMARELO
    perto = raios.celulas_perto(vindo(30, 0, -30, 0), FORTALEZA, AGORA)       # ~42 min: Alerta
    n, m = raios.nivel_e_motivos(perto, None)
    assert n == LARANJA and m[0].startswith("tempestade moderada com raios chega em ~")
    forte = raios.celulas_perto(vindo(25, 0, -40, 0, (20, 30, 120, 300)), FORTALEZA, AGORA)
    assert forte[0]["salto"] and raios.nivel_e_motivos(forte, None)[0] == VERMELHO
    assert raios.nivel_e_motivos([], 4)[0] == VERMELHO and raios.nivel_e_motivos([], 8)[0] == LARANJA
    assert raios.nivel_e_motivos([], 15)[0] == AMARELO and raios.nivel_e_motivos([], 30)[0] == VERDE


def test_vigia_vigilancia_e_ativo():
    relogio = [AGORA]
    lidos = []
    hora_chave = lambda seg: f"GLM-L2-LCFA/x/OR_GLM-L2-LCFA_G19_s{datetime.fromtimestamp(seg, timezone.utc):%Y%j%H%M%S}0_e_c.nc"
    chaves = [hora_chave(AGORA - 20 * i) for i in range(10)][::-1]
    perto = celula(deslocar(FORTALEZA, 50, 0), AGORA, 5)
    v = raios.Vigia(relogio=lambda: relogio[0], ler=lambda k: lidos.append(k) or perto, listar_=lambda h: chaves)
    v.atualizar_fixos([FORTALEZA], False)
    assert not v.ativo()
    assert v.passo() == 1 and lidos == [chaves[-1]]         # vigilancia: so o mais novo
    assert v.ativo()                                         # raio a 50 km de um ponto vigiado liga o modo ativo
    assert v.passo() == 9                                    # ativo: le o que falta
    relogio[0] += 3 * 3600
    assert not v.ativo()                                     # 2 h depois do ultimo raio perto, volta a vigiar
    v.atualizar_fixos([FORTALEZA], True)
    assert v.ativo()                                         # previsao de trovoada liga de novo


def test_previsao_liga_o_modo_ativo():
    assert raios.avaliar_previsao([FORTALEZA], lambda p: [{"codigo": 2}, {"codigo": 95}])
    assert raios.avaliar_previsao([FORTALEZA], lambda p: [{"cape": 1500}])
    assert not raios.avaliar_previsao([FORTALEZA], lambda p: [{"codigo": 3, "cape": 200}] * 6 + [{"codigo": 95}])


def test_para_ponto_e_rota(monkeypatch):
    v = raios.Vigia(relogio=lambda: AGORA)
    v.raios = vindo(40, 0, -30, 0) + celula(deslocar(FORTALEZA, 3, 0), AGORA - 30, 4)
    v.ultimo_arquivo = f"OR_GLM-L2-LCFA_G19_s{datetime.fromtimestamp(AGORA - 40, timezone.utc):%Y%j%H%M%S}0_e_c.nc"
    r = raios.para_ponto(*FORTALEZA, v=v, agora=AGORA, previsao_hora=lambda t: {"rajada": 70, "chuva": 20})
    assert r["cobertura"] and r["nivel"] == VERMELHO and r["raio_mais_perto_km"] < 5
    assert r["celulas"] and r["celulas"][0]["chega"] and r["atraso_s"] == 40
    assert any("Rajadas de até 70 km/h" in e for e in r["efeitos"]) and any("alagar" in e for e in r["efeitos"])
    assert all(set(x) == {"lat", "lon", "idade_min"} for x in r["raios"])
    assert (round(FORTALEZA[0], 1), round(FORTALEZA[1], 1)) in v.pontos   # ponto do painel passa a ser vigiado
    fora = raios.para_ponto(48.85, 2.35, v=v, agora=AGORA)
    assert fora["cobertura"] is False and "não cobre" in fora["nota"]
    monkeypatch.setattr(raios, "vigia", v)
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/tempestade?lat=-3.72&lon=-38.54").json()
    assert j["cobertura"] and j["fonte"].startswith("GOES-19 (raios GLM e infravermelho ABI") and "estacoes" in j
