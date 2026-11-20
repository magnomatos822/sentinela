"""Utilitarios compartilhados pelos coletores."""
import gzip
import io
import json
import zipfile
import math
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from .config import TIMEOUT, UA, VERDE, AMARELO, LARANJA, VERMELHO


def agora():
    """Agora em UTC: todo horario interno e de banco e UTC; o navegador converte para o fuso do usuario."""
    return datetime.now(timezone.utc)


def http_get(url, timeout=TIMEOUT):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        dados = r.read()
    # alguns servidores (ex.: IBGE) mandam gzip mesmo sem Accept-Encoding
    return gzip.decompress(dados) if dados[:2] == b"\x1f\x8b" else dados


def get_json(url, timeout=TIMEOUT):
    return json.loads(http_get(url, timeout).decode("utf-8", "replace"))


def norm(txt):
    """minusculas e sem acentos, para casar palavras-chave."""
    t = unicodedata.normalize("NFKD", txt or "")
    return "".join(c for c in t if not unicodedata.combining(c)).lower()


def nivel_por(valor, limiares):
    """Par (atencao, perigo) ou trio (atencao, alerta, perigo); None num degrau = esse nivel nao existe nessa regua."""
    degraus = (AMARELO, VERMELHO) if len(limiares) == 2 else (AMARELO, LARANJA, VERMELHO)
    nivel = VERDE
    for n, lim in zip(degraus, limiares):
        if lim is not None and valor >= lim:
            nivel = n
    return nivel


def previsao(nivel):
    """Previsao sozinha vai no maximo a Alerta: Perigo exige medicao ou aviso oficial maximo."""
    return min(nivel, LARANJA) if nivel is not None else None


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


_NS_XLSX = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
            "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}


def ler_xlsx(dados):
    """XLSX -> {nome da aba: [[valores da linha]]} so com a biblioteca padrao (texto ou numero como texto)."""
    z = zipfile.ZipFile(io.BytesIO(dados))
    ss = []
    if "xl/sharedStrings.xml" in z.namelist():
        ss = ["".join(t.itertext()) for t in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", _NS_XLSX)]
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    abas = {}
    for sh in ET.fromstring(z.read("xl/workbook.xml")).find("m:sheets", _NS_XLSX):
        alvo = rels[sh.get(f"{{{_NS_XLSX['r']}}}id")].lstrip("/")
        alvo = alvo if alvo.startswith("xl/") else f"xl/{alvo}"
        linhas = []
        for r in ET.fromstring(z.read(alvo)).find("m:sheetData", _NS_XLSX):
            vals = []
            for c in r:
                v = c.find("m:v", _NS_XLSX)
                if v is None:
                    t = c.find("m:is", _NS_XLSX)
                    vals.append("".join(t.itertext()) if t is not None else "")
                else:
                    vals.append(ss[int(v.text)] if c.get("t") == "s" else v.text)
            linhas.append(vals)
        abas[sh.get("name")] = linhas
    return abas


def reidratar_datas(obj, chaves=("t", "nascer", "por", "atualizado")):
    """Datas que viraram texto ISO ao passar pelo disco (app/cache.py) voltam a ser datetime, nas chaves dadas."""
    if isinstance(obj, list):
        return [reidratar_datas(x, chaves) for x in obj]
    if isinstance(obj, dict):
        saida = {}
        for k, v in obj.items():
            if k in chaves and isinstance(v, str) and len(v) >= 16 and v[4] == "-" and "T" in v:
                try:
                    v = datetime.fromisoformat(v)
                except ValueError:
                    pass
            saida[k] = reidratar_datas(v, chaves)
        return saida
    return obj
