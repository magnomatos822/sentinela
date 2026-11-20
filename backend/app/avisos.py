"""Avisos meteorologicos oficiais para o ponto do usuario, em qualquer pais (AGENTS.md).

Provedor pelo pais: INMET (Brasil, JSON com poligono), NWS (EUA, ja filtra pelo ponto), WMO SWIC
(agregador de CAP de ~50 servicos nacionais) nos demais; sem fonte, o card diz que nao ha cobertura.
Tudo vira o mesmo formato. "Atinge voce" e geometrico: o ponto dentro do poligono/circulo do aviso
(regra 4 do AGENTS.md); aviso sem area desenhada fica so como contexto do pais.
"""
import json
import math
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

from . import cache, local
from .config import (AMARELO, LARANJA, AVISOS_CACHE_S, AVISOS_CAP_TEMPO_S, AVISOS_MAX_PONTOS, AVISOS_RAIO_CONTEXTO_KM, VERDE,
                     VERMELHO)
from .util import get_json, http_get, link_seguro

INMET = "https://apiprevmet3.inmet.gov.br/avisos/ativos"
NWS = "https://api.weather.gov/alerts/active?point={lat},{lon}"
WMO_LISTA = "https://severeweather.wmo.int/json/wmo_all.json"
WMO_CAP = "https://severeweather.wmo.int/v2/cap-alerts/{rel}"
BRASILIA = timezone(timedelta(hours=-3))  # horarios do INMET

# grau comum: 0 menor/desconhecido, 1 moderado, 2 severo, 3 extremo
GRAU_CAP = {"minor": 0, "unknown": 0, "moderate": 1, "severe": 2, "extreme": 3}
GRAU_INMET = {"perigo potencial": 1, "perigo": 2, "grande perigo": 3}
COR_GRAU = {0: "#8a9ba8", 1: "#ffd60a", 2: "#ff8c1a", 3: "#ff3b3b"}

def _guardado(chave, ttl, gerar):
    """Cache em memoria (app/cache.py). Aviso vencido nao vai para o disco: mostrar aviso velho engana."""
    return cache.obter(("avisos", *chave), ttl, gerar)


# --- geometria ---------------------------------------------------------------------------------
def simplificar(anel, maximo=AVISOS_MAX_PONTOS):
    """Reduz por passo fixo (mantendo o fechamento) e arredonda a 3 casas (~100 m)."""
    passo = max(1, math.ceil(len(anel) / maximo))
    pts = anel[::passo]
    if pts[-1] != anel[-1]:
        pts.append(anel[-1])
    return [[round(x, 3), round(y, 3)] for x, y in pts]


def circulo(lat, lon, raio_km, n=32):
    kx = 111.32 * math.cos(math.radians(lat))
    return [[lon + raio_km * math.sin(2 * math.pi * i / n) / kx, lat + raio_km * math.cos(2 * math.pi * i / n) / 110.57]
            for i in range(n + 1)]


def geojson_poligonos(g):
    """GeoJSON Polygon/MultiPolygon -> lista de poligonos [[anel externo, buracos...], ...] em [lon, lat]."""
    if not g:
        return []
    if g.get("type") == "Polygon":
        return [g["coordinates"]]
    if g.get("type") == "MultiPolygon":
        return g["coordinates"]
    return []


def relacao(lat, lon, poligonos):
    """(atinge, distancia_km): dentro de algum poligono -> (True, 0); senao a distancia a borda mais proxima."""
    if not poligonos:
        return None, None
    for aneis in poligonos:
        if local.dentro_poligono(lon, lat, aneis):
            return True, 0.0
    return False, round(min(local.dist_borda_km(lat, lon, aneis[0]) for aneis in poligonos), 1)


# --- normalizacao ------------------------------------------------------------------------------
def _iso(dt):
    return dt.isoformat() if dt else None


def _data(s, fuso=None):
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=fuso or timezone.utc)


def aviso(**k):
    base = {"id": "", "fonte": "", "evento": "", "severidade": "", "grau": 0, "cor": None, "inicio": None, "fim": None,
            "area": "", "titulo": "", "riscos": [], "instrucoes": [], "link": None, "poligonos": []}
    base.update(k)
    base["cor"] = base["cor"] or COR_GRAU[base["grau"]]
    return base


# --- INMET (Brasil) ----------------------------------------------------------------------------
def inmet():
    d = get_json(INMET)
    saida = []
    for a in (d.get("hoje") or []) + (d.get("futuro") or []):
        try:
            geo = json.loads(a["poligono"]) if isinstance(a.get("poligono"), str) else a.get("poligono")
        except ValueError:
            geo = None
        sev = (a.get("severidade") or "").strip()
        saida.append(aviso(
            id=f"inmet-{a.get('id')}", fonte="INMET", evento=a.get("descricao") or "", severidade=sev,
            grau=GRAU_INMET.get(sev.lower(), 1), cor=a.get("aviso_cor"),
            inicio=_iso(_data((a.get("inicio") or "").replace(" ", "T"), BRASILIA)),
            fim=_iso(_data((a.get("fim") or "").replace(" ", "T"), BRASILIA)),
            area=a.get("mesorregioes") or a.get("estados") or "",
            titulo=f"{a.get('descricao') or 'Aviso'} · {sev}",
            riscos=[r.strip() for r in a.get("riscos") or [] if r and r.strip()],
            instrucoes=[r.strip() for r in a.get("instrucoes") or [] if r and r.strip()],
            link=f"https://apiprevmet3.inmet.gov.br/avisos/rss/{a.get('id')}",
            poligonos=geojson_poligonos(geo)))
    return saida


# --- NWS (EUA) ---------------------------------------------------------------------------------
def nws(lat, lon):
    d = get_json(NWS.format(lat=round(lat, 2), lon=round(lon, 2)))
    saida = []
    for f in d.get("features") or []:
        p = f.get("properties") or {}
        sev = p.get("severity") or "Unknown"
        saida.append(aviso(
            id=p.get("id") or "", fonte="NWS", evento=p.get("event") or "", severidade=sev,
            grau=GRAU_CAP.get(sev.lower(), 0), inicio=_iso(_data(p.get("onset") or p.get("effective"))),
            fim=_iso(_data(p.get("ends") or p.get("expires"))), area=p.get("areaDesc") or "",
            titulo=p.get("headline") or p.get("event") or "",
            riscos=[p["description"].strip()] if p.get("description") else [],
            instrucoes=[p["instruction"].strip()] if p.get("instruction") else [],
            link=link_seguro(p.get("@id") or p.get("web") or "") or None,
            poligonos=geojson_poligonos(f.get("geometry")), atinge_por_fonte=True))
    return saida


# --- WMO SWIC (demais paises) ------------------------------------------------------------------
def _txt(el, nome):
    for f in el:
        if f.tag.rsplit("}", 1)[-1] == nome:
            return (f.text or "").strip()
    return ""


def _filhos(el, nome):
    return [f for f in el if f.tag.rsplit("}", 1)[-1] == nome]


def ler_cap(xml_bytes, idiomas=("pt", "es", "en")):
    """CAP 1.x -> aviso normalizado (primeiro <info> no idioma preferido). Coordenadas CAP sao "lat,lon"."""
    raiz = ET.fromstring(xml_bytes)
    infos = _filhos(raiz, "info")
    if not infos:
        return None
    info = next((i for pref in idiomas for i in infos if _txt(i, "language").lower().startswith(pref)), infos[0])
    poligonos, areas = [], []
    for area in _filhos(info, "area"):
        areas.append(_txt(area, "areaDesc"))
        for p in _filhos(area, "polygon"):
            try:
                anel = [[float(lo), float(la)] for la, lo in (par.split(",")[:2] for par in (p.text or "").split())]
            except ValueError:
                continue
            if len(anel) >= 4:
                poligonos.append([anel])
        for c in _filhos(area, "circle"):
            try:
                centro, raio = (c.text or "").split()
                la, lo = map(float, centro.split(","))
                poligonos.append([circulo(la, lo, float(raio))])
            except ValueError:
                continue
    sev = _txt(info, "severity") or "Unknown"
    return aviso(
        id=_txt(raiz, "identifier"), fonte="WMO", evento=_txt(info, "event"), severidade=sev,
        grau=GRAU_CAP.get(sev.lower(), 0), inicio=_iso(_data(_txt(info, "onset") or _txt(info, "effective"))),
        fim=_iso(_data(_txt(info, "expires"))), area="; ".join(a for a in areas if a),
        titulo=_txt(info, "headline") or _txt(info, "event"),
        riscos=[_txt(info, "description")] if _txt(info, "description") else [],
        instrucoes=[_txt(info, "instruction")] if _txt(info, "instruction") else [],
        link=link_seguro(_txt(info, "web")) or None, poligonos=poligonos)


def _cap(rel, expira):
    """CAP baixado e guardado ate expirar (nao muda depois de publicado)."""
    ttl = max(60, min(6 * 3600, (expira - datetime.now(timezone.utc)).total_seconds())) if expira else 3600
    return _guardado(("cap", rel), ttl, lambda: ler_cap(http_get(WMO_CAP.format(rel=rel))))


def wmo(codigo_pais, orcamento_s=AVISOS_CAP_TEMPO_S):
    """Avisos do pais no agregador da WMO. Devolve (avisos, pendentes): CAPs que nao couberam no orcamento."""
    lista = _guardado(("wmo",), AVISOS_CACHE_S, lambda: get_json(WMO_LISTA).get("items") or [])
    prefixo = codigo_pais.lower() + "-"
    meus = [i for i in lista if (i.get("url") or i.get("capURL") or "").startswith(prefixo)]
    saida, pendentes, limite = [], 0, time.monotonic() + orcamento_s
    ex = ThreadPoolExecutor(8)
    futuros = [ex.submit(_cap, i.get("url") or i.get("capURL"), _data((i.get("expires") or "").replace(" ", "T")))
               for i in meus]
    try:
        for f in as_completed(futuros, timeout=max(0.1, limite - time.monotonic())):
            try:
                if f.result():
                    saida.append(f.result())
            except Exception:
                pass  # CAP quebrado ou fora do ar: ignora esse aviso
    except TimeoutError:
        pendentes = sum(1 for f in futuros if not f.done())
    finally:
        # nao espera: downloads em andamento terminam em segundo plano e ficam no cache para a proxima consulta
        ex.shutdown(wait=False, cancel_futures=True)
    return saida, pendentes


# --- consulta para um ponto --------------------------------------------------------------------
def nivel(ativos):
    """Nivel para o ponto do usuario: so avisos ativos que atingem o ponto contam."""
    graus = [a["grau"] for a in ativos if a["atinge"]]
    if not graus:
        return VERDE
    return nivel_aviso(max(graus))


def nivel_aviso(grau):
    """Grau comum (CAP/INMET) na escala do painel: moderado / Perigo Potencial -> Atencao, severo / Perigo -> Alerta,
    extremo / Grande Perigo -> Perigo. Menor ou desconhecido -> Normal."""
    return VERMELHO if grau >= 3 else LARANJA if grau >= 2 else AMARELO if grau >= 1 else VERDE


def para_ponto(lat, lon, agora=None):
    agora = agora or datetime.now(timezone.utc)
    pais = local.pais(lat, lon)
    codigo = pais["codigo"] if pais else None
    pendentes, erro, brutos = 0, None, []
    fonte = {"BR": "INMET", "US": "NWS"}.get(codigo, "WMO" if codigo else None)
    try:  # a fonte e definida antes de buscar: se ela cair, o card diz "INMET indisponivel", nao "sem cobertura"
        if fonte == "INMET":
            brutos = _guardado(("inmet",), AVISOS_CACHE_S, inmet)
        elif fonte == "NWS":
            brutos = _guardado(("nws", round(lat, 2), round(lon, 2)), 120, lambda: nws(lat, lon))
        elif fonte == "WMO":
            brutos, pendentes = wmo(codigo)
    except Exception as e:
        erro = f"{fonte or 'fonte'} indisponível ({type(e).__name__})"
    nota = None
    if fonte == "WMO" and not brutos and not pendentes and not erro:
        nota = "Nenhum aviso do seu país no agregador da WMO agora; o serviço nacional pode não publicar lá."

    ativos, proximos, contexto_pais, vistos = [], [], 0, set()
    for a in brutos:
        chave = (a["evento"], a["severidade"], a["inicio"], a["fim"], a["area"])
        if a["id"] in vistos or chave in vistos:
            continue  # o mesmo aviso publicado em mais de um registro (por dia, por zona)
        vistos.update((a["id"], chave))
        fim = _data(a["fim"])
        if fim and fim < agora:
            continue  # expirado (o RSS antigo do INMET contava estes)
        # o NWS ja filtrou pelo ponto; nos outros, geometria (nao altera o objeto guardado no cache)
        atinge, dist = (True, 0.0) if a.get("atinge_por_fonte") else relacao(lat, lon, a["poligonos"])
        if atinge is False and dist > AVISOS_RAIO_CONTEXTO_KM:
            contexto_pais += 1  # longe: so conta, nao lista
            continue
        a = {**{k: v for k, v in a.items() if k != "atinge_por_fonte"}, "atinge": atinge, "distancia_km": dist,
             "poligonos": [[simplificar(anel) for anel in p] for p in a["poligonos"]]}
        inicio = _data(a["inicio"])
        (proximos if inicio and inicio > agora else ativos).append(a)
    ordem = lambda a: (not a["atinge"], -a["grau"], a["distancia_km"] if a["distancia_km"] is not None else 1e9)
    ativos.sort(key=ordem)
    proximos.sort(key=lambda a: a["inicio"] or "")
    return {"pais": pais, "fonte": fonte, "cobertura": fonte is not None, "nota": nota, "erro": erro, "nivel": nivel(ativos),
            "ativos": ativos, "proximos": proximos, "longe_no_pais": contexto_pais, "pendentes": pendentes,
            "atualizado": agora.isoformat()}

