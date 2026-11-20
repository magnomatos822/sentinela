"""Tempestade se aproximando, com ou sem raios: junta as tres visoes num retrato so para o ponto.

- raios (app/raios.py, GOES-19 GLM): tempestade eletrica, observacao a cada 20 s;
- nuvem (app/nuvens.py, GOES-19 ABI infravermelho): nuvem de tempestade com ou sem raio, chuva estimada pelo topo;
- chao (app/estacoes.py, METAR e Cemaden): o que se mede agora na regiao (rajada, chuva da hora, trovoada).

Celula de nuvem que cobre uma celula de raios e a mesma tempestade (fica a de raios, com o topo e a chuva estimada).
Nivel: raios e chao podem chegar a Perigo (medicao); a nuvem sozinha para em Alerta e sobe a Perigo so quando uma
estacao dentro dela mede Alerta ou mais (rajada >= 60 km/h ou chuva >= 30 mm/h) e ela chega em ate 30 min.
"""
import time
from datetime import datetime, timezone

from . import estacoes, nuvens, raios
from .config import (ALAG_EFEITO_KM, AMARELO, ESTACOES_CONFIRMA_KM, LARANJA, RAIOS_ETA_MIN, VERDE, VERMELHO)
from .util import dist_km

FONTES = "GOES-19 (raios GLM e infravermelho ABI, NOAA) · METAR · Cemaden"


def _iso(t):
    return datetime.fromtimestamp(t, timezone.utc).isoformat() if t else None


def _celula_nuvem(c):
    return {"id": c["id"], "lat": round(c["lat"], 3), "lon": round(c["lon"], 3), "raio_km": round(c["raio_km"], 1),
            "raios_10min": 0, "taxa": 0, "intensidade": c["intensidade"], "salto": c["crescendo"],
            "vel_kmh": round(c["vel_kmh"]) if c["vel_kmh"] is not None else None,
            "rumo": round(c["rumo"]) if c["rumo"] is not None else None, "trilha": c["trilha"], **c["chegada"],
            "com_raios": False, "tb_min": c["tb_min"], "chuva_mmh": c["chuva_mmh"], "observado": _iso(c["observado"])}


def juntar(r, nv):
    """Celulas de raios (com o topo da nuvem que as cobre) + celulas so de nuvem; as que chegam primeiro na frente."""
    nuv = list(nv.get("celulas") or [])
    saida = []
    for c in r.get("celulas") or []:
        dentro = next((n for n in nuv if dist_km(c["lat"], c["lon"], n["lat"], n["lon"]) <= n["raio_km"] + 15), None)
        c = {**c, "com_raios": True, "observado": r.get("observado"), "tb_min": dentro["tb_min"] if dentro else None,
             "chuva_mmh": dentro["chuva_mmh"] if dentro else None}
        saida.append(c)
    usadas = {id(n) for c in r.get("celulas") or [] for n in nuv if dist_km(c["lat"], c["lon"], n["lat"], n["lon"]) <= n["raio_km"] + 15}
    saida += [_celula_nuvem(n) for n in nuv if id(n) not in usadas]
    return sorted(saida, key=lambda c: (not c["chega"], c["eta_min"] if c["eta_min"] is not None else 999, c["dist_km"]))


def confirmar(celulas, lista_est):
    """Marca em cada celula as estacoes dentro dela (ate a borda + 30 km) que medem algo agora."""
    for c in celulas:
        c["confirmada"] = [{"nome": e["nome"], "texto": e["texto"], "nivel": e["nivel"]} for e in lista_est
                           if e["texto"] and dist_km(c["lat"], c["lon"], e["lat"], e["lon"]) <= c["raio_km"] + ESTACOES_CONFIRMA_KM]
    return celulas


def motivos_terra(celulas, lista_est):
    """Motivos medidos: estacao perto do ponto (ate 30 km) e celula confirmada em terra chegando."""
    m = []
    for e in lista_est:
        if e["nivel"] and e["km"] <= ESTACOES_CONFIRMA_KM:
            m.append((e["nivel"], f"{e['texto']} medido a {e['km']:.0f} km ({e['nome']}, {e['fonte']})"))
    for c in celulas:
        forte = max((x["nivel"] for x in c.get("confirmada") or []), default=0)
        if c["chega"] and c["eta_min"] is not None and c["eta_min"] <= RAIOS_ETA_MIN[1] and forte >= LARANJA:
            quem = c["confirmada"][0]
            m.append((VERMELHO, f"tempestade chega em ~{c['eta_min']} min e já mede {quem['texto']} em {quem['nome']}"))
    return m


def efeitos_nuvem(c, previsao_hora, ponto, agora):
    """O que a tempestade sem raios pode trazer (a de raios ja vem com os efeitos de raios.para_ponto)."""
    ef = []
    if c.get("chuva_mmh"):
        ef.append(f"Chuva estimada pelo topo da nuvem: ~{c['chuva_mmh']:.0f} mm/h (estimativa do satélite, não medição).")
    if previsao_hora:
        h = previsao_hora(agora + 60 * (c["eta_min"] or 0))
        if h and (h.get("rajada") or 0) >= 40:
            ef.append(f"Rajadas de até {h['rajada']:.0f} km/h previstas para a chegada (Open-Meteo): galhos, placas e fios.")
    try:
        from . import alagamentos
        frase = alagamentos.efeito(ponto[0], ponto[1], ALAG_EFEITO_KM)
    except Exception:
        frase = None
    if frase:
        ef.append(frase)
    ef.append("Chuva forte e vento: evite ruas baixas, passagens sob viadutos e água corrente; não atravesse rua alagada.")
    return ef


def ativo():
    """Ha tempestade a vigiar (raios em modo ativo ou nuvem de tempestade no ultimo quadro)?"""
    q = nuvens.nuvens.recentes()
    return raios.vigia.ativo() or bool(q and q[-1][1])


def para_ponto(lat, lon, previsao_hora=None, agora=None, r=None, nv=None, est=None):
    agora = agora or time.time()
    r = r or raios.para_ponto(lat, lon, previsao_hora=previsao_hora)
    if not r.get("cobertura"):
        return {**r, "estacoes": [], "nota": "Fonte não cobre sua região: os satélites usados (GOES-19) veem só as Américas."}
    nv = nv or nuvens.para_ponto(lat, lon, agora=agora)
    est = est or estacoes.para_ponto(lat, lon, agora=agora)
    lista_est = est.get("lista") or []
    celulas = confirmar(juntar(r, nv), lista_est)
    motivos = [(r["nivel"] or VERDE, m) for m in r.get("motivos") or []] + [(nv.get("nivel") or VERDE, m) for m in nv.get("motivos") or []]
    motivos += motivos_terra(celulas, lista_est)
    motivos.sort(key=lambda m: -m[0])
    nivel = max([r.get("nivel") or VERDE, nv.get("nivel") or VERDE] + [n for n, _ in motivos])
    efeitos = list(r.get("efeitos") or [])
    chegando = next((c for c in celulas if c["chega"]), None)
    if chegando and not chegando["com_raios"] and not efeitos:
        efeitos = efeitos_nuvem(chegando, previsao_hora, (round(lat, 2), round(lon, 2)), agora)
    return {**r, "ativo": bool(r.get("ativo")) or bool(nv.get("celulas")), "celulas": celulas[:8],
            "nivel": nivel, "motivos": [t for _, t in motivos], "efeitos": efeitos, "fonte": FONTES,
            "estacoes": [{**{k: e[k] for k in ("fonte", "nome", "km", "rajada_kmh", "chuva_1h", "texto", "nivel")},
                          "lat": round(e["lat"], 3), "lon": round(e["lon"], 3), "t": _iso(e["t"]), "aprox": bool(e.get("aprox"))}
                         for e in lista_est],
            "nuvem_observado": _iso(nv.get("observado")), "nuvem_atraso_s": nv.get("atraso_s"),
            "erro": "; ".join(x for x in [r.get("erro"), nv.get("erro"), *est.get("erros", [])] if x) or None,
            "nota": "Tempestades com raios (GLM, a cada 20 s) e nuvens de tempestade pelo infravermelho (a cada 10 min, "
                    "chuva estimada pelo topo). Estações em terra confirmam."}
