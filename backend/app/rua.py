"""Modo Rua: o essencial para quem esta fora de casa (blecaute, greve de transporte, anoitecer longe de casa).

Vai cifrado dentro do retrato de crise (app/crise.py) e e lido pela pagina crise/public/rua/ no celular, que calcula
no aparelho a distancia ate a casa, o por do sol e os pontos seguros mais perto (a posicao atual nao sai do aparelho).

- `diagnostico`: regra fixa sobre dados que o painel ja tem (energia do ONS, internet regional da IODA, avisos que
  atingem a casa, noticias de crise da cidade, chuva prevista). Cada item diz a fonte; texto de noticia so informa.
- `pontos`: delegacias, bombeiros, hospitais/UPAs, farmacias, postos e estacoes do OpenStreetMap num raio de
  RUA_PONTOS_RAIO_M da casa, para uso sem internet ("onde fica", nao "se esta aberto").
"""
import math
import re
import urllib.parse
from datetime import datetime, timedelta, timezone

from . import alagamentos, ambiente, avisos, cache, conectividade, infraestrutura, local, noticias, raios, tempestade, tempo
from .config import VIGIA_SITE, AMARELO, LIMIAR, RUA_CHUVA_FORTE_MMH, RUA_DESORDEM_FONTES, RUA_DESORDEM_H, RUA_NOTICIAS_H, RUA_PONTOS_CACHE_S, RUA_PONTOS_RAIO_M, VERDE, VERMELHO, LARANJA
from .util import get_json

TIPOS_SEGUROS = [("policia", '["amenity"="police"]'), ("bombeiros", '["amenity"="fire_station"]'),
                 ("hospital", '["amenity"="hospital"]'), ("upa", '["amenity"="clinic"]'),
                 ("farmacia", '["amenity"="pharmacy"]'), ("posto", '["amenity"="fuel"]'),
                 ("estacao", '["public_transport"="station"]'), ("terminal", '["amenity"="bus_station"]')]
OVERPASS_TIMEOUT_S = 150


def _iso(t):
    """Hora vai como ISO: a pagina mostra no fuso do aparelho (AGENTS.md regra 6), nao no do servidor."""
    return t.isoformat() if isinstance(t, datetime) else (t if isinstance(t, str) else None)


# --- diagnostico ---------------------------------------------------------------------------------
def _data_noticia(it):
    try:
        return datetime.fromisoformat(it["data"]) if it.get("data") else None
    except ValueError:
        return None


def diagnostico(energia=None, regional=None, avisos_ativos=None, cidade=None, serie=None, agora=None, radar=None, fogo=None,
                vias=None, gps=None):
    """{"situacao", "frase", "itens": [{tipo, nivel, texto, fonte}], "guias": [...]}. Entradas ausentes (fonte fora)
    simplesmente nao geram item; `fontes_fora` lista o que nao pode ser conferido."""
    agora = agora or datetime.now(timezone.utc)
    itens, guias, fora = [], [], []

    e = energia or {}
    if energia is None:
        fora.append("energia (ONS)")
    queda_energia = bool(e.get("cobertura") and e.get("queda"))
    if queda_energia:
        itens.append({"tipo": "energia", "nivel": e["queda"], "t": _iso(e.get("ultimo")),
                      "texto": f"Queda repentina de energia em {e.get('area_nome')}: carga em {e.get('razao_pct')}% da programada",
                      "fonte": "ONS"})

    reg = (regional or {}).get("regional") or []
    if regional is None:
        fora.append("internet regional (IODA)")
    caidas = [r for r in reg if r.get("estado") == "queda"]
    if caidas:
        itens.append({"tipo": "internet", "nivel": AMARELO,
                      "texto": f"Internet em queda em {', '.join(r['nome'] for r in caidas)}", "fonte": "IODA"})

    # Cloudflare Radar: queda de trafego no estado ou numa operadora (fonte independente da IODA)
    trafego = []
    if radar and radar.get("cobertura"):
        e = radar.get("estado_trafego") or {}
        if e.get("queda"):
            trafego.append(f"tráfego de internet em {radar['estado']} {round(e['razao'] * 100)}% do normal")
        trafego += [f"{o['nome']}: tráfego {round(o['razao'] * 100)}% do normal" for o in radar.get("operadoras") or [] if o.get("queda")]
    if trafego:
        itens.append({"tipo": "trafego", "nivel": AMARELO, "texto": "; ".join(trafego).capitalize(), "fonte": "Cloudflare Radar"})
    internet_caiu = bool(caidas or trafego)

    # interferencia de GPS perto da casa (avioes ADS-B, regua do GPSJam; o nivel vem de app/gps.py): a posicao do celular
    # pode estar errada. Nao muda para onde ir; o aparelho avisa no GPS e no "fora da rota"
    gps_ruim = bool(gps and gps.get("nivel"))
    if gps_ruim:
        itens.append({"tipo": "gps", "nivel": gps["nivel"], "fonte": "ADS-B (régua do GPSJam)",
                      "texto": f"Interferência de GPS {gps.get('faixa')} na região: {gps.get('ruins')} de {gps.get('avioes')} aviões "
                               f"a até {gps.get('raio_km')} km com posição imprecisa"})

    for a in avisos_ativos or []:
        itens.append({"tipo": "aviso", "nivel": max(AMARELO, avisos.nivel_aviso(a.get("grau") or 0)),
                      "texto": f"{a.get('evento')} ({a.get('severidade')}) na sua região", "fonte": a.get("fonte") or "aviso oficial"})
    if avisos_ativos is None:
        fora.append("avisos oficiais")

    recentes = []
    if cidade is None:
        fora.append("notícias da cidade")
    for it in (cidade or {}).get("itens") or []:
        try:
            t = datetime.fromisoformat(it["data"]) if it.get("data") else None
        except ValueError:
            t = None
        if it.get("categorias") and t and agora - t <= timedelta(hours=RUA_NOTICIAS_H):
            recentes.append(it)
    transporte = [it for it in recentes if "transporte" in it["categorias"]]
    if transporte:
        fontes = {it["fonte"] for it in transporte}
        itens.append({"tipo": "transporte", "nivel": VERDE,
                      "texto": f"Notícias de greve ou paralisação do transporte na sua cidade ({len(fontes)} veículo(s) em {RUA_NOTICIAS_H} h)",
                      "fonte": "imprensa", "manchetes": [it["titulo"] for it in transporte[:3]]})
    apagao_noticia = [it for it in recentes if "infraestrutura" in it["categorias"]]
    # desordem por crime e protesto violento: so a cidade, sem bairro (texto nao localiza). Atencao so com varios veiculos
    # distintos nas ultimas RUA_DESORDEM_H horas (como o card Economia faz com falha de Pix); abaixo disso, so informa.
    urbanos = {}
    for cat, texto in (("desordem", "Notícias de ataques ou desordem na sua cidade"),
                       ("protesto_violento", "Notícias de protesto com violência na sua cidade")):
        lista = [it for it in recentes if cat in it["categorias"]]
        if not lista:
            continue
        novas = [it for it in lista if _data_noticia(it) and agora - _data_noticia(it) <= timedelta(hours=RUA_DESORDEM_H)]
        veiculos = {f for it in novas for f in (it.get("fontes") or [it.get("fonte")]) if f}
        tipo = "desordem" if cat == "desordem" else "protesto"
        item = {"tipo": tipo, "nivel": AMARELO if len(veiculos) >= RUA_DESORDEM_FONTES else VERDE,
                "texto": f"{texto} ({len(veiculos)} veículo(s) em {RUA_DESORDEM_H} h)", "fonte": "imprensa",
                "manchetes": [it["titulo"] for it in (novas or lista)[:3]], "veiculos": len(veiculos)}
        if tipo == "protesto" and vias and vias.get("ativo"):   # ruas fechadas agora perto da casa (TomTom): a unica pista de onde
            item["ruas"] = [" → ".join(x for x in (v.get("de"), v.get("para")) if x) or v.get("descricao") or "via sem nome"
                            for v in vias.get("lista") or [] if v.get("nova")][:5]
        itens.append(item)
        urbanos[tipo] = item
    outras = [it for it in recentes if it not in transporte and it not in apagao_noticia
              and not {"desordem", "protesto_violento"} & set(it["categorias"])]
    if apagao_noticia:
        itens.append({"tipo": "noticia_infra", "nivel": VERDE,
                      "texto": f"Notícias de falha de energia, água ou internet na sua cidade ({len(apagao_noticia)} em {RUA_NOTICIAS_H} h)",
                      "fonte": "imprensa", "manchetes": [it["titulo"] for it in apagao_noticia[:3]]})
    if outras:
        itens.append({"tipo": "noticia", "nivel": VERDE, "texto": f"Outras notícias de crise na sua cidade ({len(outras)} em {RUA_NOTICIAS_H} h)",
                      "fonte": "imprensa", "manchetes": [it["titulo"] for it in outras[:3]]})

    if serie is None:
        fora.append("previsão do tempo")
    fortes = [p for p in serie or [] if isinstance(p.get("t"), datetime) and agora < p["t"] <= agora + timedelta(hours=3)
              and (p.get("chuva") or 0) >= RUA_CHUVA_FORTE_MMH]
    if fortes:
        pico = max(fortes, key=lambda p: p["chuva"])
        itens.append({"tipo": "chuva", "nivel": AMARELO, "t": _iso(pico["t"]),
                      "texto": f"Chuva forte prevista: {pico['chuva']:.0f} mm por hora", "fonte": "Open-Meteo"})

    # incendio perto da casa: mesma regra do card Riscos (ambiente.motivos_fogo: um incendio a ate 10 km ou 5 no raio)
    incendio = None
    if not fogo or not fogo.get("ativo"):
        fora.append("incêndios (FIRMS/SIPAM)")
    else:
        motivos = ambiente.motivos_fogo(fogo)
        if motivos:
            nivel_fogo = max(n for n, _ in motivos)
            perto = (fogo.get("incendios") or [{}])[0]
            incendio = {"tipo": "incendio", "nivel": nivel_fogo, "fonte": ", ".join(fogo.get("satelites") or []) or "FIRMS/SIPAM",
                        "texto": motivos[0][1][0].upper() + motivos[0][1][1:], "km": perto.get("km"),
                        "lat": perto.get("lat"), "lon": perto.get("lon")}
            itens.append(incendio)

    # calor: sensacao termica nas proximas 6 h, mesmos limiares do card Tempo (LIMIAR["sensacao_c"])
    am_calor, vm_calor = LIMIAR["sensacao_c"]
    quentes = [p for p in serie or [] if isinstance(p.get("t"), datetime) and agora - timedelta(minutes=30) <= p["t"] <= agora + timedelta(hours=6)
               and (p.get("sensacao") or -99) >= am_calor]
    pico_calor = max(quentes, key=lambda p: p["sensacao"]) if quentes else None
    if pico_calor:
        itens.append({"tipo": "calor", "nivel": LARANJA if pico_calor["sensacao"] >= vm_calor else AMARELO, "t": _iso(pico_calor["t"]),   # previsao: no maximo Alerta
                      "texto": f"Calor extremo: sensação de {pico_calor['sensacao']:.0f} °C", "fonte": "Open-Meteo"})

    # frase-resumo: o cruzamento de fontes independentes e o que diz "nao e so onde voce esta"
    if queda_energia and internet_caiu:
        situacao, frase = "apagao_regional", "Provável apagão regional: energia e internet caíram juntas na região. Não é só onde você está."
    elif queda_energia:
        situacao, frase = "queda_energia", "Queda de energia na região registrada pelo operador nacional (ONS)."
    elif apagao_noticia and not energia:
        situacao, frase = "queda_energia", "Notícias de falta de energia na cidade; o ONS não pôde ser conferido."
    elif transporte:
        situacao, frase = "transporte", "Notícias de greve ou paralisação do transporte na sua cidade."
    elif any(i["tipo"] == "aviso" for i in itens):
        situacao, frase = "aviso", "Há aviso oficial ativo para a sua região."
    elif incendio:
        situacao, frase = "incendio", f"{incendio['texto']}: há fogo perto da casa."
    elif urbanos.get("desordem", {}).get("nivel") == AMARELO:
        situacao, frase = "desordem", "Notícias de ataques e desordem na sua cidade em vários veículos: transporte e comércio podem parar."
    elif urbanos.get("protesto", {}).get("nivel") == AMARELO:
        situacao, frase = "protesto", "Notícias de protesto com violência na sua cidade em vários veículos."
    elif fortes:
        situacao, frase = "chuva", "Chuva forte prevista nas próximas 3 horas."
    elif gps_ruim:
        situacao, frase = "gps", "Interferência de GPS na região: a posição do celular pode estar errada."
    else:
        situacao, frase = "normal", "Nenhuma falha regional detectada nas fontes conferidas."

    if situacao in ("apagao_regional", "queda_energia"):
        guias.append("apagao")
    elif internet_caiu:
        guias.append("sem_sinal")
    if transporte:
        guias.append("transporte")
    if fortes or any(i["tipo"] == "aviso" for i in itens):
        guias.append("chuva")
    if incendio:
        guias.append("incendio")
    for tipo, item in urbanos.items():
        if item["nivel"] == AMARELO:
            guias.append(tipo)
    if pico_calor:
        guias.append("calor")
    if gps_ruim:
        guias.append("gps")
    return {"situacao": situacao, "frase": frase, "itens": sorted(itens, key=lambda i: -i["nivel"]), "guias": guias,
            "fontes_fora": fora, "condicoes": condicoes(itens, queda_energia, internet_caiu)}


def condicoes(itens, queda_energia, internet_caiu):
    """Todas as condicoes ativas ao mesmo tempo (a `situacao` acima e so a principal, mantida para pacotes antigos e
    para o vigia). O aparelho junta estas com as dele (anoitecer, sem rede, rural) e monta o plano (rua/cenarios.js).
    Noticia sozinha so informa: transporte e falha noticiada entram com o nivel do item (0)."""
    def item(tipo):
        return [i for i in itens if i["tipo"] == tipo]
    saida = []
    if queda_energia:
        e = item("energia")[0]
        saida.append({"tipo": "apagao_regional" if internet_caiu else "queda_energia", "nivel": e["nivel"], "t": e.get("t")})
    elif internet_caiu:
        saida.append({"tipo": "sem_internet", "nivel": AMARELO})
    if item("aviso"):
        saida.append({"tipo": "aviso", "nivel": max(i["nivel"] for i in item("aviso")),
                      "eventos": [i["texto"] for i in item("aviso")][:3]})
    for tipo in ("desordem", "protesto"):   # so confirmadas por varios veiculos viram condicao
        for i in [x for x in item(tipo) if x["nivel"] >= AMARELO][:1]:
            saida.append({"tipo": tipo, "nivel": i["nivel"], "veiculos": i.get("veiculos"), "ruas": i.get("ruas") or []})
    for i in item("incendio")[:1]:   # posicao do incendio mais perto: o aparelho decide se a casa fica na direcao do fogo
        saida.append({"tipo": "incendio", "nivel": i["nivel"], "km": i.get("km"), "lat": i.get("lat"), "lon": i.get("lon")})
    for tipo in ("chuva", "calor", "transporte", "gps"):
        for i in item(tipo)[:1]:
            saida.append({"tipo": tipo, "nivel": i["nivel"], "t": i.get("t")})
    return saida


# --- pontos seguros (OpenStreetMap) --------------------------------------------------------------
def consulta_overpass(lat, lon, raio_m):
    """Retangulo + expressao regular por chave: `around` de 15 km com 8 filtros passa de 150 s no servidor publico;
    assim leva ~50 s (11/2026, ~1.100 pontos em Fortaleza)."""
    dlat = raio_m / 111_000
    dlon = raio_m / (111_000 * max(0.1, math.cos(math.radians(lat))))
    caixa = f"{lat - dlat:.3f},{lon - dlon:.3f},{lat + dlat:.3f},{lon + dlon:.3f}"
    amenity = "|".join(re.search(r'"amenity"="(\w+)"', f).group(1) for _, f in TIPOS_SEGUROS if '"amenity"' in f)
    return (f'[out:json][timeout:{OVERPASS_TIMEOUT_S - 30}][bbox:{caixa}];(nwr["amenity"~"^({amenity})$"];'
            'nwr["public_transport"="station"];);out center tags;')


def _consultar_pontos(lat, lon):
    q = consulta_overpass(lat, lon, RUA_PONTOS_RAIO_M)
    erro, d = None, None
    for base in infraestrutura.OVERPASS:
        try:
            d = get_json(base.format(q=urllib.parse.quote(q)), OVERPASS_TIMEOUT_S)
            break
        except Exception as e:
            erro = e
    if d is None:
        raise erro
    return ler_pontos(d)


def ler_pontos(d):
    """Elementos do Overpass -> lista compacta (o pacote vai para o celular): tipo, posicao (~1 m), nome, 24 h, telefone."""
    saida = []
    for e in d.get("elements") or []:
        tags = e.get("tags") or {}
        tipo = next((t for t, f in TIPOS_SEGUROS if all(tags.get(k) == v for k, v in re.findall(r'"(\w+)"="(\w+)"', f))), None)
        c = e.get("center") or e
        if not tipo or not isinstance(c.get("lat"), (int, float)) or not isinstance(c.get("lon"), (int, float)):
            continue
        horario = (tags.get("opening_hours") or "").strip()
        nome = tags.get("name") or tags.get("brand") or tags.get("operator")
        if any(p["tipo"] == tipo and p["nome"] == nome and abs(p["lat"] - c["lat"]) < 0.0015 and abs(p["lon"] - c["lon"]) < 0.0015
               for p in saida):
            continue  # mesmo lugar cadastrado como ponto e como area
        saida.append({"tipo": tipo, "lat": round(c["lat"], 5), "lon": round(c["lon"], 5),
                      "nome": nome, "h24": horario == "24/7", "tel": tags.get("phone") or tags.get("contact:phone")})
    return saida


def pontos(lat, lon):
    """Sem esperar o Overpass: em segundo plano (cache.agendar), no disco, sem prazo se a fonte cair."""
    area = (round(lat, 2), round(lon, 2))
    if not local.pais(*area) and not local.regiao(*area):
        return {"lista": [], "pendente": False, "erro": None, "raio_km": RUA_PONTOS_RAIO_M / 1000}
    v, meta = cache.agendar(("rua_pontos", *area), RUA_PONTOS_CACHE_S, lambda: _consultar_pontos(*area), disco=True,
                            velho_max=cache.SEMPRE, ttl_falha=900)
    return {"lista": v or [], "pendente": bool(meta.get("pendente")) and not v,
            "erro": None if v or meta.get("pendente") else f"OpenStreetMap indisponível ({meta.get('erro', 'erro')})",
            "raio_km": RUA_PONTOS_RAIO_M / 1000}


# --- pacote para o celular -----------------------------------------------------------------------
def _seguro(fn):
    try:
        return fn()
    except Exception:
        return None


def previsao_compacta(t):
    """Série curta para o Modo Rua: só o agora e as próximas 12 horas."""
    serie = (t or {}).get("serie") or []
    agora = datetime.now(timezone.utc)
    limite = agora + timedelta(hours=12)
    saida = []
    for p in serie:
        quando = p.get("t")
        if not isinstance(quando, datetime) or quando < agora - timedelta(minutes=30) or quando > limite:
            continue
        saida.append({"t": _iso(quando), "chuva": p.get("chuva"), "chuva_prob": p.get("chuva_prob"),
                      "rajada": p.get("rajada"), "codigo": p.get("codigo"), "temp": p.get("temp"),
                      "sensacao": p.get("sensacao")})
    return saida


def tempestade_compacta(t):
    """Celulas com raios perto da casa para o celular recalcular a chegada onde a pessoa estiver (sem rede): posicao,
    raio, velocidade, rumo, intensidade e o instante da observacao. So o necessario (o estado.bin e pequeno)."""
    if not t or not t.get("cobertura"):
        return None
    return {"observado": t.get("observado"), "fonte": t.get("fonte"),
            "celulas": [{k: c.get(k) for k in ("lat", "lon", "raio_km", "vel_kmh", "rumo", "intensidade", "salto", "com_raios",
                                                "chuva_mmh", "observado")}
                        for c in t.get("celulas") or [] if c.get("dist_km", 999) <= 150][:6]}


def montar(lat, lon):
    """Parte "rua" do retrato de crise: casa (posicao exata, so dentro do pacote cifrado), diagnostico e pontos."""
    infra = _seguro(lambda: infraestrutura.para_ponto(lat, lon))
    av = _seguro(lambda: avisos.para_ponto(lat, lon))
    noti = _seguro(lambda: noticias.para_ponto(lat, lon))
    t = _seguro(lambda: tempo.para_ponto(lat, lon))
    # historico de alagamentos: so os ciclos do servidor (ponto do .env e casas) gravam; rotas sob demanda nao
    _seguro(lambda: alagamentos.registrar((infra or {}).get("vias")))
    diag = diagnostico(energia=(infra or {}).get("energia") if infra and not (infra.get("erros") or {}).get("energia") else None,
                       regional=_seguro(lambda: conectividade.regional_para(lat, lon)),
                       avisos_ativos=[{**a, "fonte": av.get("fonte")} for a in av.get("ativos") or [] if a.get("atinge")] if av else None,
                       cidade=(noti or {}).get("cidade") if noti and not (noti.get("erros") or {}).get("cidade") else None,
                       serie=(t or {}).get("serie"), radar=(infra or {}).get("radar"),
                       fogo=_seguro(lambda: ambiente.fogo(lat, lon)), vias=(infra or {}).get("vias"),
                       gps=(infra or {}).get("gps"))
    return {"casa": {"lat": lat, "lon": lon}, "diagnostico": diag, "previsao": previsao_compacta(t),
            "tempestade": _seguro(lambda: tempestade_compacta(tempestade.para_ponto(lat, lon))),
            "pontos": {**pontos(lat, lon), "alagou": _seguro(lambda: alagamentos.compacto(lat, lon))},
            "gerado": datetime.now(timezone.utc).isoformat(),
            # vigia na nuvem: a pagina busca este endereco e usa o diagnostico mais novo (casa sem luz = so o vigia)
            "vigia_url": f"https://{VIGIA_SITE}.web.app/vigia.bin" if VIGIA_SITE else None}
