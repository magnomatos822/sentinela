"""Busca de lugares por texto ("ver outro lugar" no painel): Nominatim (OpenStreetMap), global e sem chave.

So o texto digitado sai do servidor (nada da posicao do usuario). Politica de uso do Nominatim: no maximo 1 busca por
segundo, identificacao do cliente e sem autocompletar (o painel so busca ao clicar em "buscar"); o resultado fica 30
dias no disco por texto normalizado, e uma falha fica 10 min guardada para nao martelar o servico.

CEP (Brasil): o Nominatim quase nao conhece CEP. Texto que e so um CEP (8 digitos, com ou sem numero da casa) passa
antes pelo ViaCEP (gratis, sem chave), que da rua, bairro e cidade; com isso o Nominatim e consultado por campos
(rua/cidade/UF) e devolve a rua e, como segunda opcao, o centro do bairro. CEP inexistente cai na busca comum.
"""
import re
import threading
import time
import urllib.parse

from . import cache
from .util import get_json, norm

NOMINATIM = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&accept-language=pt-BR&q={q}"
NOMINATIM_CAMPOS = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&addressdetails=1&accept-language=pt-BR&countrycodes=br&{campos}"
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


def _por_campos(**campos):
    campos = {k: v for k, v in campos.items() if v}
    return _nominatim(("campos",) + tuple(sorted((k, norm(v)) for k, v in campos.items())),
                      NOMINATIM_CAMPOS.format(campos=urllib.parse.urlencode(campos)))


def buscar_cep(cep, numero=None):
    """Rua do CEP (com o numero, se o OSM tiver) e o centro do bairro, com nomes do ViaCEP. [] se nada casar."""
    e = endereco_cep(cep)
    if not e or not e.get("localidade"):
        return []
    cidade, uf, rua, bairro = e["localidade"], e["uf"], e["logradouro"], e["bairro"]
    lugar = f"{cidade}-{uf}" if uf else cidade
    saida = []
    if rua:
        achou = (numero and _por_campos(street=f"{numero} {rua}", city=cidade, state=uf)) or _por_campos(street=rua, city=cidade, state=uf)
        if achou:
            nome = ", ".join(p for p in (rua + (f", {numero}" if numero else ""), bairro, lugar) if p)
            saida.append({**achou[0], "nome": nome, "completo": f"CEP {cep[:5]}-{cep[5:]}: {nome}", "tipo": "cep-rua"})
    if bairro:
        achou = _nominatim(("texto", norm(f"{bairro}, {cidade}, {uf}")), NOMINATIM.format(q=urllib.parse.quote(f"{bairro}, {cidade}, {uf}, Brasil")))
        if achou:
            nome = f"{bairro}, {lugar} (centro do bairro)"
            saida.append({**achou[0], "nome": nome, "completo": f"CEP {cep[:5]}-{cep[5:]}: {nome}", "tipo": "cep-bairro"})
    if not saida:   # CEP geral de cidade pequena (sem rua nem bairro): a cidade
        achou = _por_campos(city=cidade, state=uf)
        if achou:
            saida.append({**achou[0], "nome": f"{lugar} (centro da cidade)", "tipo": "cep-cidade"})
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
