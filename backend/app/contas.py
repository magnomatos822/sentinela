"""Contas do Sentinela (U1): convites, login e sessoes, para familia e amigos.

- Voce (administrador) gera convites: link de uso unico, vence em CONVITE_DIAS. A pessoa cria login e senha.
- Senha guardada so como hash scrypt (biblioteca padrao), com sal por usuario; nunca em texto.
- Sessao: token aleatorio no cookie (HttpOnly, SameSite=Lax, Secure em https); no banco so o hash do token.
- Bloqueio: TENTATIVAS_MAX erros de login em TENTATIVAS_JANELA_S por login/IP -> espera.
- Aparelho conhecido (OWASP, "device cookies"): quem ja entrou neste navegador recebe um cookie de longa duracao
  (no banco so o hash). Com ele, as tentativas daquele login contam so no balde do aparelho: erros de outros no mesmo
  login ou IP nao trancam a pessoa do lado de fora (senao bastaria errar 10 vezes a cada 15 min para impedir o dono de
  entrar). O aparelho continua limitado a TENTATIVAS_MAX erros.
- Primeiro administrador: `python -m app.contas primeiro-admin` imprime um convite de administrador (so funciona
  enquanto nao ha nenhum usuario).
Tudo no sentinela.db (mesmas replicas de HD e Drive).
"""
import base64
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
from datetime import datetime, timedelta, timezone

from . import config

SESSAO_DIAS = 30
CONVITE_DIAS = 7
SENHA_MIN = 10
TENTATIVAS_MAX = 10
TENTATIVAS_JANELA_S = 15 * 60
LOGIN_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
COOKIE = "sentinela_sessao"
COOKIE_APARELHO = "sentinela_aparelho"
APARELHO_DIAS = 365
APARELHOS_MAX = 20   # por pessoa: o mais antigo sai
_SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1}
_tentativas = {}
_trava = threading.Lock()


class ErroConta(ValueError):
    """Mensagem segura para mostrar ao usuario."""


def _agora():
    return datetime.now(timezone.utc)


def _iso(dt):
    return dt.isoformat()


def con():
    os.makedirs(os.path.dirname(config.DB_PATH) or ".", exist_ok=True)
    c = sqlite3.connect(config.DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys = ON")
    c.executescript("""
        CREATE TABLE IF NOT EXISTS usuarios(
            id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, senha_hash TEXT NOT NULL,
            admin INTEGER NOT NULL DEFAULT 0, criado TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS convites(
            id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, admin INTEGER NOT NULL DEFAULT 0,
            criado_por INTEGER, criado TEXT NOT NULL, expira TEXT NOT NULL, usado_em TEXT, usado_por INTEGER);
        CREATE TABLE IF NOT EXISTS sessoes(
            token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            criado TEXT NOT NULL, expira TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS aparelhos(
            token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
            criado TEXT NOT NULL, visto TEXT NOT NULL, expira TEXT NOT NULL);
    """)
    return c


# --- senha ---------------------------------------------------------------------------------------
def hash_senha(senha, sal=None):
    sal = sal or os.urandom(16)
    h = hashlib.scrypt(senha.encode("utf-8"), salt=sal, dklen=32, **_SCRYPT)
    return f"scrypt${_SCRYPT['n']}${_SCRYPT['r']}${_SCRYPT['p']}${base64.b64encode(sal).decode()}${base64.b64encode(h).decode()}"


def confere_senha(senha, guardado):
    try:
        _, n, r, p, sal, h = guardado.split("$")
        calc = hashlib.scrypt(senha.encode("utf-8"), salt=base64.b64decode(sal), n=int(n), r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(calc, base64.b64decode(h))
    except (ValueError, TypeError):
        return False


def _hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _valida_novo(login, nome, senha):
    login = (login or "").strip().lower()
    nome = " ".join((nome or "").split())
    if not LOGIN_RE.match(login):
        raise ErroConta("login: 3 a 32 caracteres, letras minúsculas, números, ponto, hífen ou sublinhado")
    if not 1 <= len(nome) <= 60:
        raise ErroConta("nome: de 1 a 60 caracteres")
    if not senha or len(senha) < SENHA_MIN or len(senha) > 200:
        raise ErroConta(f"senha: pelo menos {SENHA_MIN} caracteres")
    return login, nome


# --- convites ------------------------------------------------------------------------------------
def criar_convite(c, criado_por=None, admin=False, dias=CONVITE_DIAS):
    """Devolve {id, token, expira}. O token so existe aqui: no banco fica o hash."""
    token = secrets.token_urlsafe(24)
    expira = _agora() + timedelta(days=dias)
    cur = c.execute("INSERT INTO convites(token_hash, admin, criado_por, criado, expira) VALUES(?,?,?,?,?)",
                    (_hash_token(token), int(admin), criado_por, _iso(_agora()), _iso(expira)))
    c.commit()
    return {"id": cur.lastrowid, "token": token, "expira": _iso(expira), "admin": bool(admin)}


def _convite_valido(c, token):
    row = c.execute("SELECT * FROM convites WHERE token_hash=?", (_hash_token(token or ""),)).fetchone()
    if not row or row["usado_em"] or datetime.fromisoformat(row["expira"]) < _agora():
        return None
    return row


def ver_convite(c, token):
    row = _convite_valido(c, token)
    return {"valido": bool(row), "admin": bool(row["admin"]) if row else False}


def aceitar_convite(c, token, login, nome, senha):
    login, nome = _valida_novo(login, nome, senha)
    row = _convite_valido(c, token)
    if not row:
        raise ErroConta("convite inválido, vencido ou já usado")
    if c.execute("SELECT 1 FROM usuarios WHERE login=?", (login,)).fetchone():
        raise ErroConta("esse login já existe; escolha outro")
    cur = c.execute("INSERT INTO usuarios(login, nome, senha_hash, admin, criado) VALUES(?,?,?,?,?)",
                    (login, nome, hash_senha(senha), row["admin"], _iso(_agora())))
    c.execute("UPDATE convites SET usado_em=?, usado_por=? WHERE id=?", (_iso(_agora()), cur.lastrowid, row["id"]))
    c.commit()
    return cur.lastrowid


def convites_pendentes(c):
    agora = _iso(_agora())
    return [{"id": r["id"], "admin": bool(r["admin"]), "criado": r["criado"], "expira": r["expira"]}
            for r in c.execute("SELECT * FROM convites WHERE usado_em IS NULL AND expira > ? ORDER BY criado DESC", (agora,))]


def cancelar_convite(c, convite_id):
    c.execute("DELETE FROM convites WHERE id=? AND usado_em IS NULL", (convite_id,))
    c.commit()


# --- login e sessoes -----------------------------------------------------------------------------
def _bloqueado(chave, agora):
    with _trava:
        lista = [t for t in _tentativas.get(chave, []) if agora - t < TENTATIVAS_JANELA_S]
        if lista:
            _tentativas[chave] = lista
        else:
            _tentativas.pop(chave, None)   # login inventado a cada tentativa nao deixa chave vazia para sempre
        return len(lista) >= TENTATIVAS_MAX


def _falhou(chave, agora):
    with _trava:
        _tentativas.setdefault(chave, []).append(agora)
        if len(_tentativas) > 10_000:      # muitas chaves: tira as que ja sairam da janela
            for k in [k for k, ts in _tentativas.items() if agora - ts[-1] >= TENTATIVAS_JANELA_S]:
                del _tentativas[k]


def _dono_do_aparelho(c, token):
    if not token:
        return None
    r = c.execute("SELECT usuario_id, expira FROM aparelhos WHERE token_hash=?", (_hash_token(token),)).fetchone()
    return r["usuario_id"] if r and datetime.fromisoformat(r["expira"]) >= _agora() else None


def entrar(c, login, senha, ip="", agora=None, aparelho=None):
    """Devolve o token da sessao. Mesmo erro para login inexistente e senha errada (nao revela quem existe).
    `aparelho`: cookie de aparelho conhecido; valido PARA ESTE LOGIN, as tentativas contam so no balde dele."""
    agora = agora or time.time()
    login = (login or "").strip().lower()
    row = c.execute("SELECT * FROM usuarios WHERE login=?", (login,)).fetchone()
    conhecido = row is not None and _dono_do_aparelho(c, aparelho) == row["id"]
    chaves = (f"aparelho:{_hash_token(aparelho)}",) if conhecido else (f"login:{login}", f"ip:{ip}")
    if any(_bloqueado(k, agora) for k in chaves):
        raise PermissionError("muitas tentativas: espere 15 minutos")
    ok = confere_senha(senha or "", row["senha_hash"]) if row else confere_senha(senha or "", hash_senha("x" * SENHA_MIN))
    if not row or not ok:
        for k in chaves:
            _falhou(k, agora)
        raise ErroConta("login ou senha incorretos")
    return criar_sessao(c, row["id"])


def lembrar_aparelho(c, usuario_id, atual=None):
    """Token do cookie de aparelho conhecido depois de entrar: o mesmo, renovado, se ja era desta pessoa; senao um novo."""
    agora = _agora()
    expira = _iso(agora + timedelta(days=APARELHO_DIAS))
    if atual and _dono_do_aparelho(c, atual) == usuario_id:
        c.execute("UPDATE aparelhos SET visto=?, expira=? WHERE token_hash=?", (_iso(agora), expira, _hash_token(atual)))
        c.commit()
        return atual
    token = secrets.token_urlsafe(32)
    c.execute("INSERT INTO aparelhos(token_hash, usuario_id, criado, visto, expira) VALUES(?,?,?,?,?)",
              (_hash_token(token), usuario_id, _iso(agora), _iso(agora), expira))
    c.execute("""DELETE FROM aparelhos WHERE usuario_id=? AND token_hash NOT IN (
                 SELECT token_hash FROM aparelhos WHERE usuario_id=? ORDER BY visto DESC LIMIT ?)""",
              (usuario_id, usuario_id, APARELHOS_MAX))
    c.execute("DELETE FROM aparelhos WHERE expira < ?", (_iso(agora),))
    c.commit()
    return token


def criar_sessao(c, usuario_id):
    token = secrets.token_urlsafe(32)
    # colunas nomeadas: um banco criado por outra versao pode ter colunas a mais (ex.: `visto`), e o login nao pode cair
    c.execute("INSERT INTO sessoes(token_hash, usuario_id, criado, expira) VALUES(?,?,?,?)", (_hash_token(token), usuario_id, _iso(_agora()),
                                                      _iso(_agora() + timedelta(days=SESSAO_DIAS))))
    c.execute("DELETE FROM sessoes WHERE expira < ?", (_iso(_agora()),))
    c.commit()
    return token


def usuario_da_sessao(c, token):
    if not token:
        return None
    row = c.execute("""SELECT u.id, u.login, u.nome, u.admin, s.expira FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
                       WHERE s.token_hash=?""", (_hash_token(token),)).fetchone()
    if not row or datetime.fromisoformat(row["expira"]) < _agora():
        return None
    return {"id": row["id"], "login": row["login"], "nome": row["nome"], "admin": bool(row["admin"])}


def sair(c, token):
    c.execute("DELETE FROM sessoes WHERE token_hash=?", (_hash_token(token or ""),))
    c.commit()


def usuarios(c):
    return [{"id": r["id"], "login": r["login"], "nome": r["nome"], "admin": bool(r["admin"]), "criado": r["criado"]}
            for r in c.execute("SELECT * FROM usuarios ORDER BY criado")]


def remover_usuario(c, usuario_id, quem):
    if usuario_id == quem:
        raise ErroConta("você não pode remover a própria conta")
    c.execute("DELETE FROM usuarios WHERE id=?", (usuario_id,))   # sessoes e aparelhos saem em cascata
    for tabela in ("casas", "historico_casa", "alertas", "pacotes"):   # casa, historico, alertas e pacote (U2-U4)
        try:
            c.execute(f"DELETE FROM {tabela} WHERE usuario_id=?", (usuario_id,))
        except sqlite3.OperationalError:
            pass
    c.commit()


def ha_usuarios(c):
    return c.execute("SELECT 1 FROM usuarios LIMIT 1").fetchone() is not None


def _criar_admin_configurado(c):
    login, nome = _valida_novo(config.ADMIN_LOGIN, "Administrador", config.ADMIN_SENHA)
    if c.execute("SELECT 1 FROM usuarios WHERE login=?", (login,)).fetchone():
        raise ErroConta("ADMIN_LOGIN já existe")
    cur = c.execute("INSERT INTO usuarios(login, nome, senha_hash, admin, criado) VALUES(?,?,?,?,?)",
                    (login, nome, hash_senha(config.ADMIN_SENHA), 1, _iso(_agora())))
    c.commit()
    return cur.lastrowid


# --- linha de comando ----------------------------------------------------------------------------
def principal(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    if argv[:1] != ["primeiro-admin"]:
        print("uso: python -m app.contas primeiro-admin", file=sys.stderr)
        return 2
    c = con()
    if ha_usuarios(c):
        print("já existe usuário: gere novos convites pela página Pessoas do painel", file=sys.stderr)
        return 1
    if config.ADMIN_SENHA:
        try:
            _criar_admin_configurado(c)
        except ErroConta as e:
            print(f"configuração inválida: {e}", file=sys.stderr)
            return 2
        print(f"Administrador criado. Login: {config.ADMIN_LOGIN}")
        return 0
    conv = criar_convite(c, admin=True, dias=1)
    base = (config.SENTINELA_URL or "http://localhost:8080").rstrip("/")
    print(f"Convite de administrador (vale 24 h, uso único):\n{base}/convite/{conv['token']}")
    return 0


if __name__ == "__main__":
    sys.exit(principal())
