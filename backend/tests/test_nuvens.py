"""Tempestade sem raios (app/nuvens.py), medido em terra (app/estacoes.py) e a juncao (app/tempestade.py)."""
import math

import numpy as np

from app import alertas, estacoes, nuvens, tempestade
from app.config import AMARELO, LARANJA, VERDE, VERMELHO

PONTO = (-3.72, -38.54)
AGORA = 1_795_000_000.0
P = nuvens.GOES19


def bloco_com_nuvem(centro, raio_km, tb_nucleo, lado=200):
    """Bloco de temperaturas em volta do ponto com uma nuvem circular de topo frio no `centro`."""
    i0, j0 = (int(v) - lado // 2 for v in P.para_pixel(*PONTO))
    li, co = np.mgrid[i0:i0 + lado, j0:j0 + lado]
    lat, lon = P.para_latlon(li, co)
    d = np.hypot((lon - centro[1]) * 111.32 * math.cos(math.radians(centro[0])), (lat - centro[0]) * 110.57)
    tb = np.where(d <= raio_km, tb_nucleo + 30 * d / raio_km, 290.0)
    return tb, i0, j0


def leste(km, de=PONTO):
    return (de[0], de[1] + km / (111.32 * math.cos(math.radians(de[0]))))


def quadros_vindo(km0, vel_kmh, tbs=(225, 220, 215, 205), raio=20):
    """Quadros de 10 min com uma nuvem andando para oeste a partir de km0 a leste (o ultimo quadro e AGORA)."""
    saida = []
    for k, tb in enumerate(tbs):
        t = AGORA - (len(tbs) - 1 - k) * 600
        km = km0 + vel_kmh * (len(tbs) - 1 - k) / 6
        bloco, i0, j0 = bloco_com_nuvem(leste(km), raio, tb)
        saida.append((t, nuvens.celulas_do_bloco(bloco, i0, j0, P, t)))
    return saida


def test_projecao_ida_e_volta_e_janelas():
    for lat, lon in (PONTO, (-25.3, -57.6), (10.5, -66.9)):
        i, j = P.para_pixel(lat, lon)
        la, lo = P.para_latlon([i], [j])
        assert abs(la[0] - lat) < 1e-6 and abs(lo[0] - lon) < 1e-6
    um = nuvens.janelas([PONTO], P)
    assert len(um) == 1 and 200 < um[0][1] - um[0][0] < 300            # ~500 km em pixels de ~2 km
    assert len(nuvens.janelas([PONTO, (-3.9, -38.4)], P)) == 1           # pontos perto: uma janela so
    assert len(nuvens.janelas([PONTO, (-25.3, -57.6)], P)) == 2
    assert nuvens.janelas([(48.85, 2.35)], P) == []                       # fora do disco do GOES-Leste


def test_celula_de_topo_frio_e_chuva_estimada():
    bloco, i0, j0 = bloco_com_nuvem(leste(60), 25, 205)
    c = nuvens.celulas_do_bloco(bloco, i0, j0, P, AGORA)
    assert len(c) == 1
    assert 58 < nuvens.dist_km(*PONTO, c[0]["lat"], c[0]["lon"]) < 62
    assert 18 < c[0]["raio_km"] < 26 and c[0]["tb_min"] < 207
    assert nuvens.chuva_estimada(250) == 0 and 5 < nuvens.chuva_estimada(220) < 10 and nuvens.chuva_estimada(180) == 72
    pequena, i0, j0 = bloco_com_nuvem(leste(60), 3, 205)
    assert nuvens.celulas_do_bloco(pequena, i0, j0, P, AGORA) == []        # nuvem pequena (< ~100 km2) nao conta


def test_nuvem_vindo_chega_esfriando_e_nivel_ate_alerta():
    quadros = quadros_vindo(40, 30)
    cel = nuvens.celulas_perto(quadros, PONTO, AGORA + 600)                # o quadro chega 10 min depois
    assert len(cel) == 1
    c = cel[0]
    assert 25 <= c["vel_kmh"] <= 35 and nuvens.raios.cardeal(c["rumo"]) == "O"
    assert c["crescendo"] and c["intensidade"] == "forte"                   # topo 15 K mais frio em 20 min
    ch = c["chegada"]
    assert ch["chega"] and ch["de"] == "L" and ch["eta_min"] < (40 - 20 - 5) / 30 * 60   # contou o atraso do quadro
    n, m = nuvens.nivel_e_motivos(cel)
    assert n == LARANJA and m[0].startswith("nuvem de tempestade forte chega em ~")
    sobre = nuvens.celulas_perto(quadros_vindo(0, 0, (205,) * 4), PONTO, AGORA)
    assert nuvens.nivel_e_motivos(sobre)[0] == LARANJA                       # nunca Perigo so pela nuvem


def test_vigia_das_nuvens_le_o_quadro_novo_e_quebra_a_trilha_se_pular():
    relogio, lidos = [AGORA], []
    chaves = ["ABI/OR_ABI-L2-CMIPF-M6C13_G19_s20263242100214_e_c.nc"]
    n = nuvens.Nuvens(relogio=lambda: relogio[0], ler=lambda k, p: lidos.append(k) or (AGORA, [{"x": 1}]),
                      listar_=lambda h: chaves, pontos=lambda: [PONTO])
    assert n.passo() and not n.passo() and lidos == chaves                  # nao le de novo o mesmo arquivo
    chaves.append("ABI/OR_ABI-L2-CMIPF-M6C13_G19_s20263242130214_e_c.nc")
    n._ler = lambda k, p: (AGORA + 1800, [])
    assert n.passo() and len(n.recentes()) == 1                              # pulou 30 min: trilha recomeca


METAR = [
    {"icaoId": "SBXX", "obsTime": AGORA - 600, "lat": -3.78, "lon": -38.53, "wspd": 25, "wgst": 45, "wxString": "+TSRA",
     "rawOb": "METAR SBXX 202200Z 09025G45KT 3000 +TSRA FEW015 BKN030CB 25/23 Q1010"},
    {"icaoId": "SBXX", "obsTime": AGORA - 4200, "lat": -3.78, "lon": -38.53, "wspd": 5, "rawOb": "METAR SBXX velho"},
    {"icaoId": "SBYY", "obsTime": AGORA - 300, "lat": -3.4, "lon": -39.0, "wspd": 18, "rawOb": "METAR SBYY 202200Z 05018KT 9999 FEW025TCU 27/23 Q1011"},
    {"icaoId": "SBZZ", "obsTime": AGORA - 9000, "lat": -3.7, "lon": -38.5, "wspd": 5, "rawOb": "velho demais"},
]


def test_metar_cemaden_e_nivel_das_estacoes(monkeypatch):
    monkeypatch.setattr(estacoes.local, "uf", lambda la, lo: "CE")
    monkeypatch.setattr(estacoes.local, "centro_municipio", lambda c: (-3.9, -38.6))
    monkeypatch.setattr(estacoes.riscos, "_estacoes", lambda uf: [
        {"cidade": "MARACANAU", "codibge": 2307650, "acc1hr": 35.2, "datahoraUltimovalor": "11/11/26 00:00"},
        {"cidade": "SECO", "codibge": 2307651, "acc1hr": "-", "datahoraUltimovalor": "11/11/26 00:00"}])
    agora = 1_794_355_200.0 + 600                                             # 11/11/26 00:10 UTC
    metar = [{**x, "obsTime": x["obsTime"] - AGORA + agora} for x in METAR]
    r = estacoes.para_ponto(*PONTO, agora=agora, buscar_metar=lambda url: metar)
    nomes = [(e["nome"], e["nivel"]) for e in r["lista"]]
    assert nomes[:2] == [("Aeroporto SBXX", LARANJA), ("Pluviômetro em Maracanau", LARANJA)]   # mesmo nivel: o mais perto antes
    assert r["lista"][1]["chuva_1h"] == 35.2 and r["lista"][1]["aprox"]                       # 35 mm/h: regua do INMET (30-60)
    sbxx = next(e for e in r["lista"] if e["nome"] == "Aeroporto SBXX")
    assert sbxx["rajada_kmh"] == 83 and sbxx["nivel"] == LARANJA and sbxx["texto"].startswith("trovoada, chuva forte, nuvem de tempestade (CB)")
    assert next(e for e in r["lista"] if e["nome"] == "Aeroporto SBYY")["texto"] == "nuvens crescendo (TCU)"
    assert not any(e["nome"] == "Aeroporto SBZZ" for e in r["lista"])
    assert estacoes._caixa(*PONTO) == (-6, -40, -2, -37)                       # o que vai a fonte: graus inteiros


def _nv(celulas, t=AGORA):
    return {"cobertura": True, "celulas": celulas, "nivel": nuvens.nivel_e_motivos(celulas)[0],
            "motivos": nuvens.nivel_e_motivos(celulas)[1], "observado": t, "atraso_s": 600}


R_VAZIO = {"cobertura": True, "ativo": False, "celulas": [], "raios": [], "nivel": VERDE, "motivos": [], "efeitos": [],
           "observado": "2026-11-20T15:00:00+00:00", "erro": None}


def test_juncao_sem_raios_com_confirmacao_em_terra_chega_a_perigo():
    cel = nuvens.celulas_perto(quadros_vindo(30, 40, (215, 212, 208, 200), raio=25), PONTO, AGORA)
    so_nuvem = tempestade.para_ponto(*PONTO, agora=AGORA, r=R_VAZIO, nv=_nv(cel), est={"lista": [], "erros": []})
    c = so_nuvem["celulas"][0]
    assert c["com_raios"] is False and c["chega"] and c["chuva_mmh"] > 20 and c["observado"].startswith("2026-")
    assert so_nuvem["nivel"] == LARANJA and so_nuvem["ativo"]
    assert any(e.startswith("Chuva estimada pelo topo da nuvem") for e in so_nuvem["efeitos"])
    na_frente = {"fonte": "METAR", "nome": "Aeroporto SBXX", "lat": cel[0]["lat"], "lon": cel[0]["lon"], "t": AGORA, "km": 25,
                 "rajada_kmh": 83, "chuva_1h": None, "texto": "trovoada, rajada de 83 km/h", "nivel": LARANJA}
    conf = tempestade.para_ponto(*PONTO, agora=AGORA, r=R_VAZIO, nv=_nv(cel), est={"lista": [na_frente], "erros": []})
    assert conf["celulas"][0]["confirmada"][0]["nome"] == "Aeroporto SBXX"
    assert conf["nivel"] == VERMELHO and conf["motivos"][0].startswith("tempestade chega em ~")
    perto = {**na_frente, "lat": PONTO[0], "lon": PONTO[1], "km": 3, "rajada_kmh": 110, "nivel": VERMELHO, "texto": "rajada de 110 km/h"}
    medido = tempestade.para_ponto(*PONTO, agora=AGORA, r=R_VAZIO, nv=_nv([]), est={"lista": [perto], "erros": []})
    assert medido["nivel"] == VERMELHO and medido["motivos"][0] == "rajada de 110 km/h medido a 3 km (Aeroporto SBXX, METAR)"


def test_mesma_tempestade_com_raios_fica_uma_so():
    cel = nuvens.celulas_perto(quadros_vindo(30, 30), PONTO, AGORA)
    glm = {**R_VAZIO, "nivel": LARANJA, "motivos": ["tempestade moderada com raios chega em ~40 min"],
           "celulas": [{"id": "g1", "lat": cel[0]["lat"], "lon": cel[0]["lon"] + 0.05, "raio_km": 8, "raios_10min": 40, "taxa": 4,
                        "intensidade": "moderada", "salto": False, "vel_kmh": 30, "rumo": 270, "trilha": [], "dist_km": 30, "de": "L",
                        "chega": True, "eta_min": 40, "menor_km": 0}]}
    r = tempestade.para_ponto(*PONTO, agora=AGORA, r=glm, nv=_nv(cel), est={"lista": [], "erros": []})
    assert [c["id"] for c in r["celulas"]] == ["g1"] and r["celulas"][0]["com_raios"] and r["celulas"][0]["tb_min"] is not None


def test_ntfy_sem_raios():
    t = {"nivel": LARANJA, "celulas": [{"chega": True, "eta_min": 25, "intensidade": "forte", "com_raios": False, "chuva_mmh": 40, "salto": True}]}
    titulo, corpo, prio, _ = alertas.mensagem_tempestade("Casa", t)
    assert corpo == "Nuvem de tempestade forte chega na sua casa em ~25 min, chuva estimada de ~40 mm/h (se fortalecendo). Chuva forte e vento: evite ruas baixas e alagadas."
    assert prio == 4
    corpo2 = alertas.mensagem_tempestade("Casa", {"nivel": VERMELHO, "celulas": [], "motivos": ["rajada de 110 km/h medido a 3 km (Aeroporto SBXX, METAR)"]})[1]
    assert corpo2 == "Medido perto da sua casa: rajada de 110 km/h medido a 3 km (Aeroporto SBXX, METAR)."
    assert AMARELO < LARANJA


def test_sistema_grande_usa_a_borda_real_da_imagem():
    # nuvem de 120 km de raio centrada a 150 km: pelo raio medio "chegaria"; a borda real esta a ~30 km
    bloco, i0, j0 = bloco_com_nuvem(leste(150), 120, 200, lado=260)
    img = nuvens.Imagem(P, [(i0, j0, bloco)])
    assert 25 < img.borda_km(*PONTO) < 35
    assert img.borda_km(*leste(150)) == 0
    quadros = [(AGORA - 600, nuvens.celulas_do_bloco(*bloco_com_nuvem(leste(160), 120, 200, lado=260), P, AGORA - 600)),
               (AGORA, nuvens.celulas_do_bloco(bloco, i0, j0, P, AGORA))]
    c = nuvens.celulas_perto(quadros, PONTO, AGORA, imagem=img)[0]
    assert c["chegada"]["chega"] and 20 < c["chegada"]["dist_km"] < 35
    assert 20 <= c["chegada"]["eta_min"] <= 40                                # ~30 km a 60 km/h
    parada = [(AGORA, nuvens.celulas_do_bloco(bloco, i0, j0, P, AGORA))]
    assert not nuvens.celulas_perto(parada, PONTO, AGORA, imagem=img)[0]["chegada"]["chega"]
