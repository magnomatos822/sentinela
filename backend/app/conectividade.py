"""Conectividade e infraestrutura: rede do servidor (com historico), visao regional (IODA) do ponto do usuario,
Cinturao Digital (ETICE, so para quem esta no Ceara), clima espacial (NOAA: GPS e radio HF) e IP publico.

A medida leve roda a cada CONECT_INTERVALO_S numa thread propria e alimenta o grafico: ela mede a rede de onde
o backend roda, nao a do usuario. A visao regional vem da posicao (AGENTS.md): estado/provincia pelo poligono
(app/local.py) e pais, consultados na IODA sob demanda com cache por ponto; Cinturao e IP vem da coleta de 15 min.
"""
import logging
import math
import re
import socket
import statistics
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

from .config import (AMARELO, CONECT_INTERVALO_S, CONECT_PERDA_AMARELO, CONECT_REGIONAL_CACHE_S, CONECT_RETENCAO_DIAS,
                     CONECT_TENTATIVAS, DNS_TESTE, ETICE_ASN, ETICE_COBERTURA, ETICE_HOSTS, ETICE_TRANSITO_POWER_MIN,
                     ETICE_VISIBILIDADE_MIN, HOSTS_TESTE, IODA, IODA_JANELA_H, IODA_REGIOES_CACHE_S, IODA_SINAIS, RIPESTAT,
                     VERDE, VERMELHO)
from . import banco, cache, local
from .config import G_LATITUDE_MAG, G_NOME, LIMIAR, POLO_GEOMAGNETICO
from .util import agora, get_json, nivel_por

log = logging.getLogger("sentinela")


# --- medida da sua rede ------------------------------------------------------------------------
def medir_destino(nome, host, porta, n=CONECT_TENTATIVAS, conectar=socket.create_connection):
    tempos, erro = [], None
    for _ in range(n):
        t0 = time.perf_counter()
        try:
            conectar((host, porta), timeout=3).close()
            tempos.append((time.perf_counter() - t0) * 1000)
        except Exception as e:
            erro = type(e).__name__
    return {"nome": nome, "ms": round(statistics.median(tempos), 1) if tempos else None,
            "perda": round(100 * (n - len(tempos)) / n), "erro": erro if not tempos else None}


def medir_dns(nomes=DNS_TESTE, resolver=socket.getaddrinfo):
    tempos, falhas = [], []
    for nome in nomes:
        t0 = time.perf_counter()
        try:
            resolver(nome, 443)
            tempos.append((time.perf_counter() - t0) * 1000)
        except Exception:
            falhas.append(nome)
    return {"ok": len(tempos), "total": len(nomes), "ms": round(statistics.median(tempos), 1) if tempos else None,
            "falhas": falhas}


def medir_tudo(conectar=socket.create_connection, resolver=socket.getaddrinfo):
    """Seus destinos + servidores dentro da rede da ETICE (separados: nao entram no estado da sua rede)."""
    hosts = HOSTS_TESTE + ETICE_HOSTS
    with ThreadPoolExecutor(len(hosts)) as ex:
        medidos = list(ex.map(lambda h: medir_destino(*h, conectar=conectar), hosts))
    n = len(HOSTS_TESTE)
    return {"ts": agora().isoformat(), "destinos": medidos[:n], "etice": medidos[n:], "dns": medir_dns(resolver=resolver)}


# --- historico (tabela propria no mesmo sentinela.db) ------------------------------------------
def preparar(con):
    con.execute("CREATE TABLE IF NOT EXISTS conectividade(ts TEXT, destino TEXT, ms REAL, perda REAL)")
    con.execute("CREATE INDEX IF NOT EXISTS i_conect_ts ON conectividade(ts)")


def gravar_medida(con, m):
    linhas = [(m["ts"], d["nome"], d["ms"], d["perda"]) for d in m["destinos"] + m.get("etice", [])]
    dns = m["dns"]
    linhas.append((m["ts"], "DNS", dns["ms"], round(100 * (dns["total"] - dns["ok"]) / dns["total"])))
    con.executemany("INSERT INTO conectividade VALUES(?,?,?,?)", linhas)
    con.commit()


def limpar(con, dias=CONECT_RETENCAO_DIAS):
    con.execute("DELETE FROM conectividade WHERE ts < ?", ((agora() - timedelta(days=dias)).isoformat(),))
    con.commit()


def historico(con, horas=24, bloco_min=5):
    """Series por destino em blocos de `bloco_min`: mediana da latencia e pior perda do bloco."""
    desde = agora() - timedelta(hours=horas)
    blocos = {}
    for ts, destino, ms, perda in con.execute(
            "SELECT ts, destino, ms, perda FROM conectividade WHERE ts >= ? ORDER BY ts", (desde.isoformat(),)):
        t = datetime.fromisoformat(ts)
        inicio = t.replace(second=0, microsecond=0, minute=t.minute - t.minute % bloco_min)
        b = blocos.setdefault(destino, {}).setdefault(inicio, ([], []))
        if ms is not None:
            b[0].append(ms)
        b[1].append(perda)
    return {"bloco_min": bloco_min, "desde": desde.isoformat(),
            "destinos": {d: [{"t": t.isoformat(), "ms": round(statistics.median(v[0]), 1) if v[0] else None,
                              "perda": max(v[1])} for t, v in sorted(s.items())]
                         for d, s in blocos.items()}}


# --- visao regional (IODA) ---------------------------------------------------------------------
def _estado_alertas(alertas):
    """Ultimo alerta de cada sinal na janela: critical = queda, warning = instavel, normal/nenhum = normal."""
    por_sinal = {}
    for a in sorted(alertas, key=lambda a: a.get("time") or 0):
        if a.get("datasource") in IODA_SINAIS:
            por_sinal[a["datasource"]] = a
    estado = {s: {"critical": "queda", "warning": "instavel"}.get((por_sinal.get(s) or {}).get("level"), "normal")
              for s in IODA_SINAIS}
    return estado


def _pct_sinais(dados_brutos):
    """Valor atual de cada sinal em % da mediana das ultimas 24 h."""
    pct = {}
    for s in (dados_brutos or [[]])[0]:
        nome = s.get("datasource")
        v = [x for x in s.get("values") or [] if isinstance(x, (int, float))]
        if nome in IODA_SINAIS and v:
            med = statistics.median(v)
            pct[nome] = round(100 * v[-1] / med) if med else None
    return pct


def regional_um(tipo, codigo, nome):
    fim = int(time.time())
    try:
        alertas = get_json(f"{IODA}/outages/alerts?entityType={tipo}&entityCode={codigo}"
                           f"&from={fim - IODA_JANELA_H * 3600}&until={fim}").get("data") or []
        brutos = get_json(f"{IODA}/signals/raw/{tipo}/{codigo}?from={fim - 86400}&until={fim}").get("data")
    except Exception as e:
        return {"nome": nome, "estado": None, "erro": f"IODA indisponível ({type(e).__name__})", "sinais": []}
    est, pct = _estado_alertas(alertas), _pct_sinais(brutos)
    sinais = [{"chave": s, "nome": rot, "estado": est[s], "pct": pct.get(s)} for s, rot in IODA_SINAIS.items()]
    geral = "queda" if "queda" in est.values() else "instavel" if "instavel" in est.values() else "normal"
    return {"nome": nome, "estado": geral, "erro": None, "sinais": sinais}




def ioda_regiao(pais, ne):
    """Codigo da regiao na IODA para um estado do Natural Earth (a IODA guarda o mesmo numero em ne_region_id).
    None se a IODA nao tiver a regiao ou nao responder. A lista muda raramente: fica no disco e serve ate com a IODA
    fora do ar (app/cache.py)."""
    def buscar():
        dados = get_json(f"{IODA}/entities/query?entityType=region&relatedTo=country/{pais}").get("data") or []
        return {str((r.get("attrs") or {}).get("ne_region_id")): str(r["code"]) for r in dados
                if (r.get("attrs") or {}).get("ne_region_id") and r.get("code")}
    try:
        mapa = cache.obter(("ioda_regioes", pais), IODA_REGIOES_CACHE_S, buscar, disco=True, velho_max=cache.SEMPRE,
                           ttl_falha=300)
    except Exception:
        return None
    return mapa.get(str(ne))


def regional_para(lat, lon):
    """Visao regional do ponto: seu estado/provincia (se a IODA o tiver) e seu pais, e se o Cinturao cobre o ponto."""
    lat, lon = round(lat, 2), round(lon, 2)
    return cache.obter(("ioda_regional", lat, lon), CONECT_REGIONAL_CACHE_S, lambda: _regional(lat, lon))


def _regional(lat, lon):
    p, r = local.pais(lat, lon), local.regiao(lat, lon)
    alvos, regiao_ioda = [], False
    if r:
        rid = ioda_regiao(r["pais"], r["ne"])
        if rid:
            alvos.append(("region", rid, r["nome"]))
            regiao_ioda = True
    if p:
        alvos.append(("country", p["codigo"], p["nome"]))
    reg = []
    if alvos:
        with ThreadPoolExecutor(len(alvos)) as ex:
            reg = list(ex.map(lambda a: regional_um(*a), alvos))
    saida = {"regional": reg, "regional_em": agora().isoformat(),
             "pais": p and {"codigo": p["codigo"], "nome": p["nome"]},
             "regiao": r and {"codigo": r["codigo"], "nome": r["nome"]}, "regiao_ioda": regiao_ioda,
             "cinturao_cobre": bool(r and r["codigo"] in ETICE_COBERTURA)}
    return saida


# --- Cinturao Digital (ETICE, AS28197): roteamento visto de fora --------------------------------
def nome_as(asn):
    """Nome do dono do AS (RIPEstat), no disco por 30 dias; sem resposta vira "AS<n>"."""
    def buscar():
        holder = get_json(f"{RIPESTAT}/as-overview/data.json?resource=AS{asn}")["data"].get("holder") or ""
        nome = holder.split(" - ")[1] if " - " in holder else holder  # "AS1 - NOME - RAZAO" -> "NOME"
        return re.sub(r"\s+(LTDA|S\.?A\.?|EIRELI|ME)\.?$", "", nome.strip(), flags=re.I) or f"AS{asn}"
    try:
        return cache.obter(("ripe_as", str(asn)), 30 * 86400, buscar, disco=True, velho_max=cache.SEMPRE)
    except Exception:
        return f"AS{asn}"


def roteamento_etice():
    """Visibilidade global do prefixo da ETICE e provedores de transito (vizinhos "left" relevantes)."""
    try:
        st = get_json(f"{RIPESTAT}/routing-status/data.json?resource=AS{ETICE_ASN}")["data"]
        viz = get_json(f"{RIPESTAT}/asn-neighbours/data.json?resource=AS{ETICE_ASN}")["data"].get("neighbours") or []
    except Exception as e:
        return {"visibilidade": None, "vistos": None, "coletores": None, "prefixos": None, "transito": [],
                "erro_ripe": f"RIPEstat indisponível ({type(e).__name__})"}
    vis = (st.get("visibility") or {}).get("v4") or {}
    vistos, total = vis.get("ris_peers_seeing"), vis.get("total_ris_peers")
    espaco = st.get("announced_space") or {}
    prefixos = sum((espaco.get(v) or {}).get("prefixes", 0) for v in ("v4", "v6"))
    asns = [n["asn"] for n in sorted(viz, key=lambda n: -n.get("power", 0))
            if n.get("type") == "left" and n.get("power", 0) >= ETICE_TRANSITO_POWER_MIN]
    with ThreadPoolExecutor(max(1, len(asns))) as ex:
        nomes = list(ex.map(nome_as, asns))
    return {"visibilidade": round(100 * vistos / total) if total else None, "vistos": vistos, "coletores": total,
            "prefixos": prefixos, "transito": [{"asn": a, "nome": n} for a, n in zip(asns, nomes)], "erro_ripe": None}


def cinturao(anterior=None):
    """IODA do AS28197 + roteamento; aponta provedores de transito que sumiram desde a coleta anterior."""
    with ThreadPoolExecutor(2) as ex:
        f_ioda = ex.submit(regional_um, "asn", ETICE_ASN, "Cinturão Digital")
        f_rot = ex.submit(roteamento_etice)
        c = {**f_ioda.result(), **f_rot.result()}
    perdidos = []
    if anterior and not anterior.get("erro_ripe") and not c["erro_ripe"]:
        agora_asns = {t["asn"] for t in c["transito"]}
        perdidos = [t["nome"] for t in anterior.get("transito", []) if t["asn"] not in agora_asns]
    c["transito_perdido"] = perdidos
    return c


def problemas_cinturao(c, m):
    """Motivos (texto) para considerar o Cinturao com problema; vazio = normal ou sem dados."""
    motivos = []
    if c and c.get("estado") == "queda":
        motivos.append("queda detectada pela IODA")
    if c and c.get("visibilidade") is not None and c["visibilidade"] < ETICE_VISIBILIDADE_MIN:
        motivos.append(f"prefixo visível em só {c['visibilidade']}% dos coletores BGP")
    etice = (m or {}).get("etice") or []
    if etice and all(d["ms"] is None for d in etice):
        motivos.append("servidores da ETICE sem resposta")
    return motivos


# --- clima espacial (NOAA SWPC): efeito em GPS/GNSS e radio HF, por isso fica junto da conectividade ---------
def _escala(bloco, k):
    try:
        return int(((bloco or {}).get(k) or {}).get("Scale") or 0)
    except (TypeError, ValueError):
        return 0


def espaco():
    """Escalas da NOAA agora (R, S, G), Kp mais recente e a previsao de G para hoje e os 2 dias seguintes. Dado global,
    sem nivel: o nivel depende da latitude geomagnetica do ponto (espaco_no_ponto)."""
    todas = get_json("https://services.swpc.noaa.gov/products/noaa-scales.json")
    d = todas["0"]
    kp = None
    try:
        ult = get_json("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json")[-1]
        kp = float(ult[1]) if isinstance(ult, list) else float(ult.get("Kp", ult.get("kp_index")))
    except Exception:
        pass
    prev = [{"data": todas[k].get("DateStamp") or "", "g": _escala(todas[k], "G")}
            for k in ("1", "2", "3") if isinstance(todas.get(k), dict)]
    return {"r": _escala(d, "R"), "s": _escala(d, "S"), "g": _escala(d, "G"), "kp": kp, "previsao_g": prev}


def latitude_geomagnetica(lat, lon):
    """Latitude no dipolo geomagnetico (graus): mede ate onde uma tempestade G chega, nao a latitude do mapa."""
    plat, plon = map(math.radians, POLO_GEOMAGNETICO)
    la, lo = math.radians(lat), math.radians(lon)
    s = math.sin(la) * math.sin(plat) + math.cos(la) * math.cos(plat) * math.cos(lo - plon)
    return math.degrees(math.asin(max(-1.0, min(1.0, s))))


def espaco_no_ponto(esp, lat, lon):
    """Clima espacial para o ponto (AGENTS.md, regra 5): R e S pela regua da NOAA; G conta inteiro so onde a tempestade
    alcanca (|latitude geomagnetica| >= G_LATITUDE_MAG[g]); fora dessa faixa so pesa o efeito global de G3 para cima."""
    if not esp:
        return None
    r, s, g = esp["r"], esp["s"], esp["g"]
    mlat = abs(latitude_geomagnetica(lat, lon))
    faixa = g >= 1 and mlat >= G_LATITUDE_MAG[min(g, 5)]
    nivel_g = nivel_por(g, LIMIAR["escala_g_faixa" if faixa else "escala_g_fora"])
    nivel = max(nivel_por(max(r, s), LIMIAR["escala_noaa"]), nivel_g)
    partes = []
    if g >= 1:
        nome = f"Tempestade geomagnética G{g} ({G_NOME[min(g, 5)]})"
        if faixa:
            partes.append(f"{nome} alcança sua latitude geomagnética ({mlat:.0f}°): aurora possível, oscilações na rede "
                          "elétrica e GPS menos preciso")
        elif nivel_g:
            partes.append(f"{nome}: GPS e rádio HF podem ficar intermitentes em qualquer latitude")
        else:
            partes.append(f"{nome} em curso, sem efeito esperado na sua latitude geomagnética ({mlat:.0f}°): aurora e "
                          f"oscilações na rede ficam acima de {G_LATITUDE_MAG[min(g, 5)]}°")
    if max(r, s) >= LIMIAR["escala_noaa"][0]:
        partes.append("rádio HF e GPS/GNSS provavelmente degradados")
    impacto = ("; ".join(partes) + (". Não é risco direto à saúde." if nivel else ".")) if partes else None
    return {**esp, "lat_mag": round(mlat), "faixa_g": faixa, "efeito_g": nivel_g > 0, "nivel": nivel, "impacto": impacto}


def ip_publico():
    try:
        d = get_json("https://ipinfo.io/json")
        return {"ip": d.get("ip") or "", "provedor": d.get("org") or "", "cidade": d.get("city") or ""}
    except Exception:
        return None


# --- nivel do card -----------------------------------------------------------------------------
def nivel_conectividade(m, reg, cint=None, esp=None):
    """VERMELHO: nenhum destino; AMARELO: metade ou menos, DNS falhando, perda media alta, queda regional
    ou Cinturao Digital com problema."""
    destinos = m["destinos"]
    ok = sum(1 for d in destinos if d["ms"] is not None)
    if ok == 0:
        return VERMELHO
    perda_media = statistics.mean(d["perda"] for d in destinos)
    queda_regional = any(r.get("estado") == "queda" for r in reg or [])
    if (ok <= len(destinos) // 2 or m["dns"]["ok"] < m["dns"]["total"]
            or perda_media >= CONECT_PERDA_AMARELO or queda_regional or problemas_cinturao(cint, m)):
        return max(AMARELO, (esp or {}).get("nivel") or VERDE)
    return (esp or {}).get("nivel") or VERDE  # tempestade geomagnetica/solar: amarelo ou vermelho pela escala NOAA


ESTADO_REGIONAL = {"normal": "normal", "instavel": "instável", "queda": "QUEDA DETECTADA"}


def resumo(m, reg, cint=None, esp=None):
    """Texto do card: destinos da rede do servidor + a regiao mais especifica do ponto (estado, senao pais)."""
    ok = sum(1 for d in m["destinos"] if d["ms"] is not None)
    total = len(m["destinos"])
    perda = round(sum(d["perda"] for d in m["destinos"]) / total)
    texto = f"{ok}/{total} destinos · perda {perda}%"
    alvo = next((r for r in reg or [] if r.get("estado")), None)
    if alvo:
        texto += f" · {alvo['nome']} {ESTADO_REGIONAL[alvo['estado']]}"
    if problemas_cinturao(cint, m):
        texto += " · Cinturão Digital com problema"
    if esp and esp.get("g"):  # tempestade em curso aparece mesmo sem efeito no ponto (fica escondida senao)
        texto += f" · tempestade geomagnética G{esp['g']}" + ("" if esp.get("efeito_g") else " sem efeito aqui")
    elif esp and esp.get("nivel"):
        texto += f" · clima espacial R{esp['r']} S{esp['s']} G{esp['g']}"
    return texto


# --- estado compartilhado: medida leve continua + ultima visao regional/IP ---------------------
class Sonda:
    def __init__(self, medir=medir_tudo, abrir_banco=banco.db, intervalo_s=CONECT_INTERVALO_S):
        self._medir = medir
        self._abrir = abrir_banco
        self.intervalo_s = intervalo_s
        self._trava = threading.Lock()
        self.ultima = None          # ultima medida leve
        self.regional = None        # ultima visao regional (coleta de 15 min)
        self.ip = None
        self.regional_em = None
        self.cinturao = None
        self.espaco = None

    def medir_e_gravar(self):
        m = self._medir()
        with self._trava:
            self.ultima = m
        if self._abrir:
            con = self._abrir()
            try:
                preparar(con)
                gravar_medida(con, m)
            finally:
                con.close()
        return m

    def atualizar_externo(self, reg, ip, cint=None, esp=None):
        with self._trava:
            self.regional, self.ip, self.cinturao, self.espaco = reg, ip, cint, esp
            self.regional_em = agora().isoformat()

    def laco(self, parar):
        n = 0
        while not parar.is_set():
            try:
                self.medir_e_gravar()
                n += 1
                if n % 60 == 1 and self._abrir:  # limpeza de hora em hora
                    con = self._abrir()
                    try:
                        limpar(con)
                    finally:
                        con.close()
            except Exception:  # nunca derrubar a thread
                log.exception("erro na medida de conectividade")
            parar.wait(self.intervalo_s)


sonda = Sonda()  # api.py inicia o laco
