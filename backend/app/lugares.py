"""Busca de lugares por texto ("ver outro lugar" no painel): Nominatim (OpenStreetMap), global e sem chave.

So o texto digitado sai do servidor (nada da posicao do usuario). Politica de uso do Nominatim: no maximo 1 busca por
segundo, identificacao do cliente e sem autocompletar (o painel so busca ao clicar em "buscar"); o resultado fica 30
dias no disco por texto normalizado, e uma falha fica 10 min guardada para nao martelar o servico.

CEP (Brasil): o Nominatim quase nao conhece CEP. Texto que e so um CEP (8 digitos, com ou sem numero da casa) passa
antes pelo ViaCEP (gratis, sem chave), que da rua, bairro e cidade; com isso o Nominatim e consultado por campos
(rua/cidade/UF) e devolve a rua e, como segunda opcao, o centro do bairro. Ruas homonimas na mesma cidade (conjuntos
com ruas numeradas) sao desempatadas por CEP, bairro e distancia ao bairro (`escolher`). CEP inexistente cai na busca comum.
"""
import re
import threading
import time
import urllib.parse

from . import cache
from .util import get_json, norm

NOMINATIM = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&accept-language=pt-BR&q={q}"
NOMINATIM_CAMPOS = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&addressdetails=1&accept-language=pt-BR&countrycodes=br&{campos}"
VIACEP = "https://viacep.com.br/ws/{cep}/json/"
# "60000-000", "60000000", "CEP 60000-000", "60000-000, 123", "60000000 n 45"
_CEP = re.compile(r"^(?:cep\s*:?\s*)?(\d{5})[-.\s]?(\d{3})(?:\s*[,\s]\s*(?:n[º°o.]?\s*)?(\d{1,6}[a-z]?))?$", re.I)
TTL_S = 30 * 86400
TEXTO_MAX = 120
_trava = threading.Lock()
_ultima = [0.0]


def _respeitar_limite():
    """No maximo 1 consulta por segundo ao Nominatim, entre todas as buscas do servidor."""
    with _trava:
        espera = 1.0 - (time.monotonic() - _ultima[0])
        if espera > 0:
            time.sleep(espera)
        _ultima[0] = time.monotonic()


def _rotulo(x):
    """Nome curto e legivel: lugar, cidade/estado e pais, sem repetir partes."""
    a = x.get("address") or {}
    principal = x.get("name") or (x.get("display_name") or "").split(",")[0]
    cidade = a.get("city") or a.get("town") or a.get("village") or a.get("municipality")
    estado = a.get("state")
    partes = []
    for p in (principal, cidade, estado, a.get("country")):
        if p and p not in partes:
            partes.append(p)
    return ", ".join(partes)


def ler(resposta):
    saida = []
    for x in resposta if isinstance(resposta, list) else []:
        try:
            lat, lon = float(x["lat"]), float(x["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        if any(s["nome"] == _rotulo(x) for s in saida):
            continue  # cidade e municipio com o mesmo nome (OSM tem os dois): um so
        saida.append({"nome": _rotulo(x), "completo": x.get("display_name"), "lat": round(lat, 5), "lon": round(lon, 5),
                      "tipo": x.get("addresstype") or x.get("type")})
    return saida


def _nominatim(chave, url):
    def consultar():
        _respeitar_limite()
        return ler(get_json(url))
    return cache.obter(("nominatim",) + chave, TTL_S, consultar, disco=True, velho_max=cache.SEMPRE, ttl_falha=600)


def cep_do_texto(texto):
    """(cep com 8 digitos, numero ou None) se o texto e so um CEP; senao None."""
    m = _CEP.match(" ".join((texto or "").split()))
    return (m.group(1) + m.group(2), m.group(3)) if m else None


def endereco_cep(cep):
    """{logradouro, bairro, localidade, uf} do ViaCEP; {} para CEP inexistente."""
    def consultar():
        r = get_json(VIACEP.format(cep=cep))
        if not isinstance(r, dict) or r.get("erro"):
            return {}
        return {k: " ".join(str(r.get(k) or "").split()) for k in ("logradouro", "bairro", "localidade", "uf")}
    return cache.obter(("viacep", cep), TTL_S, consultar, disco=True, velho_max=cache.SEMPRE, ttl_falha=600)


_CAMPOS_BAIRRO = ("suburb", "neighbourhood", "quarter", "city_district", "residential")


def enderecos(resposta):
    """Resultados do Nominatim com o que serve para escolher entre homonimos: CEP (so digitos) e bairros (normalizados)."""
    saida = []
    for x in resposta if isinstance(resposta, list) else []:
        try:
            lat, lon = float(x["lat"]), float(x["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        a = x.get("address") or {}
        saida.append({"lat": round(lat, 5), "lon": round(lon, 5), "cep": re.sub(r"\D", "", str(a.get("postcode") or "")),
                      "bairros": [norm(a[k]) for k in _CAMPOS_BAIRRO if a.get(k)], "texto": norm(x.get("display_name") or "")})
    return saida


def _por_campos(**campos):
    """Busca por campos (rua/cidade/UF), ate 10 resultados com CEP e bairro de cada um."""
    campos = {k: v for k, v in campos.items() if v}

    def consultar():
        _respeitar_limite()
        return enderecos(get_json(NOMINATIM_CAMPOS.format(campos=urllib.parse.urlencode(campos))))
    chave = ("nominatim", "campos2") + tuple(sorted((k, norm(v)) for k, v in campos.items()))
    return cache.obter(chave, TTL_S, consultar, disco=True, velho_max=cache.SEMPRE, ttl_falha=600)


def escolher(achados, cep, bairro, centro=None):
    """O resultado certo entre ruas homonimas (conjuntos com "Rua 325" em varios bairros da mesma cidade): mesmo CEP,
    senao mesmo bairro do ViaCEP, senao o mais perto do centro do bairro; sem nada disso e com varias, nenhuma."""
    if not achados:
        return None
    for x in achados:
        if cep and x["cep"] == cep:
            return x
    b = norm(bairro)
    if b:
        for x in achados:
            if b in x["bairros"] or f", {b}," in f", {x['texto']},":
                return x
    if centro:
        return min(achados, key=lambda x: (x["lat"] - centro["lat"]) ** 2 + (x["lon"] - centro["lon"]) ** 2)
    return achados[0] if len(achados) == 1 else None


def buscar_cep(cep, numero=None):
    """Rua do CEP (com o numero, se o OSM tiver) e o centro do bairro, com nomes do ViaCEP. [] se nada casar."""
    e = endereco_cep(cep)
    if not e or not e.get("localidade"):
        return []
    cidade, uf, rua, bairro = e["localidade"], e["uf"], e["logradouro"], e["bairro"]
    lugar = f"{cidade}-{uf}" if uf else cidade
    cep_txt = f"CEP {cep[:5]}-{cep[5:]}"
    centro = None
    if bairro:   # primeiro o bairro: o centro dele desempata ruas homonimas
        achou = _nominatim(("texto", norm(f"{bairro}, {cidade}, {uf}")), NOMINATIM.format(q=urllib.parse.quote(f"{bairro}, {cidade}, {uf}, Brasil")))
        centro = achou[0] if achou else None
    saida = []
    if rua:
        x = (numero and escolher(_por_campos(street=f"{numero} {rua}", city=cidade, state=uf), cep, bairro, centro)) \
            or escolher(_por_campos(street=rua, city=cidade, state=uf), cep, bairro, centro)
        if x:
            nome = ", ".join(p for p in (rua + (f", {numero}" if numero else ""), bairro, lugar) if p)
            saida.append({"nome": nome, "completo": f"{cep_txt}: {nome}", "lat": x["lat"], "lon": x["lon"], "tipo": "cep-rua"})
    if centro:
        nome = f"{bairro}, {lugar} (centro do bairro)"
        saida.append({"nome": nome, "completo": f"{cep_txt}: {nome}", "lat": centro["lat"], "lon": centro["lon"], "tipo": "cep-bairro"})
    if not saida:   # CEP geral de cidade pequena (sem rua nem bairro): a cidade
        achou = _por_campos(city=cidade, state=uf)
        if achou:
            nome = f"{lugar} (centro da cidade)"
            saida.append({"nome": nome, "completo": f"{cep_txt}: {nome}", "lat": achou[0]["lat"], "lon": achou[0]["lon"], "tipo": "cep-cidade"})
    return saida


def buscar(texto):
    """[{nome, completo, lat, lon, tipo}] para o texto (vazio ou longo demais: ValueError)."""
    texto = " ".join((texto or "").split())
    if len(texto) < 2 or len(texto) > TEXTO_MAX:
        raise ValueError(f"digite de 2 a {TEXTO_MAX} caracteres")
    cep = cep_do_texto(texto)
    if cep:
        try:
            achados = buscar_cep(*cep)
        except Exception:
            achados = []   # ViaCEP fora do ar: tenta a busca comum
        if achados:
            return achados
    return _nominatim((norm(texto),), NOMINATIM.format(q=urllib.parse.quote(texto)))
