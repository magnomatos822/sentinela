"""Coletores - cada um devolve R(nivel, resumo, detalhes, dados) ou levanta excecao."""
import json
import statistics
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import avisos, conectividade, mar, riscos, saude
from .config import (AMARELO, AVISOS_RAIO_CONTEXTO_KM, CASA_LAT, CASA_LON, FEEDS, LAT, LIMIAR, LON, RADAR_KM,
                     RAIO_NM, TERMOS_CRISE, TERMOS_LOCAIS, VERDE)
from .util import R, agora, dist_km, get_json, http_get, ler_feed, link_seguro, nivel_por, norm


def col_conectividade():
    """Sua rede (3 tentativas por destino + DNS), visao regional da IODA, Cinturao Digital e IP publico."""
    sonda = conectividade.sonda
    with ThreadPoolExecutor(5) as ex:
        f_med = ex.submit(sonda.medir_e_gravar)
        f_reg = ex.submit(conectividade.regional)
        f_cint = ex.submit(conectividade.cinturao, sonda.cinturao)
        f_ip = ex.submit(conectividade.ip_publico)
        f_esp = ex.submit(conectividade.espaco)
        m, reg, cint, ip = f_med.result(), f_reg.result(), f_cint.result(), f_ip.result()
        try:
            esp = f_esp.result()
        except Exception:
            esp = None  # NOAA fora: o resto da conectividade segue
    sonda.atualizar_externo(reg, ip, cint, esp)
    det = [{"t": f"{d['nome']}: {d['ms']:.0f} ms (perda {d['perda']}%)" if d["ms"] is not None
            else f"{d['nome']}: FALHOU ({d['erro']})"} for d in m["destinos"]]
    dns = m["dns"]
    det.append({"t": f"DNS: {dns['ok']}/{dns['total']} nomes resolvidos"
                     + (f" ({dns['ms']:.0f} ms)" if dns["ms"] is not None else "")
                     + (f" · falhou: {', '.join(dns['falhas'])}" if dns["falhas"] else "")})
    for r in reg:
        if r["erro"]:
            det.append({"t": f"{r['nome']}: {r['erro']}"})
        else:
            sin = ", ".join(f"{s['nome']} {s['pct']}%" for s in r["sinais"] if s["pct"] is not None)
            det.append({"t": f"{r['nome']}: {ESTADO_REGIONAL[r['estado']]}" + (f" ({sin} do normal)" if sin else "")})
    det += detalhes_cinturao(cint, m)
    if esp:
        det.append({"t": f"Clima espacial (NOAA): R{esp['r']} rádio HF · S{esp['s']} radiação · G{esp['g']} geomagnética"
                         + (f" · Kp {esp['kp']:.1f}" if esp["kp"] is not None else "")
                         + (f" · {esp['impacto']}" if esp["impacto"] else "")})
    if ip:
        det.append({"t": f"IP público {ip['ip']} · {ip['provedor']}"})
    ok = sum(1 for d in m["destinos"] if d["ms"] is not None)
    total = len(m["destinos"])
    perda = round(sum(d["perda"] for d in m["destinos"]) / total)
    ceara = next((r for r in reg if r["nome"] == "Ceará"), None)
    resumo = f"{ok}/{total} destinos · perda {perda}%"
    if ceara and ceara["estado"]:
        resumo += f" · Ceará {ESTADO_REGIONAL[ceara['estado']]}"
    if conectividade.problemas_cinturao(cint, m):
        resumo += " · Cinturão Digital com problema"
    if esp and esp["nivel"]:
        resumo += f" · clima espacial R{esp['r']} S{esp['s']} G{esp['g']}"
    return R(conectividade.nivel_conectividade(m, reg, cint, esp), resumo, det,
             {"ok": ok, "perda": perda, "dns_ok": dns["ok"],
              "regional": {r["nome"]: r["estado"] for r in reg},
              "cinturao": {"estado": cint["estado"], "visibilidade": cint["visibilidade"]}})


def detalhes_cinturao(c, m):
    det = []
    partes = [ESTADO_REGIONAL[c["estado"]] if c["estado"] else c["erro"]]
    if c["visibilidade"] is not None:
        partes.append(f"BGP visível em {c['vistos']}/{c['coletores']} coletores ({c['visibilidade']}%)")
    if c["transito"]:
        partes.append("trânsito: " + ", ".join(t["nome"] for t in c["transito"]))
    if c["erro_ripe"]:
        partes.append(c["erro_ripe"])
    det.append({"t": "Cinturão Digital (ETICE · AS28197): " + " · ".join(partes)})
    for motivo in conectividade.problemas_cinturao(c, m):
        det.append({"t": f"Cinturão Digital: {motivo}"})
    if c["transito_perdido"]:
        det.append({"t": "Cinturão Digital: deixou de usar trânsito " + ", ".join(c["transito_perdido"])})
    det += [{"t": f"{d['nome']}: {d['ms']:.0f} ms" if d["ms"] is not None else f"{d['nome']}: FALHOU ({d['erro']})"}
            for d in m.get("etice", [])]
    return det


ESTADO_REGIONAL = {"normal": "normal", "instavel": "instável", "queda": "QUEDA DETECTADA"}


def col_clima():
    u = ("https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s"
         "&current=temperature_2m,apparent_temperature,precipitation,wind_gusts_10m,relative_humidity_2m"
         "&daily=precipitation_sum,wind_gusts_10m_max,apparent_temperature_max"
         "&forecast_days=2&timezone=America%%2FFortaleza" % (LAT, LON))
    d = get_json(u)
    c, dia = d["current"], d["daily"]
    chuva = max(x or 0 for x in dia["precipitation_sum"])
    rajada = max([c.get("wind_gusts_10m") or 0] + [x or 0 for x in dia["wind_gusts_10m_max"]])
    sens = max([c.get("apparent_temperature") or 0] + [x or 0 for x in dia["apparent_temperature_max"]])
    nivel = max(nivel_por(chuva, LIMIAR["chuva_dia_mm"]), nivel_por(rajada, LIMIAR["rajada_kmh"]),
                nivel_por(sens, LIMIAR["sensacao_c"]))
    det = [{"t": f"Agora: {c.get('temperature_2m')} °C, sensação {c.get('apparent_temperature')} °C, "
                 f"umidade {c.get('relative_humidity_2m')} %"},
           {"t": f"Próximas 48 h: chuva máx. {chuva:.0f} mm/dia, rajada máx. {rajada:.0f} km/h, "
                 f"sensação máx. {sens:.0f} °C"}]
    return R(nivel, f"{c.get('temperature_2m')} °C · chuva prevista até {chuva:.0f} mm/dia", det,
             {"chuva": chuva, "rajada": rajada, "sensacao": sens})


def col_riscos():
    """Riscos naturais no ponto padrao: sismos, incendios, rios/cheias e desastres GDACS por proximidade."""
    r = riscos.para_ponto(CASA_LAT, CASA_LON)
    if r["tudo_falhou"]:
        raise RuntimeError("todas as fontes de riscos naturais indisponíveis")
    det = [{"t": t[0].upper() + t[1:]} for t in r["motivos"]]
    det += [{"t": f"{e['tipo']} ({e['alerta']}) · " + ("você está na área" if e["na_area"] else f"a {e['km']} km"), "u": e["link"]}
            for e in (r["desastres"] or {}).get("perto", [])[:4]]
    det += [{"t": f"{nome}: {erro}"} for nome, erro in r["erros"].items()]
    return R(r["nivel"], riscos.resumo(r), det, {"motivos": len(r["motivos"])})


def col_saude():
    """Saude no ponto padrao: qualidade do ar, polen e surtos da OMS (os do pais em destaque)."""
    r = saude.para_ponto(CASA_LAT, CASA_LON)
    if r["tudo_falhou"]:
        raise RuntimeError("todas as fontes de saúde indisponíveis")
    det = [{"t": t[0].upper() + t[1:]} for t in r["motivos"]]
    a = r["ar"]
    if a and a.get("poluentes"):
        det.append({"t": " · ".join(f"{p['nome']} {p['valor']}" for p in a["poluentes"]) + " µg/m³"})
    det += [{"t": x["titulo"], "u": x["link"]} for x in (r["surtos"] or {}).get("lista", [])[:5]]
    det += [{"t": f"{nome}: {erro}"} for nome, erro in r["erros"].items()]
    return R(r["nivel"], saude.resumo(r), det, {"aqi": a.get("aqi") if a else None})


def col_mar():
    """Mar e costa no ponto padrao (CASA_LAT/LON); o card no navegador usa /api/mar com o ponto do usuario e
    some quando ele nao esta no litoral (app/mar.py)."""
    m = mar.para_ponto(CASA_LAT, CASA_LON)
    if not m["litoral"]:
        return R(None, mar.resumo(m))
    det = [{"t": t[0].upper() + t[1:]} for t in m["motivos"]]
    det += [{"t": f"{'Preamar' if x['tipo'] == 'alta' else 'Baixa-mar'} {x['t'].strftime('%d/%m %H:%M')} ({x['altura']:+.2f} m)"}
            for x in m["proximas_mares"]]
    if m["amplitude_hoje"] is not None:
        det.append({"t": f"Amplitude da maré hoje: {m['amplitude_hoje']:.2f} m · {m['sizigia']['fase']}"})
    return R(m["nivel"], mar.resumo(m), det, {"amplitude": m["amplitude_hoje"], "sizigia": m["sizigia"]["ativa"]})


def col_avisos():
    """Avisos meteorologicos oficiais para o ponto padrao (CASA_LAT/LON); o card no navegador usa o ponto do
    usuario via /api/avisos. Provedor pelo pais: INMET, NWS ou WMO (app/avisos.py)."""
    r = avisos.para_ponto(CASA_LAT, CASA_LON)
    if r["erro"] and not r["ativos"]:
        raise RuntimeError(r["erro"])
    if not r["cobertura"]:
        return R(None, "Nenhuma fonte de avisos cobre esta localização")
    meus = [a for a in r["ativos"] if a["atinge"]]
    det = [{"t": f"{a['evento']} · {a['severidade']}" + (f" · até {a['fim'][:16].replace('T', ' ')}" if a["fim"] else ""),
            "u": a["link"]} for a in meus]
    perto = [a for a in r["ativos"] if not a["atinge"]]
    if perto:
        det.append({"t": f"{len(perto)} aviso(s) a até {AVISOS_RAIO_CONTEXTO_KM} km, sem atingir este ponto"})
    if r["proximos"]:
        det.append({"t": f"{len(r['proximos'])} aviso(s) previsto(s) para começar depois"})
    if r["longe_no_pais"]:
        det.append({"t": f"{r['longe_no_pais']} aviso(s) em outras regiões do país"})
    resumo = (f"{len(meus)} aviso(s) ativo(s) na sua localização" if meus
              else "Nenhum aviso ativo na sua localização")
    return R(r["nivel"], f"{resumo} · fonte {r['fonte']}", det[:10],
             {"atinge": len(meus), "perto": len(perto), "proximos": len(r["proximos"]), "fonte": r["fonte"]})


def col_voos(con):
    erro, ac = None, None
    for u in (f"https://api.adsb.lol/v2/point/{LAT}/{LON}/{RAIO_NM}",
              f"https://api.airplanes.live/v2/point/{LAT}/{LON}/{RAIO_NM}"):
        try:
            d = get_json(u)
            ac = d.get("ac") or d.get("aircraft") or []
            break
        except Exception as e:
            erro = e
    if ac is None:
        raise erro
    no_ar = [a for a in ac if a.get("alt_baro") != "ground"]
    emerg = [a for a in ac if str(a.get("squawk")) in ("7500", "7600", "7700")]
    hora, n = agora().hour, len(no_ar)
    # linha de base: mediana do mesmo horario (+-1 h) nos ultimos 30 dias
    desde = (agora() - timedelta(days=30)).isoformat()
    hist = []
    for (dj,) in con.execute("SELECT dados FROM leituras WHERE vetor='voos' AND nivel IS NOT NULL "
                             "AND ts>=?", (desde,)):
        try:
            x = json.loads(dj)
            if min(abs(x["hora"] - hora), 24 - abs(x["hora"] - hora)) <= 1:
                hist.append(x["n"])
        except Exception:
            pass
    nivel, det = VERDE, []
    if len(hist) >= LIMIAR["voos_min_amostras"]:
        med = statistics.median(hist)
        det.append({"t": f"Mediana para este horário: {med:.0f} aeronaves ({len(hist)} amostras)"})
        if med >= 5 and n < med * LIMIAR["voos_queda"]:
            nivel = AMARELO
            det.append({"t": "Tráfego muito abaixo do normal: pode ser espaço aéreo restrito, falha de "
                             "cobertura ADS-B ou problema nos receptores. Confirme em outra fonte."})
    else:
        det.append({"t": f"Formando linha de base ({len(hist)}/{LIMIAR['voos_min_amostras']} amostras neste horário)"})
    for a in emerg[:5]:
        nivel = max(nivel, AMARELO)
        det.append({"t": f"Squawk de emergência {a.get('squawk')}: {(a.get('flight') or a.get('hex') or '?').strip()}"})
    mil = sum(1 for a in ac if (a.get("dbFlags") or 0) & 1)
    det.append({"t": f"{len(ac)} aeronaves no total, {mil} marcadas como militares"})
    r = R(nivel, f"{n} aeronaves em voo num raio de {RAIO_NM} mn", det, {"n": n, "hora": hora})
    # posicoes perto de casa: so para o desenho do radar, fora de "dados" para nao inflar o banco
    perto = []
    for a in ac:
        if not isinstance(a.get("lat"), (int, float)) or not isinstance(a.get("lon"), (int, float)):
            continue
        km = dist_km(CASA_LAT, CASA_LON, a["lat"], a["lon"])
        if km <= RADAR_KM:
            perto.append({"id": str(a.get("flight") or a.get("r") or a.get("hex") or "?").strip(),
                          "tipo": str(a.get("t") or ""), "lat": a["lat"], "lon": a["lon"], "km": km,
                          "alt": a.get("alt_baro"), "rumo": a.get("track"), "gs": a.get("gs"),
                          "emerg": str(a.get("squawk")) in ("7500", "7600", "7700")})
    r["radar"] = {"hora": agora().strftime("%H:%M"), "ac": sorted(perto, key=lambda p: p["km"])}
    return r


def col_economia():
    d = get_json("https://economia.awesomeapi.com.br/json/last/USD-BRL")["USDBRL"]
    pct, bid = float(d["pctChange"]), float(d["bid"])
    nivel = nivel_por(abs(pct), LIMIAR["dolar_pct"])
    return R(nivel, f"Dólar R$ {bid:.2f} ({pct:+.2f} % no dia)",
             [{"t": "Variação brusca do câmbio antecipa pressão em combustível e importados."}] if nivel else [],
             {"bid": bid, "pct": pct})


def col_noticias():
    def um(feed):
        nome, url, e_local = feed
        try:
            return nome, e_local, ler_feed(http_get(url)), None
        except Exception as e:
            return nome, e_local, [], f"{type(e).__name__}"
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(um, FEEDS))
    limite = datetime.now(timezone.utc) - timedelta(hours=48)
    vistos, achados, falhas = set(), [], []
    for nome, e_local, itens, erro in res:
        if erro:
            falhas.append(nome)
        for it in itens[:40]:
            if it["data"] and it["data"] < limite:
                continue
            chave = norm(it["titulo"])
            if chave in vistos:
                continue
            vistos.add(chave)
            # titulo + resumo; "nacional" (Brasil) so vale no titulo, para nao inflar
            alvo = chave + " " + norm(it["texto"])[:300]
            crise = [t for t in TERMOS_CRISE if t in alvo]
            if not crise:
                continue
            perto = e_local or any(t in alvo for t in TERMOS_LOCAIS)
            achados.append({"perto": perto, "pts": len(crise) + (3 if perto else 0),
                            "t": f"{'[LOCAL] ' if perto else ''}{nome}: {it['titulo']}",
                            "u": link_seguro(it["link"]), "data": it["data"]})
    if len(falhas) == len(FEEDS):
        raise RuntimeError("nenhum feed de notícias respondeu")
    achados.sort(key=lambda a: (a["pts"], a["data"] or limite), reverse=True)
    locais = sum(1 for a in achados if a["perto"])
    nivel = AMARELO if locais else VERDE          # noticia sozinha nunca vira vermelho
    det = [{"t": a["t"], "u": a["u"]} for a in achados[:14]]
    if falhas:
        det.append({"t": "Feeds sem resposta: " + ", ".join(falhas)})
    return R(nivel, f"{len(achados)} manchete(s) com termos de crise em 48 h, {locais} local(is)",
             det, {"n": len(achados), "locais": locais})


VETORES = [  # (chave, titulo, funcao, precisa_do_banco) — por contexto (o mar some fora do litoral)
    ("avisos", "Alertas oficiais", col_avisos, False),
    ("clima", "Tempo", col_clima, False),
    ("mar", "Mar e costa", col_mar, False),
    ("riscos", "Riscos naturais", col_riscos, False),
    ("saude", "Saúde", col_saude, False),
    ("conectividade", "Conectividade e infraestrutura", col_conectividade, False),
    ("voos", "Tráfego aéreo", col_voos, True),
    ("economia", "Economia", col_economia, False),
    ("noticias", "Notícias", col_noticias, False),
]
