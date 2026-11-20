"""Alertas por pessoa (U3): aviso no celular pelo ntfy quando o nivel da casa dela sobe.

- Cada pessoa tem um topico proprio e aleatorio ("sentinela-<24+ caracteres>"): quem nao sabe o nome nao assina.
  Ela instala o app ntfy (gratis, sem conta) e assina pelo link do painel. Pode trocar o topico a qualquer momento.
- Dispara no ciclo de casas (app/casas.py) so quando o nivel geral da casa SOBE e chega ao minimo escolhido (Atencao,
  Alerta ou Perigo), e avisa uma vez quando volta ao normal.
- A mensagem passa pelo servidor publico do ntfy: leva so o nome da casa (escolhido pela pessoa), o nivel e os
  contextos afetados. Nada de coordenadas, endereco ou texto de fonte (que pode citar lugares).
"""
import base64
import secrets
import sqlite3
import urllib.request
from datetime import datetime, timedelta, timezone

from . import banco, config
from .config import AMARELO, LARANJA, ROTULO, TIMEOUT, UA, VERDE, VERMELHO

NTFY = "https://ntfy.sh"
NOMES = {"avisos": "Alertas oficiais", "clima": "Tempo", "mar": "Mar e costa", "riscos": "Riscos naturais", "saude": "Saúde",
         "conectividade": "Conectividade e infraestrutura", "economia": "Economia"}


def con(c=None):
    c = c or sqlite3.connect(config.DB_PATH)
    c.row_factory = sqlite3.Row
    c.execute("""CREATE TABLE IF NOT EXISTS alertas(
        usuario_id INTEGER PRIMARY KEY, topico TEXT UNIQUE NOT NULL, ativo INTEGER NOT NULL DEFAULT 1,
        nivel_min INTEGER NOT NULL DEFAULT 1, ultimo_nivel INTEGER, ultimo_envio TEXT)""")
    banco.migrar_escala(c)   # antes de gravar qualquer nivel na escala nova
    return c


def novo_topico():
    return f"sentinela-{secrets.token_urlsafe(18).replace('_', 'x').replace('-', 'y').lower()}"


def obter(c, usuario_id):
    r = c.execute("SELECT * FROM alertas WHERE usuario_id=?", (usuario_id,)).fetchone()
    if not r:
        return {"ativo": False, "topico": None, "nivel_min": AMARELO, "link": None}
    return {"ativo": bool(r["ativo"]), "topico": r["topico"], "nivel_min": r["nivel_min"], "link": f"{NTFY}/{r['topico']}",
            "ultimo_envio": r["ultimo_envio"]}


def ativar(c, usuario_id, nivel_min=None):
    if c.execute("SELECT 1 FROM alertas WHERE usuario_id=?", (usuario_id,)).fetchone():
        c.execute("UPDATE alertas SET ativo=1 WHERE usuario_id=?", (usuario_id,))
    else:
        c.execute("INSERT INTO alertas(usuario_id, topico) VALUES(?,?)", (usuario_id, novo_topico()))
    if nivel_min is not None:
        definir_minimo(c, usuario_id, nivel_min)
    c.commit()
    return obter(c, usuario_id)


def desativar(c, usuario_id):
    c.execute("UPDATE alertas SET ativo=0 WHERE usuario_id=?", (usuario_id,))
    c.commit()
    return obter(c, usuario_id)


def trocar_topico(c, usuario_id):
    """O link antigo para de receber (ex.: foi compartilhado por engano)."""
    c.execute("UPDATE alertas SET topico=? WHERE usuario_id=?", (novo_topico(), usuario_id))
    c.commit()
    return obter(c, usuario_id)


def definir_minimo(c, usuario_id, nivel_min):
    if nivel_min not in (AMARELO, LARANJA, VERMELHO):
        raise ValueError("nível mínimo: 1 (Atenção), 2 (Alerta) ou 3 (Perigo)")
    c.execute("UPDATE alertas SET nivel_min=? WHERE usuario_id=?", (nivel_min, usuario_id))
    c.commit()


def titulo_ntfy(texto):
    """Cabecalho HTTP so aceita latin-1: titulo com acento vai em RFC 2047 (UTF-8 em base64), que o ntfy entende."""
    return f"=?UTF-8?B?{base64.b64encode(texto.encode('utf-8')).decode()}?="


def enviar(topico, titulo, corpo, prioridade=3, etiquetas="warning", abrir=None):
    """Publica no ntfy. Falha vira False (o ciclo segue)."""
    cab = {"Title": titulo_ntfy(titulo), "Priority": str(prioridade),
           "Tags": etiquetas, "User-Agent": UA}
    if abrir:
        cab["Click"] = abrir
    try:
        req = urllib.request.Request(f"{NTFY}/{topico}", data=corpo.encode("utf-8"), headers=cab, method="POST")
        urllib.request.urlopen(req, timeout=TIMEOUT).close()
        return True
    except Exception as e:
        print(f"alertas: falha ao enviar ({type(e).__name__})")
        return False


def mensagem(nome_casa, geral, niveis):
    """(titulo, corpo, prioridade, etiquetas) sem nada de localizacao alem do nome que a pessoa escolheu."""
    if geral == VERDE:
        return (f"Sentinela · {nome_casa}: normal", "O nível da sua casa voltou ao normal.", 2, "white_check_mark")
    afetados = [NOMES.get(k, k) for k, v in niveis.items() if v == geral]
    corpo = f"{ROTULO[geral]} na sua casa" + (f": {', '.join(afetados)}." if afetados else ".") + " Abra o Sentinela para ver o motivo."
    prioridade = {AMARELO: 3, LARANJA: 4, VERMELHO: 5}.get(geral, 3)   # ntfy: 3 padrao, 4 alta, 5 urgente
    return (f"Sentinela · {nome_casa}: {ROTULO[geral]}", corpo, prioridade, "rotating_light" if geral >= LARANJA else "warning")


def processar(c, resultados, enviar_fn=None):
    """resultados = {usuario_id: {"geral", "niveis", "nome"}} do ciclo de casas. Avisa quem subiu de nivel (ate o
    minimo escolhido) e quem voltou ao normal. Devolve a lista de usuarios avisados."""
    con(c)
    enviar_fn = enviar_fn or enviar
    avisados = []
    for uid, r in resultados.items():
        geral = r.get("geral")
        a = c.execute("SELECT * FROM alertas WHERE usuario_id=?", (uid,)).fetchone()
        if not a or geral is None:
            continue
        anterior = a["ultimo_nivel"]
        subiu = geral >= a["nivel_min"] and geral > (anterior if anterior is not None else VERDE)
        normalizou = geral == VERDE and anterior is not None and anterior >= a["nivel_min"]
        if a["ativo"] and (subiu or normalizou):
            titulo, corpo, prio, tags = mensagem(r.get("nome") or "Casa", geral, r.get("niveis") or {})
            if enviar_fn(a["topico"], titulo, corpo, prio, tags, config.SENTINELA_URL or None):
                avisados.append(uid)
                c.execute("UPDATE alertas SET ultimo_envio=? WHERE usuario_id=?", (datetime.now(timezone.utc).isoformat(), uid))
        c.execute("UPDATE alertas SET ultimo_nivel=? WHERE usuario_id=?", (geral, uid))
    c.commit()
    return avisados


# --- tempestade a caminho da casa, com ou sem raios (app/tempestade.py) -----------------------------------------------
TEMPESTADE_REPETIR_S = 2 * 3600   # a mesma celula nao avisa de novo a mesma casa por 2 h
TEMPESTADE_INTERVALO_S = 120      # conferencia enquanto os raios estao em modo ativo


def mensagem_tempestade(nome_casa, t):
    """(titulo, corpo, prioridade, etiquetas) sem localizacao: so o nome da casa, a chegada e a intensidade."""
    cel = next((x for x in t["celulas"] if x.get("chega")), None)
    if cel and cel.get("eta_min") and cel.get("com_raios", True):
        corpo = (f"Tempestade {cel['intensidade']} com raios chega na sua casa em ~{cel['eta_min']} min"
                 f"{' (raios aumentando)' if cel.get('salto') else ''}. Recolha o que pode voar e abrigue-se.")
    elif cel and cel.get("eta_min"):
        chuva = f", chuva estimada de ~{cel['chuva_mmh']:.0f} mm/h" if (cel.get("chuva_mmh") or 0) >= 5 else ""
        corpo = (f"Nuvem de tempestade {cel['intensidade']} chega na sua casa em ~{cel['eta_min']} min{chuva}"
                 f"{' (se fortalecendo)' if cel.get('salto') else ''}. Chuva forte e vento: evite ruas baixas e alagadas.")
    elif cel and not cel.get("com_raios", True):
        corpo = "Nuvem de tempestade sobre a sua casa agora: chuva forte e vento. Evite sair e ruas alagadas."
    elif t.get("motivos") and not t.get("celulas"):
        corpo = f"Medido perto da sua casa: {t['motivos'][0]}."
    else:
        corpo = "Raios perto da sua casa agora. Fique em lugar fechado, longe de janelas e da água."
    prioridade = 5 if t["nivel"] >= VERMELHO else 4
    return f"Sentinela · {nome_casa}: tempestade", corpo, prioridade, "zap"


def processar_tempestade(c, avaliar=None, enviar_fn=None, agora=None):
    """Confere cada casa com alertas ativos: tempestade com nivel >= Alerta (e >= o minimo da pessoa) avisa uma vez por
    celula. Devolve a lista de usuarios avisados."""
    from . import casas, tempestade   # import tardio: alertas e importado por casas
    con(c)
    avaliar = avaliar or (lambda la, lo: tempestade.para_ponto(la, lo))
    enviar_fn = enviar_fn or enviar
    agora = agora or datetime.now(timezone.utc)
    c.execute("CREATE TABLE IF NOT EXISTS alertas_tempestade(usuario_id INTEGER, celula TEXT, enviado TEXT, PRIMARY KEY(usuario_id, celula))")
    c.execute("DELETE FROM alertas_tempestade WHERE enviado < ?", ((agora - timedelta(seconds=TEMPESTADE_REPETIR_S)).isoformat(),))
    avisados = []
    for casa in casas.todas(c):
        a = c.execute("SELECT * FROM alertas WHERE usuario_id=?", (casa["usuario_id"],)).fetchone()
        if not a or not a["ativo"]:
            continue
        t = avaliar(casa["lat"], casa["lon"])
        if not t or not t.get("cobertura") or (t.get("nivel") or VERDE) < max(LARANJA, a["nivel_min"]):
            continue
        cel = next((x for x in t["celulas"] if x.get("chega")), None)
        chave = cel["id"] if cel else f"raio-perto-{agora:%Y%m%d%H}"
        if c.execute("SELECT 1 FROM alertas_tempestade WHERE usuario_id=? AND celula=?", (casa["usuario_id"], chave)).fetchone():
            continue
        titulo, corpo, prio, tags = mensagem_tempestade(casa["nome"] or "Casa", t)
        if enviar_fn(a["topico"], titulo, corpo, prio, tags, config.SENTINELA_URL or None):
            avisados.append(casa["usuario_id"])
            c.execute("INSERT OR REPLACE INTO alertas_tempestade VALUES(?,?,?)", (casa["usuario_id"], chave, agora.isoformat()))
    c.commit()
    return avisados


def laco_tempestade(parar, intervalo_s=TEMPESTADE_INTERVALO_S):
    """A cada 2 min, so enquanto ha tempestade a vigiar (raios em modo ativo ou nuvem de tempestade na regiao)."""
    from . import tempestade
    while not parar.is_set():
        try:
            if tempestade.ativo():
                c = sqlite3.connect(config.DB_PATH)
                try:
                    processar_tempestade(c)
                finally:
                    c.close()
        except Exception as e:   # o laco nunca morre
            print(f"alertas: falha na tempestade ({type(e).__name__})")
        parar.wait(intervalo_s)
