"""Cloudflare Radar: queda de trafego de internet no estado do usuario e nas principais operadoras dele.

O Radar marca quedas e anomalias prontas, mas nao marcou nenhuma no Brasil em 52 semanas (11/2026). Por isso ha um
detector proprio sobre a serie de trafego HTTP por hora: a ultima hora completa comparada com a mediana do mesmo dia
da semana e hora nas 3 semanas anteriores (o fim de semana muda muito o trafego; comparar com a semana inteira dava
0,65 em domingos normais). Abaixo de RADAR_LIMIAR por RADAR_HORAS horas seguidas = queda.

- Estado: o Radar usa o codigo GeoNames ("06" = Ceara) e informa o centro de cada estado; o centro cai dentro do
  poligono ISO 3166-2 do projeto (local.regiao), entao o casamento e por geometria, nao por texto (AGENTS.md regra 4).
- Operadoras: as maiores em trafego humano dentro do estado, segundo o proprio Radar (nada fixado no codigo), e a
  operadora da internet de casa (servidor), em destaque.
- Quedas e anomalias prontas do Radar no pais do usuario entram como contexto (e contam se ativas na operadora ou
  no estado dele).

Dados: Cloudflare Radar, CC BY-NC 4.0 (uso nao comercial). Token gratuito em CLOUDFLARE_RADAR_TOKEN.
"""
import json
import re
import statistics
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from . import cache, local
from .config import (AMARELO, CLOUDFLARE_RADAR_TOKEN, RADAR_BASE_MIN, RADAR_CACHE_S, RADAR_FATIA_MIN, RADAR_HORAS,
                     RADAR_LIMIAR, RADAR_LIMIAR_PEQUENA, RADAR_OPERADORAS, RADAR_VELHO_S, TIMEOUT, UA)

API = "https://api.cloudflare.com/client/v4/radar"
SEMANA_H = 168
HORAS_GRAFICO = 48


def _get(caminho, params, token=None):
    token = token if token is not None else CLOUDFLARE_RADAR_TOKEN
    url = f"{API}/{caminho}?{urllib.parse.urlencode({**params, 'format': 'json'})}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        d = json.loads(r.read().decode("utf-8"))
    if not d.get("success"):
        raise ValueError(f"Radar: {d.get('errors')}")
    return d["result"]


def _obter(chave, ttl, buscar):
    return cache.obter(("radar", *chave), ttl, buscar, disco=True, velho_max=RADAR_VELHO_S, ttl_falha=300)


# --- estado do usuario no Radar (geometria) ----------------------------------------------------
def casar_regiao(geolocalizacoes, codigo_iso):
    """geoId do Radar cujo centro cai no estado ISO 3166-2 do usuario (ou None)."""
    for g in geolocalizacoes:
        if g.get("type") != "ADM1":
            continue
        try:
            r = local.regiao(float(g["latitude"]), float(g["longitude"]))
        except (KeyError, TypeError, ValueError):
            continue
        if r and r["codigo"] == codigo_iso:
            return {"geoId": g["geoId"], "nome": g.get("name")}
    return None


def regiao_radar(lat, lon):
    r, p = local.regiao(lat, lon), local.pais(lat, lon)
    if not r or not p:
        return None
    lista = _obter(("geo", p["codigo"]), 30 * 86400,
                   lambda: _get("geolocations", {"location": p["codigo"], "limit": 100})["geolocations"])
    casado = casar_regiao(lista, r["codigo"])
    return casado and {**casado, "iso": r["codigo"], "nome_local": r["nome"], "pais": p["codigo"]}


# --- detector ----------------------------------------------------------------------------------
def avaliar_serie(timestamps, valores, agora=None, limiar=RADAR_LIMIAR, horas=RADAR_HORAS, base_min=RADAR_BASE_MIN):
    """Serie horaria (valores normalizados pelo Radar na mesma janela) -> razao de cada hora com a mediana do mesmo
    dia da semana e hora nas 3 semanas anteriores. {razao, horas_abaixo, queda, base_baixa, desde, grafico}."""
    agora = agora or datetime.now(timezone.utc)
    pontos = []
    for t, v in zip(timestamps, valores):
        try:
            pontos.append((datetime.fromisoformat(t.replace("Z", "+00:00")), float(v)))
        except (TypeError, ValueError):
            continue
    pontos = [p for p in pontos if p[0] + timedelta(hours=1) <= agora]          # so horas completas
    por_t = {t: v for t, v in pontos}
    razoes = []
    for t, v in pontos:
        base = [por_t.get(t - timedelta(hours=SEMANA_H * k)) for k in (1, 2, 3)]
        base = [b for b in base if b is not None]
        normal = statistics.median(base) if len(base) == 3 else None
        razoes.append({"t": t, "v": v, "normal": normal,
                       "razao": (v / normal) if normal and normal >= base_min else None})
    avaliaveis = [r for r in razoes if r["razao"] is not None]
    if not razoes:
        return None
    ultimas = razoes[-horas:]
    abaixo = 0
    for r in reversed(razoes):
        if r["razao"] is not None and r["razao"] <= limiar:
            abaixo += 1
        else:
            break
    queda = len(ultimas) == horas and all(r["razao"] is not None and r["razao"] <= limiar for r in ultimas)
    atual = razoes[-1]
    return {"razao": round(atual["razao"], 2) if atual["razao"] is not None else None,
            "base_baixa": atual["razao"] is None and atual["normal"] is not None,
            "sem_historico": atual["normal"] is None, "horas_abaixo": abaixo, "queda": queda,
            "desde": razoes[-abaixo]["t"].isoformat() if abaixo else None, "ultima_hora": atual["t"].isoformat(),
            "pior_7d": round(min(r["razao"] for r in avaliaveis[-SEMANA_H:]), 2) if avaliaveis else None,
            "grafico": [{"t": r["t"].isoformat(), "v": round(r["v"], 4), "normal": round(r["normal"], 4) if r["normal"] else None}
                        for r in razoes[-HORAS_GRAFICO:]]}


def _serie(params):
    def buscar():
        s = _get("http/timeseries", {**params, "dateRange": "28d", "aggInterval": "1h"})["serie_0"]
        return {"timestamps": s["timestamps"], "valores": s["values"]}
    return _obter(("serie", tuple(sorted(params.items()))), RADAR_CACHE_S, buscar)


def operadoras_do_estado(pais, geo_id):
    def buscar():
        top = _get("http/top/ases", {"location": pais, "geoId": geo_id, "botClass": "LIKELY_HUMAN", "dateRange": "7d",
                                     "limit": RADAR_OPERADORAS + 5})["top_0"]
        return [{"asn": int(a["clientASN"]), "nome": a["clientASName"], "fatia": round(float(a["value"]), 1)} for a in top]
    return _obter(("top", pais, geo_id), 86400, buscar)


def asn_de_casa():
    """AS da internet de casa (servidor), pelo ipinfo que o card de conectividade ja usa ("AS28126 Brisanet...")."""
    from . import conectividade
    ip = conectividade.ip_publico() or {}
    m = re.match(r"AS(\d+)\s*(.*)", ip.get("provedor") or "")
    return {"asn": int(m.group(1)), "nome": m.group(2)} if m else None


# --- alertas prontos do Radar --------------------------------------------------------------------
def alertas_prontos(pais, asns_relevantes, agora=None):
    """Quedas (7 dias) e anomalias confirmadas (48 h) no pais. `afeta` = ativa na operadora relevante ou no pais."""
    agora = agora or datetime.now(timezone.utc)
    quedas = _obter(("quedas", pais), RADAR_CACHE_S,
                    lambda: _get("annotations/outages", {"location": pais, "dateRange": "7d", "limit": 50})["annotations"])
    anomalias = _obter(("anomalias", pais), RADAR_CACHE_S,
                       lambda: _get("traffic_anomalies", {"location": pais, "dateRange": "2d", "limit": 50})["trafficAnomalies"])
    return ler_alertas(quedas, anomalias, asns_relevantes)


def ler_alertas(quedas, anomalias, asns_relevantes):
    saida = []
    for q in quedas or []:
        asns = {int(a) for a in q.get("asns") or [] if str(a).isdigit()}
        saida.append({"tipo": "queda", "inicio": q.get("startDate"), "fim": q.get("endDate"), "ativa": not q.get("endDate"),
                      "causa": (q.get("outage") or {}).get("outageCause"), "alcance": (q.get("outage") or {}).get("outageType"),
                      "descricao": q.get("description"), "operadoras": sorted(asns),
                      "sua_operadora": bool(asns & asns_relevantes), "regional": bool(q.get("geoIds"))})
    for a in anomalias or []:
        if a.get("status") not in ("VERIFIED", "TP"):
            continue
        asn = int((a.get("asnDetails") or {}).get("asn") or 0) or None
        saida.append({"tipo": "anomalia", "inicio": a.get("startDate"), "fim": a.get("endDate"), "ativa": not a.get("endDate"),
                      "operadora": asn, "nome": (a.get("asnDetails") or {}).get("name"),
                      "sua_operadora": bool(asn and asn in asns_relevantes), "pais_inteiro": a.get("type") == "LOCATION"})
    return sorted(saida, key=lambda x: x.get("inicio") or "", reverse=True)


# --- bloco do card -------------------------------------------------------------------------------
def trafego(lat, lon, janela="24h", incluir_casa=True):
    """Bloco "Quedas de internet (Cloudflare Radar)" do card Conectividade e infraestrutura. `incluir_casa=False` no
    vigia: no GitHub o IP publico e o da maquina do GitHub, nao o da casa."""
    if not CLOUDFLARE_RADAR_TOKEN:
        return {"ativo": False}
    reg = regiao_radar(lat, lon)
    if not reg:
        return {"ativo": True, "cobertura": False}
    estado = avaliar_serie(**_serie({"location": reg["pais"], "geoId": reg["geoId"]}))
    casa = asn_de_casa() if incluir_casa else None
    lista = [o for o in operadoras_do_estado(reg["pais"], reg["geoId"]) if o["fatia"] >= RADAR_FATIA_MIN][:RADAR_OPERADORAS]
    if casa and all(o["asn"] != casa["asn"] for o in lista):
        lista.append({"asn": casa["asn"], "nome": casa["nome"], "fatia": None})
    operadoras = []
    for o in lista:
        try:
            # o Radar recusa location + asn juntos ("repeats same filter"): o geoId ja limita ao estado
            pequena = o["fatia"] is None or o["fatia"] < RADAR_FATIA_MIN    # pouco trafego no estado: serie ruidosa
            r = avaliar_serie(**_serie({"geoId": reg["geoId"], "asn": o["asn"]}),
                              limiar=RADAR_LIMIAR_PEQUENA if pequena else RADAR_LIMIAR)
            r = {**(r or {}), "limiar": RADAR_LIMIAR_PEQUENA if pequena else RADAR_LIMIAR}
        except Exception as e:
            r = {"erro": f"indisponível ({type(e).__name__})"}
        operadoras.append({**o, "casa": bool(casa and o["asn"] == casa["asn"]), **{k: v for k, v in (r or {}).items() if k != "grafico"}})
    relevantes = {o["asn"] for o in operadoras}
    try:
        prontos = alertas_prontos(reg["pais"], relevantes)
    except Exception:
        prontos = None
    return {"ativo": True, "cobertura": True, "estado": reg["nome_local"], "iso": reg["iso"], "estado_trafego": estado,
            "operadoras": operadoras, "alertas": prontos, "limiar": RADAR_LIMIAR, "horas": RADAR_HORAS,
            "fonte": "Cloudflare Radar (CC BY-NC 4.0)"}


def motivos(t):
    """Amarelo: queda de trafego no estado do usuario ou numa operadora dele (ou alerta pronto ativo ali)."""
    if not t or not t.get("cobertura"):
        return []
    saida = []
    e = t.get("estado_trafego") or {}
    if e.get("queda"):
        saida.append((AMARELO, f"tráfego de internet em {t['estado']} {round(e['razao'] * 100)}% do normal há {e['horas_abaixo']} h (Cloudflare Radar)"))
    for o in t.get("operadoras") or []:
        if o.get("queda"):
            saida.append((AMARELO, f"{o['nome']}{' (sua internet de casa)' if o.get('casa') else ''}: tráfego {round(o['razao'] * 100)}% do normal "
                                   f"em {t['estado']} há {o['horas_abaixo']} h (Cloudflare Radar)"))
    for a in t.get("alertas") or []:
        nacional = a["tipo"] == "queda" and a.get("alcance") == "NATIONWIDE"   # o pais inteiro inclui o usuario
        if a.get("ativa") and (a.get("sua_operadora") or nacional):
            causa = (a.get("causa") or a["tipo"]).lower().replace("_", " ")
            saida.append((AMARELO, f"queda de internet confirmada pelo Cloudflare Radar ({causa})"))
    return saida
