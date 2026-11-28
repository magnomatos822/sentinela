"""Configuracao da instalacao editada no painel (pagina Instalacao, so administrador).

- Campos e validacao em `config.INSTALACAO_CAMPOS` / `config.converter_instalacao`; o config.py aplica o banco por cima do
  .env na inicializacao. Por isso salvar so grava: vale depois de reiniciar o backend (`reiniciar`, botao "Aplicar agora").
- Fica no banco (vai nas replicas do HD e do Drive): so configuracao que nao e segredo. Segredos continuam no .env.
"""
import logging
import os
import sqlite3
import threading
from datetime import datetime, timezone

from . import config

log = logging.getLogger("sentinela")


class ErroInstalacao(ValueError):
    """Mensagem segura para mostrar ao administrador."""


def con():
    os.makedirs(os.path.dirname(config.DB_PATH) or ".", exist_ok=True)
    c = sqlite3.connect(config.DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("""CREATE TABLE IF NOT EXISTS instalacao(
        chave TEXT PRIMARY KEY, valor TEXT NOT NULL, atualizado TEXT NOT NULL, por TEXT)""")
    return c


def salvos(c):
    return {r["chave"]: dict(r) for r in c.execute("SELECT chave, valor, atualizado, por FROM instalacao")}


def listar(c):
    """Cada campo: padrao (.env ou codigo), em uso (desta inicializacao), salvo no banco e se falta reiniciar."""
    s = salvos(c)
    campos = []
    for chave, tipo, minimo, maximo, rotulo, ajuda in config.INSTALACAO_CAMPOS:
        em_uso = getattr(config, chave)
        salvo = s.get(chave)
        valor_salvo = None
        if salvo:
            try:
                valor_salvo = config.converter_instalacao(chave, salvo["valor"])
            except ValueError:
                valor_salvo = None
        campos.append({
            "chave": chave, "rotulo": rotulo, "ajuda": ajuda, "tipo": "texto" if tipo is str else "numero",
            "inteiro": tipo is int, "minimo": minimo if tipo is not str else None, "maximo": maximo if tipo is not str else None,
            "padrao": config.INSTALACAO_PADRAO[chave], "em_uso": em_uso, "salvo": valor_salvo,
            "atualizado": salvo["atualizado"] if salvo else None, "por": salvo["por"] if salvo else None,
            # o que vale depois de reiniciar (salvo, senao o padrao) difere do que esta em uso?
            "pendente": (valor_salvo if salvo else config.INSTALACAO_PADRAO[chave]) != em_uso,
        })
    return {"campos": campos, "pendente": any(x["pendente"] for x in campos)}


def salvar(c, valores, por):
    """`valores` = {chave: texto | None}; None (ou campo ausente) nao mexe; "" num numero volta ao padrao.
    Tudo ou nada: um campo invalido nao grava nenhum."""
    if not isinstance(valores, dict) or not valores:
        raise ErroInstalacao("nada para salvar")
    gravar, apagar = {}, []
    tipos = {cp[0]: cp[1] for cp in config.INSTALACAO_CAMPOS}
    for chave, texto in valores.items():
        if chave not in tipos:
            raise ErroInstalacao(f"campo desconhecido: {chave}")
        if texto is None:
            continue
        if tipos[chave] is not str and str(texto).strip() == "":
            apagar.append(chave)   # numero vazio: volta ao padrao da instalacao
            continue
        try:
            gravar[chave] = config.converter_instalacao(chave, texto)
        except ValueError as e:
            raise ErroInstalacao(str(e)) from None
    # latitude e longitude andam juntas: uma sem a outra leva o ponto para outro lugar
    atual = {k: v["valor"] for k, v in salvos(c).items()}
    depois = {k: v for k, v in atual.items() if k not in apagar} | {k: str(v) for k, v in gravar.items()}
    if ("CASA_LAT" in depois) != ("CASA_LON" in depois):
        raise ErroInstalacao("Latitude e longitude da posição aproximada vão juntas: preencha as duas ou deixe as duas no padrão.")
    agora = datetime.now(timezone.utc).isoformat()
    with c:
        for chave in apagar:
            c.execute("DELETE FROM instalacao WHERE chave=?", (chave,))
        for chave, v in gravar.items():
            c.execute("""INSERT INTO instalacao(chave, valor, atualizado, por) VALUES(?,?,?,?)
                         ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor, atualizado=excluded.atualizado, por=excluded.por""",
                      (chave, str(v), agora, por))
    log.info("instalacao: %s alterou %s (vale ao reiniciar o backend)", por, ", ".join(sorted(gravar) + sorted(apagar)))
    return listar(c)


def voltar_padrao(c, chaves=None):
    with c:
        if chaves:
            c.executemany("DELETE FROM instalacao WHERE chave=?", [(k,) for k in chaves])
        else:
            c.execute("DELETE FROM instalacao")
    return listar(c)


def reiniciar(sair=os._exit, atraso_s=1.0):
    """Encerra o processo logo depois de responder: o Docker (restart: unless-stopped) sobe de novo e o config.py le o
    banco. O SQLite e transacional: escrita interrompida e desfeita; o pior caso e perder a coleta daquele instante."""
    log.warning("instalacao: reiniciando o backend para aplicar a configuração")
    threading.Timer(atraso_s, lambda: sair(3)).start()
