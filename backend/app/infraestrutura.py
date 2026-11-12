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
import math
import re
import urllib.parse
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import ambiente, config, local
from .config import (AMARELO, ANA_CACHE_S, VIAS_CACHE_S, VIAS_NOVAS_H, VIAS_NOVAS_MIN, VIAS_RAIO_KM, ANP_ALTA_PCT, ANP_PAGINA, ANP_SEMANAS, IPCA_MESES, OSM_CACHE_S, OSM_RAIO_M, ANA_MEDICAO_VELHA_DIAS, ANA_RAIO_KM, ANA_VOLUME_BAIXO_PCT, INFRA_CACHE_S,
                     JANELAS, ONS_CARGA_QUEDA, ONS_CARGA_QUEDA_H, ONS_CARGA_RAZAO, ONS_EAR_BAIXA_PCT, ONS_EAR_CACHE_S,
                     ONS_PARADO_H, VERDE, VERMELHO)
from .util import dist_km, get_json, http_get, ler_xlsx, norm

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


# --- combustivel (ANP, levantamento semanal de precos) ------------------------------------------
PRODUTOS_ANP = [("GASOLINA COMUM", "Gasolina comum", True), ("OLEO DIESEL S10", "Diesel S10", True),
                ("ETANOL HIDRATADO", "Etanol", False), ("GLP", "Botijão de gás (13 kg)", True)]  # (ANP, nome, entra no alerta)
_RESUMO = re.compile(r'href="([^"]+resumo_semanal_lpc_(\d{4})_(\d{2})_(\d{2})-(\d{4})_(\d{2})_(\d{2})\.xlsx)"')


def _excel_data(v):
    try:
        return (datetime(1899, 12, 30) + timedelta(days=int(float(v)))).date().isoformat()
    except (TypeError, ValueError):
        return None


def _resumos():
    """Links dos ANP_SEMANAS resumos semanais mais recentes (o nome do arquivo muda toda semana: lido da pagina)."""
    html = _guardado(("anp", "pagina"), 86400, lambda: http_get(ANP_PAGINA).decode("utf-8", "replace"))
    links = {m.group(1): f"{m.group(5)}-{m.group(6)}-{m.group(7)}" for m in _RESUMO.finditer(html)}
    return sorted(links.items(), key=lambda kv: kv[1], reverse=True)[:ANP_SEMANAS]


def _tabela_anp(linhas, chaves):
    """Linhas de uma aba -> {(chaves normalizadas..., produto): (preco medio, postos, data final)}."""
    cab = next((i for i, l in enumerate(linhas) if "PRODUTO" in l), None)
    if cab is None:
        return {}
    h = linhas[cab]
    col = {nome: h.index(nome) for nome in h}
    saida = {}
    for l in linhas[cab + 1:]:
        try:
            k = tuple(norm(l[col[c]]).upper() for c in chaves) + (norm(l[col["PRODUTO"]]).upper(),)
            saida[k] = (float(l[col["PREÇO MÉDIO REVENDA"]]), int(float(l[col["NÚMERO DE POSTOS PESQUISADOS"]])),
                        _excel_data(l[col["DATA FINAL"]]))
        except (KeyError, IndexError, ValueError):
            continue
    return saida


def _semana(url):
    def ler():
        abas = ler_xlsx(http_get(url))
        return {"mun": _tabela_anp(abas.get("MUNICIPIOS", []), ("ESTADO", "MUNICÍPIO")),
                "uf": _tabela_anp(abas.get("ESTADOS", []), ("ESTADOS",))}
    return _guardado(("anp", url), 7 * 86400, ler)  # o arquivo de uma semana nao muda


def combustivel(lat, lon, janela="24h"):
    m = local.municipio(lat, lon)
    if not m:
        return {"cobertura": False}
    mu = local.nome_municipio(m["codigo"])
    uf, cidade = norm(mu["uf_nome"]).upper(), norm(mu["nome"]).upper()
    semanas = [(fim, _semana(url)) for url, fim in _resumos()]
    if not semanas:
        raise RuntimeError("ANP sem resumo semanal na página")
    ultima = semanas[0][1]
    no_mun = any((uf, cidade, p) in ultima["mun"] for p, _, _ in PRODUTOS_ANP)
    chave = (lambda p: (uf, cidade, p)) if no_mun else (lambda p: (uf, p))
    tab = "mun" if no_mun else "uf"
    produtos = []
    for p, nome, alerta in PRODUTOS_ANP:
        serie = [{"semana": fim, "preco": s[tab][chave(p)][0], "postos": s[tab][chave(p)][1]}
                 for fim, s in semanas if chave(p) in s[tab]]
        if not serie:
            continue
        # a pagina da ANP lista ~4 semanas: a variacao cobre o que existir (minimo 2 semanas entre a primeira e a ultima)
        atual, antes = serie[0], serie[-1] if len(serie) >= 3 else None
        produtos.append({"nome": nome, "unidade": "R$/13 kg" if p == "GLP" else "R$/l", "preco": round(atual["preco"], 2),
                         "postos": atual["postos"], "alerta": alerta, "preco_antes": antes and round(antes["preco"], 2),
                         "variacao_pct": round(100 * (atual["preco"] / antes["preco"] - 1), 1) if antes else None,
                         "semanas": len(serie) - 1 if antes else None, "serie": list(reversed(serie))})
    return {"cobertura": True, "escala": "municipio" if no_mun else "estado",
            "lugar": f"{mu['nome']} ({mu['uf']})" if no_mun else mu["uf_nome"], "semana": semanas[0][0], "produtos": produtos}


def motivos_combustivel(c):
    if not c or not c.get("cobertura"):
        return []
    altas = [p for p in c["produtos"] if p["alerta"] and (p["variacao_pct"] or 0) >= ANP_ALTA_PCT]
    return [(AMARELO, f"{p['nome'].lower()} +{p['variacao_pct']:.0f}% em {p['semanas']} semanas em {c['lugar']} "
                      "(pressão no abastecimento, ANP)") for p in altas]


# --- alimentos (IBGE, IPCA "alimentacao no domicilio") -------------------------------------------
SIDRA = "https://apisidra.ibge.gov.br/values/t/7060/{nivel}/{codigo}/v/63,2265/p/last%20{n}/c315/7171"
AREA_IPCA = {"PA": ("n7", "1501"), "CE": ("n7", "2301"), "PE": ("n7", "2601"), "BA": ("n7", "2901"), "MG": ("n7", "3101"),
             "ES": ("n7", "3201"), "RJ": ("n7", "3301"), "SP": ("n7", "3501"), "PR": ("n7", "4101"), "RS": ("n7", "4301"),
             "AC": ("n6", "1200401"), "MA": ("n6", "2111300"), "SE": ("n6", "2800308"), "MS": ("n6", "5002704"),
             "GO": ("n6", "5208707"), "DF": ("n6", "5300108")}  # areas medidas pelo IPCA; demais UFs: Brasil


def alimentos(lat, lon, janela="24h"):
    uf = local.uf(lat, lon)
    if not uf:
        return {"cobertura": False}
    nivel, codigo = AREA_IPCA.get(uf, ("n1", "all"))
    url = SIDRA.format(nivel=nivel, codigo=codigo, n=IPCA_MESES)
    linhas = _guardado(("sidra", url), 6 * 3600, lambda: get_json(url))[1:]
    meses, acum, area = {}, None, None
    for r in linhas:
        try:
            v = float(r["V"])
        except (KeyError, ValueError):
            continue
        area = r.get("D1N")
        if r.get("D2C") == "63":
            meses[r["D3C"]] = {"mes": r["D3C"], "nome": r["D3N"], "variacao": v}
        elif r.get("D2C") == "2265":
            acum = (r["D3C"], v)
    serie = [meses[k] for k in sorted(meses)]
    if not serie:
        raise RuntimeError("IBGE sem dados do IPCA")
    acum_12 = next((v for k, v in [acum] if acum and k == serie[-1]["mes"]), None) if acum else None
    return {"cobertura": True, "area": area, "propria": nivel != "n1", "meses": serie,
            "ultimo": serie[-1], "acumulado_12m": acum_12}


# --- servicos perto de voce (OpenStreetMap / Overpass, global) -----------------------------------
OVERPASS = ("https://overpass-api.de/api/interpreter?data={q}", "https://overpass.kumi.systems/api/interpreter?data={q}")
OVERPASS_TIMEOUT_S = 60  # servidor publico lento (36 s em 11/2026): consulta em thread, fora do card, cache de 1 dia
TIPOS_OSM = [("supermercado", '["shop"="supermarket"]'), ("farmacia", '["amenity"="pharmacy"]'),
             ("posto", '["amenity"="fuel"]'), ("hospital", '["amenity"="hospital"]')]


_buscando = set()  # areas com consulta ao Overpass em andamento (thread)


def servicos_ponto(lat, lon):
    """Rota propria e sem espera: o Overpass leva dezenas de segundos (o nginx corta em 60 s). Sem cache, dispara a
    consulta numa thread e responde `pendente`; o painel pergunta de novo em seguida. Falha fica 10 min no cache."""
    vazio = {"raio_km": OSM_RAIO_M / 1000, "contagem": {}, "proximos": {}, "erro": None, "pendente": False}
    if not local.pais(lat, lon) and not local.regiao(lat, lon):
        return vazio
    area = (round(lat, 2), round(lon, 2))
    with _trava:
        c = _cache.get(("osm", *area))
        if c and time.monotonic() < c[0]:
            return {**vazio, **c[1]}
        if area in _buscando:
            return {**vazio, "pendente": True}
        _buscando.add(area)

    def buscar():
        try:
            r, ttl = {**servicos(lat, lon), "erro": None}, OSM_CACHE_S
        except Exception as e:
            r, ttl = {"erro": f"OpenStreetMap indisponível ({type(e).__name__})"}, 600
        with _trava:
            _cache[("osm", *area)] = (time.monotonic() + ttl, r)
            _buscando.discard(area)
    threading.Thread(target=buscar, name="osm", daemon=True).start()
    return {**vazio, "pendente": True}


def servicos(lat, lon, janela="24h"):
    la, lo = round(lat, 2), round(lon, 2)  # area arredondada (~1 km): a posicao exata nao sai do servidor
    q = "[out:json][timeout:25];(" + "".join(f"nwr{f}(around:{OSM_RAIO_M},{la},{lo});" for _, f in TIPOS_OSM) + ");out center tags;"
    erro, d = None, None
    for base in OVERPASS:
        try:
            d = get_json(base.format(q=urllib.parse.quote(q)), OVERPASS_TIMEOUT_S)
            break
        except Exception as e:
            erro = e
    if d is None:
        raise erro
    por = {t: [] for t, _ in TIPOS_OSM}
    for e in d.get("elements") or []:
        tags = e.get("tags") or {}
        tipo = next((t for t, f in TIPOS_OSM if all(tags.get(k) == v for k, v in re.findall(r'"(\w+)"="(\w+)"', f))), None)
        c = e.get("center") or e
        if not tipo or not isinstance(c.get("lat"), (int, float)):
            continue
        por[tipo].append({"nome": tags.get("name") or tags.get("brand"), "km": round(dist_km(lat, lon, c["lat"], c["lon"]), 1),
                          "lat": round(c["lat"], 5), "lon": round(c["lon"], 5), "horario": tags.get("opening_hours")})
    for t in por:
        por[t].sort(key=lambda x: x["km"])
    return {"raio_km": OSM_RAIO_M / 1000, "contagem": {t: len(v) for t, v in por.items()},
            "proximos": {t: v[:5] for t, v in por.items()}}


# --- vias (TomTom Traffic Incidents, global, chave gratuita) -------------------------------------
TOMTOM = "https://api.tomtom.com/traffic/services/5/incidentDetails?{q}"
CAMPOS_TOMTOM = ("{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,events{description},"
                 "startTime,from,to,length,delay,roadNumbers}}}")
TIPOS_VIA = {0: "desconhecido", 1: "acidente", 2: "neblina", 3: "condição perigosa", 4: "chuva", 5: "gelo", 6: "congestionamento",
             7: "faixa interditada", 8: "via interditada", 9: "obras", 10: "vento", 11: "alagamento", 14: "veículo quebrado"}


def _pontos(geo):
    c = (geo or {}).get("coordinates") or []
    return [c] if (geo or {}).get("type") == "Point" else c


def vias(lat, lon, janela="24h"):
    if not config.TOMTOM_KEY:
        return {"ativo": False}
    la, lo = round(lat, 2), round(lon, 2)  # caixa em volta do ponto arredondado (~1 km)
    d = VIAS_RAIO_KM / 111
    dlo = d / max(0.2, math.cos(math.radians(la)))
    q = urllib.parse.urlencode({"key": config.TOMTOM_KEY, "bbox": f"{lo - dlo:.3f},{la - d:.3f},{lo + dlo:.3f},{la + d:.3f}",
                                "fields": CAMPOS_TOMTOM, "language": "pt-PT", "timeValidityFilter": "present"})
    bruto = _guardado(("vias", la, lo), VIAS_CACHE_S, lambda: get_json(TOMTOM.format(q=q)))
    agora = _agora()
    lista = []
    for i in bruto.get("incidents") or []:
        p, pts = i.get("properties") or {}, _pontos(i.get("geometry"))
        pts = [(y, x) for x, y in pts if isinstance(x, (int, float)) and isinstance(y, (int, float))]
        if not pts:
            continue
        km = min(dist_km(lat, lon, y, x) for y, x in pts)
        if km > VIAS_RAIO_KM:
            continue
        cat = p.get("iconCategory")
        inicio = p.get("startTime")
        horas = (agora - _t(inicio)).total_seconds() / 3600 if inicio else None
        passo = max(1, len(pts) // 30)
        lista.append({"tipo": TIPOS_VIA.get(cat, "outro"), "categoria": cat,
                      "descricao": next((e.get("description") for e in p.get("events") or [] if e.get("description")), None),
                      "de": p.get("from"), "para": p.get("to"), "vias": p.get("roadNumbers") or [], "atraso_s": p.get("delay"),
                      "gravidade": p.get("magnitudeOfDelay"), "inicio": inicio, "horas": round(horas, 1) if horas is not None else None,
                      "nova": cat == 8 and horas is not None and horas <= VIAS_NOVAS_H, "km": round(km, 1),
                      "linha": [[round(y, 5), round(x, 5)] for y, x in pts[::passo]]})
    # a mesma ocorrencia vem uma vez por sentido (de A para B e de B para A): junta numa so
    unicos = {}
    for x in lista:
        k = (x["categoria"], frozenset((x["de"] or "", x["para"] or "")))
        if k in unicos and x["de"]:
            u = unicos[k]
            u["dois_sentidos"] = True
            u["km"] = min(u["km"], x["km"])
            u["nova"] = u["nova"] or x["nova"]
        else:
            unicos[k] = {**x, "dois_sentidos": False}
    lista = list(unicos.values())
    prioridade = lambda x: (0 if x["categoria"] == 11 else 1 if x["nova"] else 2 if x["categoria"] == 1 else 3, x["km"])
    lista.sort(key=prioridade)
    por = {}
    for x in lista:
        por[x["tipo"]] = por.get(x["tipo"], 0) + 1
    return {"ativo": True, "raio_km": VIAS_RAIO_KM, "total": len(lista), "por_tipo": por,
            "interdicoes_novas": sum(1 for x in lista if x["nova"]), "alagamentos": sum(1 for x in lista if x["categoria"] == 11),
            "lista": lista[:40]}


def motivos_vias(v):
    if not v or not v.get("ativo"):
        return []
    saida = []
    alag = [x for x in v["lista"] if x["categoria"] == 11]
    if alag:
        saida.append((AMARELO, f"alagamento reportado a {alag[0]['km']:.0f} km ({alag[0]['de'] or 'via'}; TomTom)"))
    if v["interdicoes_novas"] >= VIAS_NOVAS_MIN:
        saida.append((AMARELO, f"{v['interdicoes_novas']} vias interditadas nas últimas {VIAS_NOVAS_H} h a até {v['raio_km']} km (TomTom)"))
    return saida


# --- card ----------------------------------------------------------------------------------------
def avaliar(r):
    return ambiente.consolidar(motivos_energia(r.get("energia")) + motivos_agua(r.get("agua"))
                               + motivos_combustivel(r.get("combustivel")) + motivos_vias(r.get("vias")))


BLOCOS = {"energia": energia, "agua": agua, "combustivel": combustivel, "alimentos": alimentos, "vias": vias}


def para_ponto(lat, lon, janela="24h"):
    return ambiente.consultar("infra", lat, lon, janela, BLOCOS, avaliar, opcionais=("vias",))


def resumo(r):
    partes = []
    e, a = r.get("energia"), r.get("agua")
    if e and e.get("cobertura") and e.get("razao_pct") is not None:
        partes.append(f"energia {e['area']} {e['razao_pct']}% da programada" if e.get("queda") else f"energia {e['area']} normal")
    if a and a.get("cobertura") and a.get("agregado_pct") is not None:
        partes.append(f"reservatórios {a['agregado_pct']:.0f}%")
    c = r.get("combustivel")
    gas = next((p for p in (c or {}).get("produtos", []) if p["nome"] == "Gasolina comum"), None)
    if gas:
        partes.append(f"gasolina R$ {gas['preco']:.2f}".replace(".", ","))
    if e is not None and not e.get("cobertura"):
        partes.append("energia e água: fontes só cobrem o Brasil")
    return " · ".join(partes)
