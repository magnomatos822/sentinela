"""Tendencias de longo prazo (M3): 2 anos de historico para enxergar o que piora devagar (seca, El Nino/La Nina,
dengue, energia, precos).

Fontes com historico pronto (buscado por posicao, cache em disco):
- clima: Open-Meteo Arquivo (reanalise ERA5, ~10-25 km, ~5 dias de atraso), chuva e temperatura mensais dos ultimos
  24 meses no ponto, comparadas a normal 1991-2020 do mesmo ponto (a normal nao muda: disco sem prazo);
- enso: indice ONI da NOAA (global, mensal, media de 3 meses);
- atlantico: indices TNA e TSA da NOAA PSL (Atlantico tropical norte e sul, mensais) e o gradiente TNA - TSA (o "dipolo"
  que posiciona a ZCIT e pesa na quadra chuvosa do norte do Nordeste); efeito descrito por regiao, sem limiar;
- dengue (InfoDengue, por municipio), energia armazenada (ONS, por subsistema), alimentos (IPCA do IBGE).
Fontes sem historico (reservatorios da ANA, combustivel da ANP, chuva do Cemaden): um valor por dia e gravado em
`historico_diario` (sentinela.db, replicado pelo Litestream) para o ponto do .env, por 2 anos.
Informativo: tendencia lenta nao muda o nivel do card.
"""
from datetime import date, datetime, timedelta, timezone

from . import ambiente, cache, infraestrutura, local, riscos
from .config import CASA_LAT, CASA_LON, VERDE
from .util import dist_km, get_json, http_get

ARQUIVO = "https://archive-api.open-meteo.com/v1/archive"
ONI = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt"
PSL = "https://psl.noaa.gov/data/correlation/{indice}.data"   # tna / tsa: anomalia mensal (HadISST, normal 1991-2020)
INFODENGUE = ("https://info.dengue.mat.br/api/alertcity?geocode={geo}&disease=dengue&format=json"
              "&ew_start=1&ew_end=53&ey_start={a0}&ey_end={a1}")
MESES = 24
DIA = 86400
RETENCAO_DIAS = 730
NORMAL_MIN_MM = 30       # abaixo disso (estacao seca) "% do normal" engana: 28 mm sobre 5 mm daria 560%
GUARDADAS_RAIO_KM = 25  # as series gravadas so existem para o ponto do .env

# Efeito tipico do ENSO por macrorregiao do Brasil (primeiro digito do codigo IBGE da UF). Fonte: sinteses do
# INMET/CPTEC; e tendencia climatica, nao previsao para um lugar.
IMPACTO = {
    "El Niño": {
        "1": "Norte: chuva abaixo do normal, rios mais baixos e mais queimadas.",
        "2": "Nordeste: chuva abaixo do normal, principalmente no norte da região na quadra chuvosa (fev–mai); risco de seca.",
        "3": "Sudeste: temperaturas acima do normal e chuva irregular.",
        "4": "Sul: chuva acima do normal, risco de enchentes, sobretudo na primavera e no inverno.",
        "5": "Centro-Oeste: temperaturas acima do normal.",
    },
    "La Niña": {
        "1": "Norte: chuva acima do normal no norte e no leste da Amazônia.",
        "2": "Nordeste: chuva acima do normal no norte da região na quadra chuvosa.",
        "3": "Sudeste: efeito variável; pode haver chuva irregular.",
        "4": "Sul: chuva abaixo do normal, risco de estiagem.",
        "5": "Centro-Oeste: efeito variável.",
    },
}


def _hoje():
    return datetime.now(timezone.utc).date()


def _mes(d):
    return d[:7]


# --- clima (Open-Meteo Arquivo) ----------------------------------------------------------------
def _arquivo(lat, lon, ini, fim, chave, ttl, velho):
    url = (f"{ARQUIVO}?latitude={lat}&longitude={lon}&start_date={ini}&end_date={fim}"
           "&daily=precipitation_sum,temperature_2m_mean&timezone=auto")
    return cache.obter(chave, ttl, lambda: get_json(url, 60), disco=True, velho_max=velho)["daily"]


def _por_mes(daily):
    meses = {}
    for d, p, t in zip(daily.get("time") or [], daily.get("precipitation_sum") or [], daily.get("temperature_2m_mean") or []):
        m = meses.setdefault(_mes(d), {"chuva": 0.0, "temps": [], "dias": 0})
        if isinstance(p, (int, float)):
            m["chuva"] += p
            m["dias"] += 1
        if isinstance(t, (int, float)):
            m["temps"].append(t)
    return meses


def normal_mensal(daily):
    """Normal por mes do calendario: chuva total media e temperatura media dos anos da serie."""
    soma = {}
    for chave, m in _por_mes(daily).items():
        s = soma.setdefault(chave[5:7], {"chuva": [], "temp": []})
        s["chuva"].append(m["chuva"])
        if m["temps"]:
            s["temp"].append(sum(m["temps"]) / len(m["temps"]))
    return {mm: {"chuva": sum(v["chuva"]) / len(v["chuva"]) if v["chuva"] else None,
                 "temp": sum(v["temp"]) / len(v["temp"]) if v["temp"] else None} for mm, v in soma.items()}


def clima(lat, lon, janela="24h", hoje=None):
    hoje = hoje or _hoje()
    a, m = hoje.year, hoje.month - (MESES - 1)  # 24 meses contando o atual (parcial)
    while m <= 0:
        a, m = a - 1, m + 12
    inicio, fim = date(a, m, 1), hoje - timedelta(days=1)
    la1, lo1 = round(lat, 1), round(lon, 1)  # a normal e a mesma para a celula de ~10 km
    normal = normal_mensal(_arquivo(la1, lo1, "1991-01-01", "2020-12-31", ("om_normal", la1, lo1), 365 * DIA, cache.SEMPRE))
    recente = _por_mes(_arquivo(round(lat, 2), round(lon, 2), inicio.isoformat(), fim.isoformat(),
                                ("om_arquivo", round(lat, 2), round(lon, 2), fim.isoformat()), DIA, 30 * DIA))
    meses = []
    for chave in sorted(recente):
        m, n = recente[chave], normal.get(chave[5:7]) or {}
        dias_mes = ((date(int(chave[:4]) + (chave[5:] == "12"), int(chave[5:]) % 12 + 1, 1)) - date(int(chave[:4]), int(chave[5:]), 1)).days
        parcial = m["dias"] < dias_mes - 1
        temp = round(sum(m["temps"]) / len(m["temps"]), 1) if m["temps"] else None
        cn = n.get("chuva")
        meses.append({"mes": chave, "chuva": round(m["chuva"], 1), "chuva_normal": round(cn, 1) if cn is not None else None,
                      "pct": round(100 * m["chuva"] / cn) if cn and cn >= NORMAL_MIN_MM and not parcial else None,
                      "seco": cn is not None and cn < NORMAL_MIN_MM, "temp": temp,
                      "temp_normal": round(n["temp"], 1) if n.get("temp") is not None else None,
                      "anomalia": round(temp - n["temp"], 1) if temp is not None and n.get("temp") is not None else None,
                      "parcial": parcial, "dias": m["dias"]})
    completos = [m for m in meses if not m["parcial"] and m["chuva_normal"]]
    tri = completos[-3:]
    mm_3m = round(sum(m["chuva"] for m in tri)) if len(tri) == 3 else None
    normal_3m = round(sum(m["chuva_normal"] for m in tri)) if len(tri) == 3 else None
    pct_3m = round(100 * mm_3m / normal_3m) if normal_3m and normal_3m >= 3 * NORMAL_MIN_MM else None
    return {"meses": meses, "chuva_3m_mm": mm_3m, "normal_3m_mm": normal_3m, "chuva_3m_pct": pct_3m,
            "estacao_seca_3m": normal_3m is not None and normal_3m < 3 * NORMAL_MIN_MM,
            "fonte": "Open-Meteo Arquivo (ERA5); normal 1991–2020"}


# --- El Nino / La Nina (NOAA ONI) --------------------------------------------------------------
def fase_enso(anom):
    if anom is None:
        return None, None
    fase = "El Niño" if anom >= 0.5 else "La Niña" if anom <= -0.5 else "neutro"
    a = abs(anom)
    intensidade = None if fase == "neutro" else "fraco" if a < 1 else "moderado" if a < 1.5 else "forte" if a < 2 else "muito forte"
    return fase, intensidade


def enso(lat, lon, janela="24h"):
    texto = cache.obter(("noaa_oni",), DIA, lambda: http_get(ONI).decode("utf-8", "replace"), disco=True, velho_max=cache.SEMPRE)
    serie = []
    for linha in texto.splitlines():
        p = linha.split()
        if len(p) == 4 and p[1].isdigit():
            try:
                serie.append({"periodo": f"{p[0]} {p[1]}", "anom": float(p[3])})
            except ValueError:
                continue
    if not serie:
        raise RuntimeError("ONI vazio")
    serie = serie[-MESES:]
    fase, intensidade = fase_enso(serie[-1]["anom"])
    m = local.municipio(lat, lon)
    regiao = str(m["codigo"])[0] if m else None
    impacto = IMPACTO.get(fase, {}).get(regiao) if regiao else None
    if fase in IMPACTO and not regiao:
        impacto = "O efeito do ENSO varia por região; consulte o serviço meteorológico do seu país."
    return {"atual": serie[-1], "fase": fase, "intensidade": intensidade, "serie": serie, "impacto": impacto}


# --- Atlantico tropical (NOAA PSL: TNA, TSA e o gradiente entre eles) --------------------------
# Efeito do gradiente por macrorregiao (primeiro digito do codigo IBGE). Fontes: Hastenrath e Heller (1977), Moura e
# Shukla (1981), sinteses da FUNCEME/CPTEC; secas da Amazonia de 2005 e 2010 (Marengo et al.). Sem limiar: so o sinal.
EFEITO_ATLANTICO = {
    "2": ("Nordeste: na quadra chuvosa (fev–mai), Atlântico Norte mais quente que o Sul (gradiente positivo) tende a "
          "manter a ZCIT ao norte e reduzir a chuva no norte da região; Sul mais quente (negativo) favorece chuva. "
          "Pesa junto com o ENSO."),
    "1": ("Norte: Atlântico Norte mais quente que o Sul (gradiente positivo) costuma vir com chuva abaixo do normal no "
          "leste e no sul da Amazônia, como nas secas de 2005 e 2010."),
}
EFEITO_ATLANTICO_LONGE = ("O gradiente do Atlântico tropical pesa sobretudo no norte do Nordeste do Brasil, no leste da "
                          "Amazônia e no Sahel; no seu lugar o efeito é pequeno ou não estudado.")


def ler_psl(texto):
    """Formato da NOAA PSL: 1a linha "ano0 ano1"; depois "ano v1 ... v12"; -99.99 = mes sem dado. -> {"aaaa-mm": v}."""
    meses = {}
    for linha in texto.splitlines()[1:]:
        p = linha.split()
        if len(p) != 13 or not p[0].isdigit():
            continue
        for i, v in enumerate(p[1:], 1):
            try:
                x = float(v)
            except ValueError:
                continue
            if x > -99:
                meses[f"{p[0]}-{i:02d}"] = x
    return meses


def _psl(indice):
    return ler_psl(cache.obter(("noaa_psl", indice), DIA, lambda: http_get(PSL.format(indice=indice)).decode("utf-8", "replace"),
                               disco=True, velho_max=cache.SEMPRE))


def atlantico(lat, lon, janela="24h"):
    tna, tsa = _psl("tna"), _psl("tsa")
    serie = [{"mes": m, "tna": tna[m], "tsa": tsa[m], "gradiente": round(tna[m] - tsa[m], 2)} for m in sorted(tna) if m in tsa]
    if not serie:
        raise RuntimeError("TNA/TSA vazios")
    m = local.municipio(lat, lon)
    regiao = str(m["codigo"])[0] if m else None
    return {"atual": serie[-1], "serie": serie[-MESES:], "impacto": EFEITO_ATLANTICO.get(regiao, EFEITO_ATLANTICO_LONGE)}


# --- dengue, energia e alimentos (fontes com historico) ----------------------------------------
def dengue(lat, lon, janela="24h", hoje=None):
    m = local.municipio(lat, lon)
    if not m:
        return {"cobertura": False}
    hoje = hoje or _hoje()
    url = INFODENGUE.format(geo=m["codigo"], a0=hoje.year - 2, a1=hoje.year)
    linhas = cache.obter(("infodengue_hist", str(m["codigo"]), hoje.isoformat()), DIA, lambda: get_json(url, 60),
                         disco=True, velho_max=30 * DIA)
    serie = []
    for x in linhas or []:
        try:
            t = datetime.fromtimestamp(int(x["data_iniSE"]) / 1000, timezone.utc).date().isoformat()
        except (KeyError, TypeError, ValueError):
            continue
        serie.append({"t": t, "casos": x.get("casos_est") if x.get("casos_est") is not None else x.get("casos")})
    serie.sort(key=lambda s: s["t"])
    return {"cobertura": True, "serie": serie[-104:]}


def energia(lat, lon, janela="24h", hoje=None):
    uf = local.uf(lat, lon)
    if not uf:
        return {"cobertura": False}
    hoje = hoje or _hoje()
    ear_id, nome = infraestrutura.SUBSISTEMAS[infraestrutura.UF_SUBSISTEMA[uf]]
    pontos = {}
    for ano in (hoje.year - 2, hoje.year - 1, hoje.year):
        try:
            linhas = infraestrutura._ear_csv(ano)
        except Exception:
            continue
        for x in linhas:
            if (x.get("id_subsistema") or "").strip() == ear_id:
                try:
                    pontos[x["ear_data"][:10]] = round(float(x["ear_verif_subsistema_percentual"]), 1)
                except (KeyError, ValueError):
                    continue
    if not pontos:
        raise RuntimeError("ONS sem energia armazenada")
    limite = (hoje - timedelta(days=RETENCAO_DIAS)).isoformat()
    serie = [{"t": d, "pct": v} for d, v in sorted(pontos.items()) if d >= limite]
    amostra = serie[::7]  # um ponto por semana basta para 2 anos; o ultimo dia sempre entra
    if amostra[-1] is not serie[-1]:
        amostra.append(serie[-1])
    return {"cobertura": True, "subsistema": nome, "serie": amostra}


def alimentos(lat, lon, janela="24h"):
    uf = local.uf(lat, lon)
    if not uf:
        return {"cobertura": False}
    nivel, codigo = infraestrutura.AREA_IPCA.get(uf, ("n1", "all"))
    url = f"https://apisidra.ibge.gov.br/values/t/7060/{nivel}/{codigo}/v/63/p/last%20{MESES}/c315/7171"
    linhas = cache.obter(("ibge_ipca_hist", url), 6 * 3600, lambda: get_json(url), disco=True, velho_max=90 * DIA)[1:]
    serie = []
    for r in linhas:
        try:
            serie.append({"mes": f"{r['D3C'][:4]}-{r['D3C'][4:]}", "variacao": float(r["V"])})
        except (KeyError, ValueError):
            continue
    acum = 1.0
    for s in serie[-12:]:
        acum *= 1 + s["variacao"] / 100
    return {"cobertura": True, "area": linhas[0].get("D1N") if linhas else None, "propria": nivel != "n1",
            "serie": sorted(serie, key=lambda s: s["mes"]), "acumulado_12m": round(100 * (acum - 1), 1) if len(serie) >= 12 else None}


# --- series gravadas (fontes sem historico), so no ponto do .env -------------------------------
def preparar(con):
    con.execute("CREATE TABLE IF NOT EXISTS historico_diario(serie TEXT, dia TEXT, valor REAL, PRIMARY KEY(serie, dia))")


def registrar_casa(con, hoje=None):
    """Um valor por dia (o ultimo do dia vale) das fontes sem historico, no ponto do .env. Nunca levanta excecao."""
    hoje = (hoje or _hoje()).isoformat()
    valores = {}
    try:
        inf = infraestrutura.para_ponto(CASA_LAT, CASA_LON)
        if (inf.get("agua") or {}).get("agregado_pct") is not None:
            valores["reservatorios_pct"] = inf["agua"]["agregado_pct"]
        for p in (inf.get("combustivel") or {}).get("produtos") or []:
            chave = {"Gasolina comum": "gasolina", "Diesel S10": "diesel_s10", "Botijão de gás (13 kg)": "glp"}.get(p["nome"])
            if chave:
                valores[chave] = p["preco"]
    except Exception:
        pass
    try:
        ch = riscos.para_ponto(CASA_LAT, CASA_LON).get("chuva") or {}
        if ch.get("max_24h") is not None:
            valores["chuva_cemaden_max24"] = ch["max_24h"]
    except Exception:
        pass
    try:
        preparar(con)
        con.executemany("INSERT OR REPLACE INTO historico_diario VALUES(?,?,?)", [(k, hoje, v) for k, v in valores.items()])
        limite = (datetime.fromisoformat(hoje) - timedelta(days=RETENCAO_DIAS)).date().isoformat()
        con.execute("DELETE FROM historico_diario WHERE dia < ?", (limite,))
        con.commit()
    except Exception:
        pass
    return valores


def guardadas(lat, lon, janela="24h"):
    if dist_km(lat, lon, CASA_LAT, CASA_LON) > GUARDADAS_RAIO_KM:
        return {"cobertura": False}
    from . import banco
    con = banco.db()
    try:
        preparar(con)
        linhas = con.execute("SELECT serie, dia, valor FROM historico_diario ORDER BY dia").fetchall()
    finally:
        con.close()
    series = {}
    for serie, dia, valor in linhas:
        series.setdefault(serie, []).append({"t": dia, "v": valor})
    return {"cobertura": True, "desde": linhas[0][1] if linhas else None, "series": series}


# --- card ----------------------------------------------------------------------------------------
BLOCOS = {"clima": clima, "enso": enso, "atlantico": atlantico, "dengue": dengue, "energia": energia, "alimentos": alimentos, "guardadas": guardadas}


def para_ponto(lat, lon):
    return ambiente.consultar("tendencias", lat, lon, "24h", BLOCOS, lambda r: (VERDE, []), opcionais=("guardadas",))
