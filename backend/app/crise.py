"""Retrato de crise: o essencial do painel para o ponto da casa (.env), criptografado para publicar num endereco
publico (Firebase Hosting, plano gratuito) e para o kit do pendrive (M4).

So o que ajuda a decidir numa crise, sem series longas: nivel e motivos, previsao dos proximos dias, avisos que
atingem a casa, saude, riscos, mar, servicos essenciais (energia, agua, combustivel, alimentos, vias), estabelecimentos
perto, noticias de crise da cidade e telefones de emergencia. Cada card e montado a parte: fonte fora vira "erro".

Criptografia: AES-256-GCM com chave PBKDF2-SHA256 (CRISE_ITERACOES) da senha CRISE_SENHA; o mesmo formato e
decifrado no navegador pelo WebCrypto (crise/crise.js). Sem a senha, o arquivo publicado e ilegivel.
"""
import base64
import gzip
import hashlib
import json
import os
import struct
import threading
from datetime import datetime, timezone

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

from . import avisos, cache, config, infraestrutura, local, mar, noticias, riscos, rua, saude, tempo
from .config import CASA_LAT, CASA_LON

SENHA_MIN = 12
# Telefones por pais (codigo ISO), na ordem de importancia: o Modo Rua mostra os 3 primeiros grandes e o resto em "Mais
# numeros". Demais paises: 112 (numero de emergencia GSM, chega ao servico local na maioria dos paises).
# Cada numero conferido em fonte oficial do proprio pais (11/2026); nao acrescente sem fonte oficial — numero errado
# nesta tela e perigoso. Fontes: argentina.gob.ar/tema/emergencias; gub.uy (SINAE) e minterior.gub.uy; Lei 4739 e
# paraguay.gov.py (PY); gob.cl e chile.gob.cl; policia.bo e Direccion Nacional de Bomberos (BO: sem numero de ambulancia
# nacional confirmado, so 110/119); gob.pe/547-telefonos-de-emergencia e gob.pe (SAMU); funcionpublica.gov.co e
# policia.gov.co (123); ecu911.gob.ec (Decreto 988; 101/102/131 desativados); ven911.gob.ve (Gaceta 41.738); gob.mx/911;
# parks.canada.ca e rcmp-grc.gc.ca; conselhos e NHS do Reino Unido (999/112); digital-strategy.ec.europa.eu/en/policies/112
# (UE); ch.ch e bakom.admin.ch; jnto.go.jp e mofa.go.jp; infrastructure.gov.au (Triple Zero); police.govt.nz e govt.nz;
# tourism.gov.za e westerncape.gov.za; governos de Pequim, Xangai e Shaanxi (CN).
_UE_112 = [("Emergência (número europeu)", "112")]
EMERGENCIA = {
    "BR": [("SAMU", "192"), ("Bombeiros", "193"), ("Polícia Militar", "190"), ("Defesa Civil", "199"),
           ("Polícia Rodoviária Federal", "191"), ("CVV (apoio emocional)", "188")],
    "PT": [("Emergência", "112"), ("SNS 24 (saúde)", "808 24 24 24")],
    "US": [("Emergências", "911")],
    # America do Sul
    "AR": [("Emergências (polícia; nem todas as províncias)", "911"), ("Emergência médica (SAME, maioria das províncias)", "107"),
           ("Bombeiros", "100")],
    "UY": [("Emergências (polícia e bombeiros)", "911")],
    "PY": [("Emergências", "911"), ("Emergência médica (SEME)", "141"), ("Bombeiros Voluntários", "132")],
    "CL": [("Ambulância (SAMU)", "131"), ("Carabineros (polícia)", "133"), ("Bombeiros", "132")],
    "BO": [("Polícia (Radio Patrulla)", "110"), ("Bombeiros", "119")],
    "PE": [("Ambulância (SAMU)", "106"), ("Polícia", "105"), ("Bombeiros", "116")],
    "CO": [("Emergências", "123")],
    "EC": [("Emergências (ECU 911)", "911")],
    "VE": [("Emergências (VEN 911)", "911")],
    # America do Norte
    "MX": [("Emergências", "911")],
    "CA": [("Emergências", "911")],
    # Europa fora da UE
    "GB": [("Emergências (polícia, ambulância, bombeiros)", "999"), ("Emergência (número europeu)", "112")],
    "CH": [("Ambulância", "144"), ("Polícia", "117"), ("Bombeiros", "118"), ("Emergência (número europeu)", "112")],
    # Asia, Oceania, Africa
    "JP": [("Ambulância e bombeiros", "119"), ("Polícia", "110")],
    "CN": [("Ambulância", "120"), ("Polícia", "110"), ("Bombeiros", "119")],
    "AU": [("Emergências (Triple Zero)", "000"), ("Emergência (só celular)", "112")],
    "NZ": [("Emergências", "111")],
    "ZA": [("Polícia (SAPS)", "10111"), ("Ambulância", "10177"), ("Emergência (celular)", "112")],
    # Uniao Europeia: 112 em todos os paises-membros (Portugal acima, com o SNS 24)
    **{k: _UE_112 for k in ("AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT",
                            "LV", "LT", "LU", "MT", "NL", "PL", "RO", "SK", "SI", "ES", "SE")},
}


def _seguro(fn):
    try:
        return fn()
    except Exception as e:
        return {"erro": f"indisponível ({type(e).__name__})"}


def _avisos(la, lo):
    a = avisos.para_ponto(la, lo)
    campos = lambda x: {k: x.get(k) for k in ("evento", "severidade", "grau", "inicio", "fim", "riscos", "instrucoes")}
    # proximos = ja publicados, comecam depois (o Modo Rua conta o tempo ate eles e monta o preparo)
    return {"cobertura": a.get("cobertura"), "fonte": a.get("fonte"),
            "ativos": [campos(x) for x in a.get("ativos") or [] if x.get("atinge")],
            "proximos": [campos(x) for x in a.get("proximos") or [] if x.get("atinge")][:5]}


def _tempo(la, lo):
    t = tempo.para_ponto(la, lo)
    a = t["agora"]
    return {"nivel": t["nivel"], "motivos": t["motivos"], "resumo": tempo.resumo(t),
            "agora": {"temp": a["temp"], "sensacao": a["sensacao"], "condicao": a["condicao"]},
            "dias": [{k: d.get(k) for k in ("dia", "condicao", "codigo", "min", "max", "sensacao_max", "chuva", "chuva_prob",
                                            "rajada", "uv_max")} for d in t["dias"]]}


def _saude(la, lo):
    s = saude.para_ponto(la, lo)
    med = s.get("medicamentos") or {}
    dengue = next((d for d in (s.get("mosquitos") or {}).get("doencas", []) if d["chave"] == "dengue"), None)
    return {"nivel": s["nivel"], "motivos": s["motivos"], "resumo": saude.resumo(s), "velho_de": s.get("velho_de"),
            "recomendacoes": [{"grupo": r["grupo"], "texto": r["texto"]} for r in s.get("recomendacoes") or []],
            "dengue": dengue and {"nivel": dengue["nivel_nome"], "nivel_n": dengue["nivel"], "casos_est": dengue["casos_est"],
                                  "semana": dengue["semana"]},
            "farmacia": med.get("reporta") and {"produtos": med.get("produtos"), "variacao_pct": med.get("variacao_pct")}}


def _riscos(la, lo):
    r = riscos.para_ponto(la, lo)
    return {"nivel": r["nivel"], "motivos": r["motivos"], "resumo": riscos.resumo(r), "velho_de": r.get("velho_de"),
            "desastres": [{k: e.get(k) for k in ("tipo", "alerta", "km", "na_area")} for e in (r.get("desastres") or {}).get("perto", [])[:5]]}


def _mar(la, lo):
    m = mar.para_ponto(la, lo)
    if not m["litoral"]:
        return None
    return {"nivel": m["nivel"], "motivos": m["motivos"], "resumo": mar.resumo(m),
            "mares": [{"t": x["t"].isoformat() if hasattr(x["t"], "isoformat") else x["t"], "tipo": x["tipo"], "altura": x["altura"]}
                      for x in m["proximas_mares"][:4]]}


def _infra(la, lo):
    i = infraestrutura.para_ponto(la, lo)
    e, a, c, al, v = (i.get(k) or {} for k in ("energia", "agua", "combustivel", "alimentos", "vias"))
    return {"nivel": i["nivel"], "motivos": i["motivos"], "resumo": infraestrutura.resumo(i), "velho_de": i.get("velho_de"),
            "energia": e.get("cobertura") and {"area": e.get("area_nome"), "razao_pct": e.get("razao_pct"), "queda": e.get("queda"),
                                               "armazenada_pct": (e.get("ear") or {}).get("pct")},
            "agua": a.get("cobertura") and {"agregado_pct": a.get("agregado_pct"),
                                            "reservatorios": [{"nome": r["nome"], "pct": r["pct"], "km": r["km"], "data": r["data"]}
                                                              for r in (a.get("reservatorios") or [])[:6]]},
            "combustivel": c.get("cobertura") and {"lugar": c.get("lugar"), "semana": c.get("semana"),
                                                   "produtos": [{k: p[k] for k in ("nome", "preco", "variacao_pct")} for p in c.get("produtos") or []]},
            "alimentos": al.get("cobertura") and {"area": al.get("area"), "ultimo": al.get("ultimo"), "acumulado_12m": al.get("acumulado_12m")},
            "vias": v.get("ativo") and {"interdicoes_novas": v.get("interdicoes_novas"), "alagamentos": v.get("alagamentos"),
                                        "lista": [{k: o.get(k) for k in ("tipo", "de", "para", "km", "nova")}
                                                  for o in (v.get("lista") or []) if o.get("categoria") != 6][:8]}}


def _noticias(la, lo):
    n = noticias.para_ponto(la, lo)
    item = lambda x: {"titulo": x["titulo"], "fonte": x["fonte"], "data": x["data"], "link": x["link"], "categorias": x["categorias"]}
    c = n.get("cidade") or {}
    return {"lugar": c.get("lugar"),
            "cidade": [item(x) for x in c.get("itens", []) if x["categorias"]][:10],
            "mundo": [item(x) for x in (n.get("mundo") or {}).get("itens", [])][:5]}


def _servicos(la, lo):
    """So o que ja estiver no cache: o retrato nao espera o Overpass (que pode levar minutos)."""
    s = infraestrutura.servicos_ponto(la, lo)
    return {"pendente": s.get("pendente"), "erro": s.get("erro"), "contagem": s.get("contagem"), "proximos": s.get("proximos")}


def montar(estado=None, lat=None, lon=None):
    la, lo = (lat, lon) if lat is not None else (CASA_LAT, CASA_LON)
    pais = local.pais(la, lo) or {}
    m = local.municipio(la, lo)
    lugar = _seguro(lambda: local.nome_municipio(m["codigo"])) if m else {}
    setores = [{"titulo": s.titulo, "nivel": s.nivel, "resumo": s.resumo} for s in (estado.setores if estado else [])]
    cards = {"avisos": _seguro(lambda: _avisos(la, lo)), "tempo": _seguro(lambda: _tempo(la, lo)),
             "saude": _seguro(lambda: _saude(la, lo)), "riscos": _seguro(lambda: _riscos(la, lo)),
             "mar": _seguro(lambda: _mar(la, lo)), "infraestrutura": _seguro(lambda: _infra(la, lo))}
    niveis = [c["nivel"] for c in cards.values() if isinstance(c, dict) and isinstance(c.get("nivel"), int)]
    graus = [a.get("grau") or 0 for a in (cards["avisos"] or {}).get("ativos", []) if isinstance(a, dict)]
    if graus:
        niveis.append(avisos.nivel_aviso(max(graus)))
    geral = estado.geral if estado and estado.geral is not None else (max(niveis) if niveis else None)
    return {
        "versao": 1, "escala": config.ESCALA, "gerado": datetime.now(timezone.utc).isoformat(),   # escala: celular converte pacote antigo
        "ponto": {"lat": round(la, 2), "lon": round(lo, 2)},
        "lugar": f"{lugar['nome']} ({lugar['uf']})" if lugar.get("nome") else pais.get("nome"),
        "geral": geral, "setores": setores, **cards, "noticias": _seguro(lambda: _noticias(la, lo)),
        "servicos": _seguro(lambda: _servicos(la, lo)),
        "rua": _seguro(lambda: rua.montar(la, lo)),   # Modo Rua (crise/public/rua/): casa, diagnostico, pontos seguros
        "emergencia": [{"nome": n, "numero": t} for n, t in EMERGENCIA.get(pais.get("codigo"), [("Emergência", "112")])],
        # o Modo Rua usa os numeros do pais onde a pessoa ESTA (fora do pais da casa): leva a tabela toda (pequena)
        "pais": pais.get("codigo"),
        "emergencia_paises": {k: [{"nome": n, "numero": t} for n, t in v] for k, v in EMERGENCIA.items()},
    }


def _b64(b):
    return base64.b64encode(b).decode()


def sal_da_instalacao():
    """Sal aleatorio criado uma vez e guardado ao lado do banco: com o mesmo sal, o celular pode lembrar a chave ja
    derivada (CryptoKey nao exportavel) em vez da senha. O IV continua novo a cada pacote. CRISE_SAL (base64) no
    ambiente tem prioridade: e como o vigia no GitHub usa o mesmo sal da casa."""
    do_ambiente = os.environ.get("CRISE_SAL", "").strip()
    if do_ambiente:
        sal = base64.b64decode(do_ambiente)
        if len(sal) != 16:
            raise ValueError("CRISE_SAL precisa ter 16 bytes em base64")
        return sal
    caminho = os.path.join(os.path.dirname(config.DB_PATH) or ".", "crise_sal")
    try:
        with open(caminho, "rb") as f:
            sal = f.read()
        if len(sal) == 16:
            return sal
    except OSError:
        pass
    sal = os.urandom(16)
    try:
        with open(caminho + ".tmp", "wb") as f:
            f.write(sal)
        os.replace(caminho + ".tmp", caminho)
    except OSError:
        pass  # sem disco gravavel: sal novo a cada vez (o celular so nao consegue lembrar a chave)
    return sal


def cifrar(dados, senha, iteracoes=None, sal=None):
    """{"v", "kdf", "iter", "sal", "iv", "dados"} com AES-256-GCM (texto cifrado + etiqueta, como o WebCrypto espera).
    Sem `sal`, um aleatorio (testes); a publicacao usa o sal da instalacao."""
    if not senha or len(senha) < SENHA_MIN:
        raise ValueError(f"CRISE_SENHA precisa de pelo menos {SENHA_MIN} caracteres")
    iteracoes = iteracoes or config.CRISE_ITERACOES
    sal, iv = sal or os.urandom(16), os.urandom(12)
    chave = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sal, iterations=iteracoes).derive(senha.encode("utf-8"))
    claro = json.dumps(dados, ensure_ascii=False, default=str).encode("utf-8")
    return {"v": 1, "kdf": "PBKDF2-SHA256", "iter": iteracoes, "sal": _b64(sal), "iv": _b64(iv),
            "dados": _b64(AESGCM(chave).encrypt(iv, claro, None))}


def decifrar(pacote, senha):
    """Volta (para testes e para o kit do pendrive conferir o arquivo)."""
    sal, iv = base64.b64decode(pacote["sal"]), base64.b64decode(pacote["iv"])
    chave = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sal, iterations=pacote["iter"]).derive(senha.encode("utf-8"))
    return json.loads(AESGCM(chave).decrypt(iv, base64.b64decode(pacote["dados"]), None))


# --- formato v2 (fase T): gzip -> AES-256-GCM, binario, deterministico por conteudo ------------------------------
# Arquivo: b"SNT2" | iteracoes (uint32, big-endian) | sal (16) | iv (12) | cifra + etiqueta GCM.
# Comprimir antes de cifrar corta ~85 % (cifra nao comprime e o base64 do v1 somava 33 %). Comprimir e seguro aqui:
# ninguem injeta texto e observa o tamanho repetidas vezes (o ataque CRIME precisa disso).
# Deterministico: conteudo igual -> exatamente os mesmos bytes (reaproveita a ultima cifra), entao o ETag do Firebase
# nao muda e o celular recebe 304 (sem corpo). Guardado so na memoria: um reinicio cifra de novo uma vez.
MAGICO = b"SNT2"
_ultimos = {}
_trava_ultimos = threading.Lock()


def _canonico(dados):
    return json.dumps(dados, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")


def cifrar_v2(dados, senha, iteracoes=None, sal=None):
    if not senha or len(senha) < SENHA_MIN:
        raise ValueError(f"CRISE_SENHA precisa de pelo menos {SENHA_MIN} caracteres")
    iteracoes = iteracoes or config.CRISE_ITERACOES
    sal, iv = sal or os.urandom(16), os.urandom(12)
    chave = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sal, iterations=iteracoes).derive(senha.encode("utf-8"))
    claro = gzip.compress(_canonico(dados), compresslevel=9, mtime=0)
    return MAGICO + struct.pack(">I", iteracoes) + sal + iv + AESGCM(chave).encrypt(iv, claro, None)


def decifrar_v2(conteudo, senha):
    if conteudo[:4] != MAGICO:
        raise ValueError("formato desconhecido")
    iteracoes = struct.unpack(">I", conteudo[4:8])[0]
    sal, iv = conteudo[8:24], conteudo[24:36]
    chave = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sal, iterations=iteracoes).derive(senha.encode("utf-8"))
    return json.loads(gzip.decompress(AESGCM(chave).decrypt(iv, conteudo[36:], None)))


def publicavel(nome, dados, senha=None, sal=None, iteracoes=None):
    """Bytes v2 de `nome`; se o conteudo, a senha, o sal e o custo nao mudaram, os mesmos bytes da ultima vez."""
    senha = senha if senha is not None else config.CRISE_SENHA
    sal = sal or sal_da_instalacao()
    iteracoes = iteracoes or config.CRISE_ITERACOES
    assinatura = (hashlib.sha256(_canonico(dados)).hexdigest(), senha, sal, iteracoes)
    with _trava_ultimos:
        anterior = _ultimos.get(nome)
        if anterior and anterior[0] == assinatura:
            return anterior[1]
    conteudo = cifrar_v2(dados, senha, iteracoes=iteracoes, sal=sal)
    with _trava_ultimos:
        _ultimos[nome] = (assinatura, conteudo)
    return conteudo


def separar(retrato):
    """Retrato em arquivos por frequencia de mudanca: estado (15 min) e pontos seguros (semanal)."""
    estado = json.loads(json.dumps(retrato, default=str))
    rua_ = estado.get("rua") or {}
    pontos = rua_.pop("pontos", None) if isinstance(rua_, dict) else None
    estado["versao"] = 2
    return {"estado.bin": estado, "pontos.bin": {"versao": 2, "pontos": pontos}}


def publicacao(estado=None):
    """{nome: bytes} prontos para o Firebase (montado e cifrado no maximo 1x a cada 5 min)."""
    def montar_tudo():
        partes = separar(montar(estado))
        return {nome: publicavel(nome, dados) for nome, dados in partes.items()}
    return cache.obter(("crise_v2",), 300, montar_tudo)


def pacote(estado=None):
    """Retrato cifrado, guardado 5 min (a derivacao da chave custa ~0,5 s de CPU de proposito)."""
    return cache.obter(("crise",), 300, lambda: cifrar(montar(estado), config.CRISE_SENHA, sal=sal_da_instalacao()))
