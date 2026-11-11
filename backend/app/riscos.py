"""Riscos naturais no ponto do usuario (AGENTS.md): sismos, focos de incendio e rios/cheias (app/ambiente.py) e
desastres do GDACS pela proximidade. Cada evento do GDACS traz ponto e retangulo da area afetada: conta como perto
se o usuario esta dentro da area (secas, cheias extensas) ou a ate RISCOS_GDACS_KM do ponto."""
from datetime import datetime, timezone

from . import ambiente, local
from .config import AMARELO, RISCOS_GDACS_KM, RISCOS_MUNDO_LENTOS, VERMELHO
from .util import dist_km, http_get, ler_feed, link_seguro

GDACS = "https://www.gdacs.org/xml/rss.xml"
TIPOS = {"EQ": "Terremoto", "TC": "Ciclone tropical", "FL": "Inundação", "VO": "Vulcão", "DR": "Seca", "WF": "Incêndio florestal",
         "TS": "Tsunami"}
CORES = {"red": "VERMELHO", "orange": "LARANJA", "green": "VERDE"}


def _ponto(texto):
    try:
        la, lo = map(float, (texto or "").split()[:2])
        return la, lo
    except ValueError:
        return None


def _na_caixa(lat, lon, texto):
    """bbox do GDACS: "lon_min lon_max lat_min lat_max"."""
    try:
        o, l, s, n = map(float, (texto or "").split()[:4])
        return o <= lon <= l and s <= lat <= n
    except ValueError:
        return False


def _caixa(texto):
    try:
        o, l, s, n = map(float, (texto or "").split()[:4])
        return [o, l, s, n]
    except ValueError:
        return None


def paises_curto(texto, maximo=3):
    """"A, B, C, D, E" -> "A, B, C +2" (secas do GDACS chegam a citar dezenas de paises)."""
    nomes = [p.strip() for p in (texto or "").split(",") if p.strip()]
    return ", ".join(nomes[:maximo]) + (f" +{len(nomes) - maximo}" if len(nomes) > maximo else "")


def desastres(lat, lon, janela="24h"):
    pais = local.pais(lat, lon) or {}
    perto, mundo = [], []
    for it in ler_feed(http_get(GDACS)):
        x = it["extra"]
        cor = (x.get("alertlevel") or "").lower()
        p = _ponto(x.get("point"))
        if not p:
            continue
        km = round(dist_km(lat, lon, *p))
        na_area = _na_caixa(lat, lon, x.get("bbox"))
        codigo = x.get("eventtype", "")
        e = {"titulo": it["titulo"], "codigo": codigo, "tipo": TIPOS.get(codigo, codigo), "alerta": CORES.get(cor, cor),
             "grau": {"green": 0, "orange": 1, "red": 2}.get(cor, 0), "km": km, "na_area": na_area,
             "seu_pais": bool(pais.get("codigo3")) and (x.get("iso3") or "").upper() == pais["codigo3"],
             "pais": paises_curto(x.get("country")), "link": link_seguro(it["link"]) or None,
             "lat": p[0], "lon": p[1], "caixa": _caixa(x.get("bbox")),
             "data": it["data"].isoformat() if it["data"] else None}
        if na_area or km <= RISCOS_GDACS_KM:
            perto.append(e)
        elif cor in ("orange", "red") and (codigo not in RISCOS_MUNDO_LENTOS or e["seu_pais"]):
            mundo.append(e)  # seca longe nao e contexto util; no seu pais, sim
    perto.sort(key=lambda e: (-e["grau"], e["km"]))
    mundo.sort(key=lambda e: (-e["grau"], not e["seu_pais"], e["km"]))
    return {"perto": perto, "mundo": mundo[:8], "mundo_total": len(mundo), "atualizado": datetime.now(timezone.utc).isoformat()}


def motivos_desastres(d):
    saida = []
    for e in (d or {}).get("perto", []):
        onde = "você está na área do evento" if e["na_area"] else f"a {e['km']} km"
        if e["grau"] == 2:
            saida.append((VERMELHO, f"alerta vermelho do GDACS: {e['tipo'].lower()} ({onde})"))
        elif e["grau"] == 1:
            saida.append((AMARELO, f"alerta laranja do GDACS: {e['tipo'].lower()} ({onde})"))
    return saida


def avaliar(r):
    return ambiente.consolidar(ambiente.motivos_sismos(r.get("sismos")) + ambiente.motivos_fogo(r.get("fogo"))
                               + ambiente.motivos_rios(r.get("rios")) + motivos_desastres(r.get("desastres")))


BLOCOS = {"sismos": lambda la, lo, j: ambiente.sismos(la, lo), "fogo": lambda la, lo, j: ambiente.fogo(la, lo),
          "rios": lambda la, lo, j: ambiente.rios(la, lo), "desastres": desastres}


def para_ponto(lat, lon, janela="24h"):
    return ambiente.consultar("riscos", lat, lon, janela, BLOCOS, avaliar, opcionais=("fogo",))


def resumo(r):
    partes = []
    s = r.get("sismos")
    if s is not None:
        recentes = sum(1 for x in s if x["horas"] <= 24)
        partes.append(f"{recentes} sismo(s) em 24 h")
    f = r.get("fogo")
    if f and f.get("ativo"):
        n = len(f.get("incendios") or [])
        partes.append(f"{n} incêndio(s) a até 25 km" if n else "nenhum incêndio a até 25 km")
    d = r.get("desastres")
    if d is not None:
        sev = [e for e in d["perto"] if e["grau"] >= 1]
        partes.append(f"{len(sev)} alerta(s) GDACS perto de você" if sev else "nenhum alerta GDACS perto de você")
    return " · ".join(partes) or "Sem dados de riscos naturais para este ponto"
