"""Utilitarios compartilhados pelos coletores."""
import json
import math
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from .config import FUSO, TIMEOUT, UA, VERDE, AMARELO, VERMELHO


def agora():
    return datetime.now(FUSO)


def http_get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return r.read()


def get_json(url):
    return json.loads(http_get(url).decode("utf-8", "replace"))


def norm(txt):
    """minusculas e sem acentos, para casar palavras-chave."""
    t = unicodedata.normalize("NFKD", txt or "")
    return "".join(c for c in t if not unicodedata.combining(c)).lower()


def nivel_por(valor, par):
    am, vm = par
    return VERMELHO if valor >= vm else AMARELO if valor >= am else VERDE


def local(tag):
    return tag.rsplit("}", 1)[-1].lower()


def ler_feed(xml_bytes):
    """Le RSS, RDF ou Atom e devolve [{titulo, link, data, texto, extra{}}]."""
    raiz = ET.fromstring(xml_bytes)
    itens = []
    for el in raiz.iter():
        if local(el.tag) not in ("item", "entry"):
            continue
        d = {"titulo": "", "link": "", "data": None, "texto": "", "extra": {}}
        for f in el:
            nome, val = local(f.tag), (f.text or "").strip()
            if nome == "title":
                d["titulo"] = val
            elif nome == "link":
                d["link"] = val or f.attrib.get("href", "")
            elif nome in ("pubdate", "published", "updated", "date") and not d["data"]:
                d["data"] = ler_data(val)
            elif nome in ("description", "summary"):
                d["texto"] = val
            else:
                d["extra"][nome] = val
        if d["titulo"]:
            itens.append(d)
    return itens


def ler_data(s):
    if not s:
        return None
    for conv in (parsedate_to_datetime, lambda x: datetime.fromisoformat(x.replace("Z", "+00:00"))):
        try:
            dt = conv(s)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except Exception:
            pass
    return None


def dist_km(lat1, lon1, lat2, lon2):
    la1, la2 = math.radians(lat1), math.radians(lat2)
    h = (math.sin((la2 - la1) / 2) ** 2
         + math.cos(la1) * math.cos(la2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 6371 * 2 * math.asin(math.sqrt(h))


def link_seguro(u):
    return u if isinstance(u, str) and u.startswith(("http://", "https://")) else ""


def R(nivel, resumo, detalhes=None, dados=None):
    return {"nivel": nivel, "resumo": resumo, "detalhes": detalhes or [], "dados": dados or {}}
