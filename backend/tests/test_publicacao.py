"""Fase T: formato v2 (gzip + AES-GCM, binario), deterministico por conteudo, arquivos por frequencia de mudanca, e
publicacao no Firebase Hosting pela API REST (sem Node)."""
import gzip
import hashlib
import json

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app import crise, firebase_hosting

SENHA = "senha-forte-do-teste"
SAL = bytes(range(16))


def test_v2_ida_e_volta_comprime_e_recusa_senha_errada():
    dados = {"lugar": "Fortaleza (CE)", "pontos": [{"tipo": "posto", "nome": f"Posto {i}"} for i in range(500)]}
    c = crise.cifrar_v2(dados, SENHA, iteracoes=1000, sal=SAL)
    assert c[:4] == b"SNT2" and int.from_bytes(c[4:8], "big") == 1000 and c[8:24] == SAL
    assert crise.decifrar_v2(c, SENHA) == dados
    v1 = json.dumps(crise.cifrar(dados, SENHA, iteracoes=1000, sal=SAL)).encode()
    assert len(c) < len(v1) / 5                                   # comprime antes de cifrar, sem base64
    assert b"Fortaleza" not in c
    with pytest.raises(Exception):
        crise.decifrar_v2(c, "senha-errada-123")
    with pytest.raises(ValueError, match="formato"):
        crise.decifrar_v2(b"XXXX" + c[4:], SENHA)


def test_publicavel_repete_os_mesmos_bytes_se_nada_mudou():
    a = crise.publicavel("teste.bin", {"x": 1, "y": [1, 2]}, senha=SENHA, sal=SAL, iteracoes=1000)
    b = crise.publicavel("teste.bin", {"y": [1, 2], "x": 1}, senha=SENHA, sal=SAL, iteracoes=1000)   # ordem nao importa
    assert a == b                                                   # mesmo ETag no Firebase: o celular recebe 304
    c = crise.publicavel("teste.bin", {"x": 2, "y": [1, 2]}, senha=SENHA, sal=SAL, iteracoes=1000)
    assert c != a and crise.decifrar_v2(c, SENHA) == {"x": 2, "y": [1, 2]}
    d = crise.publicavel("teste.bin", {"x": 2, "y": [1, 2]}, senha="outra-senha-forte", sal=SAL, iteracoes=1000)
    assert d != c                                                   # senha nova: cifra nova


def test_separar_por_frequencia():
    retrato = {"gerado": "2026-11-13T12:00:00+00:00", "rua": {"casa": {"lat": 1, "lon": 2}, "pontos": {"lista": [{"tipo": "posto"}]}}}
    p = crise.separar(retrato)
    assert set(p) == {"estado.bin", "pontos.bin"}
    assert "pontos" not in p["estado.bin"]["rua"] and p["estado.bin"]["versao"] == 2
    assert p["pontos.bin"]["pontos"] == {"lista": [{"tipo": "posto"}]}
    assert "pontos" in retrato["rua"]                               # o retrato original nao e alterado


def test_jwt_da_conta_de_servico():
    chave = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = chave.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    jwt = firebase_hosting.jwt_conta_servico({"client_email": "sa@proj.iam.gserviceaccount.com", "private_key": pem, "private_key_id": "k1"}, agora=1000)
    cab, corpo, assinatura = jwt.split(".")
    dec = lambda s: json.loads(__import__("base64").urlsafe_b64decode(s + "=" * (-len(s) % 4)))
    assert dec(cab) == {"alg": "RS256", "typ": "JWT", "kid": "k1"}
    assert dec(corpo)["iss"] == "sa@proj.iam.gserviceaccount.com" and dec(corpo)["exp"] == 4600
    assert len(assinatura) > 300


class Resposta:
    def __init__(self, corpo):
        self.corpo = json.dumps(corpo).encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return self.corpo


def test_publicar_envia_so_o_que_o_firebase_nao_tem(monkeypatch):
    monkeypatch.setattr(firebase_hosting, "jwt_conta_servico", lambda sa: "jwt")
    arquivos = {"/vigia.bin": b"conteudo novo", "/index.html": b"<html>igual</html>"}
    h_novo = hashlib.sha256(firebase_hosting.gzip_deterministico(b"conteudo novo")).hexdigest()
    pedidos = []

    def http(req, timeout=None):
        pedidos.append((req.get_method(), req.full_url, req.data))
        u = req.full_url
        if u.startswith(firebase_hosting.TOKEN):
            return Resposta({"access_token": "tok"})
        if u.endswith("/versions"):
            return Resposta({"name": "sites/s1/versions/v9"})
        if u.endswith(":populateFiles"):
            return Resposta({"uploadRequiredHashes": [h_novo], "uploadUrl": "https://upload/v9/files"})
        return Resposta({})
    r = firebase_hosting.publicar("s1", arquivos, {"client_email": "x"}, [{"glob": "**", "headers": {"A": "b"}}], http=http)
    assert r == {"versao": "sites/s1/versions/v9", "enviados": 1, "bytes_enviados": len(firebase_hosting.gzip_deterministico(b"conteudo novo"))}
    metodos = [(m, u.split("?")[0]) for m, u, _ in pedidos]
    assert metodos == [("POST", firebase_hosting.TOKEN), ("POST", f"{firebase_hosting.API}/sites/s1/versions"),
                       ("POST", f"{firebase_hosting.API}/sites/s1/versions/v9:populateFiles"),
                       ("POST", f"https://upload/v9/files/{h_novo}"),           # so o arquivo novo trafega
                       ("PATCH", f"{firebase_hosting.API}/sites/s1/versions/v9"),
                       ("POST", f"{firebase_hosting.API}/sites/s1/releases")]
    assert gzip.decompress(pedidos[3][2]) == b"conteudo novo"
    assert json.loads(pedidos[1][2])["config"]["headers"][0]["headers"] == {"A": "b"}
    assert firebase_hosting.gzip_deterministico(b"x") == firebase_hosting.gzip_deterministico(b"x")
