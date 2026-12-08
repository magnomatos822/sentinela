"""Economia do mundo a sua casa (AGENTS.md): como um choque se propaga ate a cozinha e a carteira.

Blocos (por posicao; Brasil completo, fora dele so o que e global):
- mundo: indice de precos de alimentos da FAO (mensal, grupos) e cambio da moeda local frente ao dolar (Frankfurter/BCE);
- safra: LSPA do IBGE, estimativa da safra deste ano x a do ano anterior (feijao = 3 safras; milho = 2);
- macro: Banco Central (Selic, dolar PTAX 30 dias, IPCA 12 meses, expectativas Focus);
- cesta: IPCA por item na area medida do estado (senao Brasil), 12 e 3 meses, com o Brasil ao lado;
- pagamentos: paginas de status das maquininhas (Mercado Pago, Pagar.me, Cielo), Cloudflare (so informativa: vive
  "parcialmente degradada"), relatos de falha de Pix/cartao na imprensa em 24 h (veiculos distintos) e queda regional
  de internet (IODA) ou energia (ONS), sem as quais nao ha pagamento eletronico.
Estoques reguladores da CONAB: sem dado estruturado (so PDF) - o card diz isso.
"""
import csv
import io
import re
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import ambiente, cache, conectividade, infraestrutura, local
from .config import AMARELO, LIMIAR, VERMELHO
from .util import get_json, http_get, ler_feed, norm

DIA = 86400
FAO = "https://www.fao.org/media/docs/worldfoodsituationlibraries/wfs-library/food_price_indices_data.csv"
FRANKFURTER = "https://api.frankfurter.dev/v1/{ini}..?base=USD&symbols={moeda}"
SGS = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.{serie}/dados/ultimos/{n}?formato=json"
FOCUS = ("https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais?$top=12"
         "&$filter=Indicador%20eq%20'IPCA'&$orderby=Data%20desc&$format=json&$select=Data,DataReferencia,Mediana")
SIDRA_LSPA = "https://apisidra.ibge.gov.br/values/t/6588/n1/all/v/35/p/last%2013/c48/{codigos}"
SIDRA_IPCA = "https://apisidra.ibge.gov.br/values/t/7060/{nivel}/{codigo}/v/63/p/last%2013/c315/{codigos}"
GN = "https://news.google.com/rss/search?q={q}&hl=pt-BR&gl=BR&ceid=BR:pt-419"
STATUS = [("Mercado Pago", "https://status.mercadopago.com/api/v2/status.json", True),
          ("Pagar.me", "https://status.pagar.me/api/v2/status.json", True),
          ("Cielo", "https://status.cielo.com.br/api/v2/status.json", True),
          ("Cloudflare (bancos e lojas)", "https://www.cloudflarestatus.com/api/v2/status.json", False)]  # (nome, url, conta no nivel)
BUSCA_PAGAMENTOS = ('("Pix fora do ar" OR "instabilidade no Pix" OR "falha no Pix" OR "maquininhas fora do ar" '
                    'OR "falha no cartão" OR "pagamentos fora do ar" OR "app do banco fora do ar") when:1d')
INSTITUICOES = ["Caixa", "Banco do Brasil", "Itaú", "Bradesco", "Santander", "Nubank", "Inter", "C6", "PicPay",
                "Mercado Pago", "PagBank", "PagSeguro", "Cielo", "Stone", "Rede", "Getnet", "Sicredi", "Sicoob", "BTG",
                "Visa", "Mastercard", "Elo", "Pix"]
# (codigos IBGE do LSPA somados, nome, basica: queda pesa no nivel)
CULTURAS = [("39432", "Arroz", True), ("39436,39437,39438", "Feijão", True), ("39441,39442", "Milho", True),
            ("39445", "Trigo", True), ("39443", "Soja", False), ("39467", "Mandioca", False), ("40527", "Café", False)]
QUEBRA_PCT = 10
# (codigo do subitem no IPCA, nome, categoria do orcamento ou None)
ITENS = [("7171", "Alimentação no domicílio", "mercado"), ("7173", "Arroz", None), ("12222", "Feijão-carioca", None),
         ("7283", "Carnes", None), ("107617", "Frango inteiro", None), ("7355", "Ovo", None), ("12393", "Leite longa vida", None),
         ("7375", "Pão francês", None), ("7385", "Óleo de soja", None), ("7392", "Café moído", None), ("7212", "Tomate", None),
         ("7202", "Batata", None), ("7220", "Açúcar", None), ("7482", "Gás de botijão", "gas"),
         ("7485", "Energia elétrica", "energia"), ("7657", "Gasolina", "combustivel")]
MOEDA = {"BR": "BRL", "US": "USD", "PT": "EUR", "ES": "EUR", "FR": "EUR", "DE": "EUR", "IT": "EUR", "NL": "EUR", "BE": "EUR",
         "IE": "EUR", "AT": "EUR", "FI": "EUR", "GR": "EUR", "GB": "GBP", "JP": "JPY", "CN": "CNY", "IN": "INR", "MX": "MXN",
         "CA": "CAD", "AU": "AUD", "CH": "CHF", "ZA": "ZAR", "KR": "KRW", "TR": "TRY", "PL": "PLN", "SE": "SEK", "NO": "NOK",
         "AR": "ARS", "CL": "CLP", "CO": "COP"}
PAGAMENTO_NOTICIAS_MIN = 5


def _hoje():
    return datetime.now(timezone.utc).date()


def _f(v):
    try:
        return float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        return None


# --- mundo -----------------------------------------------------------------------------------
def mundo(lat, lon, janela="24h", hoje=None):
    hoje = hoje or _hoje()
    texto = cache.obter(("fao",), DIA, lambda: http_get(FAO, 60).decode("utf-8-sig", "replace"), disco=True, velho_max=cache.SEMPRE)
    linhas = list(csv.reader(io.StringIO(texto)))
    cab = next(i for i, l in enumerate(linhas) if l and l[0] == "Date")
    nomes = ["indice", "carnes", "lacteos", "cereais", "oleos", "acucar"]
    serie = []
    for l in linhas[cab + 1:]:
        if l and re.match(r"^\d{4}-\d{2}$", l[0]):
            vals = [_f(x) for x in l[1:7]]
            if vals[0] is not None:
                serie.append({"mes": l[0], **dict(zip(nomes, vals))})
    serie = serie[-25:]
    ult = serie[-1]
    ano = next((s for s in serie if s["mes"] == f"{int(ult['mes'][:4]) - 1}{ult['mes'][4:]}"), None)
    fao = {"ultimo": ult, "variacao_12m": {k: round(100 * (ult[k] / ano[k] - 1), 1) for k in nomes if ano and ano[k] and ult[k]} if ano else {},
           "serie": serie}
    pais = local.pais(lat, lon) or {}
    moeda = MOEDA.get(pais.get("codigo"))
    cambio = None
    if moeda and moeda != "USD":
        ini = (hoje - timedelta(days=45)).isoformat()
        d = cache.obter(("frankfurter", moeda, hoje.isoformat()), 6 * 3600,
                        lambda: get_json(FRANKFURTER.format(ini=ini, moeda=moeda)), disco=True, velho_max=7 * DIA)
        pts = sorted((k, v[moeda]) for k, v in (d.get("rates") or {}).items() if moeda in v)
        if pts:
            alvo = (hoje - timedelta(days=30)).isoformat()
            antes = next((v for k, v in reversed(pts) if k <= alvo), pts[0][1])
            cambio = {"moeda": moeda, "valor": pts[-1][1], "data": pts[-1][0], "variacao_30d": round(100 * (pts[-1][1] / antes - 1), 1),
                      "serie": [{"t": k, "v": v} for k, v in pts]}
    return {"fao": fao, "cambio": cambio, "pais": pais.get("nome")}


# --- safra (IBGE LSPA) -------------------------------------------------------------------------
def safra(lat, lon, janela="24h"):
    if (local.pais(lat, lon) or {}).get("codigo") != "BR" and not local.municipio(lat, lon):
        return {"cobertura": False}
    codigos = ",".join(c for cs, _, _ in CULTURAS for c in cs.split(","))
    url = SIDRA_LSPA.format(codigos=codigos)
    linhas = cache.obter(("ibge_lspa", url), 12 * 3600, lambda: get_json(url, 60), disco=True, velho_max=60 * DIA)[1:]
    por = {}  # (codigo, periodo) -> toneladas
    periodos = set()
    for r in linhas:
        v = _f(r.get("V"))
        if v is not None:
            por[(r["D4C"], r["D3C"])] = v
            periodos.add(r["D3C"])
    if not periodos:
        raise RuntimeError("LSPA vazio")
    atual = max(periodos)
    anterior = f"{int(atual[:4]) - 1}12"  # estimativa final do ano anterior
    culturas = []
    for cs, nome, basica in CULTURAS:
        cods = cs.split(",")
        agora = sum(por.get((c, atual), 0) for c in cods)
        antes = sum(por.get((c, anterior), 0) for c in cods) if anterior in periodos else None
        var = round(100 * (agora / antes - 1), 1) if antes else None
        if not agora:
            continue  # sem estimativa na tabela (ex.: cafe total em algumas edicoes): linha vazia so confunde
        culturas.append({"nome": nome, "basica": basica, "toneladas": round(agora), "toneladas_antes": round(antes) if antes else None,
                         "variacao_pct": var, "quebra": basica and var is not None and var <= -QUEBRA_PCT})
    return {"cobertura": True, "referencia": atual, "comparado_com": anterior if anterior in periodos else None, "culturas": culturas,
            "estoques_conab": "Estoques reguladores da CONAB: sem dado público estruturado (só relatórios em PDF; o último, de jul/2025)."}


# --- macro (Banco Central) ---------------------------------------------------------------------
def _sgs(serie, n):
    url = SGS.format(serie=serie, n=n)
    return cache.obter(("bcb_sgs", serie, n), 6 * 3600, lambda: get_json(url), disco=True, velho_max=30 * DIA)


def macro(lat, lon, janela="24h"):
    if (local.pais(lat, lon) or {}).get("codigo") != "BR" and not local.municipio(lat, lon):
        return {"cobertura": False}
    selic = _sgs(432, 1)[-1]
    ptax = _sgs(1, 20)   # o BCB aceita no maximo 20 nos ultimos de serie diaria (~4 semanas uteis)
    ipca12 = _sgs(13522, 1)[-1]
    focus = cache.obter(("bcb_focus",), 12 * 3600, lambda: get_json(FOCUS), disco=True, velho_max=30 * DIA).get("value") or []
    ultima = max((f["Data"] for f in focus), default=None)
    esperado = {f["DataReferencia"]: round(f["Mediana"], 2) for f in focus if f["Data"] == ultima}
    pts = [(datetime.strptime(x["data"], "%d/%m/%Y").date().isoformat(), _f(x["valor"])) for x in ptax if _f(x["valor"])]
    v30 = round(100 * (pts[-1][1] / pts[0][1] - 1), 1) if len(pts) > 1 else None  # ~4 semanas uteis
    vdia = round(100 * (pts[-1][1] / pts[-2][1] - 1), 2) if len(pts) > 1 else None
    return {"cobertura": True, "selic": _f(selic["valor"]), "ipca_12m": _f(ipca12["valor"]), "ipca_12m_mes": ipca12["data"][3:],
            "dolar": {"valor": pts[-1][1], "data": pts[-1][0], "variacao_dia": vdia, "variacao_30d": v30,
                      "serie": [{"t": t, "v": v} for t, v in pts]},
            "focus_ipca": esperado, "focus_data": ultima}


# --- cesta (IPCA por item) ---------------------------------------------------------------------
def _acumulado(variacoes):
    a = 1.0
    for v in variacoes:
        a *= 1 + v / 100
    return round(100 * (a - 1), 1)


def _ipca_itens(nivel, codigo):
    url = SIDRA_IPCA.format(nivel=nivel, codigo=codigo, codigos=",".join(c for c, _, _ in ITENS))
    linhas = cache.obter(("ibge_ipca_itens", url), 6 * 3600, lambda: get_json(url, 60), disco=True, velho_max=90 * DIA)[1:]
    por = {}
    area = None
    for r in linhas:
        v = _f(r.get("V"))
        area = r.get("D1N") or area
        if v is not None:
            por.setdefault(r["D4C"], []).append((r["D3C"], v))
    return area, {c: [v for _, v in sorted(s)] for c, s in por.items()}


def cesta(lat, lon, janela="24h"):
    uf = local.uf(lat, lon)
    if not uf:
        return {"cobertura": False}
    nivel, codigo = infraestrutura.AREA_IPCA.get(uf, ("n1", "all"))
    area, local_ = _ipca_itens(nivel, codigo)
    _, brasil = _ipca_itens("n1", "all") if nivel != "n1" else (None, local_)
    itens = []
    for c, nome, categoria in ITENS:
        s, b = local_.get(c) or [], brasil.get(c) or []
        if len(s) < 12:
            continue
        itens.append({"codigo": c, "nome": nome, "categoria": categoria, "mes": s[-1], "acum_12m": _acumulado(s[-12:]),
                      "acum_3m": _acumulado(s[-3:]), "brasil_12m": _acumulado(b[-12:]) if len(b) >= 12 else None})
    alimentos = [i for i in itens if i["categoria"] is None and i["codigo"] not in ("7482", "7485", "7657")]
    return {"cobertura": True, "area": area, "propria": nivel != "n1", "itens": itens,
            "mais_subiram": sorted(alimentos, key=lambda i: -i["acum_12m"])[:5],
            "aceleraram": [i for i in sorted(alimentos, key=lambda i: -i["acum_3m"]) if i["acum_3m"] >= 3][:5]}


# --- pagamentos --------------------------------------------------------------------------------
def _status(nome, url, conta):
    try:
        d = cache.obter(("statuspage", url), 120, lambda: get_json(url), ttl_falha=120)
        s = d.get("status") or {}
        return {"nome": nome, "indicador": s.get("indicator") or "none", "descricao": s.get("description") or "", "conta": conta, "erro": None}
    except Exception as e:
        return {"nome": nome, "indicador": None, "descricao": "", "conta": conta, "erro": type(e).__name__}


def relatos_pagamento():
    url = GN.format(q=urllib.parse.quote(BUSCA_PAGAMENTOS))
    bruto = cache.obter(("noticias_pagamento",), 600, lambda: http_get(url), ttl_falha=300)
    itens, veiculos, citadas = [], set(), {}
    for it in ler_feed(bruto):
        fonte = (it["extra"].get("source") or "").strip()
        titulo = it["titulo"][: -len(fonte) - 3] if fonte and it["titulo"].endswith(f" - {fonte}") else it["titulo"]
        veiculos.add(fonte or titulo)
        t = norm(titulo)
        for inst in INSTITUICOES:
            if re.search(r"\b" + re.escape(norm(inst)) + r"\b", t):
                citadas[inst] = citadas.get(inst, 0) + 1
        itens.append({"titulo": titulo, "fonte": fonte, "data": it["data"].isoformat() if it["data"] else None, "link": it["link"] or None})
    return {"veiculos": len(veiculos), "noticias": len(itens), "citadas": sorted(citadas.items(), key=lambda kv: -kv[1])[:6],
            "itens": itens[:8]}


def _relatos():
    try:
        return relatos_pagamento()
    except Exception as e:
        return {"erro": f"indisponível ({type(e).__name__})"}


def _internet(lat, lon):
    try:
        reg = conectividade.regional_para(lat, lon)
        return next((r["estado"] for r in reg["regional"] if r.get("estado")), None)
    except Exception:
        return None


def _energia(lat, lon):
    """So o bloco de energia (ONS), nao o card inteiro de infraestrutura (agua, combustivel, vias...)."""
    try:
        e = infraestrutura.energia(lat, lon) or {}
        return "queda" if e.get("queda") else "normal" if e.get("cobertura") else None
    except Exception:
        return None


def pagamentos(lat, lon, janela="24h"):
    """Tudo em paralelo: em 12/2026, em sequencia, este bloco levava ~27 s na VPS e segurava o card inteiro."""
    brasil = (local.pais(lat, lon) or {}).get("codigo") == "BR" or bool(local.municipio(lat, lon))
    with ThreadPoolExecutor(len(STATUS) + 3) as ex:
        f_status = [ex.submit(_status, *s) for s in STATUS]
        f_relatos = ex.submit(_relatos) if brasil else None
        f_internet = ex.submit(_internet, lat, lon)
        f_energia = ex.submit(_energia, lat, lon) if brasil else None
    return {"brasil": brasil, "status": [f.result() for f in f_status], "relatos": f_relatos.result() if f_relatos else None,
            "internet": f_internet.result(), "energia": f_energia.result() if f_energia else None}


def motivos_pagamentos(p):
    if not p:
        return []
    maquininhas = [s for s in p["status"] if s["conta"]]
    degradadas = [s for s in maquininhas if s["indicador"] in ("minor", "major", "critical")]
    fora = [s for s in maquininhas if s["indicador"] in ("major", "critical")]
    base = p.get("internet") == "queda" or p.get("energia") == "queda"
    r = p.get("relatos") or {}
    saida = []
    if len(fora) >= 2 and base:
        saida.append((VERMELHO, f"{len(fora)} maquininhas fora do ar e queda regional de {'internet' if p.get('internet') == 'queda' else 'energia'}: pagamento eletrônico comprometido"))
    elif degradadas:
        saida.append((AMARELO, f"maquininha com problema: {', '.join(s['nome'] for s in degradadas)}"))
    if r.get("veiculos", 0) >= PAGAMENTO_NOTICIAS_MIN:
        quem = ", ".join(n for n, _ in r.get("citadas", [])[:3])
        saida.append((AMARELO, f"falhas de pagamento relatadas por {r['veiculos']} veículos em 24 h{f' ({quem})' if quem else ''}"))
    if base and not (len(fora) >= 2):
        saida.append((AMARELO, "queda regional de internet ou energia: Pix e cartão podem falhar"))
    return saida


# --- nivel, cadeia e recomendacoes --------------------------------------------------------------
def motivos_por_bloco(r):
    """Fonte unica dos motivos, por bloco (a mesma chave de BLOCOS); `avaliar` so junta."""
    safra = [(AMARELO, f"quebra de safra: {c['nome'].lower()} {c['variacao_pct']:+.0f}% frente ao ano passado (IBGE)")
             for c in (r.get("safra") or {}).get("culturas", []) if c["quebra"]]
    macro = []
    d = ((r.get("macro") or {}).get("dolar") or {})
    if d.get("variacao_dia") is not None and abs(d["variacao_dia"]) >= LIMIAR["dolar_pct"][0]:
        macro.append((VERMELHO if abs(d["variacao_dia"]) >= LIMIAR["dolar_pct"][1] else AMARELO,
                      f"dólar {d['variacao_dia']:+.1f}% no dia: pressão em combustível e importados"))
    return {"pagamentos": motivos_pagamentos(r.get("pagamentos")), "safra": safra, "macro": macro}


def avaliar(r):
    return ambiente.consolidar(ambiente.juntar(motivos_por_bloco(r)))


def _br(texto):
    """Numeros do texto com virgula decimal (o painel e em pt-BR)."""
    return re.sub(r"(\d)\.(\d)", r"\1,\2", texto)


def cadeia(r, enso=None):
    """Elos mundo -> pais -> cidade -> casa, cada um com estado (0 normal, 1 atencao, 2 alerta) e o porque."""
    elos = []
    mu = r.get("mundo") or {}
    fao = mu.get("fao") or {}
    if fao:
        v = (fao.get("variacao_12m") or {}).get("indice")
        elos.append({"camada": "mundo", "titulo": "Alimentos no mundo (FAO)", "valor": f"{fao['ultimo']['indice']:.0f}",
                     "detalhe": f"{v:+.1f}% em 12 meses" if v is not None else "", "estado": 1 if v is not None and v >= 10 else 0})
    if enso and enso.get("fase") in ("El Niño", "La Niña"):
        elos.append({"camada": "mundo", "titulo": enso["fase"], "valor": f"{enso['atual']['anom']:+.2f}", "detalhe": enso.get("intensidade") or "",
                     "estado": 1 if abs(enso["atual"]["anom"]) >= 1.5 else 0})
    sf = r.get("safra") or {}
    quebras = [c for c in sf.get("culturas", []) if c["quebra"]]
    if sf.get("cobertura"):
        pior = min((c for c in sf["culturas"] if c["basica"] and c["variacao_pct"] is not None), key=lambda c: c["variacao_pct"], default=None)
        elos.append({"camada": "país", "titulo": "Safra de básicos (IBGE)", "valor": f"{pior['variacao_pct']:+.0f}%" if pior else "—",
                     "detalhe": f"{pior['nome'].lower()}, pior entre os básicos" if pior else "", "estado": 2 if quebras else 0})
    mc = r.get("macro") or {}
    if mc.get("cobertura"):
        v30 = mc["dolar"]["variacao_30d"]
        elos.append({"camada": "país", "titulo": "Dólar (Banco Central)", "valor": f"R$ {mc['dolar']['valor']:.2f}".replace(".", ","),
                     "detalhe": f"{v30:+.1f}% em 30 dias" if v30 is not None else "", "estado": 1 if v30 is not None and abs(v30) >= 5 else 0})
    elif mu.get("cambio"):
        c = mu["cambio"]
        elos.append({"camada": "país", "titulo": f"Câmbio ({c['moeda']}/USD)", "valor": f"{c['valor']:.2f}", "detalhe": f"{c['variacao_30d']:+.1f}% em 30 dias",
                     "estado": 1 if abs(c["variacao_30d"]) >= 5 else 0})
    ce = r.get("cesta") or {}
    if ce.get("cobertura") and ce.get("mais_subiram"):
        top = ce["mais_subiram"][0]
        elos.append({"camada": "cidade", "titulo": f"Sua cesta ({ce['area'] if ce['propria'] else 'Brasil'})", "valor": f"{top['acum_12m']:+.0f}%",
                     "detalhe": f"{top['nome'].lower()} em 12 meses, o que mais subiu", "estado": 1 if top["acum_12m"] >= 15 else 0})
    p = r.get("pagamentos") or {}
    mp = motivos_pagamentos(p)
    if p:
        elos.append({"camada": "casa", "titulo": "Conseguir pagar (Pix e cartão)", "valor": "atenção" if mp else "normal",
                     "detalhe": mp[0][1] if mp else "maquininhas operando, sem relatos relevantes", "estado": max((n for n, _ in mp), default=0)})
    risco = [c["nome"].lower() for c in quebras] + [i["nome"].lower() for i in (ce.get("aceleraram") or [])[:2]]
    for x in elos:
        x["valor"], x["detalhe"] = _br(x["valor"]), _br(x["detalhe"])
    return {"elos": elos, "risco_alta": sorted(set(risco))}


def recomendacoes(r, enso=None):
    recs = []
    mp = motivos_pagamentos(r.get("pagamentos"))
    if mp:
        recs.append({"texto": "Tenha dinheiro em espécie para 3 a 7 dias de compras essenciais (mercado, remédios, transporte).",
                     "fonte": "status das maquininhas e imprensa", "nivel": max(n for n, _ in mp)})
    quebras = [c for c in (r.get("safra") or {}).get("culturas", []) if c["quebra"]]
    if quebras or (enso and enso.get("fase") == "El Niño" and abs(enso["atual"]["anom"]) >= 1.5):
        alvo = ", ".join(c["nome"].lower() for c in quebras) or "grãos básicos"
        recs.append({"texto": f"Considere um estoque de 2 a 4 semanas de não perecíveis ({alvo}): sem estoques reguladores conhecidos, a alta chega rápido.",
                     "fonte": "IBGE (safra) e NOAA (El Niño)", "nivel": 1 if quebras else 0})
    ce = r.get("cesta") or {}
    gas = next((i for i in ce.get("itens", []) if i["codigo"] == "7482"), None)
    if gas and gas["acum_3m"] >= 5:
        recs.append({"texto": f"Gás de botijão subiu {gas['acum_3m']:.0f}% em 3 meses: compre o próximo botijão antes de faltar.", "fonte": "IBGE (IPCA)", "nivel": 0})
    d = ((r.get("macro") or {}).get("dolar") or {})
    if d.get("variacao_30d") is not None and d["variacao_30d"] >= 5:
        recs.append({"texto": "Dólar em alta forte: combustível, pão e eletrônicos costumam subir em 2 a 6 semanas.", "fonte": "Banco Central", "nivel": 0})
    return sorted(recs, key=lambda x: -x["nivel"])


BLOCOS = {"mundo": mundo, "safra": safra, "macro": macro, "cesta": cesta, "pagamentos": pagamentos}


def para_ponto(lat, lon):
    r = ambiente.consultar("economia", lat, lon, "24h", BLOCOS, avaliar, por_bloco=motivos_por_bloco)
    enso = None
    try:
        from . import tendencias
        enso = tendencias.enso(lat, lon)
    except Exception:
        pass
    return {**r, "cadeia": cadeia(r, enso), "recomendacoes": recomendacoes(r, enso), "enso": enso}


def resumo(r):
    partes = []
    d = ((r.get("macro") or {}).get("dolar") or {})
    if d.get("valor"):
        partes.append(f"Dólar R$ {d['valor']:.2f}" + (f" ({d['variacao_dia']:+.2f}% no dia)" if d.get("variacao_dia") is not None else ""))
    ce = r.get("cesta") or {}
    if ce.get("mais_subiram"):
        top = ce["mais_subiram"][0]
        partes.append(f"{top['nome'].lower()} {top['acum_12m']:+.0f}% em 12 meses")
    mp = motivos_pagamentos(r.get("pagamentos"))
    partes.append("pagamentos com alerta" if mp else "pagamentos normais")
    return " · ".join(partes) or "Sem dados de economia para este ponto"
