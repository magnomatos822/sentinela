"""Tempestade se aproximando: raios do satelite GOES-19 (GLM, NOAA) agrupados em celulas, rastreados e extrapolados.

Por que raios: o radar publico (RainViewer) nao cobre Fortaleza e o radar nacional nao tem acesso aberto confirmado. O GLM
(Geostationary Lightning Mapper) cobre as Americas, e publico (bucket `noaa-goes19`, sem chave) e sai a cada 20 s. Uma
tempestade que da raio aparece; chuva forte sem raio nao (para essa continua a previsao do card Tempo).

Como:
- cada arquivo `.nc` (netCDF4/HDF5, ~520 KB) e lido com `pyfive` sobre um leitor HTTP por faixa: so os metadados e as
  variaveis de raio descem (~140 KB). O arquivo e o mesmo para o mundo inteiro: nada da posicao do usuario sai daqui.
- uma thread guarda os raios da ultima hora em memoria. Sem motivo, le 1 arquivo a cada 10 min (vigilancia); com raio a
  <= 300 km de um ponto vigiado, previsao de trovoada/instabilidade ou aviso de tempestade, le todos (ativo).
- funcoes puras: agrupar em celulas (janelas de 10 min), ligar as celulas entre janelas (trilha de 40 min), velocidade e
  rumo, chegada no ponto por extrapolacao em linha reta, intensidade pela taxa de raios e "salto de raios".
Limiares em config.py (RAIOS_*): heuristicas de triagem, nao previsao oficial.
"""
import io
import math
import re
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone

from . import cache, config
from .config import (ALAG_EFEITO_KM, AMARELO, LARANJA, RAIOS_ATIVO_DEPOIS_S, RAIOS_BLOCO, RAIOS_BUCKET, RAIOS_CAPE_GATILHO, RAIOS_CELULA_KM,
                     RAIOS_COBERTURA, RAIOS_ETA_MIN, RAIOS_HORIZONTE_MIN, RAIOS_JANELA_S, RAIOS_JANELAS, RAIOS_LIGACAO_KM,
                     RAIOS_MARGEM_KM, RAIOS_MEMORIA_S, RAIOS_NIVEL_KM, RAIOS_PERTO_KM, RAIOS_PONTO_TTL_S, RAIOS_SALTO_X,
                     RAIOS_TAXA, RAIOS_VIGILANCIA_S, RAIOS_VINDO_KM, TIMEOUT, UA, VERDE, VERMELHO)
from .util import dist_km

FONTE = "GOES-19 GLM (NOAA)"
PREFIXO = "GLM-L2-LCFA"
PONTOS_CARDEAIS = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"]


# --- leitura dos arquivos ----------------------------------------------------------------------------------------------
class LeitorFaixas(io.RawIOBase):
    """Arquivo remoto lido por faixas (HTTP Range) em blocos: o pyfive so pede o que precisa (metadados e variaveis)."""

    def __init__(self, url, bloco=RAIOS_BLOCO, abrir=None):
        self.url, self.bloco, self.pos, self.blocos, self.baixado = url, bloco, 0, {}, 0
        self._abrir = abrir or (lambda req: urllib.request.urlopen(req, timeout=TIMEOUT))
        with self._abrir(urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})) as r:
            self.tamanho = int(r.headers["Content-Length"])

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, deslocamento, de=0):
        self.pos = deslocamento if de == 0 else self.pos + deslocamento if de == 1 else self.tamanho + deslocamento
        return self.pos

    def _bloco(self, i):
        if i not in self.blocos:
            ini = i * self.bloco
            fim = min(self.tamanho, ini + self.bloco) - 1
            req = urllib.request.Request(self.url, headers={"Range": f"bytes={ini}-{fim}", "User-Agent": UA})
            with self._abrir(req) as r:
                self.blocos[i] = r.read()
            self.baixado += len(self.blocos[i])
        return self.blocos[i]

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.tamanho - self.pos
        saida = bytearray()
        while n > 0 and self.pos < self.tamanho:
            i = self.pos // self.bloco
            b = self._bloco(i)
            pedaco = b[self.pos - i * self.bloco:self.pos - i * self.bloco + n]
            if not pedaco:
                break
            saida += pedaco
            self.pos += len(pedaco)
            n -= len(pedaco)
        return bytes(saida)

    def readinto(self, buf):
        d = self.read(len(buf))
        buf[:len(d)] = d
        return len(d)


def inicio_do_nome(chave):
    """Hora (UTC) de inicio do arquivo pelo nome: ..._s20263242100000_... = ano 2026, dia 324, 21:00:00.0."""
    m = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)_", chave)
    if not m:
        return None
    ano, dia, h, mi, s, _ = (int(x) for x in m.groups())
    return datetime(ano, 1, 1, h, mi, s, tzinfo=timezone.utc) + timedelta(days=dia - 1)


def listar(hora, base=PREFIXO, inicio=""):
    """Arquivos de uma hora (UTC), em ordem. Lista do S3 em cache curto (sai um arquivo novo a cada 20 s). `base` e
    `inicio` servem a outros produtos do mesmo satelite (ex.: infravermelho do ABI em app/nuvens.py)."""
    prefixo = f"{base}/{hora:%Y/%j/%H}/{inicio}"

    def buscar():
        req = urllib.request.Request(f"{RAIOS_BUCKET}/?list-type=2&prefix={prefixo}", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            texto = r.read().decode("utf-8", "replace")
        return sorted(re.findall(r"<Key>(" + re.escape(prefixo) + r"[^<]*\.nc)</Key>", texto))
    return cache.obter(("glm_lista", prefixo), 15, buscar, ttl_falha=30)


def ler_raios(chave, abrir_arquivo=None, leitor=None):
    """[(t, lat, lon, energia)] dos raios bons (flash_quality_flag == 0) de um arquivo. `t` = inicio do arquivo (s)."""
    import pyfive   # so carrega quando ha arquivo para ler (numpy pesa na partida)
    abrir_arquivo = abrir_arquivo or pyfive.File
    t0 = inicio_do_nome(chave)
    f = leitor or LeitorFaixas(f"{RAIOS_BUCKET}/{chave}")
    with abrir_arquivo(f) as h:
        lat = h["flash_lat"][:]
        lon = h["flash_lon"][:]
        energia = h["flash_energy"][:] if "flash_energy" in h else [0] * len(lat)
        qualidade = h["flash_quality_flag"][:] if "flash_quality_flag" in h else [0] * len(lat)
    t = t0.timestamp() if t0 else time.time()
    return [(t, float(a), float(o), float(e)) for a, o, e, q in zip(lat, lon, energia, qualidade) if int(q) == 0]


def coberto(lat, lon):
    la0, la1, lo0, lo1 = RAIOS_COBERTURA
    return la0 <= lat <= la1 and lo0 <= lon <= lo1


# --- funcoes puras: celulas, trilhas, chegada ----------------------------------------------------------------------------
def _xy(p, ref):
    """km a leste e ao norte de `ref` (projecao local; erro desprezivel a algumas centenas de km)."""
    return ((p[1] - ref[1]) * 111.32 * math.cos(math.radians(ref[0])), (p[0] - ref[0]) * 110.57)


def _rumo(dx, dy):
    return (math.degrees(math.atan2(dx, dy)) + 360) % 360


def cardeal(graus):
    return PONTOS_CARDEAIS[int(((graus % 360) + 22.5) // 45) % 8]


def agrupar(raios, raio_km=RAIOS_CELULA_KM, minimo=3):
    """Raios -> celulas (uniao de raios a ate `raio_km` entre si). Celula: centro, raio (p90), n, energia, t_ini, t_fim."""
    if not raios:
        return []
    passo = raio_km / 111.0
    grade = {}
    for i, r in enumerate(raios):
        grade.setdefault((int(r[1] // passo), int(r[2] // passo)), []).append(i)
    pai = list(range(len(raios)))

    def raiz(i):
        while pai[i] != i:
            pai[i] = pai[pai[i]]
            i = pai[i]
        return i
    for (gx, gy), idx in grade.items():
        vizinhos = [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j in grade.get((gx + dx, gy + dy), [])]
        for i in idx:
            for j in vizinhos:
                if j > i and dist_km(raios[i][1], raios[i][2], raios[j][1], raios[j][2]) <= raio_km:
                    pai[raiz(i)] = raiz(j)
    grupos = {}
    for i in range(len(raios)):
        grupos.setdefault(raiz(i), []).append(raios[i])
    celulas = []
    for g in grupos.values():
        if len(g) < minimo:
            continue
        lat = sum(r[1] for r in g) / len(g)
        lon = sum(r[2] for r in g) / len(g)
        dists = sorted(dist_km(lat, lon, r[1], r[2]) for r in g)
        celulas.append({"lat": lat, "lon": lon, "n": len(g), "raio_km": max(3.0, dists[int(0.9 * (len(dists) - 1))]),
                        "energia": sum(r[3] for r in g), "t_ini": min(r[0] for r in g), "t_fim": max(r[0] for r in g)})
    return sorted(celulas, key=lambda c: -c["n"])


def janelas(raios, agora, passo=RAIOS_JANELA_S, n=RAIOS_JANELAS):
    """Raios separados em `n` janelas de `passo` s, da mais antiga para a atual."""
    saida = [[] for _ in range(n)]
    for r in raios:
        k = int((agora - r[0]) // passo)
        if 0 <= k < n:
            saida[n - 1 - k].append(r)
    return saida


def rastrear(celulas_por_janela, passo=RAIOS_JANELA_S, ligacao_km=RAIOS_LIGACAO_KM):
    """Trilhas das celulas da janela atual: liga cada uma a mais proxima compativel da janela anterior, voltando ate onde
    der. Velocidade (km/h) e rumo pela media ponderada dos deslocamentos (o mais recente pesa mais)."""
    if not celulas_por_janela or not celulas_por_janela[-1]:
        return []
    trilhas = []
    for c in celulas_por_janela[-1]:
        caminho = [c]
        atual = c
        for anteriores in reversed(celulas_por_janela[:-1]):
            cand = [(dist_km(atual["lat"], atual["lon"], a["lat"], a["lon"]), a) for a in anteriores]
            cand = [x for x in cand if x[0] <= ligacao_km]
            if not cand:
                break
            atual = min(cand, key=lambda x: x[0])[1]
            caminho.append(atual)
        caminho.reverse()   # mais antiga primeiro
        vx = vy = peso = 0.0
        for k in range(1, len(caminho)):
            dx, dy = _xy((caminho[k]["lat"], caminho[k]["lon"]), (caminho[k - 1]["lat"], caminho[k - 1]["lon"]))
            w = k
            vx += w * dx
            vy += w * dy
            peso += w
        vel = rumo = None
        if peso:
            vx, vy = vx / peso * 3600 / passo, vy / peso * 3600 / passo   # km por janela -> km/h
            vel = math.hypot(vx, vy)
            rumo = _rumo(vx, vy) if vel >= 3 else None   # andando menos que 3 km/h: parada
            if rumo is None:
                vx = vy = 0.0
        taxas = [x["n"] / (passo / 60) for x in caminho]
        trilhas.append({**c, "trilha": [{"lat": x["lat"], "lon": x["lon"]} for x in caminho], "vel_kmh": vel, "rumo": rumo,
                        "vx": vx if peso else None, "vy": vy if peso else None, "taxa": taxas[-1], "taxas": taxas,
                        "hist": [{"n": x["n"], "tb_min": x.get("tb_min")} for x in caminho],
                        "id": f"{round(caminho[0]['lat'], 2)},{round(caminho[0]['lon'], 2)},{int(caminho[0]['t_ini'] // 60)}"})
    return trilhas


def chegada(c, ponto, horizonte_min=RAIOS_HORIZONTE_MIN, margem_km=RAIOS_MARGEM_KM):
    """Distancia agora, menor distancia prevista e minutos ate chegar (extrapolacao em linha reta)."""
    x, y = _xy((c["lat"], c["lon"]), ponto)   # celula em relacao ao ponto
    dist = math.hypot(x, y)
    alcance = c["raio_km"] + margem_km
    saida = {"dist_km": round(dist, 1), "de": cardeal(_rumo(x, y)), "chega": dist <= alcance, "eta_min": 0 if dist <= alcance else None,
             "menor_km": round(dist, 1)}
    if dist <= alcance or not c.get("vx") and not c.get("vy"):
        return saida
    vx, vy = c["vx"] / 60, c["vy"] / 60   # km/min
    v2 = vx * vx + vy * vy
    t_menor = max(0.0, -(x * vx + y * vy) / v2)   # instante da menor distancia
    menor = math.hypot(x + vx * t_menor, y + vy * t_menor)
    saida["menor_km"] = round(menor, 1)
    if menor <= alcance and t_menor <= horizonte_min:
        # entra no alcance: resolve |p + v t| = alcance (raiz menor)
        b = 2 * (x * vx + y * vy)
        cc = x * x + y * y - alcance * alcance
        t = (-b - math.sqrt(max(0.0, b * b - 4 * v2 * cc))) / (2 * v2)
        saida.update({"chega": True, "eta_min": max(0, round(t))})
    return saida


def intensidade(c):
    """fraca / moderada / forte pela taxa de raios; salto de raios = taxa atual >= 2x a media das janelas anteriores."""
    taxa = c.get("taxa", 0)
    anteriores = c.get("taxas", [])[:-1]
    media = sum(anteriores) / len(anteriores) if anteriores else None
    salto = bool(media is not None and taxa >= 5 and taxa >= RAIOS_SALTO_X * max(media, 0.5))
    nome = "forte" if taxa >= RAIOS_TAXA[1] else "moderada" if taxa >= RAIOS_TAXA[0] else "fraca"
    return nome, salto


def nivel_e_motivos(celulas, raio_mais_perto_km):
    """Nivel do ponto na escala de 4 (observacao medida pode chegar a Perigo) e os motivos em texto."""
    motivos = []
    if raio_mais_perto_km is not None:
        for n, km in zip((VERMELHO, LARANJA, AMARELO), reversed(RAIOS_NIVEL_KM)):
            if raio_mais_perto_km <= km:
                motivos.append((n, f"raio a {raio_mais_perto_km:.0f} km de você nos últimos 10 min ({FONTE})"))
                break
    for c in celulas:
        ch, (nome, salto) = c["chegada"], (c["intensidade"], c["salto"])
        if ch["chega"] and ch["eta_min"] is not None and ch["eta_min"] > 0:
            quando = f"chega em ~{ch['eta_min']} min"
            if salto and nome == "forte" and ch["eta_min"] <= RAIOS_ETA_MIN[1]:
                motivos.append((VERMELHO, f"tempestade forte, com raios aumentando, {quando}"))
            elif ch["eta_min"] <= RAIOS_ETA_MIN[0]:
                motivos.append((LARANJA, f"tempestade {nome} com raios {quando}"))
            else:
                motivos.append((AMARELO, f"tempestade {nome} com raios a {ch['dist_km']:.0f} km vindo na sua direção"))
        elif ch["chega"]:
            motivos.append((LARANJA, f"tempestade {nome} com raios sobre você agora"))
        elif ch["dist_km"] <= RAIOS_VINDO_KM and c.get("rumo") is not None and ch["menor_km"] < ch["dist_km"]:
            motivos.append((AMARELO, f"tempestade {nome} a {ch['dist_km']:.0f} km se aproximando (deve passar a {ch['menor_km']:.0f} km)"))
    motivos.sort(key=lambda m: -m[0])
    return (motivos[0][0] if motivos else VERDE), [t for _, t in motivos]


def celulas_perto(raios, ponto, agora, raio_km=RAIOS_PERTO_KM):
    """Celulas rastreadas a ate `raio_km` do ponto, com chegada e intensidade; mais urgentes primeiro."""
    perto = [r for r in raios if abs(r[1] - ponto[0]) <= raio_km / 100 and abs(r[2] - ponto[1]) <= raio_km / 100
             and dist_km(ponto[0], ponto[1], r[1], r[2]) <= raio_km]
    por_janela = [agrupar(j) for j in janelas(perto, agora)]
    saida = []
    for c in rastrear(por_janela):
        nome, salto = intensidade(c)
        saida.append({**c, "chegada": chegada(c, ponto), "intensidade": nome, "salto": salto})
    return sorted(saida, key=lambda c: (not c["chegada"]["chega"], c["chegada"]["eta_min"] if c["chegada"]["eta_min"] is not None else 999,
                                        c["chegada"]["dist_km"]))


# --- memoria de raios e a thread -------------------------------------------------------------------------------------
class Vigia:
    """Raios da ultima hora em memoria e os pontos vigiados. Uma thread so le os arquivos novos."""

    def __init__(self, relogio=time.time, ler=ler_raios, listar_=listar):
        self._relogio, self._ler, self._listar = relogio, ler, listar_
        self._trava = threading.Lock()
        self.raios = []           # (t, lat, lon, energia)
        self.lidos = set()
        self.pontos = {}          # (lat, lon) a 0,1 grau -> ultimo pedido
        self.fixos = []           # ponto do .env e casas (atualizados pelo laco)
        self.motivo_previsao = False
        self.ultimo_perto = 0.0   # ultimo raio a <= RAIOS_PERTO_KM de um ponto vigiado
        self.ultima_vigilancia = 0.0
        self.ultimo_arquivo = None
        self.baixado = 0
        self.erro = None
        self._thread = None

    def pedir(self, lat, lon):
        """Ponto consultado no painel: vigiado por 30 min (so em memoria, arredondado)."""
        with self._trava:
            self.pontos[(round(lat, 1), round(lon, 1))] = self._relogio()

    def vigiados(self):
        agora = self._relogio()
        with self._trava:
            for k in [k for k, t in self.pontos.items() if agora - t > RAIOS_PONTO_TTL_S]:
                del self.pontos[k]
            return list(self.pontos) + list(self.fixos)

    def ativo(self):
        return self.motivo_previsao or self._relogio() - self.ultimo_perto <= RAIOS_ATIVO_DEPOIS_S

    def acrescentar(self, novos):
        agora = self._relogio()
        pontos = self.vigiados()
        perto = any(dist_km(p[0], p[1], r[1], r[2]) <= RAIOS_PERTO_KM for r in novos for p in pontos
                    if abs(r[1] - p[0]) < 3 and abs(r[2] - p[1]) < 3)
        with self._trava:
            self.raios = [r for r in self.raios if agora - r[0] <= RAIOS_MEMORIA_S] + [r for r in novos if coberto(r[1], r[2])]
            if perto:
                self.ultimo_perto = agora

    def passo(self):
        """Uma volta: le os arquivos que faltam (ativo) ou o mais novo (vigilancia, a cada 10 min). Devolve quantos leu."""
        agora = self._relogio()
        if not self.ativo() and agora - self.ultima_vigilancia < RAIOS_VIGILANCIA_S:
            return 0
        hora = datetime.fromtimestamp(agora, timezone.utc)
        chaves = []
        for h in (hora - timedelta(hours=1), hora):
            try:
                chaves += self._listar(h)
            except Exception as e:
                self.erro = f"lista: {type(e).__name__}"
        chaves = sorted(set(chaves))
        recentes = [k for k in chaves if (inicio_do_nome(k) or hora).timestamp() >= agora - RAIOS_MEMORIA_S and k not in self.lidos]
        if not recentes:
            return 0
        # ativo: tudo o que falta, mas no maximo os 30 mais novos (10 min) se atrasou; vigilancia: so o mais novo
        alvo = recentes[-30:] if self.ativo() else recentes[-1:]
        if not self.ativo():
            self.ultima_vigilancia = agora
        lidos = 0
        for k in alvo:
            try:
                self.acrescentar(self._ler(k))
                self.ultimo_arquivo = k
                self.erro = None
                lidos += 1
            except Exception as e:
                self.erro = f"{type(e).__name__}"
            self.lidos.add(k)
        self.lidos = {k for k in self.lidos if k in set(chaves)}
        return lidos

    def atualizar_fixos(self, fixos, motivo_previsao):
        with self._trava:
            self.fixos = [(round(a, 1), round(o, 1)) for a, o in fixos]
        self.motivo_previsao = motivo_previsao

    def laco(self, parar, fixos=None):
        """`fixos()` -> (pontos fixos, motivo de previsao), consultado a cada 10 min (ponto do .env, casas, previsao)."""
        ultimo_fixo = 0.0
        while not parar.is_set():
            try:
                if fixos and self._relogio() - ultimo_fixo >= RAIOS_VIGILANCIA_S:
                    ultimo_fixo = self._relogio()
                    self.atualizar_fixos(*fixos())
                self.passo()
            except Exception as e:   # o laco nunca morre
                self.erro = type(e).__name__
            parar.wait(15 if self.ativo() else 60)

    def recentes(self):
        with self._trava:
            return list(self.raios)


vigia = Vigia()


def fixos_do_servidor():
    """Ponto do .env e casas das contas, e se a previsao de algum deles (ou um ponto do painel) pede o modo ativo."""
    from . import casas, tempo   # import tardio: evita ciclo na partida
    pontos = [(config.CASA_LAT, config.CASA_LON)]
    try:
        c = casas.con()
        pontos += [(x["lat"], x["lon"]) for x in casas.todas(c)]
        c.close()
    except Exception:
        pass

    def previsao(p):
        try:
            t = tempo.para_ponto(p[0], p[1])
            agora = datetime.now(timezone.utc)
            return [h for h in t.get("serie") or [] if isinstance(h.get("t"), datetime) and h["t"] >= agora]
        except Exception:
            return []
    return pontos, avaliar_previsao(pontos + vigia.vigiados(), previsao)


def avaliar_previsao(pontos, previsao):
    """Liga o modo ativo se algum ponto tiver trovoada (95/96/99) ou CAPE alto previsto nas proximas 6 h."""
    for p in pontos:
        for h in (previsao(p) or [])[:6]:
            if h.get("codigo") in (95, 96, 99) or (h.get("cape") or 0) >= RAIOS_CAPE_GATILHO:
                return True
    return False


# --- para o painel ---------------------------------------------------------------------------------------------------
def para_ponto(lat, lon, v=None, agora=None, previsao_hora=None):
    """Tempestades com raios perto do ponto: celulas com chegada, raios recentes para o mapa, nivel e efeitos."""
    v = v or vigia
    agora = agora or time.time()
    if not coberto(lat, lon):
        return {"cobertura": False, "ativo": False, "celulas": [], "raios": [], "nivel": None, "motivos": [], "efeitos": [],
                "fonte": FONTE, "nota": "Fonte não cobre sua região: o GLM do GOES-19 vê só as Américas."}
    v.pedir(lat, lon)
    ponto = (round(lat, 2), round(lon, 2))
    raios = v.recentes()
    celulas = celulas_perto(raios, ponto, agora)
    recentes = [r for r in raios if agora - r[0] <= RAIOS_JANELA_S]
    mais_perto = min((dist_km(ponto[0], ponto[1], r[1], r[2]) for r in recentes
                      if abs(r[1] - ponto[0]) < 1 and abs(r[2] - ponto[1]) < 1), default=None)
    nivel, motivos = nivel_e_motivos(celulas, mais_perto)
    mapa = [{"lat": round(r[1], 3), "lon": round(r[2], 3), "idade_min": round((agora - r[0]) / 60)} for r in raios
            if agora - r[0] <= 1800 and dist_km(ponto[0], ponto[1], r[1], r[2]) <= 150][-600:]
    efeitos = []
    chegando = next((c for c in celulas if c["chegada"]["chega"]), None)
    if chegando or (mais_perto is not None and mais_perto <= RAIOS_NIVEL_KM[0]):
        efeitos.append("Raio: abrigue-se num prédio ou carro fechado; nunca embaixo de árvore, em campo aberto ou na água.")
        if chegando and previsao_hora:
            h = previsao_hora(agora + 60 * (chegando["chegada"]["eta_min"] or 0))
            if h and (h.get("rajada") or 0) >= 40:
                efeitos.append(f"Rajadas de até {h['rajada']:.0f} km/h previstas para a chegada (Open-Meteo): galhos, placas e fios.")
            if h and (h.get("chuva") or 0) >= 5:
                efeitos.append(f"Chuva de até {h['chuva']:.0f} mm/h prevista: ruas podem alagar em pontos baixos e perto de canais.")
        if chegando:
            try:
                from . import alagamentos
                frase = alagamentos.efeito(ponto[0], ponto[1], ALAG_EFEITO_KM)
            except Exception:
                frase = None
            if frase:
                efeitos.append(frase)
    ultimo = v.ultimo_arquivo
    t_ultimo = inicio_do_nome(ultimo) if ultimo else None
    return {"cobertura": True, "ativo": v.ativo(), "atraso_s": round(agora - t_ultimo.timestamp()) if t_ultimo else None,
            "celulas": [{"id": c["id"], "lat": round(c["lat"], 3), "lon": round(c["lon"], 3), "raio_km": round(c["raio_km"], 1),
                         "raios_10min": c["n"], "taxa": round(c["taxa"], 1), "intensidade": c["intensidade"], "salto": c["salto"],
                         "vel_kmh": round(c["vel_kmh"]) if c["vel_kmh"] is not None else None,
                         "rumo": round(c["rumo"]) if c["rumo"] is not None else None, "trilha": c["trilha"], **c["chegada"]}
                        for c in celulas[:8]],
            "raios": mapa, "raio_mais_perto_km": round(mais_perto, 1) if mais_perto is not None else None,
            "nivel": nivel, "motivos": motivos, "efeitos": efeitos, "fonte": FONTE, "erro": v.erro,
            "observado": datetime.fromtimestamp(agora, timezone.utc).isoformat(),
            "nota": "Só tempestades com raios aparecem; chuva forte sem raio fica na previsão do card Tempo."}
