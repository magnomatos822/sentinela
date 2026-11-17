"""Noticias para a posicao do usuario (AGENTS.md): sua cidade, seu pais e sinais de crise no mundo.

- cidade: busca do Google News pelo nome oficial do municipio (codigo IBGE do poligono -> nome pela API de
  localidades do IBGE) junto com o nome da UF, na edicao do pais; fora do Brasil, o estado/provincia (Natural Earth).
  E "noticias que CITAM o lugar": texto nunca decide se algo afeta o usuario (regra 4), por isso nao muda nivel.
- pais: manchetes principais da edicao do Google News do pais (escolhida pelo codigo do pais).
- mundo: feeds internacionais (FEEDS), so o que cai numa categoria de crise.

Classificacao por palavra inteira (texto sem acento, minusculo), com exclusoes ("fim do surto"). A mesma historia
em varias fontes vira um item com a lista de fontes. Noticias sao informativas: o card fica sempre VERDE.
"""
import re
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import ambiente, cache, local
from .config import FEEDS, NOTICIAS_CACHE_S, NOTICIAS_HORAS, VERDE
from .util import http_get, ler_feed, link_seguro, norm

GN_BUSCA = "https://news.google.com/rss/search?q={q}&{ed}"
GN_TOPO = "https://news.google.com/rss?{ed}"
EDICOES = {  # pais -> parametros da edicao do Google News; demais paises: ingles com o pais (gl)
    "BR": "hl=pt-BR&gl=BR&ceid=BR:pt-419", "PT": "hl=pt-PT&gl=PT&ceid=PT:pt-150", "AO": "hl=pt-PT&gl=AO&ceid=AO:pt-150",
    "MZ": "hl=pt-PT&gl=MZ&ceid=MZ:pt-150", "US": "hl=en-US&gl=US&ceid=US:en", "GB": "hl=en-GB&gl=GB&ceid=GB:en",
    "ES": "hl=es&gl=ES&ceid=ES:es", "AR": "hl=es-419&gl=AR&ceid=AR:es-419", "MX": "hl=es-419&gl=MX&ceid=MX:es-419",
    "CL": "hl=es-419&gl=CL&ceid=CL:es-419", "CO": "hl=es-419&gl=CO&ceid=CO:es-419", "FR": "hl=fr&gl=FR&ceid=FR:fr",
    "DE": "hl=de&gl=DE&ceid=DE:de", "IT": "hl=it&gl=IT&ceid=IT:it",
}

# categoria -> termos (palavra inteira, ja sem acento). Uma manchete pode ter mais de uma.
CATEGORIAS = {
    "conflito": ["guerra", "war", "ataque armado", "bombardeio", "airstrike", "missil", "missile", "tiroteio", "shooting",
                 "atentado", "terrorismo", "terror attack", "invasao", "invasion", "faccao", "faccoes", "chacina",
                 "onda de ataques", "ataques criminosos", "sequestro", "hostage", "explosao", "explosion"],
    "saude": ["surto", "surtos", "outbreak", "epidemia", "epidemic", "pandemia", "pandemic", "ebola", "colera", "cholera",
              "h5n1", "gripe aviaria", "bird flu", "dengue", "sarampo", "measles", "mpox", "covid", "intoxicacao",
              "contaminacao", "hospitais lotados", "colapso da saude"],
    "clima": ["enchente", "enchentes", "inundacao", "inundacoes", "flood", "floods", "flooding", "alagamento",
              "alagamentos", "deslizamento", "landslide", "terremoto", "sismo", "earthquake", "tsunami", "furacao",
              "hurricane", "ciclone", "cyclone", "typhoon", "tufao", "tempestade", "storm", "seca", "drought",
              "incendio florestal", "queimadas", "wildfire", "onda de calor", "heatwave", "heat wave", "ressaca",
              "vendaval", "tornado", "erupcao", "eruption"],
    "infraestrutura": ["apagao", "apagoes", "blackout", "blackouts", "power outage", "falta de energia", "sem energia",
                       "falta de agua", "sem agua", "abastecimento de agua", "racionamento", "rationing",
                       "cabo submarino", "submarine cable", "undersea cable", "queda de internet", "internet outage",
                       "pane", "power grid", "rede eletrica", "desabamento", "desabamentos",
                       "building collapse", "rompimento de barragem", "dam collapse"],
    "abastecimento": ["desabastecimento", "falta de combustivel", "fuel shortage", "shortage", "shortages", "escassez",
                      "falta de alimentos", "food crisis", "crise alimentar", "fome", "famine", "greve dos caminhoneiros"],
    "ciber": ["ciberataque", "ciberataques", "cyberattack", "cyber attack", "ataque hacker", "ransomware",
              "vazamento de dados", "data breach", "hackers", "malware", "spyware",
              "programa espiao"],
    # transporte publico parado: so a cidade importa (o Modo Rua usa); no mundo nao vira "sinal de crise"
    "transporte": ["greve de onibus", "greve dos onibus", "greve dos rodoviarios", "greve de rodoviarios",
                   "paralisacao dos rodoviarios", "paralisacao de onibus", "paralisacao dos onibus", "greve do metro",
                   "greve no metro", "paralisacao do metro", "greve dos metroviarios", "sem onibus", "frota reduzida",
                   "onibus parados", "greve do transporte", "greve no transporte", "paralisacao do transporte"],
    "social": ["greve geral", "general strike", "toque de recolher", "curfew", "protesto", "protestos", "protest",
               "protests", "manifestacao", "manifestacoes", "estado de emergencia", "state of emergency",
               "calamidade", "calamidade publica", "evacuacao", "evacuation", "lei marcial", "martial law"],
    # desordem urbana por crime (ondas de ataques como as do Ceara): rua esvazia, transporte e comercio param. So a cidade.
    # "saque" sozinho fica de fora: no Brasil e quase sempre saque do FGTS/banco.
    "desordem": ["onibus incendiado", "onibus incendiados", "onibus queimado", "onibus queimados", "ataque a onibus",
                 "ataques a onibus", "ataques contra onibus", "comercio fechado", "comercios fechados", "comercio fecha",
                 "lojas fechadas", "frota recolhida", "onibus recolhidos", "recolhimento da frota", "toque de recolher",
                 "arrastao", "arrastoes", "saques a lojas", "saque a lojas", "saques no comercio", "lojas saqueadas",
                 "saqueadas", "saqueados", "ordem de faccao", "ordem da faccao", "salve da faccao", "forca nacional",
                 "onda de ataques", "ataques criminosos"],
    # protesto com violencia: aglomeracao, confronto e ruas bloqueadas. So a cidade.
    "protesto_violento": ["quebra-quebra", "quebra quebra", "barricada", "barricadas", "pneus queimados", "queima de pneus",
                          "confronto com a policia", "confronto com policiais", "confrontos com a policia", "bloqueio de via",
                          "bloqueiam a via", "protesto com feridos", "manifestantes feridos", "bombas de gas",
                          "bala de borracha", "balas de borracha", "tumulto", "tumultos"],
}
SO_LOCAL = {"transporte", "desordem", "protesto_violento"}  # categorias que nao fazem uma manchete internacional entrar na lista do mundo
EXCLUSOES = ["fim do surto", "fim da epidemia", "ends outbreak", "end of outbreak", "end to ebola", "outbreak over",
             "last patient", "ultimo paciente", "countdown to end", "simulado", "drill", "filme", "serie de tv",
             "jogo", "game review"]
IGNORAR = ["world war", "segunda guerra mundial", "primeira guerra mundial", "cold war", "guerra fria", "price war",
           "guerra de precos", "culture war"]  # apagadas antes de classificar (historia, metafora)
_PADROES = {c: re.compile(r"\b(" + "|".join(re.escape(t) for t in ts) + r")\b") for c, ts in CATEGORIAS.items()}
_EXCLUI = re.compile(r"\b(" + "|".join(re.escape(t) for t in EXCLUSOES) + r")\b")
_IGNORA = re.compile(r"\b(" + "|".join(re.escape(t) for t in IGNORAR) + r")\b")
PARADAS = set("a o as os de da do das dos e em no na nos nas um uma para por com sem que se ao the of in on at to and for "
              "is are with from by after over as diz dizem says said apos sobre mais new".split())

def _guardado(chave, ttl, buscar):
    """Cache em memoria (app/cache.py); a memoria de crise e o card inteiro guardado por ambiente.consultar."""
    return cache.obter(("noticias", chave), ttl, buscar)


def _agora():
    return datetime.now(timezone.utc)


def categorias(texto):
    """Categorias de crise de uma manchete (palavra inteira); exclusoes zeram ("fim do surto")."""
    t = norm(texto)
    if _EXCLUI.search(t):
        return []
    t = _IGNORA.sub(" ", t)
    return [c for c, p in _PADROES.items() if p.search(t)]


def _palavras(titulo):
    return {w for w in re.findall(r"[a-z0-9]+", norm(titulo)) if len(w) >= 4 and w not in PARADAS}


def agrupar(itens, limiar=0.5):
    """A mesma historia em varias fontes (Jaccard das palavras do titulo >= limiar) vira um item com `fontes`."""
    grupos = []
    for it in sorted(itens, key=lambda x: x["data"] or "", reverse=True):
        p = _palavras(it["titulo"])
        for g in grupos:
            if p and g["_p"] and len(p & g["_p"]) / len(p | g["_p"]) >= limiar:
                if it["fonte"] not in g["fontes"]:
                    g["fontes"].append(it["fonte"])
                g["categorias"] = sorted(set(g["categorias"]) | set(it["categorias"]))
                break
        else:
            grupos.append({**it, "fontes": [it["fonte"]], "_p": p})
    for g in grupos:
        del g["_p"]
    return grupos


def _itens(bruto, fonte_padrao, idioma, agora, google=False):
    limite = agora - timedelta(hours=NOTICIAS_HORAS)
    saida = []
    for it in ler_feed(bruto):
        if it["data"] and it["data"] < limite:
            continue
        titulo, fonte = it["titulo"], fonte_padrao
        if google:  # "Titulo - Veiculo"; o veiculo tambem vem em <source>
            fonte = (it["extra"].get("source") or "").strip() or fonte
            if fonte and titulo.endswith(f" - {fonte}"):
                titulo = titulo[: -len(fonte) - 3]
        saida.append({"titulo": titulo, "fonte": fonte, "link": link_seguro(it["link"]) or None,
                      "data": it["data"].isoformat() if it["data"] else None, "idioma": idioma,
                      "categorias": categorias(titulo + " " + ("" if google else _resumo(it["texto"])))})
    return saida


def _resumo(texto, n=300):
    """Comeco do resumo sem HTML: resumos longos (Guardian: 1000+ caracteres) citam de tudo e geram falso positivo."""
    return re.sub(r"<[^>]+>", " ", texto or "")[:n]


def _edicao(pais):
    return EDICOES.get(pais) or f"hl=en&gl={pais}&ceid={pais}:en"


def _idioma(ed):
    return ed.split("hl=")[1].split("-")[0].split("&")[0]


# --- blocos ----------------------------------------------------------------------------------
def cidade(lat, lon, janela="24h"):
    p, m = local.pais(lat, lon), local.municipio(lat, lon)
    agora = _agora()
    if m:
        mu = local.nome_municipio(m["codigo"])
        lugar, q, pais = f"{mu['nome']} ({mu['uf']})", f'"{mu["nome"]}" "{mu["uf_nome"]}" when:2d', "BR"
    else:
        r = local.regiao(lat, lon)
        if not r or not p:
            return {"cobertura": False, "lugar": None, "itens": []}
        lugar, q, pais = r["nome"], f'"{r["nome"]}" when:2d', p["codigo"]
    ed = _edicao(pais)
    url = GN_BUSCA.format(q=urllib.parse.quote(q), ed=ed)
    itens = agrupar(_itens(_guardado(url, NOTICIAS_CACHE_S, lambda: http_get(url)), "Google News", _idioma(ed), agora, google=True))
    itens.sort(key=lambda x: x["data"] or "", reverse=True)
    itens.sort(key=lambda x: not x["categorias"])           # crise primeiro, cada grupo do mais novo ao mais velho
    return {"cobertura": True, "lugar": lugar, "escala": "municipio" if m else "estado", "itens": itens[:20]}


def pais(lat, lon, janela="24h"):
    p = local.pais(lat, lon)
    if not p:
        return {"cobertura": False, "pais": None, "itens": []}
    ed = _edicao(p["codigo"])
    url = GN_TOPO.format(ed=ed)
    itens = agrupar(_itens(_guardado(url, NOTICIAS_CACHE_S, lambda: http_get(url)), "Google News", _idioma(ed), _agora(), google=True))
    return {"cobertura": True, "pais": p["nome"], "itens": itens[:20]}


def mundo(lat, lon, janela="24h"):
    agora = _agora()

    def um(feed):
        nome, url, idioma = feed
        try:
            return _itens(_guardado(url, NOTICIAS_CACHE_S, lambda: http_get(url)), nome, idioma, agora), None
        except Exception as e:
            return [], f"{nome} ({type(e).__name__})"
    with ThreadPoolExecutor(len(FEEDS)) as ex:
        res = list(ex.map(um, FEEDS))
    falhas = [f for _, f in res if f]
    if len(falhas) == len(FEEDS):
        raise RuntimeError("nenhum feed internacional respondeu")
    crise = agrupar([it for itens, _ in res for it in itens if set(it["categorias"]) - SO_LOCAL])
    crise.sort(key=lambda x: x["data"] or "", reverse=True)
    crise.sort(key=lambda x: -len(x["fontes"]))             # mais fontes primeiro
    return {"itens": crise[:25], "falhas": falhas}


def linha_do_tempo(r, agora=None, blocos=8, horas=6):
    """Noticias da cidade com sinal de crise por bloco de `horas` nas ultimas blocos*horas h. So a cidade: a busca
    (when:2d) cobre as 48 h por igual; os feeds RSS de pais/mundo guardam so as ultimas horas e criariam um "pico"
    falso no bloco mais recente."""
    agora = agora or _agora()
    ini = agora - timedelta(hours=blocos * horas)
    cont = [0] * blocos
    for sec in ("cidade",):
        for it in (r.get(sec) or {}).get("itens") or []:
            if it["categorias"] and it["data"]:
                t = datetime.fromisoformat(it["data"])
                if ini <= t <= agora:
                    cont[min(blocos - 1, int((t - ini).total_seconds() // (horas * 3600)))] += 1
    return [{"t": (ini + timedelta(hours=i * horas)).isoformat(), "crise": n} for i, n in enumerate(cont)]


def avaliar(r):
    return VERDE, []  # informativo: texto nunca decide risco para o usuario (AGENTS.md regras 4 e 5)


BLOCOS = {"cidade": cidade, "pais": pais, "mundo": mundo}


def para_ponto(lat, lon, janela="24h"):
    r = ambiente.consultar("noticias", lat, lon, "24h", BLOCOS, avaliar)
    por = {}
    for sec in ("cidade", "pais", "mundo"):
        for it in (r.get(sec) or {}).get("itens") or []:
            for c in it["categorias"]:
                por[c] = por.get(c, 0) + 1
    return {**r, "linha": linha_do_tempo(r), "por_categoria": por}


def resumo(r):
    partes = []
    c = r.get("cidade") or {}
    if c.get("cobertura"):
        n = sum(1 for i in c["itens"] if i["categorias"])
        partes.append(f"{c['lugar']}: {len(c['itens'])} notícia(s)" + (f", {n} com sinal de crise" if n else ""))
    m = r.get("mundo")
    if m is not None:
        partes.append(f"mundo: {len(m['itens'])} sinal(is) de crise")
    return " · ".join(partes) or "Sem notícias para este ponto"
