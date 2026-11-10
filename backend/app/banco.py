"""Historico local: serve de linha de base e de memoria quando a rede cai."""
import json
import os
import sqlite3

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
