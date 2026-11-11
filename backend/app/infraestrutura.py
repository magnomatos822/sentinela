"""Infraestrutura no ponto do usuario (so Brasil; fora diz "nao cobre sua regiao", AGENTS.md regra 3).

energia: carga verificada x programada do ONS (API publica, pontos de 30 min, ~1 min de atraso) da UF do usuario;
         UFs sem serie propria usam o subsistema. Queda repentina frente a programada = possivel apagao regional
         (apagao de rua nao aparece). Energia armazenada (EAR) diaria do subsistema = risco de racionamento.
agua:    reservatorios monitorados pela ANA (SAR: Nordeste/semiarido, usinas do SIN e Cantareira) a ate ANA_RAIO_KM,
         com % do volume e data da medicao. As camadas inteiras sao baixadas e filtradas aqui pela distancia (a
         posicao do usuario nao sai do servidor); o servico as vezes volta vazio, entao a ultima copia boa de cada
         camada fica em disco ao lado do banco.
"""
import csv
import io
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import ambiente, config, local
from .config import (AMARELO, ANA_CACHE_S, ANA_MEDICAO_VELHA_DIAS, ANA_RAIO_KM, ANA_VOLUME_BAIXO_PCT, INFRA_CACHE_S,
                     JANELAS, ONS_CARGA_QUEDA, ONS_CARGA_QUEDA_H, ONS_CARGA_RAZAO, ONS_EAR_BAIXA_PCT, ONS_EAR_CACHE_S,
                     ONS_PARADO_H, VERDE, VERMELHO)
from .util import dist_km, get_json, http_get

ONS_CARGA = "https://apicarga.ons.org.br/prd/{tipo}?dat_inicio={ini}&dat_fim={fim}&cod_areacarga={area}"
ONS_EAR = "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/ear_subsistema_di/EAR_DIARIO_SUBSISTEMA_{ano}.csv"
ANA_SAR = ("https://www.snirh.gov.br/arcgis/rest/services/IG/SAR/FeatureServer/{camada}/query"
           "?where=1%3D1&outFields=*&returnGeometry=false&f=json")
ANA_CAMADAS = {1: "Nordeste e semiárido", 0: "Usinas do SIN", 3: "Sistema Cantareira"}

# Areas de carga do ONS com serie propria (verificado em 11/2026); as demais UFs usam o subsistema.
UF_COM_CARGA = {"AC", "AM", "AP", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PI", "PR", "RJ", "RO", "RR",
                "RS", "SC", "SP"}
# (codigo da area de carga, id no CSV de EAR, nome)
SUBSISTEMAS = {"SECO": ("SE", "Sudeste/Centro-Oeste"), "S": ("S", "Sul"), "NE": ("NE", "Nordeste"), "N": ("N", "Norte")}
UF_SUBSISTEMA = {**dict.fromkeys(("SP", "MG", "RJ", "ES", "GO", "DF", "MT", "MS", "AC", "RO"), "SECO"),
                 **dict.fromkeys(("PR", "SC", "RS"), "S"),
                 **dict.fromkeys(("BA", "SE", "AL", "PE", "PB", "RN", "CE", "PI"), "NE"),
                 **dict.fromkeys(("PA", "TO", "MA", "AP", "AM", "RR"), "N")}
NOME_UF = {"AC": "Acre", "AL": "Alagoas", "AM": "Amazonas", "AP": "Amapá", "BA": "Bahia", "CE": "Ceará",
           "DF": "Distrito Federal", "ES": "Espírito Santo", "GO": "Goiás", "MA": "Maranhão", "MG": "Minas Gerais",
           "MS": "Mato Grosso do Sul", "MT": "Mato Grosso", "PA": "Pará", "PB": "Paraíba", "PE": "Pernambuco",
           "PI": "Piauí", "PR": "Paraná", "RJ": "Rio de Janeiro", "RN": "Rio Grande do Norte", "RO": "Rondônia",
           "RR": "Roraima", "RS": "Rio Grande do Sul", "SC": "Santa Catarina", "SE": "Sergipe", "SP": "São Paulo",
           "TO": "Tocantins"}

_trava = threading.Lock()
_cache = {}  # chave -> (expira, valor): carga por area, CSV de EAR por ano, camadas do SAR


def _agora():
    return datetime.now(timezone.utc)


def _guardado(chave, ttl, buscar):
    with _trava:
        c = _cache.get(chave)
        if c and time.monotonic() < c[0]:
            return c[1]
    v = buscar()
    with _trava:
        _cache[chave] = (time.monotonic() + ttl, v)
    return v


def _t(iso):
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


# --- energia (ONS) -------------------------------------------------------------------------------
def _carga(tipo, area, ini, fim):
    """[(t UTC, MW)] com valor > 0 (pontos futuros da verificada vem zerados)."""
    campo = "val_cargaglobal" if tipo == "cargaverificada" else "val_cargaglobalprogramada"
    url = ONS_CARGA.format(tipo=tipo, ini=ini, fim=fim, area=area)
    linhas = _guardado(("ons", url), INFRA_CACHE_S, lambda: get_json(url))
    pontos = []
    for x in linhas or []:
        v = x.get(campo)
        if isinstance(v, (int, float)) and v > 0 and x.get("din_referenciautc"):
            pontos.append((_t(x["din_referenciautc"]), float(v)))
    return sorted(pontos)


def queda_carga(razoes):
    """Nivel pela razao verificada/programada: os 2 ultimos pontos abaixo do limiar E uma queda repentina (a razao era
    ao menos ONS_CARGA_QUEDA maior nas ONS_CARGA_QUEDA_H horas anteriores). Erro de previsao lento nao alerta."""
    if len(razoes) < 3:
        return VERDE
    ult = razoes[-2:]
    pior = max(r for _, r in ult)
    antes = [r for t, r in razoes[:-2] if t >= ult[0][0] - timedelta(hours=ONS_CARGA_QUEDA_H)]
    if not antes or max(antes) - pior < ONS_CARGA_QUEDA:
        return VERDE
    return VERMELHO if pior <= ONS_CARGA_RAZAO[1] else AMARELO if pior <= ONS_CARGA_RAZAO[0] else VERDE


def _ear_csv(ano):
    url = ONS_EAR.format(ano=ano)
    texto = _guardado(("ear", ano), ONS_EAR_CACHE_S, lambda: http_get(url).decode("utf-8-sig", "replace"))
    return list(csv.DictReader(io.StringIO(texto), delimiter=";"))


def ear(subsistema, agora):
    """Energia armazenada do subsistema: % mais recente e variacao em 30 dias (pontos percentuais)."""
    linhas = []
    for ano in (agora.year - 1, agora.year) if agora.month == 1 else (agora.year,):
        try:
            linhas += _ear_csv(ano)
        except Exception:
            if ano == agora.year and not linhas:
                raise
    serie = []
    for x in linhas:
        if (x.get("id_subsistema") or "").strip() != subsistema:
            continue
        try:
            serie.append((x["ear_data"][:10], float(x["ear_verif_subsistema_percentual"])))
        except (KeyError, ValueError):
            continue
    if not serie:
        return None
    serie.sort()
    dia, pct = serie[-1]
    alvo = (datetime.fromisoformat(dia) - timedelta(days=30)).date().isoformat()
    antes = [p for d, p in serie if d <= alvo]
    return {"pct": round(pct, 1), "data": dia, "variacao_30d": round(pct - antes[-1], 1) if antes else None}


def energia(lat, lon, janela="24h"):
    uf = local.uf(lat, lon)
    if not uf:
        return {"cobertura": False}
    agora = _agora()
    sub = UF_SUBSISTEMA[uf]
    ear_id, sub_nome = SUBSISTEMAS[sub]
    area = uf if uf in UF_COM_CARGA else sub
    passado_h, futuro_h = JANELAS[janela]
    ini = (agora - timedelta(hours=passado_h, days=1)).date().isoformat()   # dat_* e a data de Brasilia
    fim = (agora + timedelta(days=1)).date().isoformat()
    with ThreadPoolExecutor(3) as ex:
        f_v = ex.submit(_carga, "cargaverificada", area, ini, fim)
        f_p = ex.submit(_carga, "cargaprogramada", area, ini, fim)
        f_e = ex.submit(ear, ear_id, agora)
        verif, prog = f_v.result(), f_p.result()
        try:
            e, erro_ear = f_e.result(), None
        except Exception as ex_e:
            e, erro_ear = None, f"EAR indisponível ({type(ex_e).__name__})"
    if e:
        e = {**e, "subsistema": sub_nome}
    pv, pp = dict(verif), dict(prog)
    de, ate = agora - timedelta(hours=passado_h), agora + timedelta(hours=futuro_h)
    serie = [{"t": t, "verificada": pv.get(t), "programada": pp.get(t)} for t in sorted(set(pv) | set(pp)) if de <= t <= ate]
    razoes = [(t, v / pp[t]) for t, v in verif if pp.get(t)]
    ultimo = verif[-1] if verif else None
    atraso_h = round((agora - ultimo[0]).total_seconds() / 3600, 1) if ultimo else None
    prog_ult = pp.get(ultimo[0]) if ultimo else None
    return {"cobertura": True, "uf": uf, "area": area, "area_nome": NOME_UF[uf] if area == uf else sub_nome,
            "por_subsistema": area != uf, "subsistema": sub_nome,
            "agora_mw": round(ultimo[1]) if ultimo else None, "programada_mw": round(prog_ult) if prog_ult else None,
            "razao_pct": round(100 * ultimo[1] / prog_ult) if prog_ult else None,
            "ultimo": ultimo[0] if ultimo else None, "atraso_h": atraso_h,
            "parado": atraso_h is None or atraso_h > ONS_PARADO_H, "queda": queda_carga(razoes),
            "serie": serie, "ear": e, "erro_ear": erro_ear}


def motivos_energia(e):
    if not e or not e.get("cobertura"):
        return []
    saida = []
    if e.get("queda"):
        saida.append((e["queda"], f"carga de energia ({e['area_nome']}) em {e['razao_pct']}% da programada, queda "
                                  f"repentina: possível apagão regional (ONS)"))
    x = e.get("ear")
    if x and x["pct"] < ONS_EAR_BAIXA_PCT:
        saida.append((AMARELO, f"energia armazenada no subsistema {x['subsistema']} em {x['pct']:.0f}% "
                               "(risco de racionamento, ONS)"))
    return saida


# --- agua (ANA / SAR) ----------------------------------------------------------------------------
def _arquivo_ana():
    return Path(config.DB_PATH).parent / "ana_sar.json"


def _data_br(texto):
    texto = (texto or "").strip()
    for fmt, n in (("%d/%m/%Y", 10), ("%Y-%m-%d", 10)):
        try:
            return datetime.strptime(texto[:n], fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _num(v):
    return float(v) if isinstance(v, (int, float)) else None


def _camada(camada):
    d = get_json(ANA_SAR.format(camada=camada))
    if d.get("error"):
        raise RuntimeError(f"ANA: {d['error'].get('message') or 'erro'}")
    lista = []
    for f in d.get("features") or []:
        a = f.get("attributes") or {}
        la, lo = _num(a.get("SAR_NU_LATITUDE")), _num(a.get("SAR_NU_LONGITUDE"))
        if la is None or lo is None:
            continue
        lista.append({"nome": (a.get("SAR_NM") or "").strip(), "sistema": ANA_CAMADAS[camada], "lat": la, "lon": lo,
                      "municipio": (a.get("SAR_NM_MUNICIPIO") or "").strip() or None,
                      "uf": (a.get("SAR_SG_UF") or "").strip() or None,
                      "capacidade_hm3": _num(a.get("SAR_QT_CAPACIDADE")), "volume_hm3": _num(a.get("SAR_VO_ULTIMA")),
                      "pct": _num(a.get("SAR_PC_VOLUME")), "classe": (a.get("SAR_NM_CLASSE") or "").strip() or None,
                      "data": _data_br(a.get("SAR_DT_ULTIMA_MEDICAO"))})
    return lista


def _ler_copia():
    try:
        return json.loads(_arquivo_ana().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _baixar_reservatorios():
    """{camada: {"em": iso, "lista": [...], "copia": bool}}. Camada que falhar ou vier vazia usa a copia em disco."""
    with ThreadPoolExecutor(len(ANA_CAMADAS)) as ex:
        futuros = {c: ex.submit(_camada, c) for c in ANA_CAMADAS}
    copia, saida, mudou = _ler_copia(), {}, False
    agora = _agora().isoformat()
    for c, f in futuros.items():
        try:
            lista = f.result()
        except Exception:
            lista = []
        if lista:
            saida[str(c)] = {"em": agora, "lista": lista, "copia": False}
            copia[str(c)] = {"em": agora, "lista": lista}
            mudou = True
        elif str(c) in copia:
            saida[str(c)] = {**copia[str(c)], "copia": True}
    if mudou:
        try:
            _arquivo_ana().write_text(json.dumps(copia, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass  # sem disco gravavel: segue so com a memoria
    if not saida:
        raise RuntimeError("ANA sem dados no momento e nenhuma cópia guardada")
    return saida


def agua(lat, lon, janela="24h"):
    if not local.uf(lat, lon):
        return {"cobertura": False}
    camadas = _guardado(("ana",), ANA_CACHE_S, _baixar_reservatorios)
    hoje = _agora().date()
    perto = []
    for c in camadas.values():
        for r in c["lista"]:
            km = dist_km(lat, lon, r["lat"], r["lon"])
            if km > ANA_RAIO_KM:
                continue
            idade = (hoje - datetime.fromisoformat(r["data"]).date()).days if r["data"] else None
            atual = r["pct"] is not None and idade is not None and idade <= ANA_MEDICAO_VELHA_DIAS
            perto.append({**{k: v for k, v in r.items() if k not in ("lat", "lon")}, "km": round(km),
                          "idade_dias": idade, "atual": atual})
    validos = [r for r in perto if r["atual"] and r["capacidade_hm3"]]
    cap = sum(r["capacidade_hm3"] for r in validos)
    agregado = round(sum(r["pct"] * r["capacidade_hm3"] for r in validos) / cap, 1) if cap else None
    perto.sort(key=lambda r: -(r["capacidade_hm3"] or 0))
    principal = next((r for r in perto if r["atual"]), None)
    copias = [c["em"] for c in camadas.values() if c.get("copia")]
    return {"cobertura": True, "raio_km": ANA_RAIO_KM, "total": len(perto), "reservatorios": perto[:12],
            "agregado_pct": agregado, "principal": principal and principal["nome"],
            "desatualizados": sum(1 for r in perto if not r["atual"]), "copia_de": min(copias) if copias else None}


def motivos_agua(a):
    if a and a.get("cobertura") and a.get("agregado_pct") is not None and a["agregado_pct"] < ANA_VOLUME_BAIXO_PCT:
        return [(AMARELO, f"reservatórios a até {a['raio_km']} km com {a['agregado_pct']:.0f}% do volume "
                          "(risco de racionamento de água, ANA)")]
    return []


# --- card ----------------------------------------------------------------------------------------
def avaliar(r):
    return ambiente.consolidar(motivos_energia(r.get("energia")) + motivos_agua(r.get("agua")))


BLOCOS = {"energia": energia, "agua": agua}


def para_ponto(lat, lon, janela="24h"):
    return ambiente.consultar("infra", lat, lon, janela, BLOCOS, avaliar)


def resumo(r):
    partes = []
    e, a = r.get("energia"), r.get("agua")
    if e and e.get("cobertura") and e.get("razao_pct") is not None:
        partes.append(f"energia {e['area']} {e['razao_pct']}% da programada" if e.get("queda") else f"energia {e['area']} normal")
    if a and a.get("cobertura") and a.get("agregado_pct") is not None:
        partes.append(f"reservatórios {a['agregado_pct']:.0f}%")
    if e is not None and not e.get("cobertura"):
        partes.append("energia e água: fontes só cobrem o Brasil")
    return " · ".join(partes)
