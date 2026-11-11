"""Saude no ponto do usuario (AGENTS.md): qualidade do ar e polen (app/ambiente.py) e surtos da OMS, com os do
pais do usuario em destaque. A OMS cita o pais so no titulo, em ingles: casa com os nomes em ingles do pais
(app/dados/paises.json)."""
from datetime import datetime, timedelta, timezone

from . import ambiente, local
from .config import AMARELO
from .util import get_json, ler_data, link_seguro

OMS = "https://www.who.int/api/news/diseaseoutbreaknews?$orderby=PublicationDateAndTime%20desc&$top=10"
SURTO_RECENTE_DIAS = 30


def surtos(lat, lon, janela="24h", agora=None):
    agora = agora or datetime.now(timezone.utc)
    pais = local.pais(lat, lon)
    nomes = [n.lower() for n in (pais or {}).get("nomes_en") or []]
    lista = []
    for it in get_json(OMS).get("value") or []:
        titulo = it.get("Title") or it.get("OverrideTitle") or ""
        dt = ler_data(it.get("PublicationDateAndTime") or it.get("PublicationDate") or "")
        caminho = it.get("ItemDefaultUrl") or ""
        lista.append({
            "titulo": titulo, "data": dt.isoformat() if dt else None,
            "recente": bool(dt and agora - dt < timedelta(days=SURTO_RECENTE_DIAS)),
            "seu_pais": any(n in titulo.lower() for n in nomes),
            "link": link_seguro("https://www.who.int/emergencies/disease-outbreak-news/item" + caminho) if caminho else None,
        })
    lista.sort(key=lambda s: not s["seu_pais"])  # os do seu pais primeiro; o resto segue a ordem da OMS (mais novos)
    return {"pais": (pais or {}).get("nome"), "lista": lista}


def motivos_surtos(s):
    if not s:
        return []
    meus = [x for x in s["lista"] if x["seu_pais"] and x["recente"]]
    return [(AMARELO, f"surto recente no seu país (OMS): {meus[0]['titulo']}")] if meus else []


def avaliar(r):
    return ambiente.consolidar(ambiente.motivos_ar(r.get("ar")) + motivos_surtos(r.get("surtos")))


BLOCOS = {"ar": lambda la, lo, j: ambiente.ar(la, lo, janela=j), "surtos": surtos}


def para_ponto(lat, lon, janela="24h"):
    return ambiente.consultar("saude", lat, lon, janela, BLOCOS, avaliar)


def resumo(r):
    partes = []
    a = r.get("ar")
    if a and a.get("aqi") is not None:
        partes.append(f"Ar {a['categoria'].lower()} (AQI {a['aqi']})")
    s = r.get("surtos")
    if s:
        meus = sum(1 for x in s["lista"] if x["seu_pais"] and x["recente"])
        partes.append(f"{meus} surto(s) recente(s) no seu país" if meus else "nenhum surto recente no seu país")
    return " · ".join(partes) or "Sem dados de saúde para este ponto"
