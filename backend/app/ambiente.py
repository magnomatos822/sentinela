"""Blocos ambientais no ponto do usuario, em qualquer lugar (AGENTS.md), e suas regras de nivel.

Os cards Saude (app/saude.py) e Riscos naturais (app/riscos.py) sao montados a partir destes blocos.
Cada bloco tem fonte global e sem chave (exceto incendios, opcional):
ar (Open-Meteo Air Quality / CAMS), polen (so onde o modelo cobre: Europa), rios (Open-Meteo Flood /
GloFAS), sismos (USGS) e focos de incendio (NASA FIRMS, com FIRMS_MAP_KEY). O mar tem card proprio (app/mar.py). Uma fonte fora do ar so desliga o proprio bloco.
"""
import csv
import io
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import cache, config, local
from .config import (AMARELO, AMB_AQI, AMB_CACHE_S, AMB_FOGO_AGRUPAR_KM, AMB_FOGO_INCENDIOS, AMB_FOGO_PERTO_KM,
                     AR_MAX_FUTURO_H, JANELAS,
                     AMB_FOGO_DIAS, AMB_FOGO_RAIO_KM, AMB_RIO_FATOR, AMB_RIO_FUTURO_D, AMB_RIO_PASSADO_D,
                     AMB_RIO_MIN_M3S, AMB_SISMO_AMARELO, AMB_SISMO_DIAS, AMB_SISMO_MAG_MIN, AMB_SISMO_RAIO_KM,
                     AMB_SISMO_VERMELHO, VERDE, VERMELHO)
from .util import dist_km, get_json, http_get, link_seguro, nivel_por

AR = "https://air-quality-api.open-meteo.com/v1/air-quality"
RIO = "https://flood-api.open-meteo.com/v1/flood"
USGS = "https://earthquake.usgs.gov/fdsnws/event/1/query"
# {dias} sao DIAS INTEIROS em UTC (1 = so o dia UTC corrente: logo apos 00:00 UTC volta vazio) e a API aceita no
# maximo 5 por consulta. Para 7 dias de tendencia: os 5 mais recentes + 3 a partir de uma data (8 dias UTC),
# filtrando depois pelo horario de deteccao.
FIRMS = "https://firms.modaps.eosdis.nasa.gov/api/area/csv/{chave}/{fonte}/{o},{s},{l},{n}/{dias}"
FIRMS_MAX_DIAS = 5
# VIIRS NOAA-21 e NOAA-20 passam ~50 min um do outro; MODIS so como reserva. O VIIRS S-NPP saiu: em 11/2026
# devolvia zero focos no Brasil inteiro enquanto os outros dois traziam ~6300 (o card diria "nenhum foco").
FIRMS_FONTES = [("VIIRS_NOAA21_NRT", "VIIRS NOAA-21"), ("VIIRS_NOAA20_NRT", "VIIRS NOAA-20")]
FIRMS_RESERVA = ("MODIS_NRT", "MODIS")
# Painel do Fogo (SIPAM): BDQueimadas/INPE nacional com ~10 min de publicacao, sem chave e sem parametro de caixa
# (o filtro por raio e daqui). No Brasil complementa com as ultimas 3 h (o FIRMS NRT demora ~3 h para publicar) e
# serve de reserva (24 h) quando o FIRMS falha ou nao tem chave; fora do Brasil nao cobre (regra 3 do AGENTS.md).
SIPAM_FOCOS = "https://panorama.sipam.gov.br/painel-do-fogo/api/v1/focos/censipam?horas={horas}"
SIPAM_FRESCO_H = 3
SIPAM_RESERVA_H = 24
SIPAM_NOME = "SIPAM (BDQueimadas)"

# (chave Open-Meteo, nome, referencia OMS em ug/m3 — diretrizes 2021, medias de 24 h; O3: 8 h)
POLUENTES = [("pm2_5", "PM2.5", 15), ("pm10", "PM10", 45), ("ozone", "O₃", 100), ("nitrogen_dioxide", "NO₂", 25),
             ("sulphur_dioxide", "SO₂", 40), ("carbon_monoxide", "CO", 4000)]
POLENS = [("alder_pollen", "Amieiro"), ("birch_pollen", "Bétula"), ("grass_pollen", "Gramíneas"),
          ("mugwort_pollen", "Artemísia"), ("olive_pollen", "Oliveira"), ("ragweed_pollen", "Ambrósia")]
# AQI (EPA, EUA): limite superior, categoria, cor oficial, recomendacao
CATEGORIAS_AQI = [
    (50, "Bom", "#00e400", "Qualidade do ar satisfatória."),
    (100, "Moderado", "#ffff00", "Pessoas muito sensíveis devem evitar esforço prolongado ao ar livre."),
    (150, "Insalubre para sensíveis", "#ff7e00", "Crianças, idosos e quem tem doença respiratória ou cardíaca deve reduzir esforço ao ar livre."),
    (200, "Insalubre", "#ff0000", "Todos devem reduzir esforço ao ar livre; sensíveis devem evitar."),
    (300, "Muito insalubre", "#8f3f97", "Evite atividades ao ar livre; use máscara PFF2 se precisar sair."),
    (10 ** 9, "Perigoso", "#7e0023", "Alerta de saúde: permaneça em ambiente fechado."),
]
# UV (OMS): limite superior, categoria, cor, orientacao
CATEGORIAS_UV = [
    (2.9, "Baixo", "#3ea72d", "Sem proteção especial."),
    (5.9, "Moderado", "#fff300", "Protetor solar e chapéu perto do meio-dia."),
    (7.9, "Alto", "#f18b00", "Protetor solar, chapéu e sombra entre o fim da manhã e o meio da tarde."),
    (10.9, "Muito alto", "#e53210", "Evite sol nas horas de pico; proteção completa."),
    (99, "Extremo", "#b567a4", "Evite exposição nas horas de pico; pele desprotegida queima em minutos."),
]



def _categoria(tabela, valor):
    return next(c for c in tabela if valor <= c[0])


def uv_do_dia(tempos, valores, hoje, agora_uv=None):
    """(uv de hoje, maximo de amanha) a partir de horarios locais. UV e informativo: nao muda nivel."""
    horas = [{"hora": t.strftime("%H:%M"), "uv": u} for t, u in zip(tempos, valores)
             if t.date() == hoje and isinstance(u, (int, float))]
    amanha = [u for t, u in zip(tempos, valores) if t.date() == hoje + timedelta(days=1) and isinstance(u, (int, float))]
    uv_amanha = None
    if amanha:
        cat_a = _categoria(CATEGORIAS_UV, max(amanha))
        uv_amanha = {"max": max(amanha), "categoria": cat_a[1], "cor": cat_a[2]}
    uv = None
    if horas:
        pico_uv = max(horas, key=lambda h: h["uv"])
        cat_uv = _categoria(CATEGORIAS_UV, pico_uv["uv"])
        uv = {"agora": agora_uv, "max": pico_uv["uv"], "hora_max": pico_uv["hora"], "categoria": cat_uv[1],
              "cor": cat_uv[2], "orientacao": cat_uv[3], "horas": horas}
    return uv, uv_amanha


# --- blocos ------------------------------------------------------------------------------------
def _horas_locais(d):
    """Horarios do Open-Meteo (timezone=auto, sem offset) -> datetimes com o fuso do local."""
    fuso = timezone(timedelta(seconds=d.get("utc_offset_seconds") or 0))
    return fuso, [datetime.fromisoformat(t).replace(tzinfo=fuso) for t in (d.get("hourly") or {}).get("time") or []]


def ar(lat, lon, agora=None, janela="24h"):
    """Agora + serie de AQI e PM2.5 na janela pedida (previsao ate 5 dias) e pico previsto. O UV e do card Tempo."""
    agora = agora or datetime.now(timezone.utc)
    passado_h, futuro_h = JANELAS[janela]
    futuro_h = min(futuro_h, AR_MAX_FUTURO_H)
    campos = ",".join(["us_aqi", "european_aqi", "dust", "aerosol_optical_depth"]
                      + [c for c, _, _ in POLUENTES] + [c for c, _ in POLENS])
    d = get_json(f"{AR}?latitude={lat}&longitude={lon}&current={campos}&hourly=us_aqi,pm2_5"
                 f"&past_days={math.ceil(passado_h / 24)}&forecast_days={math.ceil(futuro_h / 24) + 1}&timezone=auto")
    c = d.get("current") or {}
    fuso, tempos = _horas_locais(d)
    hh = d.get("hourly") or {}
    col = lambda k: (hh.get(k) or []) + [None] * (len(tempos) - len(hh.get(k) or []))
    serie = [{"t": t, "aqi": a, "pm25": p} for t, a, p in zip(tempos, col("us_aqi"), col("pm2_5"))
             if agora - timedelta(hours=passado_h) <= t <= agora + timedelta(hours=futuro_h)]
    futuro = [p for p in serie if agora < p["t"] <= agora + timedelta(hours=48) and isinstance(p["aqi"], (int, float))]
    pico = None
    if futuro:
        topo = max(futuro, key=lambda p: p["aqi"])
        cat_p = _categoria(CATEGORIAS_AQI, topo["aqi"])
        pico = {"t": topo["t"], "aqi": topo["aqi"], "categoria": cat_p[1], "cor": cat_p[2]}
    aqi = c.get("us_aqi")
    cat = _categoria(CATEGORIAS_AQI, aqi) if isinstance(aqi, (int, float)) else None
    poluentes = []
    for chave, nome, ref in POLUENTES:
        v = c.get(chave)
        if isinstance(v, (int, float)):
            poluentes.append({"chave": chave, "nome": nome, "valor": round(v, 1), "ref_oms": ref, "pct": round(100 * v / ref)})
    polen = [{"nome": nome, "valor": round(c[ch])} for ch, nome in POLENS if isinstance(c.get(ch), (int, float))]
    return {
        "aqi": aqi, "categoria": cat[1] if cat else None, "cor": cat[2] if cat else None,
        "recomendacao": cat[3] if cat else None, "aqi_europeu": c.get("european_aqi"),
        "poluentes": poluentes, "dominante": max(poluentes, key=lambda p: p["pct"])["nome"] if poluentes else None,
        "poeira": c.get("dust"), "polen": polen, "fuso": d.get("timezone"),
        "serie": serie, "pico": pico,
    }


def rios(lat, lon, agora=None):
    d = get_json(f"{RIO}?latitude={lat}&longitude={lon}&daily=river_discharge,river_discharge_median"
                 f"&past_days={AMB_RIO_PASSADO_D}&forecast_days={AMB_RIO_FUTURO_D}")
    dd = d.get("daily") or {}
    serie = [{"dia": t, "vazao": v, "mediana": m}
             for t, v, m in zip(dd.get("time") or [], dd.get("river_discharge") or [], dd.get("river_discharge_median") or [])
             if isinstance(v, (int, float))]
    if not serie:
        return None  # fora da rede de rios do modelo
    hoje = (agora or datetime.now(timezone.utc)).date().isoformat()
    previsao = [p for p in serie if p["dia"] >= hoje] or serie
    pico = max(previsao, key=lambda p: p["vazao"])
    fator = round(pico["vazao"] / pico["mediana"], 1) if pico.get("mediana") else None
    return {"serie": serie, "hoje": hoje, "pico_m3s": pico["vazao"], "pico_dia": pico["dia"], "fator": fator,
            "relevante": max(p["vazao"] for p in serie) >= 1}


def sismos(lat, lon, agora=None):
    agora = agora or datetime.now(timezone.utc)
    inicio = (agora - timedelta(days=AMB_SISMO_DIAS)).strftime("%Y-%m-%d")
    d = get_json(f"{USGS}?format=geojson&latitude={lat}&longitude={lon}&maxradiuskm={AMB_SISMO_RAIO_KM}"
                 f"&starttime={inicio}&minmagnitude={AMB_SISMO_MAG_MIN}&orderby=time")
    lista = []
    for f in d.get("features") or []:
        p, g = f.get("properties") or {}, (f.get("geometry") or {}).get("coordinates") or []
        if len(g) < 2 or not isinstance(p.get("mag"), (int, float)):
            continue
        quando = datetime.fromtimestamp((p.get("time") or 0) / 1000, timezone.utc)
        prof = g[2] if len(g) > 2 and isinstance(g[2], (int, float)) else None   # km; o USGS as vezes manda valor negativo
        lista.append({"mag": round(p["mag"], 1), "lugar": p.get("place") or "", "km": round(dist_km(lat, lon, g[1], g[0])),
                      "prof": None if prof is None else round(max(0, prof), 1),
                      "lat": round(g[1], 3), "lon": round(g[0], 3),
                      "quando": quando.isoformat(), "horas": round((agora - quando).total_seconds() / 3600, 1),
                      "link": link_seguro(p.get("url") or "") or None})
    return lista


def _firms(fonte, caixa, agora=None):
    """Focos da fonte nos ultimos 8 dias UTC, em duas consultas (a API limita 5 dias cada)."""
    o, sul, l, n = caixa
    agora = agora or datetime.now(timezone.utc)
    inicio_antigo = (agora - timedelta(days=AMB_FOGO_DIAS)).strftime("%Y-%m-%d")
    linhas = []
    for dias in (str(FIRMS_MAX_DIAS), f"{AMB_FOGO_DIAS + 1 - FIRMS_MAX_DIAS}/{inicio_antigo}"):
        url = FIRMS.format(chave=config.FIRMS_MAP_KEY, fonte=fonte, o=o, s=sul, l=l, n=n, dias=dias)
        linhas += csv.DictReader(io.StringIO(http_get(url).decode("utf-8", "replace")))
    return linhas


def _deteccao(r):
    """acq_date + acq_time (HHMM, UTC) -> datetime, ou None."""
    try:
        return datetime.strptime(f"{r['acq_date']} {r['acq_time'].zfill(4)}", "%Y-%m-%d %H%M").replace(tzinfo=timezone.utc)
    except (KeyError, ValueError, AttributeError):
        return None


def _sipam(horas):
    """Focos do Painel do Fogo (SIPAM) no formato do CSV do FIRMS, para reaproveitar deteccao/confianca/dedup.
    A API nao tem caixa: devolve o pais inteiro e o raio e aplicado em `fogo`."""
    linhas = []
    for f in get_json(SIPAM_FOCOS.format(horas=horas)) or []:
        g = (f.get("geom") or {}).get("coordinates") or []
        if len(g) < 2:
            continue
        linhas.append({"latitude": g[1], "longitude": g[0], "acq_date": f.get("acq_date"),
                       "acq_time": f.get("acq_time"), "confidence": f.get("confidence"), "frp": f.get("frp")})
    return linhas


CONFIANCA = {"l": 0, "n": 1, "h": 2}  # VIIRS: low/nominal/high


def _confianca(c):
    """VIIRS manda l/n/h; MODIS manda 0-100. Devolve 0 (baixa), 1 (nominal) ou 2 (alta)."""
    c = (c or "").strip().lower()
    if c in CONFIANCA:
        return CONFIANCA[c]
    try:
        v = float(c)
    except ValueError:
        return 1
    return 2 if v >= 80 else 1 if v >= 30 else 0


def agrupar_focos(focos, raio_km=AMB_FOGO_AGRUPAR_KM):
    """Incendios: focos a ate raio_km de algum foco do grupo (ligacao simples). Distancia = a do foco mais perto
    (conservador para o nivel); FRP somada; confianca = a maior do grupo."""
    grupos = []
    for f in focos:
        juntos = [g for g in grupos if any(dist_km(f["lat"], f["lon"], x["lat"], x["lon"]) <= raio_km for x in g)]
        grupos = [g for g in grupos if not any(g is j for j in juntos)] + [[f] + [x for g in juntos for x in g]]
    incendios = []
    for g in grupos:
        frp = [x["frp"] for x in g if x["frp"] is not None]
        incendios.append({"km": min(x["km"] for x in g), "lat": round(sum(x["lat"] for x in g) / len(g), 3),
                          "lon": round(sum(x["lon"] for x in g) / len(g), 3), "focos": len(g),
                          "frp": round(sum(frp), 1) if frp else None,
                          "confianca": ["baixa", "nominal", "alta"][max(_confianca(x["confianca"]) for x in g)]})
    return sorted(incendios, key=lambda i: i["km"])


def fogo(lat, lon, agora=None):
    """Focos a ate AMB_FOGO_RAIO_KM nas ultimas 24 h. Junta VIIRS NOAA-21 e NOAA-20 (sem repetir o mesmo foco);
    se os dois falharem ou vierem vazios, tenta o MODIS. No Brasil soma o SIPAM (Painel do Fogo): as ultimas 3 h
    que o FIRMS NRT ainda nao publicou, ou 24 h como reserva quando o FIRMS falha ou nao tem chave. Informa quais
    fontes responderam, porque "zero focos" e "fonte parada" so se distinguem por ai."""
    vazio = {"ativo": False, "focos": 0, "mais_perto_km": None, "lista": [], "incendios": [], "satelites": [],
             "ultima_deteccao": None, "por_dia": []}
    br = (local.pais(lat, lon) or {}).get("codigo") == "BR"
    if not config.FIRMS_MAP_KEY and not br:
        return vazio
    m = AMB_FOGO_RAIO_KM / 111 * 1.5
    caixa = (round(lon - m, 3), round(lat - m, 3), round(lon + m, 3), round(lat + m, 3))
    linhas, satelites, falhas = [], [], 0
    modis_erro = None
    if config.FIRMS_MAP_KEY:
        with ThreadPoolExecutor(len(FIRMS_FONTES)) as ex:
            futuros = [(nome, ex.submit(_firms, fonte, caixa, agora)) for fonte, nome in FIRMS_FONTES]
        for nome, f in futuros:
            try:
                dados = f.result()
                satelites.append(nome)
                linhas += dados
            except Exception:
                falhas += 1
        if not linhas:  # os dois falharam ou nao viram nada: o MODIS confirma ou completa
            try:
                linhas = _firms(FIRMS_RESERVA[0], caixa, agora)
                satelites.append(FIRMS_RESERVA[1])
            except Exception as e:
                modis_erro = e
    sipam = None
    if br:  # complemento fresco (FIRMS com FIRMS ok) ou reserva de 24 h (FIRMS vazio/fora/sem chave)
        try:
            sipam = _sipam(SIPAM_FRESCO_H if linhas else SIPAM_RESERVA_H)
        except Exception:
            sipam = None
    if sipam is not None:
        linhas = linhas + sipam
        satelites.append(SIPAM_NOME)
    elif modis_erro and falhas == len(FIRMS_FONTES):
        raise modis_erro
    agora = agora or datetime.now(timezone.utc)
    dias = [(agora - timedelta(days=k)).date().isoformat() for k in range(AMB_FOGO_DIAS - 1, -1, -1)]
    por_dia = dict.fromkeys(dias, 0)
    focos, vistos, ultima = [], set(), None
    for r in linhas:
        quando = _deteccao(r)
        try:
            la, lo = float(r["latitude"]), float(r["longitude"])
        except (KeyError, ValueError):
            continue
        if not quando or agora - quando > timedelta(days=AMB_FOGO_DIAS):
            continue
        ultima = max(ultima or quando, quando)
        chave = (round(la, 2), round(lo, 2), r.get("acq_date"))  # mesmo foco visto pelos dois satelites (~1 km, mesmo dia)
        km = dist_km(lat, lon, la, lo)
        if km > AMB_FOGO_RAIO_KM or chave in vistos:
            continue
        vistos.add(chave)
        if quando.date().isoformat() in por_dia:
            por_dia[quando.date().isoformat()] += 1
        if agora - quando > timedelta(hours=24):
            continue  # entra na tendencia, nao no nivel
        try:
            frp = float(r.get("frp") or "")
        except ValueError:
            frp = None
        focos.append({"km": round(km, 1), "data": r.get("acq_date", ""), "hora": r.get("acq_time", ""),
                      "confianca": r.get("confidence", ""), "lat": la, "lon": lo, "frp": frp})
    focos.sort(key=lambda f: f["km"])
    incendios = agrupar_focos(focos)
    return {**vazio, "ativo": True, "focos": len(focos), "mais_perto_km": focos[0]["km"] if focos else None,
            "lista": [{k: f[k] for k in ("km", "data", "hora", "confianca")} for f in focos[:10]], "incendios": incendios[:30], "satelites": satelites, "ultima_deteccao": ultima.isoformat() if ultima else None,
            "por_dia": [{"dia": d, "focos": n} for d, n in por_dia.items()]}


# --- nivel ---------------------------------------------------------------------------------------
def motivos_ar(a):
    """UV e polen sao so informativos (UV extremo e rotina nos tropicos)."""
    if not a or not isinstance(a.get("aqi"), (int, float)):
        return []
    n = nivel_por(a["aqi"], AMB_AQI)   # categorias da EPA: sensiveis / insalubre / muito insalubre
    return [(n, f"ar {a['categoria'].lower()} (AQI {a['aqi']})")] if n > VERDE else []


def motivos_rios(rio):
    if rio and rio.get("fator") and rio["fator"] >= AMB_RIO_FATOR and rio["pico_m3s"] >= AMB_RIO_MIN_M3S:
        return [(AMARELO, f"rio com vazão prevista {rio['fator']}× a mediana ({rio['pico_dia']})")]
    return []


def motivos_sismos(lista):
    saida = []
    for s in lista or []:
        for niv, (mag, km, horas) in ((VERMELHO, AMB_SISMO_VERMELHO), (AMARELO, AMB_SISMO_AMARELO)):
            if s["mag"] >= mag and s["km"] <= km and s["horas"] <= horas:
                saida.append((niv, f"sismo M{s['mag']} a {s['km']} km há {s['horas']:.0f} h"))
                break
    return saida


def motivos_fogo(f):
    """Amarelo: um incendio a ate AMB_FOGO_PERTO_KM, ou AMB_FOGO_INCENDIOS incendios no raio. Mais longe e contexto."""
    if not f or not f.get("ativo"):
        return []
    inc = f.get("incendios") or []
    perto = [i for i in inc if i["km"] <= AMB_FOGO_PERTO_KM]
    if perto:
        i = perto[0]
        return [(AMARELO, f"incêndio a {i['km']:.0f} km ({i['focos']} foco(s), 24 h)")]
    if len(inc) >= AMB_FOGO_INCENDIOS:
        return [(AMARELO, f"{len(inc)} incêndios a até {AMB_FOGO_RAIO_KM} km (24 h)")]
    return []


def consolidar(motivos):
    """[(nivel, texto)] -> (nivel do card, textos do mais grave para o menos)."""
    nivel = max((n for n, _ in motivos), default=VERDE)
    return nivel, [t for _, t in sorted(motivos, key=lambda x: -x[0])]


def juntar(grupos):
    """{bloco: [(nivel, texto)]} -> a lista na ordem dos blocos (o que `consolidar` recebe)."""
    return [m for ms in grupos.values() for m in ms]


def detalhar(grupos):
    """Regua unica por bloco: {bloco: [(nivel, texto)]} -> (niveis {bloco: nivel}, motivos_bloco [{bloco, nivel, texto}]
    do mais grave para o menos, na mesma ordem de `consolidar`). O painel mostra o nivel de cada bloco daqui, sem
    recalcular limiar."""
    niveis = {b: max((n for n, _ in ms), default=VERDE) for b, ms in grupos.items()}
    todos = [(n, t, b) for b, ms in grupos.items() for n, t in ms]
    return niveis, [{"bloco": b, "nivel": n, "texto": t} for n, t, b in sorted(todos, key=lambda x: -x[0])]


# --- consulta de um card feito de blocos ---------------------------------------------------------
class _TudoFalhou(Exception):
    def __init__(self, saida):
        super().__init__("todas as fontes do card falharam")
        self.saida = saida


def consultar(card, lat, lon, janela, blocos, avaliar, opcionais=(), por_bloco=None):
    """Roda os blocos {nome: fn(lat, lon, janela)} em paralelo; uma fonte fora so desliga o proprio bloco.
    `opcionais`: blocos que podem nao consultar nada (ex.: incendio sem chave) e nao contam como "tudo falhou".
    Cache por card, ponto arredondado (~1 km, AGENTS.md regra 7) e janela (app/cache.py). O card bom tambem vai para
    o disco: se todas as fontes cairem (internet fora, crise), devolve o ultimo card guardado com `velho_de`.
    `por_bloco(r)` -> {bloco: [(nivel, texto)]}: acrescenta `niveis` e `motivos_bloco` (regua unica, `detalhar`)."""
    lat, lon = round(lat, 2), round(lon, 2)

    def calcular():
        with ThreadPoolExecutor(len(blocos)) as ex:
            futuros = {nome: ex.submit(fn, lat, lon, janela) for nome, fn in blocos.items()}
        r, erros = {}, {}
        for nome, f in futuros.items():
            try:
                r[nome] = f.result()
            except Exception as e:
                r[nome], erros[nome] = None, f"indisponível ({type(e).__name__})"
        nivel, motivos = avaliar(r)
        saida = {**r, "lat": lat, "lon": lon, "janela": janela, "nivel": nivel, "motivos": motivos, "erros": erros,
                 "atualizado": datetime.now(timezone.utc).isoformat(), "velho_de": None}
        if por_bloco:
            saida["niveis"], saida["motivos_bloco"] = detalhar(por_bloco(r))
        consultados = [b for b in blocos if b not in opcionais]
        saida["tudo_falhou"] = bool(consultados) and all(b in erros for b in consultados)
        if saida["tudo_falhou"]:
            raise _TudoFalhou(saida)  # nao guarda resposta sem nenhum dado
        return saida
    try:
        saida, meta = cache.obter_meta(("card", card, lat, lon, janela), AMB_CACHE_S, calcular, disco=True,
                                       velho_max=cache.SEMPRE, renovar=True)   # rota do painel: vencido volta e renova
    except _TudoFalhou as e:
        return e.saida
    if meta["velho"]:
        return {**saida, "velho_de": datetime.fromtimestamp(meta["gravado"], timezone.utc).isoformat(), "tudo_falhou": False}
    return saida
