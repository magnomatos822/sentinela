"""Saude no ponto do usuario, integrada ao resto do painel (AGENTS.md).

Blocos (consultados em paralelo; uma fonte fora so desliga o proprio bloco):
- ar e polen (app/ambiente.py, CAMS);
- calor e frio para a saude e UV: da previsao do card Tempo (app/tempo.py, mesmo cache, sem nova consulta);
- incendios perto: do card Riscos (mesmo cache) -> cruzados com o PM2.5 viram "fumaca provavel";
- doencas por mosquito (dengue, chikungunya, zika): InfoDengue por municipio, so no Brasil (malha do IBGE);
- virus respiratorios: FluNet da OMS (influenza e VSR) pelo pais;
- surtos da OMS, com os do pais do usuario em destaque (a OMS cita o pais so no titulo, em ingles).
Por cima, `recomendacoes` traduz tudo em acoes curtas para todos e para grupos sensiveis. Orientacao geral de saude
publica, nao conselho medico.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from statistics import median

from . import ambiente, local
from .config import (AMARELO, SAUDE_CALOR, SAUDE_CALOR_EXTREMO_C, SAUDE_FRIO_C, SAUDE_FUMACA_KM, SAUDE_FUMACA_PM25,
                     SAUDE_GRIPE_ALTA_PCT, SAUDE_INFODENGUE, SAUDE_SEMANAS, SAUDE_UV_RECOMENDA, VERDE, VERMELHO)
from .util import get_json, ler_data, link_seguro

OMS = "https://www.who.int/api/news/diseaseoutbreaknews?$orderby=PublicationDateAndTime%20desc&$top=10"
SURTO_RECENTE_DIAS = 30
INFODENGUE = "https://info.dengue.mat.br/api/alertcity"
DOENCAS = [("dengue", "Dengue"), ("chikungunya", "Chikungunya"), ("zika", "Zika")]
NIVEIS_INFODENGUE = {1: "baixo", 2: "atenção", 3: "transmissão sustentada", 4: "epidemia"}
FLUNET = "https://xmart-api-public.who.int/FLUMART/VIW_FNT"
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


def motivos_calor(c):
    if not c:
        return []
    saida = []
    if c["risco"] == 3:
        saida.append((VERMELHO, f"calor extremo para a saúde: sensação de até {c['sensacao_max']:.0f} °C"))
    elif c["risco"] == 2:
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
    if d["nivel"] >= SAUDE_INFODENGUE[1]:
        return [(VERMELHO, f"{d['nome'].lower()} em epidemia no seu município (InfoDengue, semana {d['semana']})")]
    if d["nivel"] >= SAUDE_INFODENGUE[0]:
        return [(AMARELO, f"{d['nome'].lower()} com transmissão sustentada no seu município (InfoDengue, semana {d['semana']})")]
    return []


def avaliar(r):
    f = fumaca(r)
    m_fumaca = [(AMARELO, f"fumaça provável: incêndio a {f['incendio_km']:.0f} km e PM2.5 {f['pm25']:.0f} µg/m³")] if f["provavel"] else []
    return ambiente.consolidar(ambiente.motivos_ar(r.get("ar")) + m_fumaca + motivos_calor(r.get("calor"))
                               + motivos_mosquitos(r.get("mosquitos")) + motivos_surtos(r.get("surtos")))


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
    if isinstance(aqi, (int, float)) and aqi >= 151:
        saida.append(_rec("todos", f"Ar insalubre (AQI {aqi}): reduza esforço ao ar livre; sensíveis devem evitar.", "CAMS", nivel=VERMELHO))
    elif isinstance(aqi, (int, float)) and aqi >= 101:
        saida.append(_rec("sensiveis", f"Ar insalubre para sensíveis (AQI {aqi}): evite esforço prolongado ao ar livre.", "CAMS"))
    c = r.get("calor") or {}
    if c.get("risco", 0) >= 1:
        quando = " à noite" if c.get("noite_min") is not None and c["noite_min"] >= SAUDE_CALOR["moderado"][1] else ""
        nivel = VERMELHO if c["risco"] == 3 else AMARELO if c["risco"] == 2 else VERDE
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
                              "InfoDengue", nivel=VERMELHO if d["nivel"] >= 4 else AMARELO))
            break
    if any(d["nivel"] >= 2 for d in m.get("doencas") or []):
        saida.append(_rec("todos", "Condições favoráveis ao Aedes: elimine água parada e use repelente.", "InfoDengue", nivel=VERDE))
    g = r.get("respiratorios") or {}
    u = g.get("ultima")
    if u and u["positividade"] is not None and (u["positividade"] >= SAUDE_GRIPE_ALTA_PCT or g.get("tendencia") == "subindo"):
        saida.append(_rec("sensiveis", f"Gripe {'em alta' if g.get('tendencia') == 'subindo' else 'circulando'} no país ({u['positividade']:.0f}% dos testes): mantenha a vacina em dia e use máscara se tiver sintomas.",
                          "OMS FluNet", nivel=VERDE))
    meus = [x for x in (r.get("surtos") or {}).get("lista", []) if x["seu_pais"] and x["recente"]]
    if meus:
        saida.append(_rec("todos", f"Surto recente no seu país: {meus[0]['titulo']}. Veja o boletim da OMS.", "OMS", nivel=AMARELO))
    pol = [p for p in a.get("polen") or [] if p["valor"] >= 50]
    if pol:
        saida.append(_rec("sensiveis", f"Pólen alto ({', '.join(p['nome'] for p in pol)}): alérgicos devem evitar atividades ao ar livre.", "CAMS", nivel=VERDE))
    return sorted(saida, key=lambda x: -x["nivel"])


BLOCOS = {"ar": lambda la, lo, j: ambiente.ar(la, lo, janela=j), "calor": calor, "incendios": incendios,
          "mosquitos": lambda la, lo, j: mosquitos(la, lo, j), "respiratorios": lambda la, lo, j: respiratorios(la, lo, j),
          "surtos": surtos}


def para_ponto(lat, lon, janela="24h"):
    r = ambiente.consultar("saude", lat, lon, janela, BLOCOS, avaliar, opcionais=("incendios",))
    return {**r, "fumaca": fumaca(r), "recomendacoes": recomendacoes(r)}


def resumo(r):
    partes = []
    a = r.get("ar")
    if a and a.get("aqi") is not None:
        partes.append(f"Ar {a['categoria'].lower()} (AQI {a['aqi']})")
    if (r.get("fumaca") or {}).get("provavel"):
        partes.append("fumaça provável")
    c = r.get("calor")
    if c and c["risco"] >= 1:
        partes.append(f"calor {c['categoria']}")
    m = r.get("mosquitos")
    if m and m.get("doencas"):
        d = next(x for x in m["doencas"] if x["chave"] == "dengue") if any(x["chave"] == "dengue" for x in m["doencas"]) else m["doencas"][0]
        partes.append(f"{d['nome'].lower()} {d['nivel_nome']}")
    s = r.get("surtos")
    if s:
        meus = sum(1 for x in s["lista"] if x["seu_pais"] and x["recente"])
        if meus:
            partes.append(f"{meus} surto(s) recente(s) no seu país")
    return " · ".join(partes) or "Sem dados de saúde para este ponto"
