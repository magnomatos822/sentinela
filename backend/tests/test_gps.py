import json
from pathlib import Path

from app import cabos, gps, infraestrutura
from app.config import AMARELO, LARANJA, VERDE

FIX = Path(__file__).parent / "fixtures" / "cabos"
FORTALEZA, BRASILIA = (-3.72, -38.54), (-15.79, -47.88)


def aviao(km_norte=10.0, nacp=9, tipo="adsb_icao", sil=3, ident="TAM1"):
    return {"hex": ident.lower(), "flight": ident, "lat": FORTALEZA[0] + km_norte / 111.2, "lon": FORTALEZA[1],
            "alt_baro": 35000, "type": tipo, "nac_p": nacp, "sil": sil}


def usar_avioes(monkeypatch, lista):
    monkeypatch.setattr(gps, "_avioes", lambda la, lo: (lista, ["adsb.lol"], []))


def test_regua_do_gpsjam_tira_um_aviao_ruim():
    bons = [aviao(ident=f"B{i}") for i in range(9)]
    r = gps.avaliar(bons + [aviao(nacp=0, ident="R1")], *FORTALEZA)
    assert (r["avioes"], r["ruins"], r["pct"]) == (10, 1, 0.0)            # um transponder so nao acusa nada
    r = gps.avaliar(bons + [aviao(nacp=0, ident="R1"), aviao(nacp=7, ident="R2", km_norte=40)], *FORTALEZA)
    assert (r["ruins"], r["pct"]) == (2, 9.1)                            # 100 * (2 - 1) / 11
    assert [x["id"] for x in r["lista"]] == ["R1", "R2"] and r["lista"][0]["nacp"] == 0


def test_so_conta_adsb_com_integridade_e_dentro_do_raio():
    r = gps.avaliar([aviao(tipo="mlat", nacp=0), aviao(tipo="tisb_icao", nacp=0), aviao(sil=0, nacp=0),
                     aviao(km_norte=150, nacp=0), {"type": "adsb_icao", "nac_p": 0}, aviao()], *FORTALEZA)
    assert (r["avioes"], r["ignorados"], r["pct"]) == (1, 3, None)       # 1 aviao: amostra pequena, sem porcentagem


def test_niveis_pela_regua_e_motivo(monkeypatch):
    usar_avioes(monkeypatch, [aviao(ident=f"B{i}") for i in range(10)] + [aviao(nacp=0, ident=f"R{i}") for i in range(3)])
    g = gps.interferencia(*FORTALEZA)
    assert (g["pct"], g["nivel"], g["faixa"]) == (15.4, LARANJA, "alta")
    assert gps.motivos(g) == [(LARANJA, "interferência de GPS alta: 3 de 13 aviões a até 100 km com posição imprecisa (ADS-B; régua do GPSJam)")]
    usar_avioes(monkeypatch, [aviao(ident=f"B{i}") for i in range(20)] + [aviao(nacp=0, ident=f"R{i}") for i in range(2)])
    g = gps.interferencia(*FORTALEZA)
    assert (g["pct"], g["nivel"], g["faixa"]) == (4.5, AMARELO, "média")
    usar_avioes(monkeypatch, [aviao(ident=f"B{i}") for i in range(20)])
    g = gps.interferencia(*FORTALEZA)
    assert (g["nivel"], g["faixa"]) == (VERDE, "baixa") and gps.motivos(g) == []
    usar_avioes(monkeypatch, [])
    assert gps.interferencia(*FORTALEZA)["nivel"] is None


def usar_cabos(monkeypatch):
    pontos = json.loads((FIX / "pontos.json").read_text())
    so_mateus = {"id": "so-mateus-brazil", "name": "São Mateus, Brazil", "country": "Brazil",
                 "cables": [{"id": "x", "name": "Cabo X", "rfs_year": 2027, "is_planned": True,
                             "landing_points": ["so-mateus-brazil", "rio-de-janeiro-brazil"]}]}

    def get_json(url, timeout=None):
        if url == cabos.PONTOS:
            return pontos
        ident = url.rsplit("/", 1)[1][:-5]
        return json.loads((FIX / f"{ident}.json").read_text()) if ident == "fortaleza-brazil" else so_mateus
    monkeypatch.setattr(cabos, "get_json", get_json)


def test_cabos_que_chegam_perto_com_paises_ligados(monkeypatch):
    usar_cabos(monkeypatch)
    c = cabos.cabos(*FORTALEZA)
    assert c["no_raio"] is True and c["em_operacao"] == 9 and [p["nome"] for p in c["pontos"]] == ["Fortaleza, Brazil"]
    ella = next(x for x in c["pontos"][0]["cabos"] if x["nome"] == "EllaLink")
    assert ella["ano"] == 2021 and "Portugal" in ella["paises"] and "Brazil" not in ella["paises"]
    assert c["pontos"][0]["cabos"][0]["ano"] >= c["pontos"][0]["cabos"][-1]["ano"]     # mais novos primeiro


def test_cabos_no_interior_mostra_o_ponto_mais_proximo(monkeypatch):
    usar_cabos(monkeypatch)
    c = cabos.cabos(*BRASILIA)
    assert c["no_raio"] is False and len(c["pontos"]) == 1 and c["pontos"][0]["km"] > cabos.CABOS_RAIO_KM
    assert c["em_operacao"] == 0 and c["pontos"][0]["cabos"][0] == {"id": "x", "nome": "Cabo X", "ano": 2027, "planejado": True,
                                                                       "paises": [], "nacional": True}


def test_blocos_no_card_infra_sem_nivel_dos_cabos():
    assert {"gps", "cabos"} <= set(infraestrutura.BLOCOS)
    assert "cabos" not in infraestrutura.motivos_por_bloco({})
