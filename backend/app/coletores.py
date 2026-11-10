"""Coletores - cada um devolve R(nivel, resumo, detalhes, dados) ou levanta excecao."""
import json
import statistics
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import conectividade
from .config import (AMARELO, CASA_LAT, CASA_LON, FEEDS, LAT, LIMIAR, LON, RADAR_KM,
                     RAIO_NM, TERMOS_CRISE, TERMOS_LOCAIS, VERDE, VERMELHO)
from .util import R, agora, dist_km, get_json, http_get, ler_data, ler_feed, link_seguro, nivel_por, norm


def col_conectividade():
    """Sua rede (3 tentativas por destino + DNS), visao regional da IODA, Cinturao Digital e IP publico."""
    sonda = conectividade.sonda
    with ThreadPoolExecutor(4) as ex:
        f_med = ex.submit(sonda.medir_e_gravar)
        f_reg = ex.submit(conectividade.regional)
        f_cint = ex.submit(conectividade.cinturao, sonda.cinturao)
        f_ip = ex.submit(conectividade.ip_publico)
        m, reg, cint, ip = f_med.result(), f_reg.result(), f_cint.result(), f_ip.result()
    sonda.atualizar_externo(reg, ip, cint)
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
    return R(conectividade.nivel_conectividade(m, reg, cint), resumo, det,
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


def col_espaco():
    d = get_json("https://services.swpc.noaa.gov/products/noaa-scales.json")["0"]
    esc = {}
    for k in "RSG":
        try:
            esc[k] = int((d.get(k) or {}).get("Scale") or 0)
        except (TypeError, ValueError):
            esc[k] = 0
    det = [{"t": f"R{esc['R']} apagão de rádio HF · S{esc['S']} radiação · G{esc['G']} tempestade geomagnética"}]
    try:
        kp = get_json("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json")[-1]
        v = float(kp[1]) if isinstance(kp, list) else float(kp.get("Kp", kp.get("kp_index")))
        det.append({"t": f"Índice Kp planetário: {v:.1f}"})
        esc["Kp"] = v
    except Exception:
        pass
    pior = max(esc["R"], esc["S"], esc["G"])
    nivel = nivel_por(pior, LIMIAR["escala_noaa"])
    if nivel:
        det.append({"t": "Efeito provável aqui: GPS/GNSS e rádio HF degradados. Não é risco direto à saúde."})
    return R(nivel, f"Escalas NOAA agora: R{esc['R']} S{esc['S']} G{esc['G']}", det, esc)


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


def col_ar():
    u = ("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=%s&longitude=%s"
         "&current=pm2_5,pm10,us_aqi&timezone=America%%2FFortaleza" % (LAT, LON))
    c = get_json(u)["current"]
    pm = c.get("pm2_5") or 0
    nivel = nivel_por(pm, LIMIAR["pm25"])
    det = [{"t": f"PM2.5 {pm} µg/m³ · PM10 {c.get('pm10')} µg/m³ · AQI (EUA) {c.get('us_aqi')}"}]
    if nivel:
        det.append({"t": "Reduza esforço ao ar livre; PFF2 se precisar sair."})
    return R(nivel, f"PM2.5 {pm} µg/m³", det, {"pm25": pm})


def col_inmet():
    erro = None
    for u in ("https://apiprevmet3.inmet.gov.br/avisos/rss",
              "https://alert-as.inmet.gov.br/cap_12/rss/alert-as.rss"):
        try:
            itens = ler_feed(http_get(u))
            break
        except Exception as e:
            erro = e
    else:
        raise erro
    meus, nivel = [], VERDE
    for it in itens:
        alvo = norm(it["titulo"] + " " + it["texto"] + " " + " ".join(it["extra"].values()))
        if not any(t in alvo for t in ("fortaleza", "cearense", "ceara")):
            continue
        n = VERMELHO if "grande perigo" in alvo else AMARELO
        nivel = max(nivel, n)
        meus.append({"t": it["titulo"], "u": link_seguro(it["link"])})
    resumo = f"{len(meus)} aviso(s) ativo(s) para o Ceará" if meus else "Nenhum aviso do INMET para o Ceará"
    return R(nivel, resumo, meus[:8], {"n": len(meus), "total_brasil": len(itens)})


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


def col_desastres():
    itens = ler_feed(http_get("https://www.gdacs.org/xml/rss.xml"))
    nivel, det = VERDE, []
    for it in itens:
        cor = (it["extra"].get("alertlevel") or "").lower()
        if cor not in ("orange", "red"):
            continue
        pais = it["extra"].get("country", "")
        if "brazil" in norm(pais):
            nivel = max(nivel, VERMELHO if cor == "red" else AMARELO)
        det.append({"t": f"[{'VERMELHO' if cor == 'red' else 'LARANJA'}] {it['titulo']}",
                    "u": link_seguro(it["link"])})
    resumo = (f"{len(det)} desastre(s) de nível laranja/vermelho no mundo" if det
              else "Nenhum desastre laranja/vermelho no GDACS")
    return R(nivel, resumo, det[:8], {"n": len(det)})


def col_saude():
    u = ("https://www.who.int/api/news/diseaseoutbreaknews"
         "?$orderby=PublicationDateAndTime%20desc&$top=6")
    itens = get_json(u).get("value", [])
    nivel, det = VERDE, []
    for it in itens:
        tit = it.get("Title") or it.get("OverrideTitle") or ""
        dt = ler_data(it.get("PublicationDateAndTime") or it.get("PublicationDate") or "")
        recente = dt and (datetime.now(timezone.utc) - dt) < timedelta(days=30)
        if recente and any(t in norm(tit) for t in ("brazil", "brasil")):
            nivel = AMARELO
        caminho = it.get("ItemDefaultUrl") or ""
        det.append({"t": f"{dt.date().isoformat() if dt else '?'} · {tit}",
                    "u": link_seguro("https://www.who.int/emergencies/disease-outbreak-news/item" + caminho)
                    if caminho else ""})
    return R(nivel, f"OMS: {len(det)} boletins de surto mais recentes", det, {"n": len(det)})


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


VETORES = [  # (chave, titulo, funcao, precisa_do_banco)
    ("conectividade", "Conectividade (medida daqui)", col_conectividade, False),
    ("inmet", "Avisos meteorológicos INMET", col_inmet, False),
    ("clima", "Tempo em Fortaleza", col_clima, False),
    ("ar", "Qualidade do ar", col_ar, False),
    ("espaco", "Clima espacial (NOAA SWPC)", col_espaco, False),
    ("voos", "Tráfego aéreo regional", col_voos, True),
    ("economia", "Câmbio", col_economia, False),
    ("saude", "Surtos (OMS)", col_saude, False),
    ("desastres", "Desastres globais (GDACS)", col_desastres, False),
    ("noticias", "Notícias", col_noticias, False),
]
