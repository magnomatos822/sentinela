"""Historico local: serve de linha de base e de memoria quando a rede cai."""
import json
import os
import sqlite3
from datetime import datetime, timedelta

from . import config
from .util import agora


def db():
    os.makedirs(os.path.dirname(config.DB_PATH) or ".", exist_ok=True)
    con = sqlite3.connect(config.DB_PATH)
    con.execute("""CREATE TABLE IF NOT EXISTS leituras(
        ts TEXT, vetor TEXT, nivel INTEGER, resumo TEXT, dados TEXT)""")
    con.execute("CREATE INDEX IF NOT EXISTS i_vetor ON leituras(vetor, ts)")
    return con


def gravar(con, vetor, r):
    con.execute("INSERT INTO leituras VALUES(?,?,?,?,?)",
                (agora().isoformat(), vetor, r["nivel"], r["resumo"],
                 json.dumps(r["dados"], ensure_ascii=False)))
    con.commit()


def ultimo_bom(con, vetor):
    return con.execute("SELECT ts, nivel, resumo FROM leituras WHERE vetor=? AND nivel IS NOT NULL "
                       "ORDER BY ts DESC LIMIT 1", (vetor,)).fetchone()


def historico_niveis(con, chaves, dias=7, bloco_h=3, ate=None):
    """Maior nivel de cada card por bloco de `bloco_h` horas nos ultimos `dias` (None = sem leitura no bloco).
    So o ponto padrao do .env e gravado: o historico e desse ponto."""
    ate = ate or agora()
    passo = timedelta(hours=bloco_h)
    n = dias * 24 // bloco_h
    ini = (ate - n * passo).replace(minute=0, second=0, microsecond=0)
    ini = ini.replace(hour=ini.hour - ini.hour % bloco_h)
    n = int((ate - ini) / passo) + 1
    saida = {c: [None] * n for c in chaves}
    for ts, vetor, nivel in con.execute("SELECT ts, vetor, nivel FROM leituras WHERE ts >= ? AND nivel IS NOT NULL",
                                        (ini.isoformat(),)):
        if vetor not in saida:
            continue
        i = int((datetime.fromisoformat(ts) - ini) / passo)
        if 0 <= i < n and (saida[vetor][i] is None or nivel > saida[vetor][i]):
            saida[vetor][i] = nivel
    return {"inicio": ini, "bloco_h": bloco_h, "blocos": n, "niveis": saida}
