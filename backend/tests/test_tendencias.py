from datetime import date, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from app import banco, tendencias as t
from app.api import Monitor, create_app

HOJE = date(2026, 11, 12)
FORTALEZA, LISBOA = (-3.72, -38.54), (38.72, -9.14)


def diario(ini, fim, chuva_dia, temp=27.0):
    d, tempos, ch, tp = date.fromisoformat(ini), [], [], []
    while d <= date.fromisoformat(fim):
        tempos.append(d.isoformat())
        ch.append(chuva_dia(d))
        tp.append(temp)
        d += timedelta(days=1)
    return {"daily": {"time": tempos, "precipitation_sum": ch, "temperature_2m_mean": tp}}


def chuva_normal(d):          # estacao chuvosa fev-mai (10 mm/dia), seca no resto (0,2 mm/dia)
    return 10.0 if d.month in (2, 3, 4, 5) else 0.2


PSL = Path(__file__).parent / "fixtures" / "psl"
ONI_TXT = "SEAS  YR   TOTAL   ANOM\n" + "\n".join(f"  ASO  {a}  27.0  {v}" for a, v in [(2024, "-0.3"), (2025, "0.9"), (2026, "2.46")])


def servir(monkeypatch, recente=lambda d: 5.0):
    def get_json(u, timeout=None):
        if "archive-api" in u:
            ini, fim = u.split("start_date=")[1][:10], u.split("end_date=")[1][:10]
            return diario(ini, fim, chuva_normal if ini == "1991-01-01" else recente)
        if "info.dengue" in u:
            return [{"data_iniSE": 1761868800000, "casos_est": 91.0}, {"data_iniSE": 1761264000000, "casos_est": 93.0}]
        if "apisidra" in u:
            return [{"V": "Valor"}] + [{"D1N": "Fortaleza (CE)", "D3C": f"2026{m:02d}", "V": "0.5"} for m in range(1, 11)] + \
                   [{"D1N": "Fortaleza (CE)", "D3C": f"2025{m:02d}", "V": "1.0"} for m in range(11, 13)]
        raise AssertionError(u)
    monkeypatch.setattr(t, "get_json", get_json)
    monkeypatch.setattr(t, "http_get", lambda u: (PSL / u.rsplit("/", 1)[1]).read_bytes() if "psl.noaa" in u else ONI_TXT.encode())
    monkeypatch.setattr(t, "_hoje", lambda: HOJE)
    ear = "id_subsistema;nom_subsistema;ear_data;ear_max_subsistema;ear_verif_subsistema_mwmes;ear_verif_subsistema_percentual\n"
    monkeypatch.setattr(t.infraestrutura, "_ear_csv", lambda ano: list(__import__("csv").DictReader(
        __import__("io").StringIO(ear + "".join(f"NE;NORDESTE;{ano}-{m:02d}-01;1;1;{40 + m}\n" for m in range(1, 13))), delimiter=";")))


def test_clima_normal_estacao_seca_e_mes_parcial(monkeypatch):
    servir(monkeypatch)
    c = t.clima(*FORTALEZA, hoje=HOJE)
    assert len(c["meses"]) == 24 and c["meses"][0]["mes"] == "2024-12" and c["meses"][-1]["mes"] == "2026-11"
    abril = next(m for m in c["meses"] if m["mes"] == "2026-04")
    assert (abril["chuva"], abril["chuva_normal"], abril["pct"], abril["seco"]) == (150.0, 300.0, 50, False)
    setembro = next(m for m in c["meses"] if m["mes"] == "2026-09")
    assert setembro["pct"] is None and setembro["seco"] is True                       # 150 mm sobre 6 mm nao vira 2500%
    assert c["meses"][-1]["parcial"] is True and c["meses"][-1]["pct"] is None
    assert c["estacao_seca_3m"] is True and c["chuva_3m_pct"] is None and c["chuva_3m_mm"] == 460


def test_enso_fase_intensidade_e_impacto_regional(monkeypatch):
    servir(monkeypatch)
    assert [t.fase_enso(x) for x in (2.46, 1.2, 0.4, -0.7, -1.6, None)] == [
        ("El Niño", "muito forte"), ("El Niño", "moderado"), ("neutro", None), ("La Niña", "fraco"), ("La Niña", "forte"), (None, None)]
    e = t.enso(*FORTALEZA)
    assert e["atual"] == {"periodo": "ASO 2026", "anom": 2.46} and len(e["serie"]) == 3
    assert e["impacto"].startswith("Nordeste: chuva abaixo do normal")
    assert t.enso(-30.03, -51.23)["impacto"].startswith("Sul: chuva acima do normal")             # Porto Alegre
    assert t.enso(*LISBOA)["impacto"].startswith("O efeito do ENSO varia por região")


def test_dengue_energia_alimentos(monkeypatch):
    servir(monkeypatch)
    d = t.dengue(*FORTALEZA, hoje=HOJE)
    assert [x["t"] for x in d["serie"]] == ["2025-10-24", "2025-10-31"] and d["serie"][-1]["casos"] == 91.0
    en = t.energia(*FORTALEZA, hoje=HOJE)
    assert en["subsistema"] == "Nordeste" and en["serie"][-1] == {"t": "2026-12-01", "pct": 52.0}
    a = t.alimentos(*FORTALEZA)
    assert len(a["serie"]) == 12 and a["serie"][0]["mes"] == "2025-11" and a["acumulado_12m"] == round(100 * (1.01 ** 2 * 1.005 ** 10 - 1), 1)
    assert t.dengue(*LISBOA) == {"cobertura": False} and t.energia(*LISBOA) == {"cobertura": False}


def test_registro_diario_sem_duplicar_raio_e_retencao(monkeypatch):
    monkeypatch.setattr(t.infraestrutura, "para_ponto", lambda la, lo: {"agua": {"agregado_pct": 57.3}, "combustivel": {"produtos": [
        {"nome": "Gasolina comum", "preco": 6.98}, {"nome": "Etanol", "preco": 4.9}]}})
    monkeypatch.setattr(t.riscos, "para_ponto", lambda la, lo: {"chuva": {"max_24h": 7.5}})
    con = banco.db()
    con.execute("CREATE TABLE IF NOT EXISTS historico_diario(serie TEXT, dia TEXT, valor REAL, PRIMARY KEY(serie, dia))")
    con.execute("INSERT INTO historico_diario VALUES('gasolina', '2024-01-01', 5.0)")          # mais de 2 anos: sai
    assert t.registrar_casa(con, HOJE) == {"reservatorios_pct": 57.3, "gasolina": 6.98, "chuva_cemaden_max24": 7.5}
    monkeypatch.setattr(t.riscos, "para_ponto", lambda la, lo: {"chuva": {"max_24h": 12.0}})
    t.registrar_casa(con, HOJE)                                                                # mesmo dia: substitui
    con.close()
    monkeypatch.setattr(t, "CASA_LAT", FORTALEZA[0])
    monkeypatch.setattr(t, "CASA_LON", FORTALEZA[1])
    g = t.guardadas(*FORTALEZA)
    assert g["desde"] == "2026-11-12" and g["series"]["chuva_cemaden_max24"] == [{"t": "2026-11-12", "v": 12.0}]
    assert t.guardadas(*LISBOA) == {"cobertura": False}                                        # so perto do ponto de coleta


def test_le_os_indices_reais_do_atlantico():
    tna = t.ler_psl((PSL / "tna.data").read_text())
    assert tna["1948-01"] == -0.08 and tna["2026-09"] == 0.64 and "2026-10" not in tna      # -99.99 = sem dado
    assert len(tna) == 78 * 12 + 9                                                          # o rodape nao vira mes


def test_atlantico_gradiente_e_efeito_por_regiao(monkeypatch):
    servir(monkeypatch)
    a = t.atlantico(*FORTALEZA)
    assert a["atual"] == {"mes": "2026-09", "tna": 0.64, "tsa": 0.57, "gradiente": 0.07}
    assert len(a["serie"]) == 24 and a["serie"][0]["mes"] == "2024-10"
    assert a["impacto"].startswith("Nordeste: na quadra chuvosa")
    assert t.atlantico(-1.46, -48.49)["impacto"].startswith("Norte:")                        # Belem
    assert t.atlantico(-30.03, -51.23)["impacto"] == t.atlantico(*LISBOA)["impacto"] == t.EFEITO_ATLANTICO_LONGE


def test_rota(monkeypatch):
    servir(monkeypatch)
    j = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False)).get("/api/tendencias?lat=-3.72&lon=-38.54").json()
    assert j["nivel"] == 0 and j["enso"]["fase"] == "El Niño" and len(j["clima"]["meses"]) == 24 and j["erros"] == {}
    assert j["atlantico"]["atual"]["gradiente"] == 0.07
