"""Embarcacoes (AIS) perto do usuario, pelo aisstream.io (WebSocket; chave gratuita em AISSTREAM_KEY).

Uma thread mantem UMA conexao assinando as areas dos pontos pedidos nos ultimos EMB_AREA_TTL_S (a fonte limita
3 conexoes por conta e 1 troca de assinatura por segundo). As mensagens alimentam um dicionario MMSI -> embarcacao
em memoria; quem fica EMB_EXPIRA_S sem posicao nova sai. A area enviada e um retangulo em volta do ponto arredondado
a 0,1 grau (~11 km), nao a posicao do usuario (AGENTS.md regra 7).

A cobertura depende de antenas terrestres de voluntarios: em 11/2026 nenhum navio na costa do Ceara em 3 min, contra
35 em Santos. Sem chave o bloco fica inativo; sem nada recebido depois de alguns minutos, o painel diz que nenhum
receptor cobre a orla (em vez de mostrar uma lista vazia como se o mar estivesse vazio).
"""
import json
import logging
import math
import threading
import time
from datetime import datetime, timezone

from . import config
from .config import EMB_AREA_TTL_S, EMB_EXPIRA_S, EMB_MAX_AREAS, EMB_RAIO_KM
from .util import dist_km

log = logging.getLogger("sentinela")
URL = "wss://stream.aisstream.io/v0/stream"
TIPOS_MSG = ["PositionReport", "StandardClassBPositionReport", "ExtendedClassBPositionReport", "ShipStaticData",
             "StaticDataReport"]
STATUS = {0: "navegando (motor)", 1: "fundeado", 2: "sem governo", 3: "manobra restrita", 4: "restrito pelo calado",
          5: "atracado", 6: "encalhado", 7: "pescando", 8: "navegando (vela)", 14: "AIS-SART ativo"}
SOCORRO = {"970": "AIS-SART (busca e salvamento)", "972": "homem ao mar (MOB)", "974": "radiobaliza (EPIRB-AIS)"}


def categoria(tipo):
    """Codigo de tipo de navio do AIS (ITU-R M.1371) -> categoria do painel; None = desconhecido."""
    if not isinstance(tipo, int) or tipo <= 0:
        return None
    if tipo == 30:
        return "pesca"
    if tipo in (36, 37):
        return "recreio"
    if 60 <= tipo <= 69:
        return "passageiros"
    if 70 <= tipo <= 79:
        return "carga"
    if 80 <= tipo <= 89:
        return "tanque"
    if 31 <= tipo <= 35 or 50 <= tipo <= 59:
        return "servico"  # reboque, dragagem, pratico, busca e salvamento, rebocador, autoridade...
    return "outro"


def _num(v, invalido=None):
    return v if isinstance(v, (int, float)) and v != invalido else None


def _texto(v):
    t = (v or "").replace("@", " ").strip() if isinstance(v, str) else ""
    return " ".join(t.split()) or None


def _quando(md):
    """MetaData.time_utc "2026-11-11 23:03:19.123456789 +0000 UTC" -> datetime UTC (ou agora)."""
    t = (md.get("time_utc") or "")[:19]
    try:
        return datetime.strptime(t, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except ValueError:
        return datetime.now(timezone.utc)


def caixa(area):
    """Retangulo assinado em volta do centro arredondado: cobre EMB_RAIO_KM de qualquer ponto da celula de 0,1 grau."""
    la, lo = area
    dla = (EMB_RAIO_KM + 8) / 111
    dlo = min(dla / max(0.2, math.cos(math.radians(la))), 5)
    return [[round(la - dla, 3), round(lo - dlo, 3)], [round(la + dla, 3), round(lo + dlo, 3)]]


class Rastreador:
    INTERVALO_ASSINATURA_S = 1.1          # a fonte fecha a conexao com mais de 1 troca de assinatura por segundo

    def __init__(self, conectar=None, relogio=time.monotonic):
        self._conectar = conectar
        self._relogio = relogio
        self._trava = threading.Lock()
        self.areas = {}      # (lat, lon) a 0,1 grau -> ultimo pedido (relogio)
        self.desde = {}      # area -> quando passou a ser assinada
        self.navios = {}     # mmsi -> dados
        self.versao = 0      # muda quando o conjunto de areas muda: a thread reassina
        self.conectado = False
        self.erro = None
        self._thread = None

    # --- areas -----------------------------------------------------------------------------------
    def pedir(self, lat, lon):
        """Registra a area do ponto e devolve quando ela comecou a ser assinada. Sobe a thread se houver chave."""
        area = (round(lat, 1), round(lon, 1))
        agora = self._relogio()
        with self._trava:
            nova = area not in self.areas
            self.areas[area] = agora
            if nova:
                self.desde[area] = agora
                self.versao += 1
            self._podar(agora)
            inicio = self.desde.get(area, agora)
        if config.AISSTREAM_KEY and (self._thread is None or not self._thread.is_alive()):
            self._thread = threading.Thread(target=self.laco, args=(threading.Event(),), name="ais", daemon=True)
            self._thread.start()
        return inicio

    def _podar(self, agora):
        """Tira areas sem pedido ha EMB_AREA_TTL_S e, acima de EMB_MAX_AREAS, as pedidas ha mais tempo."""
        fora = [a for a, t in self.areas.items() if agora - t > EMB_AREA_TTL_S]
        restantes = sorted((a for a in self.areas if a not in fora), key=self.areas.get)
        fora += restantes[:max(0, len(restantes) - EMB_MAX_AREAS)]
        for a in fora:
            del self.areas[a]
            self.desde.pop(a, None)
        if fora:
            self.versao += 1

    def assinatura(self, chave):
        with self._trava:
            self._podar(self._relogio())
            caixas = [caixa(a) for a in self.areas]
            versao = self.versao
        return versao, ({"APIKey": chave, "BoundingBoxes": caixas, "FilterMessageTypes": TIPOS_MSG} if caixas else None)

    # --- mensagens -------------------------------------------------------------------------------
    def processar(self, m):
        tipo = m.get("MessageType")
        md = m.get("MetaData") or {}
        mmsi = str(md.get("MMSI") or "").strip()
        if not mmsi or tipo not in TIPOS_MSG:
            return
        corpo = (m.get("Message") or {}).get(tipo) or {}
        agora = self._relogio()
        with self._trava:
            n = self.navios.setdefault(mmsi, {"mmsi": mmsi, "nome": None, "tipo": None, "destino": None, "lat": None,
                                              "lon": None, "sog": None, "cog": None, "proa": None, "status": None,
                                              "quando": None, "visto": None, "tocado": agora})
            n["tocado"] = agora
            nome = _texto(md.get("ShipName"))
            if tipo in ("PositionReport", "StandardClassBPositionReport", "ExtendedClassBPositionReport"):
                la, lo = _num(corpo.get("Latitude"), 91), _num(corpo.get("Longitude"), 181)
                if la is None or lo is None or not corpo.get("Valid", True):
                    return
                n.update(lat=la, lon=lo, sog=_num(corpo.get("Sog"), 102.3), cog=_num(corpo.get("Cog"), 360),
                         proa=_num(corpo.get("TrueHeading"), 511), quando=_quando(md), visto=agora)
                if tipo == "PositionReport":
                    n["status"] = corpo.get("NavigationalStatus")
                if tipo == "ExtendedClassBPositionReport":
                    nome = _texto(corpo.get("Name")) or nome
                    n["tipo"] = corpo.get("Type") or n["tipo"]
            elif tipo == "ShipStaticData":
                nome = _texto(corpo.get("Name")) or nome
                n["tipo"] = corpo.get("Type") or n["tipo"]
                n["destino"] = _texto(corpo.get("Destination")) or n["destino"]
            elif tipo == "StaticDataReport":
                nome = _texto((corpo.get("ReportA") or {}).get("Name")) or nome
                b = corpo.get("ReportB") or {}
                if b.get("Valid", True) and b.get("ShipType"):
                    n["tipo"] = b["ShipType"]
            if nome:
                n["nome"] = nome

    def listar(self, lat, lon, raio_km=EMB_RAIO_KM):
        agora = self._relogio()
        saida = []
        with self._trava:
            for k in [k for k, n in self.navios.items() if agora - n["tocado"] > EMB_EXPIRA_S]:
                del self.navios[k]
            for n in self.navios.values():
                if n["visto"] is None or agora - n["visto"] > EMB_EXPIRA_S:
                    continue  # sem posicao recente (so dados estaticos chegando)
                km = dist_km(lat, lon, n["lat"], n["lon"])
                if km > raio_km:
                    continue
                socorro = SOCORRO.get(n["mmsi"][:3])
                saida.append({"mmsi": n["mmsi"], "nome": n["nome"], "categoria": categoria(n["tipo"]), "tipo": n["tipo"],
                              "lat": round(n["lat"], 5), "lon": round(n["lon"], 5), "km": round(km, 1),
                              "sog": n["sog"], "rumo": n["cog"] if n["cog"] is not None else n["proa"],
                              "parado": n["sog"] is not None and n["sog"] < 0.5,
                              "status": "SINAL DE SOCORRO" if socorro else STATUS.get(n["status"]),
                              "destino": n["destino"], "quando": n["quando"],
                              "idade_min": round((agora - n["visto"]) / 60), "socorro": socorro})
        return sorted(saida, key=lambda x: (not x["socorro"], x["km"]))

    # --- conexao ---------------------------------------------------------------------------------
    def laco(self, parar):
        """Conecta, assina, le e reassina quando as areas mudam; sem areas, desconecta. Nunca levanta excecao."""
        espera = 5
        while not parar.is_set():
            chave = config.AISSTREAM_KEY
            versao, sub = self.assinatura(chave)
            if not chave or not sub:
                self.conectado = False
                parar.wait(10)
                continue
            try:
                conectar = self._conectar
                if conectar is None:
                    from websockets.sync.client import connect as conectar
                with conectar(URL, open_timeout=20, compression="deflate") as ws:
                    ws.send(json.dumps(sub))
                    self.conectado, self.erro, espera = True, None, 5
                    ultimo_envio = time.monotonic()
                    while not parar.is_set():
                        try:
                            bruto = ws.recv(timeout=1)
                        except TimeoutError:
                            bruto = None
                        if bruto:
                            m = json.loads(bruto)
                            if isinstance(m, dict) and m.get("error"):
                                raise RuntimeError(f"aisstream: {m['error']}")
                            self.processar(m)
                        if self.versao != versao and time.monotonic() - ultimo_envio >= self.INTERVALO_ASSINATURA_S:
                            versao, sub = self.assinatura(chave)
                            if not sub:
                                break  # ninguem olhando: fecha a conexao
                            ws.send(json.dumps(sub))
                            ultimo_envio = time.monotonic()
            except Exception as e:  # nunca derrubar a thread; a chave nunca vai para o log
                self.erro = f"aisstream indisponível ({type(e).__name__})" if not isinstance(e, RuntimeError) else str(e)
                log.warning("AIS: %s", self.erro)
            self.conectado = False
            parar.wait(espera)
            espera = min(espera * 2, 120)


rastreador = Rastreador()


def para_ponto(lat, lon, r=None):
    r = r or rastreador
    if not config.AISSTREAM_KEY:
        return {"ativo": False, "raio_km": EMB_RAIO_KM, "navios": []}
    inicio = r.pedir(lat, lon)
    navios = r.listar(lat, lon)
    por = {}
    for n in navios:
        por[n["categoria"] or "desconhecido"] = por.get(n["categoria"] or "desconhecido", 0) + 1
    return {"ativo": True, "raio_km": EMB_RAIO_KM, "conectado": r.conectado, "erro": r.erro,
            "minutos_coletando": int((r._relogio() - inicio) // 60), "total": len(navios), "por_categoria": por,
            "navios": navios[:200]}
