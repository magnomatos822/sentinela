"""Casa por pessoa (U2): cadastro cifrado, coleta periodica por casa e historico de cada uma.

- Uma casa por conta (nome + ponto). O ponto fica cifrado no banco (AES-256-GCM) com CASAS_CHAVE, que vive no .env e
  nao vai nas replicas (HD e Drive levam so o banco): uma copia do banco sozinha nao revela onde ninguem mora.
  A posicao do GPS continua nunca sendo gravada (AGENTS.md regra 7).
- Ciclo de casas (thread, a cada CASAS_INTERVALO_MIN): para cada casa, o nivel de cada contexto pelas mesmas funcoes
  por ponto do painel (cache por ponto arredondado: casas vizinhas dividem as consultas) e grava em historico_casa.
  O ciclo de 15 min do .env (ciclo.py) continua igual: card-base, aeronaves e rede do servidor.
- Cada conta precisa indicar a propria casa; o `.env` nunca preenche uma casa de pessoa.
"""
import base64
import logging
import os
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import banco, config

log = logging.getLogger("sentinela")

NOME_MAX = 40
CONTEXTOS = ("avisos", "clima", "mar", "riscos", "saude", "conectividade", "economia")
_trava_chave = threading.Lock()


class ErroCasa(ValueError):
    """Mensagem segura para mostrar ao usuario."""


def _agora():
    return datetime.now(timezone.utc)


def con():
    os.makedirs(os.path.dirname(config.DB_PATH) or ".", exist_ok=True)
    c = sqlite3.connect(config.DB_PATH)
    c.row_factory = sqlite3.Row
    c.executescript("""
        CREATE TABLE IF NOT EXISTS casas(
            usuario_id INTEGER PRIMARY KEY, nome TEXT NOT NULL, ponto BLOB NOT NULL, criado TEXT NOT NULL, atualizado TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS historico_casa(usuario_id INTEGER NOT NULL, ts TEXT NOT NULL, vetor TEXT NOT NULL, nivel INTEGER);
        CREATE INDEX IF NOT EXISTS i_hist_casa ON historico_casa(usuario_id, ts);
    """)
    banco.migrar_escala(c)   # antes de gravar qualquer nivel na escala nova
    return c


# --- cifra do ponto ------------------------------------------------------------------------------
def _chave():
    # a tela nunca mostra detalhe de instalacao (nome de variavel, .env): o motivo tecnico vai so para o log
    k = config.CASAS_CHAVE
    if not k:
        log.error("casas: CASAS_CHAVE vazia no .env; gere 32 bytes em base64url (docs/contas.md)")
        raise ErroCasa("O cadastro de casa ainda não foi ativado neste servidor. Avise quem administra o Sentinela.")
    try:
        chave = base64.urlsafe_b64decode(k + "=" * (-len(k) % 4))
    except ValueError:
        chave = b""
    if len(chave) != 32:
        log.error("casas: CASAS_CHAVE inválida no .env (precisa de 32 bytes em base64url)")
        raise ErroCasa("O cadastro de casa está com um problema de configuração neste servidor. Avise quem administra o Sentinela.")
    return chave


def cifrar_ponto(lat, lon, usuario_id):
    nonce = os.urandom(12)
    claro = f"{lat:.6f},{lon:.6f}".encode()
    return nonce + AESGCM(_chave()).encrypt(nonce, claro, f"casa:{usuario_id}".encode())   # amarrado a conta


def decifrar_ponto(blob, usuario_id):
    blob = bytes(blob)
    lat, lon = AESGCM(_chave()).decrypt(blob[:12], blob[12:], f"casa:{usuario_id}".encode()).decode().split(",")
    return float(lat), float(lon)


# --- cadastro ------------------------------------------------------------------------------------
def salvar(c, usuario_id, nome, lat, lon):
    nome = " ".join((nome or "Casa").split())[:NOME_MAX] or "Casa"
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        raise ErroCasa("ponto inválido")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ErroCasa("ponto fora do mapa")
    agora = _agora().isoformat()
    novo = c.execute("SELECT 1 FROM casas WHERE usuario_id=?", (usuario_id,)).fetchone() is None
    c.execute("""INSERT INTO casas(usuario_id, nome, ponto, criado, atualizado) VALUES(?,?,?,?,?)
                 ON CONFLICT(usuario_id) DO UPDATE SET nome=excluded.nome, ponto=excluded.ponto, atualizado=excluded.atualizado""",
              (usuario_id, nome, cifrar_ponto(lat, lon, usuario_id), agora, agora))
    if not novo:
        c.execute("DELETE FROM historico_casa WHERE usuario_id=?", (usuario_id,))   # casa mudou: historico era de outro lugar
    c.commit()
    return obter(c, usuario_id)


def obter(c, usuario_id):
    row = c.execute("SELECT * FROM casas WHERE usuario_id=?", (usuario_id,)).fetchone()
    if not row:
        return None
    try:
        lat, lon = decifrar_ponto(row["ponto"], usuario_id)
    except ErroCasa:
        raise   # sem chave ou chave invalida: a tela diz que o cadastro nao esta ativo
    except Exception:
        # gravada com outra CASAS_CHAVE (chave trocada): como `todas`, vale como sem casa; a pessoa cadastra de novo e o
        # salvar sobrescreve
        log.warning("casas: casa da conta %s nao abre com a CASAS_CHAVE atual (chave trocada); precisa recadastrar", usuario_id)
        return None
    return {"nome": row["nome"], "lat": lat, "lon": lon, "atualizado": row["atualizado"]}


def remover(c, usuario_id):
    c.execute("DELETE FROM casas WHERE usuario_id=?", (usuario_id,))
    c.execute("DELETE FROM historico_casa WHERE usuario_id=?", (usuario_id,))
    c.commit()


def todas(c):
    saida = []
    for row in c.execute("SELECT usuario_id, nome, ponto FROM casas"):
        try:
            lat, lon = decifrar_ponto(row["ponto"], row["usuario_id"])
        except Exception:
            continue   # chave trocada: a pessoa cadastra de novo
        saida.append({"usuario_id": row["usuario_id"], "nome": row["nome"], "lat": lat, "lon": lon})
    return saida


def migrar_admin(c):
    """Compatibilidade antiga: casas nunca sao preenchidas a partir do `.env`."""
    return None


# --- coleta por casa -----------------------------------------------------------------------------
def _nivel(fn):
    try:
        r = fn()
        return None if r is None or r.get("tudo_falhou") else r.get("nivel")
    except Exception:
        return None


def niveis_do_ponto(lat, lon):
    """Nivel de cada contexto no ponto (as mesmas funcoes do painel; cache por ponto). None = fonte fora."""
    from . import avisos, conectividade, economia, infraestrutura, mar, riscos, saude, tempo

    def conect():
        i = infraestrutura.para_ponto(lat, lon)
        reg = conectividade.regional_para(lat, lon)
        queda = any(x.get("estado") == "queda" for x in reg.get("regional") or [])
        return {"nivel": max(i.get("nivel") or 0, config.AMARELO if queda else 0)}

    def costa():
        m = mar.para_ponto(lat, lon)
        return m if m.get("litoral") else None
    fns = {"avisos": lambda: avisos.para_ponto(lat, lon), "clima": lambda: tempo.para_ponto(lat, lon), "mar": costa,
           "riscos": lambda: riscos.para_ponto(lat, lon), "saude": lambda: saude.para_ponto(lat, lon),
           "conectividade": conect, "economia": lambda: economia.para_ponto(lat, lon)}
    with ThreadPoolExecutor(len(fns)) as ex:
        fut = {k: ex.submit(_nivel, f) for k, f in fns.items()}
    return {k: f.result() for k, f in fut.items()}


def coletar(niveis=niveis_do_ponto, montar_pacotes=True):
    """Uma rodada: grava o nivel de cada contexto e o geral de cada casa. Devolve {usuario_id: geral}."""
    c = con()
    try:
        migrar_admin(c)
        lista = todas(c)
        ts = _agora().isoformat()
        saida, detalhes = {}, {}
        for casa in lista:
            n = niveis(casa["lat"], casa["lon"])
            validos = [v for v in n.values() if v is not None]
            geral = max(validos) if validos else None
            c.executemany("INSERT INTO historico_casa VALUES(?,?,?,?)",
                          [(casa["usuario_id"], ts, k, v) for k, v in {**n, "geral": geral}.items() if v is not None])
            saida[casa["usuario_id"]] = geral
            detalhes[casa["usuario_id"]] = {"geral": geral, "niveis": n, "nome": casa["nome"]}
        try:
            from . import alertas
            alertas.processar(c, detalhes)   # U3: avisa no celular quem subiu de nivel
        except Exception as e:
            print(f"casas: falha nos alertas ({type(e).__name__})")
        if montar_pacotes:
            try:
                from . import pacotes
                pacotes.montar_todos()           # U4: pagina de crise e Modo Rua de cada pessoa
            except Exception as e:
                print(f"casas: falha nos pacotes ({type(e).__name__})")
        c.execute("DELETE FROM historico_casa WHERE ts < ?", ((_agora() - timedelta(days=30)).isoformat(),))
        c.commit()
        return saida
    finally:
        c.close()


def historico(c, usuario_id, chaves, dias=7, bloco_h=3, ate=None):
    """Maior nivel de cada contexto por bloco de horas, so desta casa (mesmo formato de banco.historico_niveis)."""
    ate = ate or _agora()
    passo = timedelta(hours=bloco_h)
    ini = (ate - (dias * 24 // bloco_h) * passo).replace(minute=0, second=0, microsecond=0)
    ini = ini.replace(hour=ini.hour - ini.hour % bloco_h)
    n = int((ate - ini) / passo) + 1
    saida = {k: [None] * n for k in chaves}
    for ts, vetor, nivel in c.execute("SELECT ts, vetor, nivel FROM historico_casa WHERE usuario_id=? AND ts >= ? AND nivel IS NOT NULL",
                                      (usuario_id, ini.isoformat())):
        if vetor in saida:
            i = int((datetime.fromisoformat(ts) - ini) / passo)
            if 0 <= i < n and (saida[vetor][i] is None or nivel > saida[vetor][i]):
                saida[vetor][i] = nivel
    return {"inicio": ini, "bloco_h": bloco_h, "blocos": n, "niveis": saida}


def laco(parar, intervalo_s=None):
    intervalo_s = intervalo_s or config.CASAS_INTERVALO_MIN * 60
    while not parar.is_set():
        try:
            coletar()
        except Exception as e:  # o laco nunca morre
            print(f"casas: falha na coleta ({type(e).__name__})")
        parar.wait(intervalo_s)
