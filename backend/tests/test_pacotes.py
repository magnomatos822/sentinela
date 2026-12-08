"""Pacote por pessoa (U4): cifra v3 com chave publica, validacao da chave, montagem por casa, entrega ao publicador
(tar) e acesso so do dono ou do publicador."""
import base64
import io
import os
import tarfile
import threading

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from fastapi.testclient import TestClient

from app import casas, config, contas, pacotes
from app.api import Monitor, create_app

SENHA = "senha-muito-forte-1"
b64 = lambda b: base64.b64encode(b).decode()


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    monkeypatch.setattr(config, "CASAS_CHAVE", base64.urlsafe_b64encode(bytes(range(32))).decode())
    pacotes._ultimos.clear()
    pacotes._publicados.clear()


def chave_do_navegador(senha="senha do modo rua", iteracoes=600_000):
    """O que o navegador faz: par ECDH P-256 e a privada cifrada com a senha (o servidor so ve isto)."""
    priv = ec.generate_private_key(ec.SECP256R1())
    pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    pkcs8 = priv.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    sal, iv = os.urandom(16), os.urandom(12)
    k = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sal, iterations=1000).derive(senha.encode())   # rapido no teste
    corpo = {"chave_publica": b64(pub), "privada": b64(iv + AESGCM(k).encrypt(iv, pkcs8, None)), "sal": b64(sal), "iter": iteracoes}
    return priv, corpo


def test_v3_ida_e_volta_e_so_a_chave_certa_abre():
    priv, corpo = chave_do_navegador()
    pub = base64.b64decode(corpo["chave_publica"])
    dados = {"lugar": "Casa", "rua": {"casa": {"lat": -3.7, "lon": -38.5}}}
    c = pacotes.cifrar_v3(dados, pub)
    assert c[:4] == b"SNT3" and b"Casa" not in c
    assert pacotes.decifrar_v3(c, priv) == dados
    assert pacotes.cifrar_v3(dados, pub) != c                                   # efemera nova a cada cifra
    with pytest.raises(Exception):
        pacotes.decifrar_v3(c, ec.generate_private_key(ec.SECP256R1()))       # outra pessoa nao abre


def test_validacao_da_chave():
    c = pacotes.con()
    _, ok = chave_do_navegador()
    for campo, valor, trecho in [("chave_publica", b64(b"x" * 65), "pública"), ("chave_publica", "@@@", "pública"),
                                 ("sal", b64(b"x" * 8), "sal"), ("iter", 1000, "iterações")]:
        with pytest.raises(pacotes.ErroPacote, match=trecho):
            pacotes.configurar(c, 1, **_args({**ok, campo: valor}))
    r = pacotes.configurar(c, 1, **_args(ok))
    assert r["configurado"] and len(r["id_publico"]) >= 12
    assert pacotes.configurar(c, 1, **_args(chave_do_navegador()[1]))["id_publico"] == r["id_publico"]   # chave nova, mesma pasta
    c.close()


def _args(corpo):
    return {"chave_publica": corpo["chave_publica"], "privada": corpo["privada"], "sal": corpo["sal"], "iteracoes": corpo["iter"]}


def test_montar_por_casa_deterministico_e_tar():
    k = pacotes.con()
    priv, corpo = chave_do_navegador()
    casas.salvar(k, 5, "Casa", -8.05, -34.88)
    casas.salvar(k, 6, "Sem chave", -3.7, -38.5)                               # sem Modo Rua configurado: fica fora
    info = pacotes.configurar(k, 5, **_args(corpo))
    k.close()
    pontos = []
    montar = lambda la, lo: pontos.append((la, lo)) or {"lugar": "Recife", "rua": {"casa": {"lat": la, "lon": lo}, "pontos": {"lista": [1, 2]}}}
    assert pacotes.montar_todos(montar) == [info["id_publico"]]
    assert pontos == [(-8.05, -34.88)]
    e1 = pacotes.arquivo(info["id_publico"], "estado.bin")
    assert pacotes.decifrar_v3(e1, priv)["rua"]["casa"]["lat"] == -8.05
    assert pacotes.decifrar_v3(pacotes.arquivo(info["id_publico"], "pontos.bin"), priv)["pontos"] == {"lista": [1, 2]}
    pacotes.montar_todos(montar)
    assert pacotes.arquivo(info["id_publico"], "estado.bin") == e1               # nada mudou: mesmos bytes (304)
    with tarfile.open(fileobj=io.BytesIO(pacotes.tar_publicacao())) as tar:
        nomes = sorted(tar.getnames())
    assert nomes == [f"u/{info['id_publico']}/{n}" for n in ("chave.json", "estado.bin", "pontos.bin")]
    assert pacotes.tar_publicacao() == pacotes.tar_publicacao()               # tar estavel


def test_assinado_v4_so_para_quem_prendeu_a_privada_a_chave_do_servidor():
    k = pacotes.con()
    _, pub_srv = pacotes.assinante(k)
    assert pacotes.assinante(k)[1] == pub_srv                                 # gerada uma vez, guardada no banco
    casas.salvar(k, 8, "Casa", -8.05, -34.88)
    casas.salvar(k, 9, "Casa antiga", -3.7, -38.5)
    priv, corpo = chave_do_navegador()
    info = pacotes.configurar(k, 8, **_args(corpo), assinatura=b64(pub_srv))
    assert info["assinada"] is True and info["assinatura"] == b64(pub_srv)
    velho = pacotes.configurar(k, 9, **_args(chave_do_navegador()[1]))      # conta ainda nao migrada
    assert velho["assinada"] is False
    with pytest.raises(pacotes.ErroPacote, match="assinatura do servidor mudou"):
        pacotes.configurar(k, 8, **_args(corpo), assinatura=b64(b"\x04" + b"x" * 64))
    k.close()
    montar = lambda la, lo: {"lugar": "Recife", "rua": {"casa": {"lat": la, "lon": lo}, "pontos": {"lista": [1]}}}
    pacotes.montar_todos(montar)
    e = pacotes.arquivo(info["id_publico"], "estado.bin")
    assert e[:4] == b"SNT4" and len(e) > 81 + 64
    assert pacotes.conferir_v4(e, info["id_publico"], "estado.bin", pub_srv)
    assert pacotes.decifrar_v3(e, priv)["lugar"] == "Recife"
    with pytest.raises(Exception):                                           # trocar estado por pontos nao passa
        pacotes.conferir_v4(e, info["id_publico"], "pontos.bin", pub_srv)
    with pytest.raises(Exception):                                           # nem o pacote de outra pessoa
        pacotes.conferir_v4(e, velho["id_publico"], "estado.bin", pub_srv)
    adulterado = e[:100] + bytes([e[100] ^ 1]) + e[101:]
    with pytest.raises(Exception):
        pacotes.conferir_v4(adulterado, info["id_publico"], "estado.bin", pub_srv)
    import json as _json
    assert _json.loads(pacotes.arquivo(info["id_publico"], "chave.json"))["assinatura"] == b64(pub_srv)
    assert pacotes.arquivo(velho["id_publico"], "estado.bin")[:4] == b"SNT3"   # sem migrar: segue v3
    assert "assinatura" not in _json.loads(pacotes.arquivo(velho["id_publico"], "chave.json"))
    pacotes.montar_todos(montar)
    assert pacotes.arquivo(info["id_publico"], "estado.bin") == e            # nada mudou: mesmos bytes (304)


def test_quem_desliga_durante_a_montagem_nao_volta():
    k = pacotes.con()
    casas.salvar(k, 7, "Casa", -8.05, -34.88)
    info = pacotes.configurar(k, 7, **_args(chave_do_navegador()[1]))
    k.close()

    def montar(la, lo):   # a pessoa desliga o Modo Rua enquanto o pacote dela esta sendo montado
        r = pacotes.con()
        pacotes.remover(r, 7)
        r.close()
        return {"lugar": "x", "rua": {"casa": {"lat": la, "lon": lo}}}
    assert pacotes.montar_todos(montar) == []
    assert pacotes.arquivo(info["id_publico"], "estado.bin") is None


def test_pedidos_em_rajada_nao_montam_em_paralelo(monkeypatch):
    rodando, maximo, vezes = [0], [0], []
    liberar, comecou = threading.Event(), threading.Event()

    def montar_lento(*a, **k):
        rodando[0] += 1
        maximo[0] = max(maximo[0], rodando[0])
        vezes.append(1)
        comecou.set()
        liberar.wait(2)
        rodando[0] -= 1
    monkeypatch.setattr(pacotes, "montar_todos", montar_lento)
    pacotes.pedir_montagem()
    assert comecou.wait(2)
    for _ in range(9):                       # mais nove edicoes da casa enquanto a primeira monta
        pacotes.pedir_montagem()
    liberar.set()
    for _ in range(200):
        if pacotes._atendente is None:
            break
        threading.Event().wait(0.01)
    assert pacotes._atendente is None and maximo[0] == 1
    assert len(vezes) == 2                   # a que ja corria + uma com o estado mais novo


def test_acesso_dono_publicador_e_mais_ninguem(monkeypatch):
    monkeypatch.setattr(config, "EXIGIR_LOGIN", True)
    monkeypatch.setattr(config, "SENTINELA_INTERNO", "chave-interna")
    contas._tentativas.clear()
    app = create_app(Monitor(executar=lambda: None), iniciar_laco=False)

    def pessoa(login, admin=False):
        c = contas.con()
        conv = contas.criar_convite(c, admin=admin)
        c.close()
        t = TestClient(app)
        t.post(f"/api/conta/convite/{conv['token']}", json={"login": login, "nome": login, "senha": SENHA})
        return t
    maria, joao = pessoa("maria"), pessoa("joao")
    maria.put("/api/conta/casa", json={"lat": -8.05, "lon": -34.88})
    _, corpo = chave_do_navegador()
    real = pacotes.montar_todos
    monkeypatch.setattr(pacotes, "montar_todos", lambda *a, **k: [])          # a thread do PUT nao monta (sem rede)
    r = maria.put("/api/conta/modo-rua", json=corpo)
    assert r.status_code == 200 and r.json()["configurado"]
    idp = r.json()["id_publico"]
    j = joao.get("/api/conta/modo-rua").json()
    assert j | {"endereco": None} == {"configurado": False, "id_publico": None, "endereco": None, "assinatura": j["assinatura"]}
    assert len(base64.b64decode(j["assinatura"])) == 65                       # chave publica do servidor, para a AAD
    real(lambda la, lo: {"lugar": "x", "rua": {"casa": {"lat": la, "lon": lo}}})
    assert maria.get(f"/api/pacote/{idp}/estado.bin").status_code == 200
    assert maria.get(f"/api/pacote/{idp}/chave.json").json()["publica"] == corpo["chave_publica"]
    assert joao.get(f"/api/pacote/{idp}/estado.bin").status_code == 404        # outra pessoa: nem sabe que existe
    anon = TestClient(app)
    assert anon.get(f"/api/pacote/{idp}/estado.bin").status_code == 401
    assert anon.get(f"/api/pacote/{idp}/estado.bin", headers={"X-Sentinela-Interno": "chave-interna"}).status_code == 200
    tar = anon.get("/api/publicacao/usuarios.tar", headers={"X-Sentinela-Interno": "chave-interna"})
    assert tar.status_code == 200 and f"u/{idp}/estado.bin".encode() in tar.content
    assert maria.get("/api/publicacao/usuarios.tar").status_code == 403         # so admin/publicador
    assert maria.put("/api/conta/modo-rua", json={**corpo, "iter": 10}).status_code == 422
    montou = threading.Event()
    monkeypatch.setattr(pacotes, "montar_todos", lambda *a, **k: montou.set())
    joao.put("/api/conta/casa", json={"lat": -3.72, "lon": -38.54})             # sem Modo Rua: nada a remontar
    assert not montou.wait(0.2)
    maria.put("/api/conta/casa", json={"lat": -8.06, "lon": -34.87})            # mudou de casa: pacote novo ja
    assert montou.wait(2)
    montou.clear()
    maria.delete("/api/conta/casa")
    assert montou.wait(2)
    maria.delete("/api/conta/modo-rua")
    assert pacotes.arquivo(idp, "estado.bin") is None                         # sai da proxima publicacao
