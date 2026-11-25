"""Riscos naturais no ponto do usuario (AGENTS.md): sismos, focos de incendio e rios/cheias (app/ambiente.py) e
desastres do GDACS pela proximidade. Cada evento do GDACS traz ponto e retangulo da area afetada: conta como perto
se o usuario esta dentro da area (secas, cheias extensas) ou a ate RISCOS_GDACS_KM do ponto.
Chuva observada: estacoes do Cemaden no municipio do usuario (codigo IBGE; so Brasil)."""
import re
from datetime import datetime, timedelta, timezone

from . import ambiente, cache, local, observatorio
from .config import (AMARELO, LARANJA, CHUVA_CACHE_S, CHUVA_CEMADEN_MM, CHUVA_ESTACAO_ATIVA_H, RISCOS_GDACS_KM,
                     RISCOS_MUNDO_LENTOS, RISCOS_VULCAO_CACHE_S, RISCOS_VULCAO_KM, VERMELHO)
from .util import dist_km, get_json, http_get, ler_feed, link_seguro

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
        if e["grau"] == 2:   # as cores do proprio GDACS: laranja -> Alerta, vermelho -> Perigo
            saida.append((VERMELHO, f"alerta vermelho do GDACS: {e['tipo'].lower()} ({onde})"))
        elif e["grau"] == 1:
            saida.append((LARANJA, f"alerta laranja do GDACS: {e['tipo'].lower()} ({onde})"))
    return saida


# --- vulcoes (relatorio semanal Smithsonian/USGS) ---------------------------------------------------
GVP = "https://volcano.si.edu/news/WeeklyVolcanoRSS.xml"
GVP_VULCAO = "https://volcano.si.edu/volcano.cfm?vn={vnum}"
_TITULO_GVP = re.compile(r"^(?P<nome>.+?) \((?P<pais>[^)]*)\) - Report for (?P<periodo>.+?) - (?P<status>.+)$")
STATUS_GVP = {"New Unrest": "Nova agitação", "New Eruptive Activity": "Nova atividade eruptiva",
              "Continuing Eruptive Activity": "Atividade eruptiva contínua", "Other Observations": "Outras observações"}


def _vulcoes_semana():
    """Todos os vulcoes do relatorio da semana (global, uma so consulta; a posicao do usuario nao sai do servidor)."""
    def buscar():
        lista = []
        for it in ler_feed(http_get(GVP)):
            x = it["extra"]
            p = _ponto(x.get("point"))
            if not p:
                continue
            m = _TITULO_GVP.match(it["titulo"])
            vnum = (re.search(r"#vn_(\d+)", x.get("guid") or "") or [None, None])[1]
            lista.append({"nome": m["nome"] if m else it["titulo"], "pais": m["pais"] if m else "", "lat": p[0], "lon": p[1],
                          "periodo": m["periodo"] if m else "", "status": STATUS_GVP.get(m["status"], m["status"]) if m else "",
                          "link": link_seguro(GVP_VULCAO.format(vnum=vnum) if vnum else it["link"]) or None})
        return lista
    return cache.obter(("gvp", "semanal"), RISCOS_VULCAO_CACHE_S, buscar)


def vulcoes(lat, lon, janela="24h"):
    """Vulcoes com atividade no relatorio da semana a ate RISCOS_VULCAO_KM do ponto. So contexto: o relatorio nao tem
    escala oficial, entao nao muda nivel (o GDACS laranja/vermelho continua sendo o que sobe)."""
    todos = _vulcoes_semana()
    perto = [{**v, "km": round(dist_km(lat, lon, v["lat"], v["lon"]))} for v in todos]
    perto = sorted((v for v in perto if v["km"] <= RISCOS_VULCAO_KM), key=lambda v: v["km"])
    return {"perto": perto, "total": len(todos), "atualizado": datetime.now(timezone.utc).isoformat()}


# --- chuva observada (Cemaden) -------------------------------------------------------------------
CEMADEN = "https://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf={uf}"
ACUMULADOS = ("1h", "3h", "6h", "12h", "24h", "48h", "72h", "96h")
def _estacoes(uf):
    """Todas as estacoes da UF (a fonte so responde por UF; a posicao do usuario nao sai do servidor)."""
    def buscar():
        lista = get_json(CEMADEN.format(uf=uf))
        if not isinstance(lista, list):
            raise ValueError("resposta do Cemaden fora do formato")
        return lista
    return cache.obter(("cemaden", uf), CHUVA_CACHE_S, buscar)


def _mm(v):
    """Acumulado em mm. "-" = nada acumulado na janela (ex.: acc1hr "-" com acc24hr 3,6)."""
    return round(float(v), 1) if isinstance(v, (int, float)) else 0.0


def _leitura(texto):
    """"11/11/26 22:10" (UTC) -> datetime, ou None."""
    try:
        return datetime.strptime((texto or "").strip(), "%d/%m/%y %H:%M").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def chuva(lat, lon, janela="24h", agora=None):
    m = local.municipio(lat, lon)
    if not m:
        return {"cobertura": False}
    codigo = str(m["codigo"])
    agora = agora or datetime.now(timezone.utc)
    todas = [x for x in _estacoes(local.UF_IBGE[codigo[:2]]) if str(x.get("codibge")) == codigo]
    ativas = []
    for x in todas:
        t = _leitura(x.get("datahoraUltimovalor"))
        if t and timedelta(hours=-1) <= agora - t <= timedelta(hours=CHUVA_ESTACAO_ATIVA_H):
            ativas.append({"nome": (x.get("nomeestacao") or "").strip(), "t": t,
                           "mm": {k: _mm(x.get(f"acc{k}r")) for k in ACUMULADOS}})
    ativas.sort(key=lambda e: (-e["mm"]["24h"], -e["mm"]["72h"]))
    topo72 = max(ativas, key=lambda e: e["mm"]["72h"], default=None)
    return {"cobertura": True, "municipio": codigo,
            "cidade": next(((x.get("cidade") or "").strip() for x in todas if x.get("cidade")), None),
            "estacoes": len(todas), "ativas": len(ativas), "lista": ativas[:8],
            "max_24h": ativas[0]["mm"]["24h"] if ativas else None, "estacao_max": ativas[0]["nome"] if ativas else None,
            "max_72h": topo72["mm"]["72h"] if topo72 else None}


def motivos_chuva(c):
    if not c or not c.get("cobertura") or c.get("max_24h") is None:
        return []
    v = c["max_24h"]
    for nivel, limiar in ((VERMELHO, CHUVA_CEMADEN_MM[1]), (AMARELO, CHUVA_CEMADEN_MM[0])):
        if v >= limiar:
            return [(nivel, f"chuva de {v:.0f} mm em 24 h na estação {c['estacao_max']} (Cemaden)")]
    return []


def motivos_por_bloco(r):
    """Fonte unica dos motivos, por bloco (a mesma chave de BLOCOS); `avaliar` so junta."""
    return {"sismos": ambiente.motivos_sismos(r.get("sismos")), "fogo": ambiente.motivos_fogo(r.get("fogo")),
            "rios": ambiente.motivos_rios(r.get("rios")), "desastres": motivos_desastres(r.get("desastres")),
            "chuva": motivos_chuva(r.get("chuva")), "chuva_municipal": observatorio.motivos_chuva(r.get("chuva_municipal"))}


def avaliar(r):
    return ambiente.consolidar(ambiente.juntar(motivos_por_bloco(r)))


BLOCOS = {"sismos": lambda la, lo, j: ambiente.sismos(la, lo), "fogo": lambda la, lo, j: ambiente.fogo(la, lo),
          "rios": lambda la, lo, j: ambiente.rios(la, lo), "desastres": desastres,
          "chuva": lambda la, lo, j: chuva(la, lo), "vulcoes": vulcoes,
          # fonte municipal (so dentro da cobertura): chuva das estacoes da prefeitura muda o nivel; o resto e contexto
          "chuva_municipal": lambda la, lo, j: observatorio.chuva(la, lo),
          "ocorrencias": lambda la, lo, j: observatorio.ocorrencias(la, lo),
          "recursos": lambda la, lo, j: observatorio.recursos(la, lo)}
OPCIONAIS = ("fogo", "vulcoes", "chuva_municipal", "ocorrencias", "recursos")


def para_ponto(lat, lon, janela="24h"):
    return ambiente.consultar("riscos", lat, lon, janela, BLOCOS, avaliar, opcionais=OPCIONAIS, por_bloco=motivos_por_bloco)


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
    v = r.get("vulcoes")
    if v and v["perto"]:
        partes.append(f"{len(v['perto'])} vulcão(ões) com atividade na semana a até {RISCOS_VULCAO_KM} km")
    c = r.get("chuva")
    if c and c.get("max_24h"):
        partes.append(f"chuva {c['max_24h']:.0f} mm em 24 h (Cemaden)")
    cm = r.get("chuva_municipal")
    if cm and cm.get("max_24h"):
        partes.append(f"chuva {cm['max_24h']:.0f} mm em 24 h (estação municipal)")
    d = r.get("desastres")
    if d is not None:
        sev = [e for e in d["perto"] if e["grau"] >= 1]
        partes.append(f"{len(sev)} alerta(s) GDACS perto de você" if sev else "nenhum alerta GDACS perto de você")
    return " · ".join(partes) or "Sem dados de riscos naturais para este ponto"
