"""Tsunami: mensagens dos centros oficiais da NOAA e as estacoes DART mais proximas.

- Mensagens: feeds Atom do NTWC (Palmer, Alasca) e do PTWC (Honolulu), publicos e sem chave. Cada mensagem traz o
  tipo (Information, Advisory, Watch, Warning, Threat), a regiao e as coordenadas do evento. Usamos so as coordenadas
  e a distancia ate o ponto; quem e afetado NAO e tirado do texto pelo nome do pais (AGENTS.md, regra 4).
- DART (NDBC), so as do mesmo oceano do ponto (`bacia`): sensor de pressao no fundo do oceano; o tipo de medida diz se a estacao entrou em modo evento
  (1 = a cada 15 min, normal; 2 = a cada 1 min e 3 = a cada 15 s, disparados por uma onda anomala).

So contexto: o nivel de tsunami continua vindo do GDACS no card Riscos (filtrado por geometria), para o mesmo evento
nao contar duas vezes. A posicao do usuario nao sai do servidor: as listas sao globais e a distancia e calculada aqui.
"""
import contextvars
import re
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import cache
from .config import DART_EVENTO_H, DART_PERTO_N, DART_S, NDBC_LISTA_S, TSUNAMI_FEED_S, TSUNAMI_JANELA_H
from .util import dist_km, http_get

FEEDS = {"NTWC": "https://www.tsunami.gov/events/xml/PAAQAtom.xml", "PTWC": "https://www.tsunami.gov/events/xml/PHEBAtom.xml"}
NDBC_ESTACOES = "https://www.ndbc.noaa.gov/activestations.xml"
NDBC_DART = "https://www.ndbc.noaa.gov/data/realtime2/{id}.dart"
FONTE = "NOAA (NTWC, PTWC e DART/NDBC)"
NS = {"a": "http://www.w3.org/2005/Atom", "geo": "http://www.w3.org/2003/01/geo/wgs84_pos#"}
CATEGORIA = {"information": "Informação", "advisory": "Aviso", "watch": "Vigilância", "warning": "Alerta", "threat": "Ameaça"}
NOME_BACIA = {"atlantico": "Atlântico", "pacifico": "Pacífico", "indico": "Índico"}

# Divisa Atlantico x Pacifico pelas Americas: (latitude maxima da faixa, longitude da divisa continental). Aproximada,
# so para nao mostrar a quem esta no Atlantico uma DART do Pacifico (o oceano que importa e o que banha a costa).
DIVISA_AMERICAS = ((-40, -72), (-18, -69), (-5, -75), (2, -78), (8, -76), (9.2, -79), (12, -84.2), (14, -87), (18, -90.5),
                   (91, -100))


def bacia(lat, lon):
    """Oceano (atlantico, pacifico, indico) de um ponto no litoral ou no mar. Aproximada por faixas de latitude ao longo
    das Americas, da Africa e da Asia/Australia; o Mediterraneo conta como Atlantico. Testada com cidades dos tres."""
    divisa = next(d for limite, d in DIVISA_AMERICAS if lat < limite)
    if 30 <= lat <= 47 and -6 <= lon <= 42:                     # Mediterraneo e mar Negro
        return "atlantico"
    leste = 20 if lat < -10 else 30                             # Africa do Sul (cabo das Agulhas) / mar Vermelho em diante
    if divisa < lon < leste:
        return "atlantico"
    indico_fim = 142 if lat < -10 else (125 if lat < 0 else 100)  # Torres; Sulawesi; Malaca
    if leste <= lon < indico_fim and lat < 31:
        return "indico"
    return "pacifico"


def ler_feed(xml, centro):
    """Mensagens de um feed Atom: regiao, hora, coordenadas, categoria e magnitude preliminar."""
    raiz = ET.fromstring(xml)
    titulo = " ".join((raiz.findtext("a:title", "", NS) or "").split())
    saida = []
    for e in raiz.findall("a:entry", NS):
        try:
            lat, lon = float(e.findtext("geo:lat", "", NS)), float(e.findtext("geo:long", "", NS))
        except ValueError:
            continue
        resumo = ET.tostring(e.find("a:summary", NS), encoding="unicode", method="text") if e.find("a:summary", NS) is not None else ""
        cat = re.search(r"Category:\s*(information|advisory|watch|warning|threat)", resumo, re.I)
        mag = re.search(r"Magnitude:\s*([\d.]+)", resumo)
        link = next((l.get("href") for l in e.findall("a:link", NS) if l.get("rel") == "alternate"), None)
        chave = (cat.group(1).lower() if cat else "")
        saida.append({"centro": centro, "boletim": titulo, "regiao": " ".join((e.findtext("a:title", "", NS) or "").split()).title(),
                      "t": e.findtext("a:updated", "", NS), "lat": lat, "lon": lon,
                      "categoria": CATEGORIA.get(chave, cat.group(1) if cat else "Mensagem"),
                      "magnitude": float(mag.group(1)) if mag else None,
                      "link": link if (link or "").startswith("https://www.tsunami.gov/") else None})
    return saida


def mensagens():
    """(lista, erros por centro). Os centros em paralelo; mensagem oficial nunca vem de renovacao em segundo plano."""
    def ler(centro, url):
        return cache.obter(("tsunami", centro), TSUNAMI_FEED_S, lambda: ler_feed(http_get(url), centro),
                           disco=True, velho_max=cache.SEMPRE)
    with ThreadPoolExecutor(len(FEEDS)) as ex:
        futuros = {centro: ex.submit(ler, centro, url) for centro, url in FEEDS.items()}
    lista, erros = [], {}
    for centro, f in futuros.items():
        try:
            lista += f.result()
        except Exception as e:  # noqa: BLE001 - fonte externa
            erros[centro] = type(e).__name__
    return lista, erros


def ler_estacoes_dart(xml):
    return [{"id": s.get("id"), "nome": " ".join((s.get("name") or "").split()), "lat": float(s.get("lat")), "lon": float(s.get("lon"))}
            for s in ET.fromstring(xml).iter("station") if s.get("type") == "dart"]


def estacoes_dart():
    return cache.obter(("ndbc", "estacoes_dart"), NDBC_LISTA_S, lambda: ler_estacoes_dart(http_get(NDBC_ESTACOES)),
                       disco=True, velho_max=cache.SEMPRE)


def ler_dart(texto):
    """[(hora UTC, tipo de medida, altura da coluna d'agua em m)], mais nova primeiro."""
    saida = []
    for linha in texto.decode("utf-8", "replace").splitlines() if isinstance(texto, bytes) else texto.splitlines():
        p = linha.split()
        if len(p) < 8 or linha.startswith("#"):
            continue
        try:
            t = datetime(*map(int, p[:6]), tzinfo=timezone.utc)
            saida.append((t.isoformat(), int(p[6]), float(p[7])))
        except ValueError:
            continue
    return saida


def leitura_dart(ident):
    """Leitura da DART. Do servidor do Sentinela na VPS o NDBC chega a levar ~15 s por estacao (12/2026): na rota do
    painel a leitura vencida volta na hora e renova em segundo plano (app/cache.py); cada medida traz o proprio horario."""
    return cache.obter(("ndbc", "dart", ident), DART_S, lambda: ler_dart(http_get(NDBC_DART.format(id=ident))), renovar=True)


def para_ponto(lat, lon, agora):
    """Bloco do card Mar e costa: mensagens das ultimas 24 h (mais nova primeiro) e as DART mais proximas."""
    erros = {}
    lista, erros_msg = mensagens()
    erros.update(erros_msg)
    recentes = []
    for m in lista:
        try:
            t = datetime.fromisoformat(m["t"].replace("Z", "+00:00"))
        except (ValueError, AttributeError):
            continue
        if agora - t <= timedelta(hours=TSUNAMI_JANELA_H):
            recentes.append({**m, "km": round(dist_km(lat, lon, m["lat"], m["lon"]))})
    recentes.sort(key=lambda m: m["t"], reverse=True)
    darts, oceano = [], bacia(lat, lon)
    try:
        mesmo = [s for s in estacoes_dart() if bacia(s["lat"], s["lon"]) == oceano]   # DART de outro oceano nao diz nada aqui
        perto = sorted(mesmo, key=lambda s: dist_km(lat, lon, s["lat"], s["lon"]))[:DART_PERTO_N]
    except Exception as e:  # noqa: BLE001
        perto, erros["DART"] = [], type(e).__name__
    with ThreadPoolExecutor(max(1, len(perto))) as ex:   # em paralelo, levando o contexto (cache.renovando) da rota
        lidos = [ex.submit(contextvars.copy_context().run, leitura_dart, s["id"]) for s in perto]
    for s, futuro in zip(perto, lidos):
        item = {"id": s["id"], "nome": s["nome"], "km": round(dist_km(lat, lon, s["lat"], s["lon"]))}
        try:
            lido = futuro.result()
        except Exception as e:  # noqa: BLE001
            darts.append({**item, "erro": type(e).__name__})
            continue
        limite = (agora - timedelta(hours=DART_EVENTO_H)).isoformat()
        darts.append({**item, "ultima": lido[0][0] if lido else None,
                      "evento": any(tipo in (2, 3) and t >= limite for t, tipo, _ in lido)})
    return {"fonte": FONTE, "bacia": NOME_BACIA[oceano], "mensagens": recentes, "dart": darts, "erros": erros}
