"""Infraestrutura no ponto do usuario (so Brasil; fora diz "nao cobre sua regiao", AGENTS.md regra 3).

energia: carga verificada x programada do ONS (API publica, pontos de 30 min, ~1 min de atraso) da UF do usuario;
         UFs sem serie propria usam o subsistema. Queda repentina frente a programada = possivel apagao regional
         (apagao de rua nao aparece). Energia armazenada (EAR) diaria do subsistema = risco de racionamento.
quedas:  registro do ONS de toda interrupcao de carga desde 2007 (rede de operacao, ou so distribuicao acima de
         100 MW por 10 min), por estado e distribuidora, publicado por dia: o que ja caiu no estado, na regiao
         (subsistema) e as falhas que atingiram varios estados. Chega depois da recomposicao; queda no estado do
         usuario = Atencao nas 24 h depois de publicada (decisao do usuario); o resto e contexto.
agua:    reservatorios do Nordeste e semiarido monitorados pela ANA (SAR) a ate ANA_RAIO_KM, com % do volume, data da
         medicao e tendencia de 30 dias. Onde ficam e a capacidade estao em app/dados/reservatorios_ana.json (a camada
         IG/SAR do SNIRH, que trazia isso, esvaziou em 11/2026); o volume diario vem do sarws da ANA, por codigo de
         reservatorio (a posicao do usuario nao sai do servidor). A ultima serie boa de cada reservatorio fica em disco.
         Usinas do SIN e Cantareira ficaram sem fonte aberta funcionando (camada vazia; a lista do SIN no sarws da erro).
"""
import csv
import io
import json
import math
import re
import urllib.parse
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import ambiente, cabos, cache, config, gps, local, radar
from .config import (AMARELO, ANA_CACHE_S, VIAS_CACHE_S, VIAS_NOVAS_H, VIAS_NOVAS_MIN, VIAS_RAIO_KM, ANP_ALTA_PCT, ANP_PAGINA, ANP_SEMANAS, IPCA_MESES, OSM_CACHE_S, OSM_RAIO_M, ANA_MEDICAO_VELHA_DIAS, ANA_RAIO_KM, ANA_TENDENCIA_DIAS, ANA_VOLUME_BAIXO_PCT, INFRA_CACHE_S,
                     JANELAS, ONS_CARGA_QUEDA, ONS_CARGA_QUEDA_H, ONS_CARGA_RAZAO, ONS_EAR_BAIXA_PCT, ONS_EAR_CACHE_S,
                     ONS_PARADO_H, ONS_QUEDAS_ATRASO_H, ONS_QUEDAS_CACHE_S, QUEDAS_ATENCAO_H, QUEDAS_ESTADO_DIAS, QUEDAS_LISTA, QUEDAS_MEDIA_ANOS,
                     QUEDAS_PAIS_DIAS, QUEDAS_REGIAO_DIAS, VERDE, VERMELHO)
from .util import dist_km, get_json, http_get, ler_xlsx, norm

ONS_CARGA = "https://apicarga.ons.org.br/prd/{tipo}?dat_inicio={ini}&dat_fim={fim}&cod_areacarga={area}"
ONS_EAR = "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/ear_subsistema_di/EAR_DIARIO_SUBSISTEMA_{ano}.csv"
ONS_QUEDAS = "https://ons-aws-prod-opendata.s3.amazonaws.com/dataset/interrupcao_carga/INTERRUPCAO_CARGA.csv"
BRASILIA = timezone(timedelta(hours=-3))   # horario do SIPER; o Brasil nao tem horario de verao desde 2019
# So responde em http (o https do sarws falha no TLS desde pelo menos 12/2026): dado publico, a consulta leva so o codigo
# do reservatorio. DadosHistoricosReservatorios traz volume (hm3), cota, capacidade e data, um registro por dia.
ANA_SARWS = ("http://sarws.ana.gov.br/SarWebService.asmx/DadosHistoricosReservatorios"
             "?CodigoReservatorio={codigo}&DataInicial={ini}&DataFinal={fim}")
ANA_NS = "{http://sarws.ana.gov.br}"
ANA_SISTEMA = "Nordeste e semiárido"
ARQUIVO_RESERVATORIOS = Path(__file__).parent / "dados" / "reservatorios_ana.json"
_reservatorios_ref = None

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

DIA = 86400


def _agora():
    return datetime.now(timezone.utc)


def _guardado(chave, ttl, buscar, **kw):
    """app/cache.py: memoria; com disco=True sobrevive ao reinicio e, com velho_max, vira memoria de crise."""
    return cache.obter(chave, ttl, buscar, **kw)


def _t(iso):
    return datetime.fromisoformat(iso.replace("Z", "+00:00"))


# --- energia (ONS) -------------------------------------------------------------------------------
def _carga(tipo, area, ini, fim):
    """[(t UTC, MW)] com valor > 0 (pontos futuros da verificada vem zerados)."""
    campo = "val_cargaglobal" if tipo == "cargaverificada" else "val_cargaglobalprogramada"
    url = ONS_CARGA.format(tipo=tipo, ini=ini, fim=fim, area=area)
    linhas = _guardado(("ons_carga", url), INFRA_CACHE_S, lambda: get_json(url))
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
    texto = _guardado(("ons_ear", ano), ONS_EAR_CACHE_S, lambda: http_get(url).decode("utf-8-sig", "replace"),
                      disco=True, velho_max=7 * DIA)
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


# --- quedas registradas (ONS, interrupcao de carga) ----------------------------------------------
def _f(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def _ler_quedas(texto):
    """Linhas do CSV -> [[cod, inicio "AAAA-MM-DDTHH:MM", subsistema, uf, agente, mw, minutos, mwh, rede_basica]].
    Linha sem codigo, UF ou data valida fica de fora."""
    saida = []
    for x in csv.DictReader(io.StringIO(texto), delimiter=";"):
        cod, uf, din = (x.get("cod_perturbacao") or "").strip(), (x.get("id_estado") or "").strip(), x.get("din_interrupcaocarga") or ""
        if not cod or uf not in NOME_UF:
            continue
        try:
            inicio = datetime.fromisoformat(din.strip()).strftime("%Y-%m-%dT%H:%M")
        except ValueError:
            continue
        saida.append([cod, inicio, (x.get("id_subsistema") or "").strip(), uf, (x.get("nom_agente") or "").strip(),
                      _f(x.get("val_cargainterrompida_mw")), _f(x.get("val_tempomedio_minutos")),
                      _f(x.get("val_energianaosuprida_mwh")), (x.get("flg_envolveuredebasica") or "").strip() == "S"])
    return saida


def _perturbacoes(linhas):
    """Agrupa as linhas pelo codigo do SIPER: uma perturbacao pode cortar carga em varios estados e distribuidoras."""
    grupos = {}
    for cod, inicio, sub, uf, agente, mw, minutos, mwh, rb in linhas:
        p = grupos.setdefault(cod, {"cod": cod, "inicio": inicio, "subsistemas": set(), "por_uf": {}, "agentes": [],
                                    "minutos": 0.0, "mwh": 0.0, "rede_basica": False})
        p["inicio"] = min(p["inicio"], inicio)
        p["subsistemas"].add(sub)
        p["por_uf"][uf] = p["por_uf"].get(uf, 0.0) + mw
        if agente and agente not in p["agentes"]:
            p["agentes"].append(agente)
        p["minutos"] = max(p["minutos"], minutos)
        p["mwh"] += mwh
        p["rede_basica"] = p["rede_basica"] or rb
    return sorted(grupos.values(), key=lambda p: p["inicio"], reverse=True)


def _evento(p, uf):
    return {"cod": p["cod"], "inicio": p["inicio"], "ufs": sorted(p["por_uf"]), "mw": round(sum(p["por_uf"].values()), 1),
            "mw_uf": round(p["por_uf"][uf], 1) if uf in p["por_uf"] else None, "minutos": round(p["minutos"]),
            "mwh": round(p["mwh"], 1), "agentes": p["agentes"], "rede_basica": p["rede_basica"]}


def quedas(lat, lon, janela="24h"):
    uf = local.uf(lat, lon)
    if not uf:
        return {"cobertura": False}
    linhas, meta = cache.obter_meta(("ons_quedas",), ONS_QUEDAS_CACHE_S,
                                    lambda: _ler_quedas(http_get(ONS_QUEDAS).decode("utf-8-sig", "replace")),
                                    disco=True, velho_max=30 * DIA)
    sub_id, sub_nome = SUBSISTEMAS[UF_SUBSISTEMA[uf]]
    agora = _agora().astimezone(BRASILIA).replace(tzinfo=None)
    desde = lambda dias: (agora - timedelta(days=dias)).strftime("%Y-%m-%dT%H:%M")
    todas = _perturbacoes(linhas)
    no_estado = [p for p in todas if uf in p["por_uf"]]
    estado = [p for p in no_estado if p["inicio"] >= desde(QUEDAS_ESTADO_DIAS)]
    regiao = [p for p in todas if p["inicio"] >= desde(QUEDAS_REGIAO_DIAS) and sub_id in p["subsistemas"] and uf not in p["por_uf"]]
    pais = [p for p in todas if p["inicio"] >= desde(QUEDAS_PAIS_DIAS) and len(p["por_uf"]) > 1 and uf not in p["por_uf"]]
    # media de quedas no estado nas janelas de 12 meses anteriores (comparar com os ultimos 12 meses)
    anos = [sum(1 for p in no_estado if desde(365 * (k + 1)) <= p["inicio"] < desde(365 * k))
            for k in range(1, QUEDAS_MEDIA_ANOS + 1)]
    primeira = min((x[1] for x in linhas), default=None)
    anos = [n for k, n in enumerate(anos, 1) if primeira and primeira <= desde(365 * (k + 1))]   # so janela coberta
    return {"cobertura": True, "uf": uf, "uf_nome": NOME_UF[uf], "subsistema": sub_nome,
            "ultimo_registro": max((x[1] for x in linhas), default=None),
            "copia_de": datetime.fromtimestamp(meta["gravado"], timezone.utc).isoformat() if meta["velho"] else None,
            "dias": {"estado": QUEDAS_ESTADO_DIAS, "regiao": QUEDAS_REGIAO_DIAS, "pais": QUEDAS_PAIS_DIAS},
            "n_12m": sum(1 for p in no_estado if p["inicio"] >= desde(365)),
            "media_anterior": round(sum(anos) / len(anos), 1) if anos else None, "anos_media": len(anos),
            "estado": [_evento(p, uf) for p in estado[:QUEDAS_LISTA]], "estado_total": len(estado),
            # Atencao: queda no estado nas QUEDAS_ATENCAO_H horas depois de publicada (inicio + atraso do registro)
            "recentes": [_evento(p, uf) for p in estado if p["inicio"] >= desde((QUEDAS_ATENCAO_H + ONS_QUEDAS_ATRASO_H) / 24)],
            "atencao_h": QUEDAS_ATENCAO_H + ONS_QUEDAS_ATRASO_H,
            # historico: as maiores no estado em QUEDAS_MEDIA_ANOS anos (ex.: o apagao nacional de 14/10/2025)
            "maiores": [_evento(p, uf) for p in sorted((p for p in no_estado if p["inicio"] >= desde(365 * QUEDAS_MEDIA_ANOS)),
                                                       key=lambda p: p["por_uf"][uf], reverse=True)[:3]],
            "regiao": [_evento(p, uf) for p in regiao[:QUEDAS_LISTA]], "regiao_total": len(regiao),
            "pais": [{**_evento(p, uf), "na_regiao": sub_id in p["subsistemas"]} for p in pais[:QUEDAS_LISTA]],
            "pais_total": len(pais)}


def motivos_quedas(q):
    """Atencao com queda registrada no estado do usuario no ultimo dia (regra do usuario; o ONS nao tem regua)."""
    if not q or not q.get("cobertura") or not q.get("recentes"):
        return []
    e = q["recentes"][0]
    outros = [u for u in e["ufs"] if u != q["uf"]]
    quando = f"{e['inicio'][8:10]}/{e['inicio'][5:7]} {e['inicio'][11:16]}"
    junto = f", junto com {', '.join(outros) if len(outros) <= 5 else f'{len(outros)} estados'}" if outros else ""
    mais = f" (+{len(q['recentes']) - 1})" if len(q["recentes"]) > 1 else ""
    return [(AMARELO, f"queda de energia de {e['mw_uf']:.0f} MW em {q['uf_nome']} em {quando}{junto}{mais} "
                      "(registro do ONS, publicado no dia seguinte)")]


# --- agua (ANA / SAR) ----------------------------------------------------------------------------
def reservatorios_ref():
    """Reservatorios com codigo do sarws, coordenadas e capacidade (app/dados/reservatorios_ana.json)."""
    global _reservatorios_ref
    if _reservatorios_ref is None:
        _reservatorios_ref = json.loads(ARQUIVO_RESERVATORIOS.read_text(encoding="utf-8"))["reservatorios"]
    return _reservatorios_ref


def _num(texto):
    try:
        return float(texto)
    except (TypeError, ValueError):
        return None


def ler_serie_ana(xml):
    """XML do sarws -> [{"data": "AAAA-MM-DD", "volume": hm3, "capacidade": hm3|None}] do mais antigo ao mais novo."""
    saida = []
    for e in ET.fromstring(xml):
        data = (e.findtext(f"{ANA_NS}data_medicao") or "")[:10]
        volume = _num(e.findtext(f"{ANA_NS}volume"))
        if len(data) == 10 and volume is not None:
            saida.append({"data": data, "volume": volume, "capacidade": _num(e.findtext(f"{ANA_NS}capacidade"))})
    return sorted(saida, key=lambda x: x["data"])


def _serie(codigo):
    """Ultimos ANA_TENDENCIA_DIAS + 5 dias de um reservatorio (a ANA publica com 1-2 dias de atraso)."""
    hoje = _agora().astimezone(BRASILIA).date()
    url = ANA_SARWS.format(codigo=codigo, ini=(hoje - timedelta(days=ANA_TENDENCIA_DIAS + 5)).strftime("%d/%m/%Y"),
                           fim=hoje.strftime("%d/%m/%Y"))
    return ler_serie_ana(http_get(url))


def _serie_guardada(codigo):
    """(serie, meta): a ultima serie boa fica em disco sem prazo; a data de cada medicao segue visivel."""
    return cache.obter_meta(("ana_serie", codigo), ANA_CACHE_S, lambda: _serie(codigo), disco=True, velho_max=cache.SEMPRE,
                            ttl_falha=600)


def _pct(volume, capacidade):
    return round(100 * volume / capacidade, 1) if volume is not None and capacidade else None


def _no_dia(serie, dia):
    """Ultimo registro ate `dia` (inclusive), ou None."""
    return next((x for x in reversed(serie) if x["data"] <= dia), None)


def agua(lat, lon, janela="24h"):
    if not local.uf(lat, lon):
        return {"cobertura": False}
    perto = sorted(((dist_km(lat, lon, r["lat"], r["lon"]), r) for r in reservatorios_ref()), key=lambda x: x[0])
    perto = [(km, r) for km, r in perto if km <= ANA_RAIO_KM]
    base = {"cobertura": True, "raio_km": ANA_RAIO_KM, "sistema": ANA_SISTEMA, "tendencia_dias": ANA_TENDENCIA_DIAS}
    if not perto:
        return {**base, "total": 0, "reservatorios": [], "agregado_pct": None, "principal": None, "desatualizados": 0,
                "copia_de": None}
    with ThreadPoolExecutor(min(8, len(perto))) as ex:
        futuros = [(km, r, ex.submit(_serie_guardada, r["codigo"])) for km, r in perto]
    hoje = _agora().astimezone(BRASILIA).date()
    lista, series, copias, falhas = [], {}, [], 0
    for km, r, f in futuros:
        try:
            serie, meta = f.result()
        except Exception:
            serie, meta, falhas = [], {}, falhas + 1
        if meta.get("velho"):
            copias.append(datetime.fromtimestamp(meta["gravado"], timezone.utc).isoformat())
        ult = serie[-1] if serie else None
        cap = (ult and ult["capacidade"]) or r["capacidade_hm3"]
        idade = (hoje - datetime.fromisoformat(ult["data"]).date()).days if ult else None
        pct = _pct(ult["volume"], cap) if ult else None
        # data no futuro e erro de cadastro (ja apareceu 18/05/2027): nunca conta como medicao atual
        atual = pct is not None and idade is not None and 0 <= idade <= ANA_MEDICAO_VELHA_DIAS
        antes = _no_dia(serie, (datetime.fromisoformat(ult["data"]).date() - timedelta(days=ANA_TENDENCIA_DIAS)).isoformat()) if ult else None
        var = round(pct - _pct(antes["volume"], cap), 1) if atual and antes and antes is not ult else None
        if atual:
            series[r["codigo"]] = (cap, serie)
        lista.append({"nome": r["nome"], "sistema": ANA_SISTEMA, "municipio": r["municipio"], "uf": r["uf"], "km": round(km),
                      "capacidade_hm3": cap, "volume_hm3": ult and ult["volume"], "pct": pct, "classe": None,
                      "data": ult and ult["data"], "idade_dias": idade, "atual": atual, "variacao_30d": var})
    if falhas == len(perto) and not series:
        raise RuntimeError("ANA sem dados no momento e nenhuma cópia guardada")
    validos = [x for x in lista if x["atual"] and x["capacidade_hm3"]]
    cap_total = sum(x["capacidade_hm3"] for x in validos)
    agregado = round(sum(x["pct"] * x["capacidade_hm3"] for x in validos) / cap_total, 1) if cap_total else None
    lista.sort(key=lambda x: -(x["capacidade_hm3"] or 0))
    principal = next((x for x in lista if x["atual"]), None)
    return {**base, "total": len(lista), "reservatorios": lista[:12], "agregado_pct": agregado,
            "principal": principal and principal["nome"], "desatualizados": sum(1 for x in lista if not x["atual"]),
            "copia_de": min(copias) if copias else None, "falhas": falhas, **tendencia_agregada(series, hoje)}


def tendencia_agregada(series, hoje):
    """Volume agregado dia a dia nos ultimos ANA_TENDENCIA_DIAS, sempre sobre o MESMO conjunto de reservatorios (os que
    tem medicao no inicio da janela): reservatorio que entra ou sai no meio nao vira subida ou queda falsa. Cada dia usa
    a ultima medicao ate ele. Informativo: nao muda o nivel (a ANA nao define limiar de queda)."""
    ini = (hoje - timedelta(days=ANA_TENDENCIA_DIAS)).isoformat()
    juntos = {c: v for c, v in series.items() if _no_dia(v[1], ini)}
    cap = sum(v[0] for v in juntos.values())
    if not cap:
        return {"serie": [], "variacao_30d": None}
    pontos = []
    for k in range(ANA_TENDENCIA_DIAS, -1, -1):
        dia = (hoje - timedelta(days=k)).isoformat()   # ponderar o % pela capacidade = volume somado / capacidade somada
        pontos.append({"dia": dia, "pct": round(100 * sum(_no_dia(s, dia)["volume"] for _, s in juntos.values()) / cap, 1)})
    return {"serie": pontos, "variacao_30d": round(pontos[-1]["pct"] - pontos[0]["pct"], 1)}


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
    html = _guardado(("anp_pagina",), DIA, lambda: http_get(ANP_PAGINA).decode("utf-8", "replace"), disco=True, velho_max=14 * DIA)
    links = {m.group(1): f"{m.group(5)}-{m.group(6)}-{m.group(7)}" for m in _RESUMO.finditer(html)}
    return sorted(links.items(), key=lambda kv: kv[1], reverse=True)[:ANP_SEMANAS]


def _tabela_anp(linhas, chaves):
    """Linhas de uma aba -> {"CHAVES|...|PRODUTO" normalizados: [preco medio, postos, data final]} (texto: vai para o disco)."""
    cab = next((i for i, l in enumerate(linhas) if "PRODUTO" in l), None)
    if cab is None:
        return {}
    h = linhas[cab]
    col = {nome: h.index(nome) for nome in h}
    saida = {}
    for l in linhas[cab + 1:]:
        try:
            k = "|".join([norm(l[col[c]]).upper() for c in chaves] + [norm(l[col["PRODUTO"]]).upper()])
            saida[k] = [float(l[col["PREÇO MÉDIO REVENDA"]]), int(float(l[col["NÚMERO DE POSTOS PESQUISADOS"]])),
                        _excel_data(l[col["DATA FINAL"]])]
        except (KeyError, IndexError, ValueError):
            continue
    return saida


def _semana(url):
    def ler():
        abas = ler_xlsx(http_get(url))
        return {"mun": _tabela_anp(abas.get("MUNICIPIOS", []), ("ESTADO", "MUNICÍPIO")),
                "uf": _tabela_anp(abas.get("ESTADOS", []), ("ESTADOS",))}
    return _guardado(("anp_semana", url), 7 * DIA, ler, disco=True, velho_max=60 * DIA)  # o arquivo de uma semana nao muda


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
    no_mun = any(f"{uf}|{cidade}|{p}" in ultima["mun"] for p, _, _ in PRODUTOS_ANP)
    chave = (lambda p: f"{uf}|{cidade}|{p}") if no_mun else (lambda p: f"{uf}|{p}")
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
    linhas = _guardado(("ibge_ipca", url), 6 * 3600, lambda: get_json(url), disco=True, velho_max=90 * DIA)[1:]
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


def servicos_ponto(lat, lon):
    """Rota propria e sem espera: o Overpass leva dezenas de segundos (o nginx corta em 60 s). Sem valor vigente, a
    consulta roda em segundo plano (cache.agendar) e a resposta diz `pendente`; o resultado fica 1 dia no disco (some
    reinicio) e, se o Overpass cair, a ultima lista boa serve por ate 30 dias. Falha fica 10 min guardada."""
    vazio = {"raio_km": OSM_RAIO_M / 1000, "contagem": {}, "proximos": {}, "erro": None, "pendente": False}
    if not local.pais(lat, lon) and not local.regiao(lat, lon):
        return vazio
    area = (round(lat, 2), round(lon, 2))
    v, meta = cache.agendar(("osm", *area), OSM_CACHE_S, lambda: servicos(lat, lon), disco=True, velho_max=30 * DIA,
                            ttl_falha=600)
    if v:
        return {**vazio, **v, "pendente": meta.get("pendente", False) and not v}
    if meta.get("pendente"):
        return {**vazio, "pendente": True}
    return {**vazio, "erro": f"OpenStreetMap indisponível ({meta.get('erro', 'erro')})"}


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
    bruto = _guardado(("tomtom", la, lo), VIAS_CACHE_S, lambda: get_json(TOMTOM.format(q=q)))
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
def motivos_por_bloco(r):
    """Fonte unica dos motivos, por bloco (a mesma chave de BLOCOS); `avaliar` so junta."""
    return {"energia": motivos_energia(r.get("energia")), "quedas": motivos_quedas(r.get("quedas")), "agua": motivos_agua(r.get("agua")),
            "combustivel": motivos_combustivel(r.get("combustivel")), "vias": motivos_vias(r.get("vias")),
            "radar": radar.motivos(r.get("radar")), "gps": gps.motivos(r.get("gps"))}


def avaliar(r):
    return ambiente.consolidar(ambiente.juntar(motivos_por_bloco(r)))


BLOCOS = {"energia": energia, "quedas": quedas, "agua": agua, "combustivel": combustivel, "alimentos": alimentos, "vias": vias,
          "radar": radar.trafego,   # queda de trafego de internet no estado e nas operadoras (Cloudflare Radar)
          "gps": gps.interferencia,  # interferencia de GPS pelos avioes ao vivo (metodo do GPSJam)
          "cabos": cabos.cabos}      # cabos submarinos que chegam perto (contexto, sem nivel)


def para_ponto(lat, lon, janela="24h"):
    return ambiente.consultar("infra", lat, lon, janela, BLOCOS, avaliar, opcionais=("vias", "radar"), por_bloco=motivos_por_bloco)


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
