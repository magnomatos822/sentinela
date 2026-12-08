"""Pagina de crise e Modo Rua por pessoa (U4), com chave publica: o servidor nao conhece a senha de ninguem.

- No painel, o NAVEGADOR da pessoa gera um par ECDH P-256 e cifra a chave privada com a senha do Modo Rua dela
  (PBKDF2-SHA256 + AES-GCM). O servidor guarda a chave publica e a privada JA CIFRADA (que nao consegue abrir).
- A cada ciclo de casas, o pacote da pessoa (retrato da casa dela + Modo Rua) e cifrado no formato v3:
    b"SNT3" | chave publica efemera (65 bytes) | iv (12) | AES-256-GCM(gzip(JSON))
  com chave = HKDF-SHA256(ECDH(efemera, publica da pessoa), sal = publica efemera, info = "sentinela-v3").
- Publicado no Firebase em /u/<id_publico>/{estado.bin, pontos.bin, chave.json}; id_publico e aleatorio.
  chave.json leva a privada cifrada (para abrir em qualquer celular com a senha): a mesma protecao do pacote v2.
- Conteudo igual -> mesmos bytes (reaproveita a cifra): ETag igual, 304 no celular (fase T).

Assinatura (v4): a cifra v3 da sigilo, nao origem — quem le chave.json (publico) tem a chave publica da pessoa e poderia
montar um estado.bin falso que abre normalmente, bastando poder gravar no Firebase. Por isso o servidor assina:
    b"SNT4" | efemera (65) | iv (12) | AES-256-GCM(gzip(JSON)) | assinatura ECDSA P-256 r||s (64)
sobre INFO4 | id_publico | 0 | nome do arquivo | 0 | tudo antes da assinatura (nao da para trocar estado por pontos nem
o pacote de uma pessoa pelo de outra). A chave de verificacao chega ao celular PRESA A SENHA: o navegador cifra a privada
da pessoa com AAD = AAD_ASSINATURA | publica do servidor, e chave.json leva essa publica em "assinatura". Trocar a
publica em chave.json faz a senha certa nao abrir; sem a senha, ninguem gera um invólucro novo. Conta ainda nao
migrada (privada cifrada sem AAD) continua recebendo SNT3; o painel migra no proximo login (modoRua.tsx).
"""
import base64
import gzip
import hashlib
import io
import json
import os
import secrets
import tarfile
import threading
import time
from datetime import datetime, timezone

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature, encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from . import casas, config, contas, crise

MAGICO = b"SNT3"
MAGICO4 = b"SNT4"
INFO = b"sentinela-v3"
INFO4 = b"sentinela-v4-assinatura\x00"
AAD_ASSINATURA = b"sentinela-v4-chave-do-servidor:"   # + publica do servidor (65 bytes): AAD da privada cifrada
ITER_MIN = 600_000
_assinante = {}        # arquivo do banco -> (privada, publica 65 bytes) do servidor, lida do banco uma vez
_ultimos = {}          # (usuario, arquivo) -> (assinatura, bytes)
_publicados = {}       # id_publico -> {arquivo: bytes} (o que o publicador manda ao Firebase)
_trava = threading.Lock()
_montando = threading.Lock()   # uma montagem por vez (ciclo de casas e pedidos do painel)
_pedidos = threading.Lock()
_pendente = False              # pedido de montagem ainda nao atendido
_atendente = None              # thread que atende os pedidos (None = parada)


def sinalizar_publicacao():
    """Acorda o publicador assim que um pacote novo estiver pronto."""
    caminho = config.PUBLICACAO_TRIGGER
    try:
        os.makedirs(os.path.dirname(caminho), exist_ok=True)
        temporario = f"{caminho}.tmp"
        with open(temporario, "w", encoding="ascii") as f:
            f.write(str(time.time_ns()))
        os.replace(temporario, caminho)
    except OSError as e:
        print(f"pacotes: não foi possível sinalizar publicação ({type(e).__name__})")


class ErroPacote(ValueError):
    """Mensagem segura para mostrar ao usuario."""


def con(c=None):
    c = c or casas.con()
    c.execute("""CREATE TABLE IF NOT EXISTS pacotes(
        usuario_id INTEGER PRIMARY KEY, id_publico TEXT UNIQUE NOT NULL, chave_publica BLOB NOT NULL,
        privada BLOB NOT NULL, sal BLOB NOT NULL, iter INTEGER NOT NULL, criado TEXT NOT NULL)""")
    if "assinatura" not in {r[1] for r in c.execute("PRAGMA table_info(pacotes)")}:
        # publica do servidor a que a privada cifrada esta presa (AAD); NULL = cifrada antes da assinatura (SNT3)
        c.execute("ALTER TABLE pacotes ADD COLUMN assinatura BLOB")
    # chave de assinatura do servidor: no banco (vai nas replicas), para uma restauracao nao invalidar os celulares
    c.execute("CREATE TABLE IF NOT EXISTS assinante(id INTEGER PRIMARY KEY CHECK (id = 1), privada BLOB NOT NULL, criado TEXT NOT NULL)")
    return c


def assinante(c):
    """(privada ECDSA P-256, publica 65 bytes) do servidor; gerada na primeira vez e guardada no banco."""
    arquivo = c.execute("PRAGMA database_list").fetchone()[2]
    with _trava:
        if arquivo in _assinante:
            return _assinante[arquivo]
    r = c.execute("SELECT privada FROM assinante WHERE id=1").fetchone()
    if r:
        priv = serialization.load_der_private_key(bytes(r[0]), password=None)
    else:
        priv = ec.generate_private_key(ec.SECP256R1())
        der = priv.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        c.execute("INSERT OR IGNORE INTO assinante VALUES(1, ?, ?)", (der, datetime.now(timezone.utc).isoformat()))
        c.commit()
        priv = serialization.load_der_private_key(bytes(c.execute("SELECT privada FROM assinante WHERE id=1").fetchone()[0]), password=None)
    pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    with _trava:
        _assinante[arquivo] = (priv, pub)
    return priv, pub


def assinar_v4(conteudo_v3, id_publico, nome, privada):
    """SNT3 -> SNT4: troca o magico e acrescenta a assinatura r||s (64 bytes, o formato que o WebCrypto confere)."""
    corpo = MAGICO4 + bytes(conteudo_v3)[4:]
    der = privada.sign(INFO4 + id_publico.encode() + b"\x00" + nome.encode() + b"\x00" + corpo, ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(der)
    return corpo + r.to_bytes(32, "big") + s.to_bytes(32, "big")


def conferir_v4(conteudo, id_publico, nome, publica):
    """So para testes (no uso real quem confere e o celular, cofre.js)."""
    corpo, sig = conteudo[:-64], conteudo[-64:]
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), publica)
    der = encode_dss_signature(int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big"))
    pub.verify(der, INFO4 + id_publico.encode() + b"\x00" + nome.encode() + b"\x00" + corpo, ec.ECDSA(hashes.SHA256()))
    return True


def _b64(b):
    return base64.b64encode(b).decode()


def _de64(s, nome):
    try:
        return base64.b64decode(s, validate=True)
    except Exception:
        raise ErroPacote(f"{nome} inválido")


# --- cadastro da chave ---------------------------------------------------------------------------
def configurar(c, usuario_id, chave_publica, privada, sal, iteracoes, assinatura=None):
    """Guarda a chave publica (65 bytes, P-256 nao comprimida) e a privada ja cifrada pelo navegador. `assinatura`: a
    publica do servidor (base64) que o navegador usou como AAD da privada; tem de ser a atual (ver docstring do modulo)."""
    pub = _de64(chave_publica, "chave pública")
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), pub)
    except Exception:
        raise ErroPacote("chave pública inválida (esperado P-256)")
    priv, s = _de64(privada, "chave privada"), _de64(sal, "sal")
    if not (12 + 16 < len(priv) < 1024) or len(s) != 16:
        raise ErroPacote("chave privada cifrada ou sal com tamanho inválido")
    if not isinstance(iteracoes, int) or not ITER_MIN <= iteracoes <= 10_000_000:
        raise ErroPacote(f"iterações: pelo menos {ITER_MIN}")
    assin = None
    if assinatura is not None:
        assin = _de64(assinatura, "assinatura")
        if assin != assinante(c)[1]:
            raise ErroPacote("a chave de assinatura do servidor mudou: recarregue a página e tente de novo")
    atual = c.execute("SELECT id_publico FROM pacotes WHERE usuario_id=?", (usuario_id,)).fetchone()
    id_publico = atual[0] if atual else secrets.token_urlsafe(12).replace("-", "x").replace("_", "y")
    c.execute("""INSERT INTO pacotes(usuario_id, id_publico, chave_publica, privada, sal, iter, criado, assinatura)
                 VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(usuario_id) DO UPDATE SET
                 chave_publica=excluded.chave_publica, privada=excluded.privada, sal=excluded.sal, iter=excluded.iter,
                 criado=excluded.criado, assinatura=excluded.assinatura""",
              (usuario_id, id_publico, pub, priv, s, iteracoes, datetime.now(timezone.utc).isoformat(), assin))
    c.commit()
    with _trava:   # chave nova: a cifra antiga nao serve mais
        for k in [k for k in _ultimos if k[0] == usuario_id]:
            _ultimos.pop(k)
    return obter(c, usuario_id)


def obter(c, usuario_id):
    """Estado do Modo Rua da pessoa. `assinatura` = publica do servidor (o painel usa como AAD ao cifrar a privada);
    `assinada` = a privada guardada ja esta presa a ela (senao o painel migra no proximo login)."""
    pub = _b64(assinante(c)[1])
    r = c.execute("SELECT id_publico, criado, assinatura FROM pacotes WHERE usuario_id=?", (usuario_id,)).fetchone()
    if not r:
        return {"configurado": False, "id_publico": None, "assinatura": pub}
    with _trava:
        pronto = r[0] in _publicados
    return {"configurado": True, "id_publico": r[0], "criado": r[1], "pacote_pronto": pronto, "assinatura": pub,
            "assinada": r[2] is not None and _b64(r[2]) == pub}


def remover(c, usuario_id):
    r = c.execute("SELECT id_publico FROM pacotes WHERE usuario_id=?", (usuario_id,)).fetchone()
    c.execute("DELETE FROM pacotes WHERE usuario_id=?", (usuario_id,))
    c.commit()
    with _trava:
        if r:
            _publicados.pop(r[0], None)
        for k in [k for k in _ultimos if k[0] == usuario_id]:
            _ultimos.pop(k)


def chave_json(row):
    d = {"v": 3, "kdf": "PBKDF2-SHA256", "iter": row["iter"], "sal": _b64(row["sal"]), "privada": _b64(row["privada"]),
         "publica": _b64(row["chave_publica"])}
    if row["assinatura"] is not None:
        d["assinatura"] = _b64(row["assinatura"])   # AAD da privada: so abre com a senha se nao foi trocada
    return json.dumps(d, sort_keys=True).encode()


def _vigia_url(id_publico):
    if not config.VIGIA_PESSOAS_SITE:
        return None
    return f"https://{config.VIGIA_PESSOAS_SITE}.web.app/u/{id_publico}/vigia.bin"


# --- cifra v3 ------------------------------------------------------------------------------------
def cifrar_v3(dados, chave_publica):
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), chave_publica)
    efemera = ec.generate_private_key(ec.SECP256R1())
    epub = efemera.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    chave = HKDF(algorithm=hashes.SHA256(), length=32, salt=epub, info=INFO).derive(efemera.exchange(ec.ECDH(), pub))
    iv = os.urandom(12)
    claro = gzip.compress(crise._canonico(dados), compresslevel=9, mtime=0)
    return MAGICO + epub + iv + AESGCM(chave).encrypt(iv, claro, None)


def decifrar_v3(conteudo, privada):
    """So para testes (no uso real quem decifra e o celular)."""
    if conteudo[:4] == MAGICO4:
        conteudo = conteudo[:-64]   # assinatura fora; a conferencia e conferir_v4
    elif conteudo[:4] != MAGICO:
        raise ValueError("formato desconhecido")
    epub, iv = conteudo[4:69], conteudo[69:81]
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), epub)
    chave = HKDF(algorithm=hashes.SHA256(), length=32, salt=epub, info=INFO).derive(privada.exchange(ec.ECDH(), pub))
    return json.loads(gzip.decompress(AESGCM(chave).decrypt(iv, conteudo[81:], None)))


def _publicavel(usuario_id, nome, dados, chave_publica, assinar=None):
    """Bytes do arquivo; iguais aos anteriores se nada mudou (304). `assinar` = (id_publico, privada do servidor): SNT4."""
    marca = (hashlib.sha256(crise._canonico(dados)).hexdigest(), bytes(chave_publica), assinar is not None)
    with _trava:
        ant = _ultimos.get((usuario_id, nome))
        if ant and ant[0] == marca:
            return ant[1]
    conteudo = cifrar_v3(dados, bytes(chave_publica))
    if assinar:
        conteudo = assinar_v4(conteudo, assinar[0], nome, assinar[1])
    with _trava:
        _ultimos[(usuario_id, nome)] = (marca, conteudo)
    return conteudo


# --- montagem (ciclo de casas) e entrega ao publicador -------------------------------------------
def pedir_montagem():
    """Remonta em segundo plano, sem esperar o ciclo de casas (casa salva ou removida, Modo Rua ativado). Pedidos
    seguidos viram no maximo uma montagem a mais, e nunca rodam duas ao mesmo tempo: cada uma consulta as fontes para
    todas as casas, e uma montagem antiga que terminasse depois apagaria a nova."""
    global _pendente, _atendente
    with _pedidos:
        _pendente = True
        if _atendente is None:
            _atendente = threading.Thread(target=_atender, name="pacotes", daemon=True)
            _atendente.start()


def _atender():
    global _pendente, _atendente
    while True:
        with _pedidos:   # a decisao de parar fica sob a trava: um pedido que chegue agora nao se perde
            if not _pendente:
                _atendente = None
                return
            _pendente = False
        try:
            montar_todos()
        except Exception as e:
            print(f"pacotes: falha na montagem pedida ({type(e).__name__})")


def montar_todos(montar=None):
    """Pacote de cada pessoa com casa e chave: retrato da casa dela (o mesmo do v2) cifrado com a chave publica."""
    with _montando:
        return _montar_todos(montar)


def _montar_todos(montar):
    montar = montar or (lambda la, lo: crise.montar(lat=la, lon=lo))
    c = con()
    try:
        contas.con().close()  # garante a tabela de contas quando o ciclo roda antes da API inicializar
        linhas = {r["usuario_id"]: r for r in c.execute(
            "SELECT p.*, u.login, u.nome FROM pacotes p LEFT JOIN usuarios u ON u.id=p.usuario_id")}
        novos = {}
        priv_srv, pub_srv = assinante(c)
        for casa in casas.todas(c):
            row = linhas.get(casa["usuario_id"])
            if not row:
                continue
            try:
                partes = crise.separar(montar(casa["lat"], casa["lon"]))
                if row["login"]:
                    partes["estado.bin"]["usuario"] = {"login": row["login"], "nome": row["nome"]}
                url = _vigia_url(row["id_publico"])
                if url and isinstance(partes["estado.bin"].get("rua"), dict):
                    partes["estado.bin"]["rua"]["vigia_url"] = url
                # assina so quem tem a privada presa a chave ATUAL do servidor (o celular confere com ela)
                assinar = (row["id_publico"], priv_srv) if row["assinatura"] is not None and bytes(row["assinatura"]) == pub_srv else None
                arquivos = {nome: _publicavel(casa["usuario_id"], nome, dados, row["chave_publica"], assinar)
                            for nome, dados in partes.items()}
                arquivos["chave.json"] = chave_json(row)
                novos[row["id_publico"]] = arquivos
            except Exception as e:
                print(f"pacotes: falha ao montar ({type(e).__name__})")
                with _trava:
                    if row["id_publico"] in _publicados:
                        novos[row["id_publico"]] = _publicados[row["id_publico"]]   # mantem o ultimo bom
        with _trava:
            # quem desligou o Modo Rua (ou foi removido) durante a montagem nao volta: `remover` apaga do banco antes de
            # pegar esta trava, entao a consulta aqui dentro ja enxerga a remocao, ou ela vem depois e tira o pacote
            vivos = {r[0] for r in c.execute("SELECT id_publico FROM pacotes")}
            novos = {i: a for i, a in novos.items() if i in vivos}
            _publicados.clear()
            _publicados.update(novos)
        sinalizar_publicacao()
        return sorted(novos)
    finally:
        c.close()


def arquivo(id_publico, nome):
    with _trava:
        return (_publicados.get(id_publico) or {}).get(nome)


def dono(c, id_publico):
    r = c.execute("SELECT usuario_id FROM pacotes WHERE id_publico=?", (id_publico,)).fetchone()
    return r[0] if r else None


def tar_publicacao():
    """Todos os pacotes num .tar (u/<id>/<arquivo>) para o publicador gravar no Firebase."""
    with _trava:
        copia = {i: dict(a) for i, a in _publicados.items()}
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for id_publico, arquivos in sorted(copia.items()):
            for nome, conteudo in sorted(arquivos.items()):
                info = tarfile.TarInfo(f"u/{id_publico}/{nome}")
                info.size, info.mtime, info.mode = len(conteudo), 0, 0o644   # mtime fixo: tar igual se nada mudou
                tar.addfile(info, io.BytesIO(conteudo))
    return buf.getvalue()
