"""Observatorio de Riscos Climaticos da Prefeitura (fonte municipal, so dentro de OBS_COBERTURA_IBGE).

O que se usa:
- painel de calor: nivel oficial do Protocolo de Calor e Saude (1 Monitoramento ... 5 Resposta ampliada, por UTCI), a
  acao recomendada e a sensacao por estacao (agora e maxima do dia) + historico diario;
- estacoes meteorologicas: a estacao municipal mais proxima (a ate OBS_ESTACAO_KM) com temperatura, umidade, vento,
  chuva de 24 h, UV e pressao;
- ocorrencias da Defesa Civil: sazonalidade por mes do calendario e totais por ano (contexto, nao muda nivel);
- recursos hidricos: situacao da limpeza de canais e lagoas (contexto).

As paginas sao HTML: a leitura e tolerante (cada bloco falha sozinho) e testada contra copias salvas em
tests/fixtures/observatorio. Coordenadas do usuario nunca saem do servidor: as paginas sao as mesmas para todos.
"""
import html as _html
import json
import re
from datetime import datetime, timezone

from . import cache, local
from .config import (CHUVA_CEMADEN_MM, OBS_CACHE_S, OBS_CALOR_NIVEL, OBS_CONTEXTO_CACHE_S, OBS_COBERTURA_IBGE,
                     OBS_ESTACAO_ATIVA_H, OBS_ESTACAO_KM, OBS_FONTE, OBS_FONTE_CALOR, OBS_FORTALEZA, OBS_VELHO_S,
                     AMARELO, VERMELHO)
from .util import agora as agora_local, dist_km, http_get

LINKS = {"painel": f"{OBS_FORTALEZA}/painel-de-calor", "estacoes": f"{OBS_FORTALEZA}/estacoes-meteorologicas",
         "ocorrencias": f"{OBS_FORTALEZA}/analise-de-ocorrencias", "recursos": f"{OBS_FORTALEZA}/recursos-hidricos",
         "holograma": f"{OBS_FORTALEZA}/holograma/estacoes"}
MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"]
SERIE_DIAS = 30


class ForaDoFormato(ValueError):
    """A pagina mudou de layout: o bloco fica indisponivel (e o ultimo valor bom segue valendo por OBS_VELHO_S)."""


# --- leitura tolerante ---------------------------------------------------------------------------
def texto(trecho):
    """HTML -> texto corrido (sem tags, entidades resolvidas, espacos colapsados)."""
    t = re.sub(r"<(script|style|svg)\b.*?</\1>", " ", trecho or "", flags=re.S | re.I)
    t = _html.unescape(re.sub(r"<[^>]+>", " ", t)).replace("\xa0", " ")
    return re.sub(r"\s+", " ", t).strip()


def numero(s):
    """"1.011" -> 1011.0; "28,3" -> 28.3; "—"/vazio -> None (padrao brasileiro: ponto de milhar, virgula decimal)."""
    m = re.search(r"-?[\d.]+(?:,\d+)?", s or "")
    if not m:
        return None
    try:
        return float(m.group(0).replace(".", "").replace(",", "."))
    except ValueError:
        return None


def _tabela(pagina, legenda):
    """Linhas de <table> cuja <caption> comeca com `legenda`: [[celula, ...], ...] em texto."""
    m = re.search(r"<caption>\s*" + re.escape(legenda) + r".*?</caption>(.*?)</table>", pagina, re.S)
    if not m:
        return None, None
    corpo = m.group(1)
    cab = [texto(c) for c in re.findall(r"<th[^>]*scope=\"col\"[^>]*>(.*?)</th>", corpo, re.S)]
    linhas = []
    for tr in re.findall(r"<tr>(.*?)</tr>", re.split(r"</thead>", corpo, maxsplit=1)[-1], re.S):
        linhas.append([texto(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", tr, re.S)])
    return cab, linhas


def _buscar(chave, ttl, ler):
    """Pagina baixada e lida (a leitura dentro da busca: layout mudou = falha, e vale o ultimo bom com a idade)."""
    def buscar():
        return {**ler(http_get(LINKS[chave]).decode("utf-8", "replace")), "coletado": datetime.now(timezone.utc).isoformat()}
    valor, meta = cache.obter_meta(("observatorio", chave), ttl, buscar, disco=True, velho_max=OBS_VELHO_S,
                                   ttl_falha=120)
    return {**valor, "velho": bool(meta.get("velho"))}


def coberto(lat, lon):
    m = local.municipio(lat, lon)
    return bool(m) and str(m["codigo"]) in OBS_COBERTURA_IBGE


# --- painel de calor -----------------------------------------------------------------------------
def ler_painel(pagina):
    m = re.search(r'class="calor-protocolo-nivel calor-n(\d)"[^>]*>(.*?)</p>', pagina, re.S)
    if not m:
        raise ForaDoFormato("nivel do protocolo de calor nao encontrado")
    nivel, nome = int(m.group(1)), texto(m.group(2))
    abertura = pagina[m.end():]
    titulo = abertura.find('id="calor-protocolo-titulo"')
    situacao = re.search(r'class="calor-protocolo-lead">(.*?)</p>', abertura[:titulo if titulo > 0 else 2000], re.S)
    corpo = re.search(r'class="calor-protocolo-card-corpo">(.*?)</div>', abertura, re.S)
    aviso = re.search(r'class="calor-protocolo-aviso">(.*?)</p>', abertura, re.S)
    vistas = re.search(r'data-vistas="([^"]*)"', pagina)
    vistas = json.loads(_html.unescape(vistas.group(1))) if vistas else {}
    dados = {}
    for bloco in re.findall(r'<script type="application/json"[^>]*>(.*?)</script>', pagina, re.S):
        try:
            d = json.loads(bloco)
        except ValueError:
            continue
        if isinstance(d, dict) and "niveis" in d and "estacoes" in d:
            dados = d
            break
    corrido = texto(pagina)
    hora_agora = re.search(r"Máxima sensação térmica Agora (\d{1,2}:\d{2})", corrido)
    hora_dia = re.search(r"Máxima registrada do dia Hoje às (\d{1,2}:\d{2})", corrido)

    def estacoes(chave):
        return [{"id": str(e.get("id")), "nome": e.get("nome"), "lat": e.get("lat"), "lon": e.get("lon"),
                 "sensacao": e.get("sensacao"), "nivel": e.get("nivel")}
                for e in vistas.get(chave) or [] if isinstance(e.get("lat"), (int, float)) and isinstance(e.get("lon"), (int, float))]
    datas = (dados.get("datas") or [])[-SERIE_DIAS:]
    n = len(datas)
    historico = [{"id": str(e.get("id")), "nome": e.get("nome"), "maxima": (e.get("maxima") or [])[-n:] if n else []}
                 for e in dados.get("estacoes") or []]
    return {"nivel": nivel, "nivel_nome": nome, "situacao": texto(situacao.group(1)) if situacao else None,
            "acao": texto(corpo.group(1)) if corpo else None, "aviso": texto(aviso.group(1)) if aviso else None,
            "niveis": {int(k): v for k, v in (dados.get("niveis") or {}).items()},
            "agora": estacoes("agora"), "registrada": estacoes("registrada"),
            "hora_agora": hora_agora.group(1) if hora_agora else None, "hora_dia": hora_dia.group(1) if hora_dia else None,
            "hoje": dados.get("hoje"), "datas": datas, "historico": historico}


def painel():
    return _buscar("painel", OBS_CACHE_S, ler_painel)


def _mais_perto(lista, lat, lon):
    com = [{**e, "km": round(dist_km(lat, lon, e["lat"], e["lon"]), 1)} for e in lista]
    return min(com, key=lambda e: e["km"], default=None)


def calor(lat, lon):
    """Protocolo municipal de calor para quem esta na cobertura; fora dela {"cobertura": False}."""
    if not coberto(lat, lon):
        return {"cobertura": False}
    p = painel()
    nomes = p["niveis"]
    perto = _mais_perto(p["agora"], lat, lon)
    dia = {e["id"]: e for e in p["registrada"]}
    estacao = None
    if perto:
        d = dia.get(perto["id"]) or {}
        estacao = {"nome": perto["nome"], "km": perto["km"], "agora": perto["sensacao"], "agora_nivel": perto["nivel"],
                   "dia_max": d.get("sensacao"), "dia_nivel": d.get("nivel")}
    topo_agora = max(p["agora"], key=lambda e: e["sensacao"] or -99, default=None)
    topo_dia = max(p["registrada"], key=lambda e: e["sensacao"] or -99, default=None)
    ranking = sorted(({"nome": e["nome"], "agora": e["sensacao"], "agora_nivel": e["nivel"],
                       "dia_max": (dia.get(e["id"]) or {}).get("sensacao"), "dia_nivel": (dia.get(e["id"]) or {}).get("nivel")}
                      for e in p["agora"]), key=lambda e: -(e["dia_max"] or -99))
    serie = []
    perto_hist = next((h for h in p["historico"] if perto and h["id"] == perto["id"]), None)
    for i, data in enumerate(p["datas"]):
        valores = [h["maxima"][i] for h in p["historico"] if i < len(h["maxima"]) and isinstance(h["maxima"][i], (int, float))]
        local_v = perto_hist["maxima"][i] if perto_hist and i < len(perto_hist["maxima"]) else None
        serie.append({"data": data, "cidade": max(valores) if valores else None,
                      "estacao": local_v if isinstance(local_v, (int, float)) else None})
    return {"cobertura": True, "nivel": p["nivel"], "nivel_nome": p["nivel_nome"], "situacao": p["situacao"],
            "acao": p["acao"], "aviso": p["aviso"], "niveis": {str(k): v for k, v in nomes.items()}, "estacao": estacao,
            "max_agora": {"valor": topo_agora["sensacao"], "estacao": topo_agora["nome"], "hora": p["hora_agora"],
                          "nivel": topo_agora["nivel"]} if topo_agora else None,
            "max_dia": {"valor": topo_dia["sensacao"], "estacao": topo_dia["nome"], "hora": p["hora_dia"],
                        "nivel": topo_dia["nivel"]} if topo_dia else None,
            "ranking": ranking, "serie": serie, "fonte": OBS_FONTE_CALOR, "link": LINKS["painel"],
            "coletado": p["coletado"], "velho": p["velho"]}


def motivos_calor(c):
    if not c or not c.get("cobertura") or c.get("nivel") not in OBS_CALOR_NIVEL:
        return []
    return [(OBS_CALOR_NIVEL[c["nivel"]], f"protocolo municipal de calor em {c['nivel_nome']} (nível {c['nivel']} de 5)")]


# --- estacoes meteorologicas ---------------------------------------------------------------------
def _ficha(bloco):
    t = texto(bloco)

    def achar(padrao):
        m = re.search(padrao, t)
        return numero(m.group(1)) if m else None
    temp = re.search(r'class="est-ficha-temp">(.*?)</p>', bloco, re.S)
    chuva24 = re.search(r'aria-label="Chuva hora a hora nas últimas 24 horas: ([\d.,]+) mm', bloco)
    rumo = re.search(r"km/h vento de ([NSLEO]{1,3})\b", t)
    uv_cat = re.search(r"Índice UV [\d,]+ ([A-Za-zÀ-ú ]+?) (?:Pressão|Radiação|$)", t)
    return {"temp": numero(re.sub(r"<[^>]+>", "", temp.group(1))) if temp else None, "min": achar(r"Mín\. (-?[\d,]+) °C"),
            "max": achar(r"Máx\. (-?[\d,]+) °C"), "sensacao": achar(r"Sensação térmica (-?[\d,]+) °C"),
            "umidade": achar(r"Umidade (\d+) %"), "vento_kmh": achar(r"Vento ([\d,]+) km/h"),
            "vento_de": rumo.group(1) if rumo else None, "rajada_kmh": achar(r"Rajada máx\. ([\d,]+) km/h"),
            "chuva_hoje": achar(r"Chuva hoje ([\d.,]+) mm"), "chuva_mes": achar(r"([\d.,]+) mm no mês"),
            "chuva_24h": numero(chuva24.group(1)) if chuva24 else None, "uv": achar(r"Índice UV ([\d,]+)"),
            "uv_categoria": uv_cat.group(1).strip() if uv_cat else None, "pressao": achar(r"Pressão ([\d.,]+) hPa")}


def ler_estacoes(pagina):
    fichas = re.findall(r'<article class="est-ficha"[^>]*data-ficha="(\d+)"[^>]*aria-label="([^"]*)"[^>]*>(.*?)</article>',
                        pagina, re.S)
    if not fichas:
        raise ForaDoFormato("nenhuma ficha de estacao")
    return {"estacoes": [{"id": i, "nome": _html.unescape(nome).strip(), **_ficha(b)} for i, nome, b in fichas]}


def ler_holograma(pagina):
    lista = json.loads(pagina)
    if not isinstance(lista, list):
        raise ForaDoFormato("holograma sem lista")
    return {"estacoes": [{"lat": e["lat"], "lon": e["lon"], "leitura": e.get("leitura"), "ativa": e.get("ativa")}
                         for e in lista if isinstance(e.get("lat"), (int, float)) and isinstance(e.get("lon"), (int, float))]}


def estacoes_ativas(agora=None):
    """Estacoes com posicao (do painel, pelo id), ficha (observado) e ultima leitura (holograma, casada pela posicao).
    Sem leitura recente (OBS_ESTACAO_ATIVA_H) a estacao nao conta."""
    agora = agora or datetime.now(timezone.utc)
    posicao = {e["id"]: e for e in painel()["agora"]}
    leituras = _buscar("holograma", OBS_CACHE_S, ler_holograma)["estacoes"]
    obs = _buscar("estacoes", OBS_CACHE_S, ler_estacoes)
    saida = []
    for f in obs["estacoes"]:
        p = posicao.get(f["id"])
        if not p:
            continue
        h = min(leituras, key=lambda x: dist_km(p["lat"], p["lon"], x["lat"], x["lon"]), default=None)
        if not h or dist_km(p["lat"], p["lon"], h["lat"], h["lon"]) > 0.2 or not isinstance(h.get("leitura"), (int, float)):
            continue
        t = datetime.fromtimestamp(h["leitura"], timezone.utc)
        idade_h = (agora - t).total_seconds() / 3600
        if h.get("ativa") is False or not -1 <= idade_h <= OBS_ESTACAO_ATIVA_H:
            continue
        saida.append({**f, "lat": p["lat"], "lon": p["lon"], "leitura": t.isoformat(), "idade_min": round(idade_h * 60)})
    return saida, obs["velho"]


def estacao(lat, lon, agora=None):
    """Estacao municipal ativa mais proxima a ate OBS_ESTACAO_KM (card Tempo)."""
    if not coberto(lat, lon):
        return {"cobertura": False}
    ativas, velho = estacoes_ativas(agora)
    perto = _mais_perto(ativas, lat, lon)
    if not perto or perto["km"] > OBS_ESTACAO_KM:
        return {"cobertura": False, "motivo": f"nenhuma estação municipal ativa a até {OBS_ESTACAO_KM} km"}
    return {"cobertura": True, "estacao": perto, "ativas": len(ativas), "fonte": OBS_FONTE, "link": LINKS["estacoes"],
            "velho": velho}


def chuva(lat, lon, agora=None):
    """Chuva de 24 h nas estacoes municipais ativas a ate OBS_ESTACAO_KM (card Riscos, mesmos limiares do Cemaden)."""
    if not coberto(lat, lon):
        return {"cobertura": False}
    ativas, velho = estacoes_ativas(agora)
    perto = sorted(({"nome": e["nome"], "km": round(dist_km(lat, lon, e["lat"], e["lon"]), 1), "mm_24h": e["chuva_24h"],
                     "mm_hoje": e["chuva_hoje"], "mm_mes": e["chuva_mes"], "leitura": e["leitura"]}
                    for e in ativas), key=lambda e: e["km"])
    perto = [e for e in perto if e["km"] <= OBS_ESTACAO_KM]
    if not perto:
        return {"cobertura": False, "motivo": f"nenhuma estação municipal ativa a até {OBS_ESTACAO_KM} km"}
    com = [e for e in perto if isinstance(e["mm_24h"], (int, float))]
    topo = max(com, key=lambda e: e["mm_24h"], default=None)
    return {"cobertura": True, "lista": perto, "max_24h": topo["mm_24h"] if topo else None,
            "estacao_max": topo["nome"] if topo else None, "fonte": OBS_FONTE, "link": LINKS["estacoes"], "velho": velho}


def motivos_chuva(c):
    if not c or not c.get("cobertura") or c.get("max_24h") is None:
        return []
    v = c["max_24h"]
    for nivel, limiar in ((VERMELHO, CHUVA_CEMADEN_MM[1]), (AMARELO, CHUVA_CEMADEN_MM[0])):
        if v >= limiar:
            return [(nivel, f"chuva de {v:.0f} mm em 24 h na estação municipal {c['estacao_max']}")]
    return []


# --- ocorrencias da Defesa Civil (contexto) ------------------------------------------------------
def ler_ocorrencias(pagina):
    corrido = texto(pagina)
    total = re.search(r"([\d.]+) chamados no período (\d{4})[–-](\d{4})", corrido)
    _, meses = _tabela(pagina, "Médias por mês do calendário")
    if not meses:
        raise ForaDoFormato("tabela de medias mensais nao encontrada")
    _, anos = _tabela(pagina, "Histórico de ocorrências")
    cab_cmp, cmp_ = _tabela(pagina, "01/01 a")
    faixa = re.search(r"<caption>\s*(\d{2}/\d{2}) a (\d{2}/\d{2}) · comparação", pagina)
    tipo = re.search(r"Tipologia mais frequente (.+?) presente em ([\d,]+)% dos chamados", corrido)
    comparacao = None
    if cab_cmp and cmp_ and len(cab_cmp) >= 3:
        def soma(col):
            vals = [numero(l[col]) for l in cmp_ if len(l) > col]
            return int(sum(v for v in vals if v is not None))
        comparacao = {"de": faixa.group(1) if faixa else None, "ate": faixa.group(2) if faixa else None,
                      "anos": [cab_cmp[1], cab_cmp[2]], "chamados": [soma(1), soma(2)]}
    return {"total": int(numero(total.group(1))) if total else None,
            "periodo": [int(total.group(2)), int(total.group(3))] if total else None,
            "meses": [{"mes": l[0], "chuva_media": numero(l[1]), "ocorrencias_media": numero(l[3])}
                      for l in meses if len(l) >= 4 and l[0] in MESES],
            "anos": [{"ano": int(l[0]), "chamados": int(numero(l[1]) or 0), "ultimo": l[2] if len(l) > 2 else None}
                     for l in anos or [] if l and l[0].isdigit()],
            "comparacao": comparacao,
            "tipologia": {"nome": tipo.group(1), "pct": numero(tipo.group(2))} if tipo else None}


def ocorrencias(lat, lon, hoje=None):
    if not coberto(lat, lon):
        return {"cobertura": False}
    o = _buscar("ocorrencias", OBS_CONTEXTO_CACHE_S, ler_ocorrencias)
    hoje = hoje or agora_local().date()
    nome = MESES[hoje.month - 1]
    ordem = sorted(o["meses"], key=lambda m: -(m["ocorrencias_media"] or 0))
    mes = next((m for m in o["meses"] if m["mes"] == nome), None)
    ultimo = o["anos"][-1] if o["anos"] else None
    return {"cobertura": True, **{k: o[k] for k in ("total", "periodo", "meses", "anos", "comparacao", "tipologia")},
            "mes": {**mes, "posicao": ordem.index(mes) + 1} if mes else None,
            "pico": ordem[0] if ordem else None,
            "ultimo_registro": f"{ultimo['ultimo']}/{ultimo['ano']}" if ultimo and ultimo.get("ultimo") else None,
            "fonte": f"Defesa Civil via {OBS_FONTE}", "link": LINKS["ocorrencias"], "coletado": o["coletado"], "velho": o["velho"]}


# --- recursos hidricos: limpeza de canais e lagoas (contexto) -------------------------------------
def ler_recursos(pagina):
    m = re.search(r"<script[^>]*data-water-payload[^>]*>(.*?)</script>", pagina, re.S)
    if not m:
        raise ForaDoFormato("dados de recursos hidricos nao encontrados")
    d = json.loads(m.group(1))
    itens, rotulos = d.get("itens") or [], d.get("status") or {}
    if not itens:
        raise ForaDoFormato("lista de canais e lagoas vazia")
    contagem = {}
    for i in itens:
        contagem[i.get("status")] = contagem.get(i.get("status"), 0) + 1
    tipos = {}
    for i in itens:
        tipos[i.get("tipo")] = tipos.get(i.get("tipo"), 0) + 1
    atrasados = sorted((i for i in itens if i.get("status") == "atrasada"), key=lambda i: -(i.get("dias") or 0))
    return {"total": len(itens),
            "por_status": [{"chave": k, "rotulo": rotulos.get(k, k), "n": n}
                           for k, n in sorted(contagem.items(), key=lambda kv: -kv[1])],
            "por_tipo": tipos,
            "atrasados": [{"nome": i.get("nome"), "tipo": i.get("tipo"), "bairro": i.get("bairro"), "ultima": i.get("ultima"),
                           "dias": i.get("dias"), "prioridade": bool(i.get("prioridade"))} for i in atrasados[:6]],
            "atrasados_prioridade": sum(1 for i in atrasados if i.get("prioridade"))}


def recursos(lat, lon):
    if not coberto(lat, lon):
        return {"cobertura": False}
    r = _buscar("recursos", OBS_CONTEXTO_CACHE_S, ler_recursos)
    return {"cobertura": True, **r, "fonte": OBS_FONTE, "link": LINKS["recursos"]}
