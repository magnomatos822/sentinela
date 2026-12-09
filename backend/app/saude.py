"""Saude no ponto do usuario, integrada ao resto do painel (AGENTS.md).

Blocos (consultados em paralelo; uma fonte fora so desliga o proprio bloco):
- ar e polen (app/ambiente.py, CAMS);
- calor e frio para a saude e UV: da previsao do card Tempo (app/tempo.py, mesmo cache, sem nova consulta);
- incendios perto: do card Riscos (mesmo cache) -> cruzados com o PM2.5 viram "fumaca provavel";
- doencas por mosquito (dengue, chikungunya, zika): InfoDengue por municipio, so no Brasil (malha do IBGE);
- virus respiratorios: FluNet da OMS (influenza e VSR) pelo pais;
- SRAG (sindrome respiratoria aguda grave): casos por semana no municipio e no estado de residencia, com UTI, obitos e
  virus (SIVEP-Gripe, app/srag.py, so no Brasil); informativo;
- mpox: casos confirmados por pais (OMS, semanal ou mensal conforme o pais) e, no Brasil, confirmados e provaveis por
  estado e municipio de residencia (e-SUS Sinan, microdados por ano); informativo;
- medicamentos na rede municipal: BNAFAR/Horus via API DATASUS, so no Brasil; a base so expoe a posicao atual e so o
  que tem em estoque, por isso cada consulta nova grava um snapshot no SQLite e o sinal e a queda de produtos
  distintos frente a uma posicao de >= 3 semanas atras (tabela saude_estoque);
- surtos da OMS, com os do pais do usuario em destaque (a OMS cita o pais so no titulo, em ingles).
Por cima, `recomendacoes` traduz tudo em acoes curtas para todos e para grupos sensiveis. Orientacao geral de saude
publica, nao conselho medico.
"""
import csv
import io
import zipfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from statistics import median

from . import ambiente, banco, cache, local, observatorio, srag
from .config import (AMARELO, MPOX_CACHE_S, MPOX_COMPARA_DIAS, MPOX_SERIE_DIAS, SINAN_MPOX_CACHE_S, SAUDE_CALOR, SAUDE_CALOR_EXTREMO_C, SAUDE_ESTOQUE_COMPARA_DIAS, SAUDE_ESTOQUE_PARADO_DIAS,
                     SAUDE_ESTOQUE_QUEDA_PCT, SAUDE_ESTOQUE_RETENCAO_DIAS, SAUDE_ESTOQUE_VENCE_DIAS,
                     SAUDE_ESTOQUE_VIGENTE_DIAS, SAUDE_FRIO_C, SAUDE_FUMACA_KM, SAUDE_FUMACA_PM25, SAUDE_GRIPE_ALTA_PCT,
                     SAUDE_INFODENGUE, SAUDE_SEMANAS, SAUDE_UV_RECOMENDA, VERDE, VERMELHO, OBS_CALOR_NIVEL, OBS_FONTE_CALOR, LARANJA)
from .config import AMB_AQI
from .util import get_json, http_get, ler_data, link_seguro, nivel_por, previsao

OMS = "https://www.who.int/api/news/diseaseoutbreaknews?$orderby=PublicationDateAndTime%20desc&$top=10"
SURTO_RECENTE_DIAS = 30
INFODENGUE = "https://info.dengue.mat.br/api/alertcity"
DOENCAS = [("dengue", "Dengue"), ("chikungunya", "Chikungunya"), ("zika", "Zika")]
NIVEIS_INFODENGUE = {1: "baixo", 2: "atenção", 3: "transmissão sustentada", 4: "epidemia"}
FLUNET = "https://xmart-api-public.who.int/FLUMART/VIW_FNT"
OMS_MPOX = ("https://xmart-api-public.who.int/MPX/V_MPX_VALIDATED_DAILY?$filter=ISO3%20eq%20'{iso3}'"
            "&$orderby=DATE%20desc&$top=120&$select=DATE,NEW_CONF_CASES,NEW_CONF_DEATHS,TOTAL_CONF_CASES,TOTAL_CONF_DEATHS")
# microdados do e-SUS Sinan/Mpox (dadosabertos.saude.gov.br/dataset/mpox), um zip por ano; ano nao publicado = 403
SINAN_MPOX = "https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/mpox/csv/MPX_{ano}_OPENDATASUS.csv.zip"
SINAN_CASO = {"1": "confirmado", "3": "provável"}   # os unicos codigos de classi_fin descritos no dicionario de dados
BNAFAR = "https://apidadosabertos.saude.gov.br/daf/estoque-medicamentos-bnafar-horus"
BNAFAR_PAGINA, BNAFAR_MAX_PAGINAS = 10000, 5
PROGRAMAS = {"AF": "Farmácia básica", "DST": "IST/HIV e hepatites", "JUD": "Demandas judiciais", "ODONTO": "Odontologia",
             "PRODSAUDE": "Produtos para a saúde", "SAUDMULHER": "Saúde da mulher", "DIAB": "Diabetes", "HIPERT": "Hipertensão",
             "ESTRAT": "Estratégico", "ESPEC": "Especializado", "TB": "Tuberculose", "HANS": "Hanseníase"}
CALOR = ["sem risco", "moderado", "alto", "extremo"]


# --- blocos --------------------------------------------------------------------------------------
def surtos(lat, lon, janela="24h", agora=None):
    agora = agora or datetime.now(timezone.utc)
    pais = local.pais(lat, lon)
    nomes = [n.lower() for n in (pais or {}).get("nomes_en") or []]
    lista = []
    for it in get_json(OMS).get("value") or []:
        titulo = it.get("Title") or it.get("OverrideTitle") or ""
        dt = ler_data(it.get("PublicationDateAndTime") or it.get("PublicationDate") or "")
        caminho = it.get("ItemDefaultUrl") or ""
        lista.append({
            "titulo": titulo, "data": dt.isoformat() if dt else None,
            "recente": bool(dt and agora - dt < timedelta(days=SURTO_RECENTE_DIAS)),
            "seu_pais": any(n in titulo.lower() for n in nomes),
            "link": link_seguro("https://www.who.int/emergencies/disease-outbreak-news/item" + caminho) if caminho else None,
        })
    lista.sort(key=lambda s: not s["seu_pais"])  # os do seu pais primeiro; o resto segue a ordem da OMS (mais novos)
    return {"pais": (pais or {}).get("nome"), "lista": lista}


def calor(lat, lon, janela="24h"):
    """Risco de calor (e frio) para a saude nas proximas 48 h e UV de hoje, a partir do card Tempo."""
    from . import tempo  # import tardio: tempo nao depende de saude
    t = tempo.para_ponto(lat, lon, janela)
    dias = t.get("dias") or []
    hoje_amanha, noites = dias[:2], dias[1:3]  # a minima do dia N e a madrugada: noite seguinte a hoje = dias[1]
    sens = [(d["sensacao_max"], d["dia"]) for d in hoje_amanha if d.get("sensacao_max") is not None]
    sens_min = [d["sensacao_min"] for d in hoje_amanha if d.get("sensacao_min") is not None]
    noite = [(d["min"], d["dia"]) for d in noites if d.get("min") is not None]
    smax, dia_smax = max(sens) if sens else (None, None)
    nmax, dia_noite = max(noite) if noite else (None, None)
    risco = 0
    for i, nome in ((1, "moderado"), (2, "alto")):
        lim_s, lim_n = SAUDE_CALOR[nome]
        if (smax is not None and smax >= lim_s) or (nmax is not None and nmax >= lim_n):
            risco = i
    if smax is not None and smax >= SAUDE_CALOR_EXTREMO_C:
        risco = 3
    uv = t.get("uv")
    return {"risco": risco, "categoria": CALOR[risco], "sensacao_max": smax, "dia_sensacao": dia_smax,
            "noite_min": nmax, "dia_noite": dia_noite, "sensacao_min": min(sens_min) if sens_min else None,
            "uv": uv and {"max": uv["max"], "hora_max": uv["hora_max"], "categoria": uv["categoria"], "cor": uv["cor"]}}


def incendios(lat, lon, janela="24h"):
    """Incendios a ate 25 km nas ultimas 24 h, do card Riscos (mesmo cache)."""
    from . import riscos
    f = riscos.para_ponto(lat, lon, janela).get("fogo") or {}
    return {"ativo": bool(f.get("ativo")), "incendios": f.get("incendios") or []}


def _semana_epi(dt):
    a, s, _ = dt.isocalendar()
    return a, s


def mosquitos(lat, lon, janela="24h", agora=None):
    """Dengue, chikungunya e zika no municipio (InfoDengue). So no Brasil: fora, cobertura=False."""
    m = local.municipio(lat, lon)
    if not m:
        return {"cobertura": (local.pais(lat, lon) or {}).get("codigo") == "BR", "municipio": None, "doencas": [], "sem_dados": []}
    agora = agora or datetime.now(timezone.utc)
    (a1, s1), (a2, s2) = _semana_epi(agora - timedelta(weeks=SAUDE_SEMANAS + 4)), _semana_epi(agora)

    def uma(doenca):
        chave, nome = doenca
        linhas = get_json(f"{INFODENGUE}?geocode={m['codigo']}&disease={chave}&format=json"
                          f"&ew_start={s1}&ew_end={s2}&ey_start={a1}&ey_end={a2}")
        linhas = sorted((x for x in linhas or [] if isinstance(x.get("SE"), int)), key=lambda x: x["SE"])
        if not linhas:
            return None
        u = linhas[-1]
        inicio = lambda x: datetime.fromtimestamp((x.get("data_iniSE") or 0) / 1000, timezone.utc).date().isoformat()
        return {"chave": chave, "nome": nome, "nivel": int(u.get("nivel") or 1),
                "nivel_nome": NIVEIS_INFODENGUE.get(int(u.get("nivel") or 1), "?"),
                "casos_est": u.get("casos_est"), "casos": u.get("casos"), "incidencia": u.get("p_inc100k"),
                "rt": u.get("Rt"), "semana": f"{u['SE'] % 100}/{u['SE'] // 100}", "inicio_semana": inicio(u),
                "municipio": u.get("municipio_nome") or "",
                "serie": [{"t": inicio(x), "casos": x.get("casos_est")} for x in linhas[-SAUDE_SEMANAS:]]}

    with ThreadPoolExecutor(len(DOENCAS)) as ex:
        futuros = [ex.submit(uma, d) for d in DOENCAS]
    doencas, erros, sem_dados = [], [], []
    for (_, nome_d), f in zip(DOENCAS, futuros):
        try:
            if (d := f.result()) is not None:
                doencas.append(d)
            else:
                sem_dados.append(nome_d)  # o InfoDengue nao publica serie dessa doenca para o municipio
        except Exception as e:
            erros.append(e)
            sem_dados.append(nome_d)
    if erros and not doencas:
        raise erros[0]
    nome = next((d["municipio"] for d in doencas if d["municipio"]), "")
    return {"cobertura": True, "municipio": {"codigo": m["codigo"], "nome": nome}, "doencas": doencas, "sem_dados": sem_dados}


def respiratorios(lat, lon, janela="24h", agora=None):
    """Influenza (positividade) e VSR por semana no pais (FluNet/OMS), somando os sistemas de vigilancia.
    Semana com bem menos amostras que o normal ainda esta chegando: fica fora da tendencia."""
    p = local.pais(lat, lon)
    if not p or not p.get("codigo3"):
        return {"cobertura": False, "pais": None, "semanas": [], "tendencia": None}
    agora = agora or datetime.now(timezone.utc)
    desde = (agora - timedelta(weeks=SAUDE_SEMANAS + 4)).date().isoformat()
    d = get_json(f"{FLUNET}?$filter=COUNTRY_CODE%20eq%20'{p['codigo3']}'%20and%20ISO_WEEKSTARTDATE%20ge%20{desde}"
                 f"&$select=ISO_WEEKSTARTDATE,ISO_YEAR,ISO_WEEK,SPEC_PROCESSED_NB,INF_ALL,RSV&$top=500")
    por = {}
    for x in d.get("value") or []:
        s = por.setdefault(x["ISO_WEEKSTARTDATE"], {"t": x["ISO_WEEKSTARTDATE"], "semana": f"{x['ISO_WEEK']}/{x['ISO_YEAR']}",
                                                     "amostras": 0, "influenza": 0, "vsr": 0, "tem_vsr": False})
        s["amostras"] += x.get("SPEC_PROCESSED_NB") or 0
        s["influenza"] += x.get("INF_ALL") or 0
        if x.get("RSV") is not None:
            s["vsr"] += x["RSV"]
            s["tem_vsr"] = True
    semanas = sorted(por.values(), key=lambda s: s["t"])[-SAUDE_SEMANAS:]
    if not semanas:
        return {"cobertura": False, "pais": p["nome"], "semanas": [], "tendencia": None}
    ref = median([s["amostras"] for s in semanas[:-1]] or [semanas[-1]["amostras"]])
    for s in semanas:
        s["positividade"] = round(100 * s["influenza"] / s["amostras"], 1) if s["amostras"] else None
        s["completa"] = s["amostras"] >= 0.3 * ref
        s["vsr"] = s["vsr"] if s.pop("tem_vsr") else None
    ok = [s for s in semanas if s["completa"] and s["positividade"] is not None]
    tendencia = None
    if len(ok) >= 4:
        agora_p = (ok[-1]["positividade"] + ok[-2]["positividade"]) / 2
        antes_p = (ok[-3]["positividade"] + ok[-4]["positividade"]) / 2
        tendencia = ("subindo" if agora_p >= antes_p * 1.25 and agora_p - antes_p >= 2
                     else "caindo" if agora_p <= antes_p * 0.8 and antes_p - agora_p >= 2 else "estável")
    return {"cobertura": True, "pais": p["nome"], "semanas": semanas, "tendencia": tendencia,
            "ultima": ok[-1] if ok else None}


def _mpox_pais(p, agora):
    """Casos confirmados de mpox no pais (OMS). A OMS publica por semana para uns paises e por mes para outros, com
    ~1 mes de atraso; por isso a comparacao e por dias (ultimos ~3 meses de dados x os ~3 anteriores), nao por semanas."""
    url = OMS_MPOX.format(iso3=p["codigo3"])
    linhas = cache.obter(("oms_mpox", p["codigo3"]), MPOX_CACHE_S, lambda: get_json(url).get("value") or [],
                         disco=True, velho_max=30 * 86400)
    pontos = sorted(((x["DATE"][:10], int(x.get("NEW_CONF_CASES") or 0), int(x.get("NEW_CONF_DEATHS") or 0), x)
                     for x in linhas if x.get("DATE")), key=lambda t: t[0])
    if not pontos:
        return {"sem_registro": True}
    datas = [date.fromisoformat(d) for d, *_ in pontos]
    passos = [(b - a).days for a, b in zip(datas, datas[1:])]
    # pelos ultimos intervalos: alguns paises eram semanais em 2022 e hoje sao mensais
    cadencia = None if not passos else "semanal" if median(passos[-6:]) <= 10 else "mensal"
    ult = datas[-1]
    soma = lambda de, ate: sum(c for d, c, *_ in pontos if de < date.fromisoformat(d) <= ate)
    meio = ult - timedelta(days=MPOX_COMPARA_DIAS)
    comparavel = datas[0] <= meio - timedelta(days=MPOX_COMPARA_DIAS)   # ha dado para os 3 meses anteriores inteiros
    d_ult, c_ult, m_ult, x_ult = pontos[-1]
    return {"sem_registro": False, "cadencia": cadencia,
            "ultimo": {"data": d_ult, "casos": c_ult, "mortes": m_ult},
            "atraso_dias": (agora.date() - ult).days,
            "recentes": soma(meio, ult), "anteriores": soma(meio - timedelta(days=MPOX_COMPARA_DIAS), meio) if comparavel else None,
            "compara_dias": MPOX_COMPARA_DIAS,
            "total_casos": x_ult.get("TOTAL_CONF_CASES"), "total_mortes": x_ult.get("TOTAL_CONF_DEATHS"),
            "serie": [{"t": d, "casos": c, "mortes": m} for d, c, m, _ in pontos
                      if date.fromisoformat(d) > ult - timedelta(days=MPOX_SERIE_DIAS)]}


def _data_sinan(s):
    try:
        return datetime.strptime((s or "").strip(), "%d/%m/%Y").date().isoformat()
    except ValueError:
        return None


def ler_sinan_mpox(conteudo):
    """Zip do e-SUS Sinan/Mpox -> {"ate": ultima notificacao do arquivo, "casos": [[uf, municipio6, data, classe, obito]]}.
    So entram confirmados e provaveis (SINAN_CASO); `data` = inicio dos sintomas, senao a notificacao."""
    with zipfile.ZipFile(io.BytesIO(conteudo)) as z:
        texto = z.read(next(n for n in z.namelist() if n.lower().endswith(".csv"))).decode("utf-8-sig", "replace")
    ate, casos = None, []
    for x in csv.DictReader(io.StringIO(texto), delimiter=";"):
        notific = _data_sinan(x.get("dt_notific"))
        if notific and (ate is None or notific > ate):
            ate = notific
        classe = (x.get("classi_fin") or "").strip()
        uf = (x.get("co_uf_res") or "").strip()
        dia = _data_sinan(x.get("dt_sin_pri")) or notific
        if classe in SINAN_CASO and uf and dia:
            casos.append([uf, (x.get("id_mn_resi") or "").strip()[:6], dia, classe, (x.get("evolucao") or "").strip() == "1"])
    return {"ate": ate, "casos": casos}


def _sinan_ano(ano):
    url = SINAN_MPOX.format(ano=ano)
    return cache.obter(("sinan_mpox", ano), SINAN_MPOX_CACHE_S, lambda: ler_sinan_mpox(http_get(url)),
                       disco=True, velho_max=60 * 86400)


def mpox_estado(lat, lon, agora):
    """Confirmados e provaveis de mpox no estado e no municipio de residencia (e-SUS Sinan), 12 meses ate a ultima
    notificacao publicada, por semana de inicio dos sintomas. Recorte pelo codigo IBGE, nunca por texto."""
    m = local.municipio(lat, lon)
    if not m:
        return None
    codigo = str(m["codigo"])
    anos, erro = {}, None
    for ano in (agora.year, agora.year - 1):                 # o ano atual pode nao ter sido publicado (403)
        try:
            anos[ano] = _sinan_ano(ano)
        except Exception as e:
            erro = erro or e
    datas = [a["ate"] for a in anos.values() if a["ate"]]
    if not datas:
        raise erro or ValueError("e-SUS Sinan sem notificações")
    ate = max(datas)
    ref = date.fromisoformat(ate)
    inicio_dados = date(min(anos), 1, 1)                     # sem o ano anterior, nao ha como comparar janelas de lá
    casos = [c for a in anos.values() for c in a["casos"] if c[0] == codigo[:2]]
    dentro = lambda c, dias, fim=ref: fim - timedelta(days=dias) < date.fromisoformat(c[2]) <= fim
    ano12 = [c for c in casos if dentro(c, 365)]
    meio = ref - timedelta(days=MPOX_COMPARA_DIAS)
    comparavel = inicio_dados <= meio - timedelta(days=MPOX_COMPARA_DIAS)
    semanas = defaultdict(int)
    for c in ano12:
        d = date.fromisoformat(c[2])
        semanas[(d - timedelta(days=d.weekday())).isoformat()] += 1
    seg = ref - timedelta(days=ref.weekday())
    serie = [{"t": (seg - timedelta(weeks=i)).isoformat(), "casos": semanas.get((seg - timedelta(weeks=i)).isoformat(), 0)}
             for i in range(51, -1, -1)]
    try:
        nomes = local.nome_municipio(codigo) or {}
    except Exception:
        nomes = {}
    return {"uf": local.uf(lat, lon), "uf_nome": nomes.get("uf_nome") or local.uf(lat, lon), "ate": ate,
            "atraso_dias": (agora.date() - ref).days,
            "confirmados_12m": sum(1 for c in ano12 if c[3] == "1"), "provaveis_12m": sum(1 for c in ano12 if c[3] == "3"),
            "obitos_12m": sum(1 for c in ano12 if c[4]),
            "recentes": sum(1 for c in casos if dentro(c, MPOX_COMPARA_DIAS)),
            "anteriores": sum(1 for c in casos if dentro(c, MPOX_COMPARA_DIAS, meio)) if comparavel else None,
            "compara_dias": MPOX_COMPARA_DIAS,
            "municipio": {"nome": nomes.get("nome"), "casos_12m": sum(1 for c in ano12 if c[1] == codigo[:6])},
            "serie": serie}


def mpox(lat, lon, janela="24h", agora=None):
    """Mpox: pais pela OMS (qualquer pais) e, no Brasil, estado e municipio pelo e-SUS Sinan. Uma fonte fora so
    apaga a sua parte. Sem regua de gravidade nas fontes: informativo, nao muda o nivel."""
    p = local.pais(lat, lon)
    if not p or not p.get("codigo3"):
        return {"cobertura": False, "pais": None}
    agora = agora or datetime.now(timezone.utc)
    pais_r, erro_pais, estado, erro_estado = None, None, None, None
    try:
        pais_r = _mpox_pais(p, agora)
    except Exception as e:
        erro_pais = f"OMS indisponível ({type(e).__name__})"
    if p.get("codigo") == "BR":
        try:
            estado = mpox_estado(lat, lon, agora)
        except Exception as e:
            erro_estado = f"e-SUS Sinan indisponível ({type(e).__name__})"
    if pais_r is None and estado is None:
        raise RuntimeError(erro_pais)
    return {"cobertura": True, "pais": p["nome"], **(pais_r or {}), "erro_pais": erro_pais,
            "estado": estado, "erro_estado": erro_estado}


# --- medicamentos na rede municipal (BNAFAR/Horus) -----------------------------------------------
def preparar_estoque(con):
    con.execute("CREATE TABLE IF NOT EXISTS saude_estoque(ts TEXT, municipio TEXT, posicao TEXT, programa TEXT, "
                "produtos INTEGER, lotes INTEGER, vencendo INTEGER)")
    con.execute("CREATE INDEX IF NOT EXISTS i_estoque ON saude_estoque(municipio, posicao)")


def _linhas_bnafar(codigo6):
    linhas = []
    for pagina in range(BNAFAR_MAX_PAGINAS):
        d = get_json(f"{BNAFAR}?codigo_municipio={codigo6}&limit={BNAFAR_PAGINA}&offset={pagina * BNAFAR_PAGINA}")
        lote = next((v for v in d.values() if isinstance(v, list)), []) if isinstance(d, dict) else d  # a lista, seja qual for a chave
        linhas += lote or []
        if len(lote or []) < BNAFAR_PAGINA:
            break
    return linhas


def resumir_estoque(linhas, hoje):
    """Agrega a posicao vigente (linhas ate SAUDE_ESTOQUE_VIGENTE_DIAS da posicao mais nova) por programa."""
    datas = sorted({x.get("data_posicao_estoque") for x in linhas if x.get("data_posicao_estoque")})
    if not datas:
        return None
    posicao = date.fromisoformat(datas[-1][:10])
    vigentes = [x for x in linhas if (posicao - date.fromisoformat(x["data_posicao_estoque"][:10])).days <= SAUDE_ESTOQUE_VIGENTE_DIAS]
    por = defaultdict(lambda: {"produtos": set(), "lotes": 0, "vencendo": 0})
    unidades, unidades_paradas = set(), set()
    for x in linhas:
        (unidades if x in vigentes else unidades_paradas).add(x.get("codigo_cnes"))
    limite_venc = posicao + timedelta(days=SAUDE_ESTOQUE_VENCE_DIAS)
    for x in vigentes:
        p = por[(x.get("sigla_programa_saude") or "OUTROS").upper()]
        p["produtos"].add(x.get("codigo_catmat"))
        p["lotes"] += 1
        v = (x.get("data_validade") or "")[:10]
        try:
            if v and date.fromisoformat(v) <= limite_venc:
                p["vencendo"] += 1
        except ValueError:
            pass
    programas = [{"sigla": s, "nome": PROGRAMAS.get(s, s), "produtos": len(p["produtos"]), "lotes": p["lotes"], "vencendo_30d": p["vencendo"]}
                 for s, p in sorted(por.items(), key=lambda kv: -len(kv[1]["produtos"]))]
    return {"posicao": posicao.isoformat(), "dias_desde_posicao": (hoje - posicao).days, "unidades": len(unidades),
            "unidades_paradas": len(unidades_paradas - unidades), "programas": programas,
            "produtos": sum(p["produtos"] for p in programas), "lotes": len(vigentes),
            "vencendo_30d": sum(p["vencendo_30d"] for p in programas),
            "municipio_nome": next((x.get("municipio") for x in vigentes if x.get("municipio")), "")}


def _guardar_e_comparar(codigo, r, agora):
    """Grava o snapshot desta posicao (uma vez) e busca a posicao mais recente com >= SAUDE_ESTOQUE_COMPARA_DIAS."""
    con = banco.db()
    try:
        preparar_estoque(con)
        if not con.execute("SELECT 1 FROM saude_estoque WHERE municipio=? AND posicao=? LIMIT 1", (codigo, r["posicao"])).fetchone():
            con.executemany("INSERT INTO saude_estoque VALUES(?,?,?,?,?,?,?)",
                            [(agora.isoformat(), codigo, r["posicao"], p["sigla"], p["produtos"], p["lotes"], p["vencendo_30d"])
                             for p in r["programas"]])
            con.execute("DELETE FROM saude_estoque WHERE posicao < ?", ((agora - timedelta(days=SAUDE_ESTOQUE_RETENCAO_DIAS)).date().isoformat(),))
            con.commit()
        corte = (date.fromisoformat(r["posicao"]) - timedelta(days=SAUDE_ESTOQUE_COMPARA_DIAS)).isoformat()
        ref = con.execute("SELECT MAX(posicao) FROM saude_estoque WHERE municipio=? AND posicao<=?", (codigo, corte)).fetchone()[0]
        antes = {}
        if ref:
            antes = {p: n for p, n in con.execute("SELECT programa, produtos FROM saude_estoque WHERE municipio=? AND posicao=?", (codigo, ref))}
        historico = [{"t": p, "produtos": n} for p, n in con.execute(
            "SELECT posicao, SUM(produtos) FROM saude_estoque WHERE municipio=? GROUP BY posicao ORDER BY posicao", (codigo,))]
    finally:
        con.close()
    return ref, antes, historico


def medicamentos(lat, lon, janela="24h", agora=None):
    """Estoque da rede municipal (BNAFAR/Horus) com comparacao a uma posicao anterior guardada. So no Brasil."""
    m = local.municipio(lat, lon)
    if not m:
        return {"cobertura": (local.pais(lat, lon) or {}).get("codigo") == "BR", "municipio": None, "reporta": False}
    agora = agora or datetime.now(timezone.utc)
    r = resumir_estoque(_linhas_bnafar(m["codigo"][:6]), agora.date())
    if not r:
        return {"cobertura": True, "municipio": {"codigo": m["codigo"], "nome": ""}, "reporta": False}
    ref, antes, historico = _guardar_e_comparar(m["codigo"], r, agora)
    var = lambda atual, ant: round(100 * (atual - ant) / ant, 1) if ant else None
    for p in r["programas"]:
        p["produtos_antes"] = antes.get(p["sigla"])
        p["variacao_pct"] = var(p["produtos"], p["produtos_antes"])
    total_antes = sum(antes.values()) if antes else None
    return {"cobertura": True, "municipio": {"codigo": m["codigo"], "nome": r.pop("municipio_nome")},
            "reporta": r["dias_desde_posicao"] <= SAUDE_ESTOQUE_PARADO_DIAS, **r, "posicao_anterior": ref,
            "produtos_antes": total_antes, "variacao_pct": var(r["produtos"], total_antes), "historico": historico}


def motivos_medicamentos(e):
    if not e or not e.get("reporta"):
        return []
    af = next((p for p in e["programas"] if p["sigla"] == "AF"), None)
    for nome, atual, var in ((("farmácia básica"), af and af["produtos"], af and af["variacao_pct"]), ("rede municipal", e["produtos"], e["variacao_pct"])):
        if var is not None and var <= -SAUDE_ESTOQUE_QUEDA_PCT:
            return [(AMARELO, f"{nome} com {abs(var):.0f}% menos produtos em estoque que em {e['posicao_anterior'][8:10]}/{e['posicao_anterior'][5:7]} "
                              f"({atual} produtos, posição de {e['posicao'][8:10]}/{e['posicao'][5:7]})")]
    return []


# --- cruzamentos e nivel -------------------------------------------------------------------------
def fumaca(r):
    """Incendio perto (Riscos) + PM2.5 alto agora (ar) -> fumaca provavel."""
    inc = [i for i in ((r.get("incendios") or {}).get("incendios") or []) if i["km"] <= SAUDE_FUMACA_KM]
    pm = next((p["valor"] for p in ((r.get("ar") or {}).get("poluentes") or []) if p["chave"] == "pm2_5"), None)
    if inc and pm is not None and pm >= SAUDE_FUMACA_PM25:
        return {"provavel": True, "incendio_km": inc[0]["km"], "pm25": pm}
    return {"provavel": False, "incendio_km": inc[0]["km"] if inc else None, "pm25": pm}


def motivos_surtos(s):
    if not s:
        return []
    meus = [x for x in s["lista"] if x["seu_pais"] and x["recente"]]
    return [(AMARELO, f"surto recente no seu país (OMS): {meus[0]['titulo']}")] if meus else []


def motivos_calor(c, so_frio=False):
    """so_frio: o calor vem do protocolo oficial do municipio (observatorio), o generico fica so com o frio."""
    if not c:
        return []
    saida = []
    if not so_frio and c["risco"] == 3:
        saida.append((previsao(VERMELHO), f"calor extremo para a saúde: sensação de até {c['sensacao_max']:.0f} °C"))
    elif not so_frio and c["risco"] == 2:
        partes = []
        if c["sensacao_max"] is not None and c["sensacao_max"] >= SAUDE_CALOR["alto"][0]:
            partes.append(f"sensação de até {c['sensacao_max']:.0f} °C")
        if c["noite_min"] is not None and c["noite_min"] >= SAUDE_CALOR["alto"][1]:
            partes.append(f"noite sem alívio ({c['noite_min']:.0f} °C)")
        saida.append((AMARELO, "calor alto para a saúde: " + " e ".join(partes)))
    if c.get("sensacao_min") is not None and c["sensacao_min"] <= SAUDE_FRIO_C[1]:
        saida.append((AMARELO, f"frio intenso para a saúde: sensação de {c['sensacao_min']:.0f} °C"))
    return saida


def motivos_mosquitos(m):
    if not m or not m.get("doencas"):
        return []
    d = max(m["doencas"], key=lambda x: x["nivel"])
    n = nivel_por(d["nivel"], SAUDE_INFODENGUE)   # as 4 cores do proprio InfoDengue
    texto = {VERMELHO: "em epidemia", LARANJA: "com transmissão sustentada", AMARELO: "em atenção"}.get(n)
    return [(n, f"{d['nome'].lower()} {texto} no seu município (InfoDengue, semana {d['semana']})")] if texto else []


def motivos_por_bloco(r):
    """Fonte unica dos motivos, por bloco: a fumaca aparece no bloco do ar (e onde o painel a mostra)."""
    f = fumaca(r)
    m_fumaca = [(AMARELO, f"fumaça provável: incêndio a {f['incendio_km']:.0f} km e PM2.5 {f['pm25']:.0f} µg/m³")] if f["provavel"] else []
    oficial = calor_oficial(r)
    return {"ar": ambiente.motivos_ar(r.get("ar")) + m_fumaca, "calor_oficial": observatorio.motivos_calor(oficial),
            "calor": motivos_calor(r.get("calor"), so_frio=bool(oficial)), "mosquitos": motivos_mosquitos(r.get("mosquitos")),
            "medicamentos": motivos_medicamentos(r.get("medicamentos")), "surtos": motivos_surtos(r.get("surtos"))}


def avaliar(r):
    return ambiente.consolidar(ambiente.juntar(motivos_por_bloco(r)))


def calor_oficial(r):
    """Protocolo municipal de calor quando o ponto esta na cobertura e a fonte respondeu; senao None."""
    c = r.get("calor_oficial")
    return c if c and c.get("cobertura") and c.get("nivel") else None


def _rec(grupo, texto, fonte, card="saude", nivel=AMARELO):
    return {"grupo": grupo, "texto": texto, "fonte": fonte, "card": card, "nivel": nivel}


def recomendacoes(r):
    """Acoes curtas, do mais grave ao menos, para todos e para grupos sensiveis (criancas, idosos, gestantes e
    quem tem doenca respiratoria ou cardiaca). Cada uma diz a fonte e o card de origem."""
    saida = []
    a = r.get("ar") or {}
    aqi = a.get("aqi")
    f = fumaca(r)
    if f["provavel"]:
        saida.append(_rec("todos", f"Fumaça provável (incêndio a {f['incendio_km']:.0f} km): mantenha janelas fechadas e use máscara PFF2 se precisar sair.",
                          "NASA FIRMS + CAMS", "riscos"))
    if isinstance(aqi, (int, float)) and aqi >= AMB_AQI[1]:
        saida.append(_rec("todos", f"Ar insalubre (AQI {aqi}): reduza esforço ao ar livre; sensíveis devem evitar.", "CAMS", nivel=nivel_por(aqi, AMB_AQI)))
    elif isinstance(aqi, (int, float)) and aqi >= 101:
        saida.append(_rec("sensiveis", f"Ar insalubre para sensíveis (AQI {aqi}): evite esforço prolongado ao ar livre.", "CAMS"))
    c = r.get("calor") or {}
    oficial = calor_oficial(r)
    if oficial:
        nivel = OBS_CALOR_NIVEL.get(oficial["nivel"], VERDE)
        texto = f"Protocolo de calor em {oficial['nivel_nome']}"
        texto += f": {oficial['acao']}" if oficial.get("acao") else "."
        saida.append(_rec("todos", texto, OBS_FONTE_CALOR, nivel=nivel))
        if oficial["nivel"] >= 2:
            saida.append(_rec("sensiveis", "Idosos, crianças, gestantes e quem trabalha ao ar livre sofrem mais com o calor: "
                              "mantenha ambientes ventilados, ofereça água e observe sinais de desidratação.",
                              OBS_FONTE_CALOR, nivel=nivel))
    elif c.get("risco", 0) >= 1:
        quando = " à noite" if c.get("noite_min") is not None and c["noite_min"] >= SAUDE_CALOR["moderado"][1] else ""
        nivel = previsao(VERMELHO) if c["risco"] == 3 else AMARELO if c["risco"] == 2 else VERDE   # previsao: no maximo Alerta
        saida.append(_rec("todos", f"Calor {c['categoria']}: beba água ao longo do dia e evite sol e esforço das 10h às 16h.",
                          "Open-Meteo", "clima", nivel))
        saida.append(_rec("sensiveis", f"Idosos, crianças e gestantes sofrem mais com o calor{quando}: mantenha ambientes ventilados e observe sinais de desidratação.",
                          "Open-Meteo", "clima", nivel))
    if c.get("sensacao_min") is not None and c["sensacao_min"] <= SAUDE_FRIO_C[0]:
        saida.append(_rec("sensiveis", f"Frio (sensação de {c['sensacao_min']:.0f} °C): agasalhe crianças e idosos e evite exposição prolongada.",
                          "Open-Meteo", "clima", AMARELO if c["sensacao_min"] <= SAUDE_FRIO_C[1] else VERDE))
    uv = c.get("uv")
    if uv and uv["max"] >= SAUDE_UV_RECOMENDA:
        saida.append(_rec("todos", f"UV {uv['max']:.0f} ({uv['categoria'].lower()}) com pico às {uv['hora_max']}: protetor solar, chapéu e sombra perto desse horário.",
                          "Open-Meteo", "clima", VERDE))
    m = r.get("mosquitos") or {}
    for d in sorted(m.get("doencas") or [], key=lambda x: -x["nivel"]):
        if d["nivel"] >= 3:
            saida.append(_rec("todos", f"{d['nome']} em {d['nivel_nome']} no seu município: febre com dor no corpo ou manchas é motivo para procurar atendimento; não se automedique.",
                              "InfoDengue", nivel=nivel_por(d["nivel"], SAUDE_INFODENGUE)))
            break
    if any(d["nivel"] >= 2 for d in m.get("doencas") or []):
        saida.append(_rec("todos", "Condições favoráveis ao Aedes: elimine água parada e use repelente.", "InfoDengue", nivel=VERDE))
    g = r.get("respiratorios") or {}
    u = g.get("ultima")
    if u and u["positividade"] is not None and (u["positividade"] >= SAUDE_GRIPE_ALTA_PCT or g.get("tendencia") == "subindo"):
        saida.append(_rec("sensiveis", f"Gripe {'em alta' if g.get('tendencia') == 'subindo' else 'circulando'} no país ({u['positividade']:.0f}% dos testes): mantenha a vacina em dia e use máscara se tiver sintomas.",
                          "OMS FluNet", nivel=VERDE))
    if motivos_medicamentos(r.get("medicamentos")):
        e = r["medicamentos"]
        saida.append(_rec("todos", f"A rede municipal tem menos remédios em estoque do que há 3 semanas (posição de {e['posicao'][8:10]}/{e['posicao'][5:7]}): "
                          "confira seu medicamento de uso contínuo na farmácia da UBS antes de acabar e, se faltar, peça a prescrição com antecedência.",
                          "BNAFAR/Hórus (DATASUS)"))
    meus = [x for x in (r.get("surtos") or {}).get("lista", []) if x["seu_pais"] and x["recente"]]
    if meus:
        saida.append(_rec("todos", f"Surto recente no seu país: {meus[0]['titulo']}. Veja o boletim da OMS.", "OMS", nivel=AMARELO))
    pol = [p for p in a.get("polen") or [] if p["valor"] >= 50]
    if pol:
        saida.append(_rec("sensiveis", f"Pólen alto ({', '.join(p['nome'] for p in pol)}): alérgicos devem evitar atividades ao ar livre.", "CAMS", nivel=VERDE))
    return sorted(saida, key=lambda x: -x["nivel"])


BLOCOS = {"ar": lambda la, lo, j: ambiente.ar(la, lo, janela=j), "calor": calor, "incendios": incendios,
          "mosquitos": lambda la, lo, j: mosquitos(la, lo, j), "respiratorios": lambda la, lo, j: respiratorios(la, lo, j),
          "srag": lambda la, lo, j: srag.srag(la, lo, j),
          "mpox": lambda la, lo, j: mpox(la, lo, j), "medicamentos": lambda la, lo, j: medicamentos(la, lo, j), "surtos": surtos,
          "calor_oficial": lambda la, lo, j: observatorio.calor(la, lo)}


def para_ponto(lat, lon, janela="24h"):
    r = ambiente.consultar("saude", lat, lon, janela, BLOCOS, avaliar, opcionais=("incendios", "calor_oficial"),
                           por_bloco=motivos_por_bloco)
    return {**r, "fumaca": fumaca(r), "recomendacoes": recomendacoes(r)}


def resumo(r):
    partes = []
    a = r.get("ar")
    if a and a.get("aqi") is not None:
        partes.append(f"Ar {a['categoria'].lower()} (AQI {a['aqi']})")
    if (r.get("fumaca") or {}).get("provavel"):
        partes.append("fumaça provável")
    c = r.get("calor")
    oficial = calor_oficial(r)
    if oficial:
        partes.append(f"protocolo de calor: {oficial['nivel_nome']}")
    elif c and c["risco"] >= 1:
        partes.append(f"calor {c['categoria']}")
    m = r.get("mosquitos")
    if m and m.get("doencas"):
        d = next(x for x in m["doencas"] if x["chave"] == "dengue") if any(x["chave"] == "dengue" for x in m["doencas"]) else m["doencas"][0]
        partes.append(f"{d['nome'].lower()} {d['nivel_nome']}")
    if motivos_medicamentos(r.get("medicamentos")):
        partes.append(f"farmácia municipal com {abs(r['medicamentos']['variacao_pct'] or 0):.0f}% menos produtos")
    s = r.get("surtos")
    if s:
        meus = sum(1 for x in s["lista"] if x["seu_pais"] and x["recente"])
        if meus:
            partes.append(f"{meus} surto(s) recente(s) no seu país")
    return " · ".join(partes) or "Sem dados de saúde para este ponto"
