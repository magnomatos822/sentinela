"""Tempestade sem raios: nuvens de tempestade pelo infravermelho do GOES-19 (ABI banda 13), rastreadas e extrapoladas.

Por que: muita chuva forte vem sem raio (ex.: ondas de leste no litoral). O GLM (app/raios.py) nao ve essas. O
infravermelho ve o topo da nuvem: quanto mais frio, mais alta e profunda a nuvem (conveccao). Topo <= 235 K e nuvem de
tempestade; <= 221 K, forte; <= 210 K, muito forte. A chuva sai de uma estimativa pela temperatura do topo
(Auto-Estimator, Vicente et al. 1998, base do Hydro-Estimator da NOAA): sempre rotulada "estimada".

Como:
- o produto CMIP de disco cheio (`ABI-L2-CMIPF`, banda 13) sai a cada 10 min no bucket publico `noaa-goes19`. O arquivo tem
  24 MB, mas e netCDF4 em pedacos de 226x226 pixels: com o leitor por faixa (raios.LeitorFaixas) so os metadados e os
  pedacos da janela em volta dos pontos vigiados descem (~350 KB). A posicao do usuario nao sai do servidor.
- pixels frios viram celulas (componentes ligados), ligadas entre quadros pela mesma regra dos raios (raios.rastrear);
  chegada pela mesma extrapolacao (raios.chegada), com a celula levada ate agora (o quadro chega ~10-20 min depois).
- nivel so com a nuvem vai no maximo a Alerta (a chuva e estimada); Perigo pede confirmacao em terra (app/tempestade.py).
"""
import math
import threading
import time
from collections import deque
from datetime import datetime, timedelta, timezone

from . import raios
from .config import (AMARELO, LARANJA, NUVENS_BANDA, NUVENS_CRESCE, NUVENS_INTERVALO_S, NUVENS_JANELA_KM, NUVENS_LIGACAO_KM,
                     NUVENS_MIN_PX, NUVENS_PERTO_KM, NUVENS_PREFIXO, NUVENS_QUADROS, NUVENS_SOBRE_K, NUVENS_TB_K, RAIOS_BUCKET,
                     RAIOS_ETA_MIN, RAIOS_VINDO_KM, VERDE)
from .util import dist_km

FONTE = "GOES-19 ABI, infravermelho (NOAA)"


def _um(v):
    """Atributo HDF5 (escalar ou vetor de 1) -> float."""
    try:
        return float(v.ravel()[0])
    except AttributeError:
        return float(v[0]) if isinstance(v, (list, tuple)) else float(v)


# --- projecao geoestacionaria (GOES-R PUG, vol. 3, 4.2.8) ---------------------------------------------------------------
class Projecao:
    """Pixel (linha, coluna) <-> lat/lon da grade de disco cheio, pelos atributos do proprio arquivo."""

    def __init__(self, req, rpol, altura, lon0, xs, xo, ys, yo):
        self.req, self.rpol, self.H, self.lon0 = req, rpol, altura + req, math.radians(lon0)
        self.xs, self.xo, self.ys, self.yo = xs, xo, ys, yo

    @classmethod
    def do_arquivo(cls, f):
        p, xa, ya = f["goes_imager_projection"].attrs, f["x"].attrs, f["y"].attrs
        return cls(_um(p["semi_major_axis"]), _um(p["semi_minor_axis"]), _um(p["perspective_point_height"]),
                   _um(p["longitude_of_projection_origin"]), _um(xa["scale_factor"]), _um(xa["add_offset"]),
                   _um(ya["scale_factor"]), _um(ya["add_offset"]))

    def para_pixel(self, lat, lon):
        phi = math.atan((self.rpol / self.req) ** 2 * math.tan(math.radians(lat)))
        e2 = 1 - (self.rpol / self.req) ** 2
        rc = self.rpol / math.sqrt(1 - e2 * math.cos(phi) ** 2)
        lam = math.radians(lon) - self.lon0
        sx = self.H - rc * math.cos(phi) * math.cos(lam)
        sy = -rc * math.cos(phi) * math.sin(lam)
        sz = rc * math.sin(phi)
        x, y = math.asin(-sy / math.sqrt(sx * sx + sy * sy + sz * sz)), math.atan(sz / sx)
        return (y - self.yo) / self.ys, (x - self.xo) / self.xs

    def para_latlon(self, linhas, colunas):
        import numpy as np
        x = self.xo + self.xs * np.asarray(colunas, dtype=float)
        y = self.yo + self.ys * np.asarray(linhas, dtype=float)
        q = (self.req / self.rpol) ** 2
        a = np.sin(x) ** 2 + np.cos(x) ** 2 * (np.cos(y) ** 2 + q * np.sin(y) ** 2)
        b = -2 * self.H * np.cos(x) * np.cos(y)
        c = self.H ** 2 - self.req ** 2
        with np.errstate(invalid="ignore"):
            rs = (-b - np.sqrt(b * b - 4 * a * c)) / (2 * a)
        sx, sy, sz = rs * np.cos(x) * np.cos(y), -rs * np.sin(x), rs * np.cos(x) * np.sin(y)
        lat = np.degrees(np.arctan(q * sz / np.sqrt((self.H - sx) ** 2 + sy ** 2)))
        lon = np.degrees(self.lon0 - np.arctan(sy / (self.H - sx)))
        return lat, lon


# GOES-19 na posicao operacional (75,2 W), grade de disco cheio de 2 km: a mesma dos arquivos (usada nos testes)
GOES19 = Projecao(6378137.0, 6356752.31414, 35786023.0, -75.2, 5.6e-05, -0.151844, -5.6e-05, 0.151844)


def chuva_estimada(tb):
    """mm/h pela temperatura do topo (Auto-Estimator, Vicente et al. 1998). Topo acima de 241 K: zero."""
    if tb is None or tb > 241:
        return 0.0
    # topo muito frio satura a formula (sistemas grandes, com bigorna fria e chuva mais fraca): teto de 72 mm/h, como o
    # Hydro-Estimator da NOAA
    return round(min(72.0, 1.1183e11 * math.exp(-3.6382e-2 * tb ** 1.2)), 1)


# --- janelas e celulas (funcoes puras) -----------------------------------------------------------------------------------
def janelas(pontos, proj, lado=5424, km=NUVENS_JANELA_KM):
    """Retangulos de pixels (i0, i1, j0, j1) em volta dos pontos; os que se tocam viram um so."""
    rets = []
    for lat, lon in pontos:
        if not raios.coberto(lat, lon):
            continue
        d = km / 111
        dlo = d / max(0.2, math.cos(math.radians(lat)))
        cantos = [proj.para_pixel(lat + a, lon + b) for a in (-d, d) for b in (-dlo, dlo)]
        i0, i1 = int(min(c[0] for c in cantos)), int(math.ceil(max(c[0] for c in cantos)))
        j0, j1 = int(min(c[1] for c in cantos)), int(math.ceil(max(c[1] for c in cantos)))
        rets.append([max(0, i0), min(lado, i1), max(0, j0), min(lado, j1)])
    juntou = True
    while juntou:
        juntou = False
        for a in range(len(rets)):
            for b in range(a + 1, len(rets)):
                r, s = rets[a], rets[b]
                if r[0] <= s[1] and s[0] <= r[1] and r[2] <= s[3] and s[2] <= r[3]:
                    rets[a] = [min(r[0], s[0]), max(r[1], s[1]), min(r[2], s[2]), max(r[3], s[3])]
                    del rets[b]
                    juntou = True
                    break
            if juntou:
                break
    return [tuple(r) for r in rets]


def componentes(frio):
    """Grupos de pixels frios ligados (vizinhanca de 8). `frio`: matriz booleana -> lista de (linhas, colunas)."""
    import numpy as np
    alt, larg = frio.shape
    visto = np.zeros(frio.shape, dtype=bool)
    grupos = []
    for i0, j0 in zip(*np.nonzero(frio)):
        if visto[i0, j0]:
            continue
        pilha, li, co = [(int(i0), int(j0))], [], []
        visto[i0, j0] = True
        while pilha:
            i, j = pilha.pop()
            li.append(i)
            co.append(j)
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    a, b = i + di, j + dj
                    if 0 <= a < alt and 0 <= b < larg and frio[a, b] and not visto[a, b]:
                        visto[a, b] = True
                        pilha.append((a, b))
        grupos.append((li, co))
    return grupos


def celulas_do_bloco(tb, i0, j0, proj, t, limiar=NUVENS_TB_K[0], minimo=NUVENS_MIN_PX):
    """Celulas de topo frio de um bloco de temperaturas (K). Centro ponderado pelo frio, raio = percentil 90 das
    distancias ao centro, topo mais frio, fracao de topo forte e chuva estimada no nucleo (10 % mais frios)."""
    import numpy as np
    tb = np.asarray(tb, dtype=float)
    saida = []
    for li, co in componentes(np.nan_to_num(tb, nan=999.0) <= limiar):
        if len(li) < minimo:
            continue
        li, co = np.asarray(li), np.asarray(co)
        lat, lon = proj.para_latlon(li + i0, co + j0)
        v = tb[li, co]
        w = (limiar + 1) - v
        clat, clon = float(np.sum(lat * w) / np.sum(w)), float(np.sum(lon * w) / np.sum(w))
        kx = 111.32 * math.cos(math.radians(clat))
        dist = np.hypot((lon - clon) * kx, (lat - clat) * 110.57)
        saida.append({"lat": clat, "lon": clon, "raio_km": max(2.0, float(np.percentile(dist, 90))), "n": int(len(li)),
                      "t_ini": t, "tb_min": round(float(np.min(v)), 1), "forte_frac": round(float(np.mean(v <= NUVENS_TB_K[1])), 2),
                      "chuva_mmh": chuva_estimada(float(np.percentile(v, 10)))})
    return sorted(saida, key=lambda c: -c["n"])


def intensidade(c):
    """(fraca|moderada|forte, crescendo). Crescendo = area x1,5 ou topo 8 K mais frio nos ultimos 20 min (o equivalente
    do salto de raios: a tempestade esta se fortalecendo)."""
    h = c.get("hist") or []
    crescendo = False
    if len(h) >= 2:
        antes = h[max(0, len(h) - 3)]
        crescendo = h[-1]["n"] >= NUVENS_CRESCE[0] * max(1, antes["n"]) or (
            antes.get("tb_min") is not None and antes["tb_min"] - c["tb_min"] >= NUVENS_CRESCE[1])
    if c["tb_min"] <= NUVENS_TB_K[2] or (c["tb_min"] <= NUVENS_TB_K[1] and crescendo):
        return "forte", crescendo
    return ("moderada" if c["tb_min"] <= NUVENS_TB_K[1] else "fraca"), crescendo


def adiantar(c, segundos):
    """Celula levada `segundos` a frente pela velocidade (o quadro chega com atraso)."""
    if not c.get("vx") and not c.get("vy"):
        return c
    h = segundos / 3600
    return {**c, "lat": c["lat"] + c["vy"] * h / 110.57, "lon": c["lon"] + c["vx"] * h / (111.32 * math.cos(math.radians(c["lat"])))}


class Imagem:
    """Temperaturas do ultimo quadro (so as janelas lidas), para saber a borda real da nuvem perto do ponto: o raio de
    uma celula grande (sistemas de 100-300 km) e uma media e erraria "sobre voce" na borda."""

    def __init__(self, proj, blocos, limiar=NUVENS_TB_K[0]):
        self.proj, self.blocos, self.limiar = proj, blocos, limiar   # blocos: [(i0, j0, tb)]

    def borda_km(self, lat, lon, ate_km=NUVENS_PERTO_KM):
        """Distancia ate o pixel frio mais proximo (0 = embaixo da nuvem); None se o ponto nao esta numa janela."""
        import numpy as np
        i, j = self.proj.para_pixel(lat, lon)
        for i0, j0, tb in self.blocos:
            if not (i0 <= i < i0 + tb.shape[0] and j0 <= j < j0 + tb.shape[1]):
                continue
            if tb[int(i - i0), int(j - j0)] <= self.limiar:
                return 0.0
            li, co = np.nonzero(np.nan_to_num(tb, nan=999.0) <= self.limiar)
            if not len(li):
                return None
            la, lo = self.proj.para_latlon(li + i0, co + j0)
            d = np.hypot((lo - lon) * 111.32 * math.cos(math.radians(lat)), (la - lat) * 110.57)
            m = float(np.min(d))
            return m if m <= ate_km else None
        return None


def chegada_pela_borda(c, ponto, borda, horizonte_min=120):
    """Chegada de celula grande pela borda real: embaixo = agora; senao, borda / velocidade na direcao do ponto."""
    if borda is None:
        return None
    dx, dy = raios._xy(ponto, (c["lat"], c["lon"]))   # do centro ate o ponto
    dist = math.hypot(dx, dy)
    de = raios.cardeal(raios._rumo(-dx, -dy))
    if borda <= 0.5:
        return {"dist_km": round(dist, 1), "de": de, "chega": True, "eta_min": 0, "menor_km": 0.0}
    vrad = ((c.get("vx") or 0) * dx + (c.get("vy") or 0) * dy) / dist if dist else 0
    if vrad >= 3 and borda / vrad * 60 <= horizonte_min:
        return {"dist_km": round(borda, 1), "de": de, "chega": True, "eta_min": max(1, round(borda / vrad * 60)), "menor_km": 0.0}
    return {"dist_km": round(borda, 1), "de": de, "chega": False, "eta_min": None, "menor_km": round(borda, 1)}


def celulas_perto(quadros, ponto, agora, raio_km=NUVENS_PERTO_KM, imagem=None):
    """Celulas rastreadas a ate `raio_km` do ponto, com chegada (a partir de agora), intensidade e crescimento. Celula
    grande (raio > 30 km) usa a borda real da ultima imagem, quando ha."""
    if not quadros:
        return []
    t_obs = quadros[-1][0]
    por_quadro = [[c for c in cels if dist_km(ponto[0], ponto[1], c["lat"], c["lon"]) <= raio_km + 100] for _, cels in quadros]
    saida = []
    for c in raios.rastrear(por_quadro, passo=NUVENS_INTERVALO_S, ligacao_km=NUVENS_LIGACAO_KM):
        if dist_km(ponto[0], ponto[1], c["lat"], c["lon"]) > raio_km:
            continue
        nome, crescendo = intensidade(c)
        ch = raios.chegada(adiantar(c, max(0, agora - t_obs)), ponto)
        if imagem and c["raio_km"] > 30:
            borda = imagem.borda_km(*ponto)
            if borda is not None:
                # a borda e da imagem (com atraso): desconta o que a nuvem andou desde entao na direcao do ponto
                dx, dy = raios._xy(ponto, (c["lat"], c["lon"]))
                dist = math.hypot(dx, dy) or 1
                andou = max(0.0, ((c.get("vx") or 0) * dx + (c.get("vy") or 0) * dy) / dist) * max(0, agora - t_obs) / 3600
                ch = chegada_pela_borda(c, ponto, max(0.0, borda - andou)) or ch
            elif dist_km(ponto[0], ponto[1], c["lat"], c["lon"]) > c["raio_km"] * 0.5:
                ch = {**ch, "chega": False, "eta_min": None}   # longe do nucleo e sem pixel frio na janela: nao esta aqui
        saida.append({**c, "id": f"n{c['id']}", "observado": t_obs, "chegada": ch, "intensidade": nome, "crescendo": crescendo})
    return sorted(saida, key=lambda c: (not c["chegada"]["chega"], c["chegada"]["eta_min"] if c["chegada"]["eta_min"] is not None else 999,
                                        c["chegada"]["dist_km"]))


def nivel_e_motivos(celulas):
    """Nivel so pela nuvem: no maximo Alerta (chuva estimada, sem confirmacao em terra)."""
    motivos = []
    for c in celulas:
        ch, nome = c["chegada"], c["intensidade"]
        chuva = f", chuva estimada de ~{c['chuva_mmh']:.0f} mm/h" if c.get("chuva_mmh", 0) >= 5 else ""
        if ch["chega"] and ch["eta_min"]:
            n = LARANJA if ch["eta_min"] <= RAIOS_ETA_MIN[0] and nome != "fraca" else AMARELO
            motivos.append((n, f"nuvem de tempestade {nome} chega em ~{ch['eta_min']} min{chuva}"))
        elif ch["chega"]:
            n = LARANJA if c["tb_min"] <= NUVENS_SOBRE_K[1] else AMARELO
            motivos.append((n, f"nuvem de tempestade {nome} sobre você{chuva}"))
        elif ch["dist_km"] <= RAIOS_VINDO_KM and c.get("rumo") is not None and ch["menor_km"] < ch["dist_km"]:
            motivos.append((AMARELO, f"nuvem de tempestade {nome} a {ch['dist_km']:.0f} km se aproximando"))
    motivos.sort(key=lambda m: -m[0])
    return (motivos[0][0] if motivos else VERDE), [t for _, t in motivos]


# --- leitura e a thread ----------------------------------------------------------------------------------------------
def ler_quadro(chave, pontos, leitor=None):
    """(instante, celulas) de um arquivo da banda 13, so nas janelas em volta dos pontos."""
    import numpy as np
    import pyfive
    f = pyfive.File(leitor or raios.LeitorFaixas(f"{RAIOS_BUCKET}/{chave}"))
    cmi = f["CMI"]
    proj = Projecao.do_arquivo(f)
    a = cmi.attrs
    escala = _um(a["scale_factor"]) if "scale_factor" in a else 1.0
    desvio = _um(a["add_offset"]) if "add_offset" in a else 0.0
    vazio = _um(a["_FillValue"]) if "_FillValue" in a else None
    t = raios.inicio_do_nome(chave).timestamp()
    celulas, blocos = [], []
    for i0, i1, j0, j1 in janelas(pontos, proj, cmi.shape[0]):
        bruto = np.asarray(cmi[i0:i1, j0:j1])
        inteiro = bruto.dtype.kind in "iu"
        tb = bruto * escala + desvio if inteiro else bruto.astype(float)
        if vazio is not None and inteiro:
            tb = np.where(bruto == vazio, np.nan, tb)
        celulas += celulas_do_bloco(tb, i0, j0, proj, t)
        blocos.append((i0, j0, tb.astype("float32")))
    return t, celulas, Imagem(proj, blocos)


class Nuvens:
    def __init__(self, relogio=time.time, ler=ler_quadro, listar_=None, pontos=None):
        self._relogio, self._ler = relogio, ler
        self._listar = listar_ or (lambda h: raios.listar(h, NUVENS_PREFIXO, f"OR_ABI-L2-CMIPF-{NUVENS_BANDA}_"))
        self._pontos = pontos or (lambda: raios.vigia.vigiados())
        self.quadros = deque(maxlen=NUVENS_QUADROS)
        self.ultimo_arquivo = None
        self.imagem = None
        self.erro = None
        self._trava = threading.Lock()

    def passo(self):
        """Le o quadro mais novo se ainda nao leu. Devolve True se leu."""
        agora = self._relogio()
        hora = datetime.fromtimestamp(agora, timezone.utc)
        chaves = []
        for h in (hora - timedelta(hours=1), hora):
            try:
                chaves += self._listar(h)
            except Exception as e:
                self.erro = f"lista: {type(e).__name__}"
        chaves = sorted(set(chaves))
        if not chaves or chaves[-1] == self.ultimo_arquivo:
            return False
        pontos = [p for p in self._pontos() if raios.coberto(*p)]
        if not pontos:
            return False
        try:
            t, cels, *resto = self._ler(chaves[-1], pontos)
        except Exception as e:
            self.erro = type(e).__name__
            return False
        with self._trava:
            # quadro que pulou mais de um intervalo quebra a trilha (o rastreio supoe 10 min entre quadros)
            if self.quadros and t - self.quadros[-1][0] > 1.5 * NUVENS_INTERVALO_S:
                self.quadros.clear()
            self.quadros.append((t, cels))
            self.imagem = resto[0] if resto else None
        self.ultimo_arquivo, self.erro = chaves[-1], None
        return True

    def recentes(self):
        with self._trava:
            return list(self.quadros)

    def laco(self, parar):
        while not parar.is_set():
            try:
                self.passo()
            except Exception as e:   # o laco nunca morre
                self.erro = type(e).__name__
            parar.wait(60)


nuvens = Nuvens()


def para_ponto(lat, lon, n=None, agora=None):
    """Nuvens de tempestade perto do ponto: celulas com chegada, chuva estimada, nivel (ate Alerta) e motivos."""
    n = n or nuvens
    agora = agora or time.time()
    if not raios.coberto(lat, lon):
        return {"cobertura": False, "celulas": [], "nivel": None, "motivos": [], "fonte": FONTE, "observado": None}
    quadros = n.recentes()
    cels = celulas_perto(quadros, (round(lat, 2), round(lon, 2)), agora, imagem=n.imagem)
    nivel, motivos = nivel_e_motivos(cels)
    t_obs = quadros[-1][0] if quadros else None
    return {"cobertura": True, "celulas": cels, "nivel": nivel, "motivos": motivos, "fonte": FONTE, "erro": n.erro,
            "observado": t_obs, "atraso_s": round(agora - t_obs) if t_obs else None}
