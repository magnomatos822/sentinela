"""SRAG (sindrome respiratoria aguda grave) no municipio e no estado de residencia, pelo SIVEP-Gripe.

Fonte: "banco vivo" do Ministerio da Saude (dadosabertos.saude.gov.br/dataset/srag-2019-a-2026), um CSV por ano
republicado toda semana com a data no nome (`INFLUD26-30-11-2026.csv`, ~290 MB). O nome sai da pagina do conjunto
(nao ha API do CKAN nem listagem do S3). O arquivo e lido em streaming numa thread (`cache.agendar`): o card nunca
espera o download, responde `pendente` enquanto isso. Do arquivo so ficam contagens por municipio (codigo IBGE de 6
digitos) e semana epidemiologica de inicio dos sintomas (domingo a sabado): casos, UTI, obitos, influenza, covid e
VSR. A agregacao e nacional, entao serve a qualquer ponto do Brasil; fora dele, "fonte nao cobre sua regiao".
Sem o nowcast do InfoGripe (fora do ar desde 11/2026) nao ha nivel oficial: as ultimas semanas sao marcadas como
incompletas e o bloco e informativo, nao muda o nivel do card.
"""
import csv
import io
import re
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone

from . import cache, local
from .config import (SRAG_ANO_ANTERIOR_S, SRAG_CACHE_S, SRAG_INCOMPLETAS, SRAG_PAGINA_S, SRAG_RECENTES, SRAG_SEMANAS,
                     UA)
from .util import http_get

PAGINA = "https://dadosabertos.saude.gov.br/dataset/srag-2019-a-2026"
ARQUIVO = re.compile(r"https://s3\.sa-east-1\.amazonaws\.com/ckan\.saude\.gov\.br/SRAG/(\d{4})/INFLUD\d{2}-(\d{2})-(\d{2})-(\d{4})\.csv")
CAMPOS = ("casos", "uti", "obitos", "influenza", "covid", "vsr")
DIA = 86400


def arquivos():
    """{ano: (url, publicado ISO)} do CSV mais novo de cada ano listado na pagina do conjunto."""
    html = cache.obter(("sivep_pagina",), SRAG_PAGINA_S, lambda: http_get(PAGINA, 30).decode("utf-8", "replace"),
                       disco=True, velho_max=30 * DIA)
    saida = {}
    for m in ARQUIVO.finditer(html):
        ano, pub = int(m.group(1)), f"{m.group(4)}-{m.group(3)}-{m.group(2)}"
        if ano not in saida or pub > saida[ano][1]:
            saida[ano] = (m.group(0), pub)
    if not saida:
        raise LookupError("página do SIVEP sem arquivo CSV")
    return saida


def _dia(s):
    s = (s or "").strip()
    try:
        return date.fromisoformat(s[:10]) if s[4:5] == "-" else datetime.strptime(s[:10], "%d/%m/%Y").date()
    except ValueError:
        return None


def domingo(d):
    """Inicio da semana epidemiologica (domingo) que contem `d`."""
    return d - timedelta(days=(d.weekday() + 1) % 7)


def ler_srag(linhas):
    """CSV do SIVEP (";", aspas) -> {"ate": ultima notificacao, "mun": {mun6: {domingo: [casos, uti, obitos, influenza,
    covid, vsr]}}, "uf": {uf2: {...}}}. Semana pelo inicio dos sintomas (senao a notificacao)."""
    r = csv.reader(linhas, delimiter=";")
    cab = [c.strip().lstrip("﻿") for c in next(r)]
    i = {n: k for k, n in enumerate(cab)}
    k_not, k_sin, k_mun = i["DT_NOTIFIC"], i["DT_SIN_PRI"], i["CO_MUN_RES"]
    k_uti, k_evo, k_cla, k_vsr = i.get("UTI"), i.get("EVOLUCAO"), i.get("CLASSI_FIN"), i.get("PCR_VSR")
    campo = lambda x, k: x[k].strip() if k is not None else ""
    ate, mun, uf, semanas = None, {}, {}, {}
    for x in r:
        if len(x) < len(cab):
            continue
        codigo = x[k_mun].strip()[:6]
        notific = _dia(x[k_not])
        if notific and (ate is None or notific > ate):
            ate = notific
        d = _dia(x[k_sin]) or notific
        if len(codigo) != 6 or not codigo.isdigit() or not d:
            continue
        sem = semanas.get(d)
        if sem is None:
            sem = semanas[d] = domingo(d).isoformat()
        cla = campo(x, k_cla)
        valores = (1, campo(x, k_uti) == "1", campo(x, k_evo) == "2", cla == "1", cla == "5", campo(x, k_vsr) == "1")
        for alvo in (mun.setdefault(codigo, {}).setdefault(sem, [0] * 6), uf.setdefault(codigo[:2], {}).setdefault(sem, [0] * 6)):
            for j, v in enumerate(valores):
                alvo[j] += v
    return {"ate": ate.isoformat() if ate else None, "mun": mun, "uf": uf}


def _abrir(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"}), timeout=120)


def baixar(url, publicado):
    with _abrir(url) as resp:   # latin-1 nunca falha; so campos em ASCII (codigos e datas) sao lidos
        a = ler_srag(io.TextIOWrapper(resp, encoding="latin-1", newline=""))
    return {**a, "publicado": publicado, "feito": time.time()}


def _agregado(ano, url, publicado, refazer_s=0):
    """(agregado ou None, pendente). Em segundo plano; so baixa de novo quando a publicacao mudou (e, com
    `refazer_s`, so se a versao guardada tiver mais que isso)."""
    chave = ("sivep_srag", ano)

    def buscar():
        atual = cache.ultimo(chave, disco=True)
        if atual and (atual.get("publicado") == publicado or time.time() - atual.get("feito", 0) < refazer_s):
            return atual
        return baixar(url, publicado)
    v, meta = cache.agendar(chave, SRAG_CACHE_S, buscar, disco=True, velho_max=cache.SEMPRE, ttl_falha=3600)
    return v, bool(meta.get("pendente"))


def _soma(series, semanas):
    tot = [0] * 6
    for s in semanas:
        for j, v in enumerate(series.get(s) or ()):
            tot[j] += v
    return dict(zip(CAMPOS, tot))


def srag(lat, lon, janela="24h", agora=None):
    m = local.municipio(lat, lon)
    if not m:
        return {"cobertura": False}
    agora = agora or datetime.now(timezone.utc)
    lista = arquivos()
    anos = [a for a in sorted(lista, reverse=True) if a <= agora.year][:2]
    if not anos:
        raise LookupError("SIVEP sem arquivo do ano")
    inicio = domingo(agora.date()) - timedelta(weeks=SRAG_SEMANAS + SRAG_INCOMPLETAS + 2)
    if anos[0] <= inicio.year:
        anos = anos[:1]                     # o ano anterior so entra quando o grafico atravessa a virada
    partes, pendente = [], False
    for n, ano in enumerate(anos):
        v, p = _agregado(ano, *lista[ano], refazer_s=SRAG_ANO_ANTERIOR_S if n else 0)
        pendente = pendente or p
        if v:
            partes.append(v)
    codigo = str(m["codigo"])[:6]
    try:
        nomes = local.nome_municipio(m["codigo"]) or {}
    except Exception:
        nomes = {}
    base = {"cobertura": True, "municipio": {"codigo": codigo, "nome": nomes.get("nome")}, "uf": nomes.get("uf") or local.uf(lat, lon),
            "uf_nome": nomes.get("uf_nome") or local.uf(lat, lon), "pendente": pendente}
    if not partes:
        return {**base, "semanas": [], "publicado": None, "ate": None}
    atual = partes[0]
    mun, uf = {}, {}
    for a in partes:                        # cada notificacao esta num arquivo so: a semana da virada soma os dois
        for alvo, origem in ((mun, a["mun"].get(codigo) or {}), (uf, a["uf"].get(codigo[:2]) or {})):
            for s, v in origem.items():
                alvo[s] = [x + y for x, y in zip(alvo.get(s, [0] * 6), v)]
    ref = domingo(date.fromisoformat(atual["ate"])) if atual.get("ate") else domingo(agora.date())
    lista_sem = [(ref - timedelta(weeks=k)).isoformat() for k in range(SRAG_SEMANAS - 1, -1, -1)]
    incompletas = set(lista_sem[-SRAG_INCOMPLETAS:]) if SRAG_INCOMPLETAS else set()
    completas = [s for s in lista_sem if s not in incompletas][-SRAG_RECENTES:]
    return {**base, "publicado": atual["publicado"], "ate": atual.get("ate"),
            "atraso_dias": (agora.date() - date.fromisoformat(atual["publicado"])).days,
            "semanas": [{"t": s, "municipio": (mun.get(s) or [0])[0], "uf": (uf.get(s) or [0])[0], "completa": s not in incompletas}
                        for s in lista_sem],
            "recentes": {"semanas": len(completas), "desde": completas[0] if completas else None,
                         "municipio": _soma(mun, completas), "uf": _soma(uf, completas)}}
