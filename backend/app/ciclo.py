"""Ciclo de coleta: roda todos os coletores em paralelo, grava e notifica."""
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from . import alertas, config, tendencias
from .banco import db, gravar, ultimo_bom
from .coletores import VETORES
from .config import ROTULO, TIMEOUT, UA, VERDE
from .util import R


def coletar():
    con = db()

    def rodar(v):
        chave, _, fn, usa_db = v
        try:
            if usa_db:
                c2 = db()
                try:
                    return chave, fn(c2)
                finally:
                    c2.close()
            return chave, fn()
        except Exception as e:
            return chave, R(None, f"fonte indisponível ({type(e).__name__}: {str(e)[:80]})")

    with ThreadPoolExecutor(len(VETORES)) as ex:
        res = dict(ex.map(rodar, VETORES))

    for chave, r in res.items():
        if r["nivel"] is None:
            u = ultimo_bom(con, chave)
            if u:
                r["detalhes"].append({"t": f"Último dado bom ({u[0][:16].replace('T', ' ')}): "
                                           f"{ROTULO[u[1]]} - {u[2]}"})
        gravar(con, chave, r)

    niveis = [r["nivel"] for r in res.values() if r["nivel"] is not None]
    geral = max(niveis) if niveis else None
    # sem internet nenhuma: todas as fontes remotas caem; a conectividade ja marca vermelho
    anterior = ultimo_bom(con, "geral")
    gravar(con, "geral", R(geral, "nível geral"))
    tendencias.registrar_casa(con)  # um valor por dia das fontes sem historico (reservatorios, combustivel, Cemaden)
    con.close()
    return res, geral, (anterior[1] if anterior else None)


def notificar(geral, res):
    topico = config.NTFY_TOPIC
    if not topico:
        return
    motivos = [f"{t}: {res[c]['resumo']}" for c, t, _, _ in VETORES if res[c]["nivel"] == geral]
    corpo = ("Nível: %s\n" % ROTULO[geral]) + "\n".join(motivos[:5])
    try:
        req = urllib.request.Request(f"https://ntfy.sh/{topico}", data=corpo.encode("utf-8"),
                                     headers={"Title": alertas.titulo_ntfy(f"Sentinela: {ROTULO[geral]}"), "User-Agent": UA})
        urllib.request.urlopen(req, timeout=TIMEOUT).close()
    except Exception as e:
        print("  (falha ao notificar: %s)" % type(e).__name__)


def executar():
    """Uma coleta completa; notifica so quando o nivel geral sobe em relacao ao ultimo ciclo."""
    res, geral, anterior = coletar()
    if geral is not None and geral > (anterior if anterior is not None else VERDE):
        notificar(geral, res)
    return res, geral
