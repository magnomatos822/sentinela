"""Escala de 4 niveis (11/2026): regua, teto da previsao e migracao dos bancos e do cache (2 antigo = vermelho -> 3)."""
import json
import sqlite3

from app import banco, cache, config
from app.config import AMARELO, LARANJA, ROTULO, VERDE, VERMELHO
from app.util import nivel_por, previsao


def test_regua_par_trio_e_degrau_ausente():
    assert (VERDE, AMARELO, LARANJA, VERMELHO) == (0, 1, 2, 3)
    assert ROTULO[LARANJA] == "Alerta" and ROTULO[VERMELHO] == "Perigo"
    assert [nivel_por(v, (50, 100)) for v in (10, 50, 99, 100)] == [VERDE, AMARELO, AMARELO, VERMELHO]   # par: sem Alerta
    assert [nivel_por(v, (2, 3, 4)) for v in (1, 2, 3, 4, 5)] == [VERDE, AMARELO, LARANJA, VERMELHO, VERMELHO]
    assert nivel_por(9, (5, None, 8)) == VERMELHO and nivel_por(6, (5, None, 8)) == AMARELO   # sem Alerta nessa regua


def test_previsao_vai_no_maximo_a_alerta():
    assert [previsao(n) for n in (VERDE, AMARELO, LARANJA, VERMELHO, None)] == [VERDE, AMARELO, LARANJA, LARANJA, None]


def _banco_antigo():
    """Banco da escala de 3 niveis: leituras, historico de casas e alertas com 2 = vermelho."""
    c = sqlite3.connect(config.DB_PATH)
    c.executescript("""
        CREATE TABLE leituras(ts TEXT, vetor TEXT, nivel INTEGER, resumo TEXT, dados TEXT);
        CREATE TABLE historico_casa(usuario_id INTEGER NOT NULL, ts TEXT NOT NULL, vetor TEXT NOT NULL, nivel INTEGER);
        CREATE TABLE alertas(usuario_id INTEGER PRIMARY KEY, topico TEXT UNIQUE NOT NULL, ativo INTEGER NOT NULL DEFAULT 1,
            nivel_min INTEGER NOT NULL DEFAULT 1, ultimo_nivel INTEGER, ultimo_envio TEXT);
        INSERT INTO leituras VALUES('t1', 'clima', 2, '', '{}'), ('t2', 'clima', 1, '', '{}'), ('t3', 'geral', NULL, '', '{}');
        INSERT INTO historico_casa VALUES(1, 't1', 'saude', 2), (1, 't2', 'saude', 0);
        INSERT INTO alertas VALUES(1, 'sentinela-a', 1, 2, 2, NULL), (2, 'sentinela-b', 1, 1, 1, NULL);
    """)
    c.commit()
    return c


def test_migracao_converte_uma_vez_so():
    _banco_antigo().close()
    con = banco.db()   # abre e migra
    assert [r[0] for r in con.execute("SELECT nivel FROM leituras ORDER BY ts")] == [VERMELHO, AMARELO, None]
    assert [r[0] for r in con.execute("SELECT nivel FROM historico_casa ORDER BY ts")] == [VERMELHO, VERDE]
    assert con.execute("SELECT nivel_min, ultimo_nivel FROM alertas ORDER BY usuario_id").fetchall() == [(VERMELHO, VERMELHO), (AMARELO, AMARELO)]
    # um 2 gravado depois e Alerta de verdade: a segunda abertura nao mexe
    con.execute("INSERT INTO leituras VALUES('t4', 'clima', 2, '', '{}')")
    con.commit()
    assert banco.migrar_escala(con) is False
    assert con.execute("SELECT nivel FROM leituras WHERE ts='t4'").fetchone()[0] == LARANJA
    con.close()


def test_banco_novo_ja_nasce_na_escala_4():
    con = banco.db()
    assert con.execute("SELECT valor FROM meta WHERE chave='escala'").fetchone()[0] == str(config.ESCALA)
    con.close()


def test_cache_descarta_cards_antigos_e_guarda_dados_de_fonte():
    caminho = cache.padrao.caminho
    c = sqlite3.connect(caminho)
    c.execute("CREATE TABLE IF NOT EXISTS cache(chave TEXT PRIMARY KEY, espaco TEXT, valor TEXT, gravado REAL, expira REAL, guardar_ate REAL)")
    c.execute("INSERT INTO cache VALUES('card', 's', ?, 0, 1e12, 1e12)", (json.dumps({"nivel": 2, "motivos": []}),))
    c.execute("INSERT INTO cache VALUES('ana', 's', ?, 0, 1e12, 1e12)", (json.dumps([{"pct": 40}]),))
    c.commit()
    c.close()
    cache.limpar()   # forca reabrir o disco (a preparacao roda a migracao)
    con = cache.padrao._con()
    assert [r[0] for r in con.execute("SELECT chave FROM cache ORDER BY chave")] == ["ana"]
    con.close()
