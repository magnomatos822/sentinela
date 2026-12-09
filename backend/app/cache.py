"""Cache e memoria de crise do Sentinela: um so lugar para "guardar o que veio de fora".

Duas camadas:
- memoria: LRU limitada (CACHE_MAX_MEMORIA entradas), rapida, some no reinicio;
- disco (opcional, `disco=True`): SQLite em `memoria.db` ao lado do banco (volume /data), WAL + synchronous=FULL
  para sobreviver a queda de energia. So aceita valores que viram JSON (datas viram texto ISO).

Garantias:
- uma busca por vez por chave (quem chega durante a busca espera por ela);
- falha tambem fica guardada por `ttl_falha` (nao martela fonte fora do ar) e e relancada com o mesmo tipo;
- "ultimo bom" (`velho_max`, em segundos; float("inf") = sem prazo): se a busca falhar, devolve o ultimo valor
  guardado e informa a idade (obter_meta / agendar). E a memoria de crise: com a internet fora, o painel mostra o
  que se sabia e de quando era;
- `agendar`: busca em segundo plano, para fontes lentas (responde "pendente" e o cliente pergunta de novo);
- `renovar=True` (so dentro de `renovando()`, que as rotas do painel ligam): valor vencido ha menos de
  CACHE_RENOVAR_X x ttl volta na hora (meta "renovando") e o novo e buscado em segundo plano. Sem isso, cada consulta
  do painel chegava logo depois do vencimento (intervalo do painel = ttl) e esperava o calculo inteiro; o service
  worker desiste em 10 s e o card ficava preso na copia do aparelho. Fora das rotas do painel (ciclo do servidor,
  casas, vigia, pacotes) a busca continua na hora: alerta nao pode sair com um ciclo de atraso.

As chaves sao tuplas; o primeiro elemento e o "espaco" (fonte), usado nas estatisticas de /api/cache.
"""
import contextvars
import json
import logging
import math
import sqlite3
import threading
import time
from collections import OrderedDict
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path

from . import config

log = logging.getLogger("sentinela")
SEMPRE = math.inf
_renovar = contextvars.ContextVar("cache_renovar", default=False)


@contextmanager
def renovando():
    """Liga `renovar=True` neste contexto (rotas consultadas pelo painel). Threads novas comecam sem ele."""
    marca = _renovar.set(True)
    try:
        yield
    finally:
        _renovar.reset(marca)


def _padrao(v):
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    raise TypeError(f"valor nao serializavel para o disco: {type(v).__name__}")


def _texto(chave):
    return json.dumps(list(chave) if isinstance(chave, tuple) else [chave], ensure_ascii=False, default=str)



def _migrar_escala(con):
    """Escala de 4 niveis (11/2026): cards guardados com a escala antiga (2 = vermelho) sao descartados uma vez e voltam
    na proxima consulta. Dados brutos de fonte (ANA, ANP, IPCA, paginas) nao tem "nivel" e ficam."""
    con.execute("CREATE TABLE IF NOT EXISTS meta(chave TEXT PRIMARY KEY, valor TEXT)")
    feito = con.execute("SELECT valor FROM meta WHERE chave='escala'").fetchone()
    if feito and int(feito[0]) >= config.ESCALA:
        return
    with con:
        con.execute("""DELETE FROM cache WHERE valor LIKE '%"nivel"%'""")
        con.execute("INSERT OR REPLACE INTO meta VALUES('escala', ?)", (str(config.ESCALA),))

class Cache:
    def __init__(self, caminho=None, max_memoria=None, relogio=time.time):
        self._caminho_fixo = caminho
        self.max_memoria = max_memoria or config.CACHE_MAX_MEMORIA
        self._relogio = relogio
        self._trava = threading.Lock()
        self._mem = OrderedDict()   # texto -> (expira, gravado, valor, espaco)
        self._falhas = {}           # texto -> (expira, excecao); as vencidas saem quando passam de max_memoria
        self._buscas = {}           # texto -> [Lock, quantos usam] (uma busca por vez; sai quando ninguem usa)
        self._em_segundo_plano = set()
        self.stats = {}             # espaco -> {"acertos", "buscas", "falhas", "velhos"}
        self._preparado = None

    # --- disco -------------------------------------------------------------------------------
    @property
    def caminho(self):
        return Path(self._caminho_fixo or Path(config.DB_PATH).parent / "memoria.db")

    def _con(self):
        con = sqlite3.connect(self.caminho, timeout=10)
        con.execute("PRAGMA journal_mode=WAL")
        con.execute("PRAGMA synchronous=FULL")
        if self._preparado != str(self.caminho):
            con.execute("CREATE TABLE IF NOT EXISTS cache(chave TEXT PRIMARY KEY, espaco TEXT, valor TEXT, gravado REAL, "
                        "expira REAL, guardar_ate REAL)")
            con.execute("CREATE INDEX IF NOT EXISTS i_cache_guardar ON cache(guardar_ate)")
            _migrar_escala(con)
            self._preparado = str(self.caminho)
        return con

    def _ler_disco(self, texto):
        try:
            con = self._con()
            try:
                r = con.execute("SELECT valor, gravado, expira FROM cache WHERE chave=?", (texto,)).fetchone()
            finally:
                con.close()
        except sqlite3.Error as e:
            log.warning("cache: leitura do disco falhou (%s)", type(e).__name__)
            return None
        return (json.loads(r[0]), r[1], r[2]) if r else None

    def _gravar_disco(self, texto, espaco, valor, gravado, expira, guardar_ate):
        try:
            dados = json.dumps(valor, ensure_ascii=False, default=_padrao)
        except (TypeError, ValueError) as e:  # valor que nao vira JSON: fica so na memoria (nunca derruba quem pediu)
            log.error("cache: %s nao foi para o disco (%s)", espaco, e)
            return False
        try:
            con = self._con()
            try:
                with con:
                    con.execute("INSERT OR REPLACE INTO cache VALUES(?,?,?,?,?,?)",
                                (texto, espaco, dados, gravado, expira, None if guardar_ate == SEMPRE else guardar_ate))
                    if hash(texto) % 50 == 0:  # limpeza de vez em quando, sem custo fixo por gravacao
                        con.execute("DELETE FROM cache WHERE guardar_ate IS NOT NULL AND guardar_ate < ?", (gravado,))
            finally:
                con.close()
        except sqlite3.Error as e:
            log.warning("cache: gravacao no disco falhou (%s)", type(e).__name__)

    # --- nucleo ------------------------------------------------------------------------------
    def _conta(self, espaco, campo):
        s = self.stats.setdefault(espaco, {"acertos": 0, "buscas": 0, "falhas": 0, "velhos": 0, "renovados": 0})
        s[campo] += 1

    def _guardar_mem(self, texto, expira, gravado, valor, espaco):
        self._mem[texto] = (expira, gravado, valor, espaco)
        self._mem.move_to_end(texto)
        while len(self._mem) > self.max_memoria:
            self._mem.popitem(last=False)

    # O disco e lido FORA da trava geral (uma leitura lenta do SQLite nao segura as outras chaves) e so quando a chave
    # nao esta na memoria: o que esta na memoria, mesmo vencido, e pelo menos tao novo quanto o disco (as duas camadas
    # sao gravadas juntas), entao ler o disco nesse caso so repetiria o mesmo prazo vencido.
    def _vigente(self, texto, disco, agora):
        """(valor, gravado) ainda dentro do prazo, da memoria ou do disco; senao None. Chamar sem a trava."""
        with self._trava:
            c = self._mem.get(texto)
            if c and agora < c[0]:
                self._mem.move_to_end(texto)
                return c[2], c[1]
        if c or not disco:
            return None
        d = self._ler_disco(texto)
        if d and agora < d[2]:
            espaco = json.loads(texto)[0]
            with self._trava:
                self._guardar_mem(texto, d[2], d[1], d[0], str(espaco))  # proximas leituras sem ir ao disco
            return d[0], d[1]
        return None

    def _ultimo(self, texto, disco):
        """(valor, gravado) mais recente, vencido ou nao. Chamar sem a trava."""
        with self._trava:
            c = self._mem.get(texto)
        if c:
            return c[2], c[1]
        if disco:
            d = self._ler_disco(texto)
            if d:
                return d[0], d[1]
        return None

    def _guardar_falha(self, texto, expira, e, agora):
        self._falhas[texto] = (expira, e)
        if len(self._falhas) > self.max_memoria:   # chaves por ponto: sem isso as falhas vencidas se acumulam
            for k in [k for k, f in self._falhas.items() if f[0] <= agora]:
                del self._falhas[k]

    def obter_meta(self, chave, ttl, buscar, disco=False, velho_max=None, ttl_falha=None, renovar=False):
        """(valor, {"gravado": epoch, "idade_s", "velho": bool[, "renovando": True]}). Ver o docstring do modulo."""
        texto = _texto(chave)
        espaco = str(chave[0] if isinstance(chave, tuple) else chave)
        agora = self._relogio()
        v = self._vigente(texto, disco, agora)
        if v:
            with self._trava:
                self._conta(espaco, "acertos")
            return v[0], {"gravado": v[1], "idade_s": agora - v[1], "velho": False}
        if renovar and _renovar.get():
            u = self._ultimo(texto, disco)
            if u and agora - u[1] <= config.CACHE_RENOVAR_X * ttl:
                with self._trava:
                    self._conta(espaco, "renovados")
                    iniciar = texto not in self._em_segundo_plano
                    if iniciar:
                        self._em_segundo_plano.add(texto)
                if iniciar:
                    self._disparar(chave, texto, lambda: self.obter_meta(chave, ttl, buscar, disco=disco, velho_max=velho_max,
                                                                         ttl_falha=ttl_falha))
                return u[0], {"gravado": u[1], "idade_s": agora - u[1], "velho": False, "renovando": True}
        with self._trava:
            uso = self._buscas.setdefault(texto, [threading.Lock(), 0])
            uso[1] += 1
        try:
            with uso[0]:  # uma busca por vez: quem esperou encontra o valor pronto
                return self._buscar(texto, espaco, ttl, buscar, disco, velho_max, ttl_falha)
        finally:
            with self._trava:
                uso[1] -= 1
                if not uso[1] and self._buscas.get(texto) is uso:
                    del self._buscas[texto]   # chaves por ponto: a trava nao fica para sempre

    def _buscar(self, texto, espaco, ttl, buscar, disco, velho_max, ttl_falha):
        agora = self._relogio()
        v = self._vigente(texto, disco, agora)
        if v:
            with self._trava:
                self._conta(espaco, "acertos")
            return v[0], {"gravado": v[1], "idade_s": agora - v[1], "velho": False}
        with self._trava:
            f = self._falhas.get(texto)
            falha_guardada = f[1] if f and agora < f[0] else None
            if not falha_guardada:
                self._conta(espaco, "buscas")
        try:
            if falha_guardada:
                raise falha_guardada.with_traceback(None)
            valor = buscar()
        except Exception as e:
            with self._trava:
                if not falha_guardada:
                    self._conta(espaco, "falhas")
                    if ttl_falha:
                        self._guardar_falha(texto, agora + ttl_falha, e, agora)
            ultimo = self._ultimo(texto, disco) if velho_max else None
            if ultimo and agora - ultimo[1] <= velho_max:
                with self._trava:
                    self._conta(espaco, "velhos")
                return ultimo[0], {"gravado": ultimo[1], "idade_s": agora - ultimo[1], "velho": True, "erro": type(e).__name__}
            raise
        guardar_ate = agora + max(ttl, velho_max or 0) if (velho_max or 0) != SEMPRE else SEMPRE
        if disco:
            self._gravar_disco(texto, espaco, valor, agora, agora + ttl, guardar_ate)
        with self._trava:
            self._falhas.pop(texto, None)
            self._guardar_mem(texto, agora + ttl, agora, valor, espaco)
        return valor, {"gravado": agora, "idade_s": 0.0, "velho": False}

    def obter(self, chave, ttl, buscar, **kw):
        return self.obter_meta(chave, ttl, buscar, **kw)[0]

    def agendar(self, chave, ttl, buscar, **kw):
        """Sem valor vigente, busca numa thread e devolve (ultimo valor ou None, meta com "pendente": True)."""
        texto = _texto(chave)
        disco = kw.get("disco", False)
        agora = self._relogio()
        v = self._vigente(texto, disco, agora)
        if v:
            return v[0], {"gravado": v[1], "idade_s": agora - v[1], "velho": False, "pendente": False}
        ultimo = self._ultimo(texto, disco) if kw.get("velho_max") else None
        with self._trava:
            f = self._falhas.get(texto)
            if f and agora < f[0] and texto not in self._em_segundo_plano:
                meta = {"pendente": False, "erro": type(f[1]).__name__, "velho": bool(ultimo)}
                return (ultimo[0] if ultimo else None), {**meta, **({"gravado": ultimo[1], "idade_s": agora - ultimo[1]} if ultimo else {})}
            iniciar = texto not in self._em_segundo_plano
            if iniciar:
                self._em_segundo_plano.add(texto)
        if iniciar:
            self._disparar(chave, texto, lambda: self.obter_meta(chave, ttl, buscar, **kw))
        meta = {"pendente": True, "velho": bool(ultimo)}
        if ultimo:
            meta.update(gravado=ultimo[1], idade_s=agora - ultimo[1])
        return (ultimo[0] if ultimo else None), meta

    def _disparar(self, chave, texto, busca):
        """Roda `busca` numa thread; quem chama ja pos `texto` em _em_segundo_plano (sai daqui no fim)."""
        def rodar():
            try:
                busca()
            except Exception:
                pass  # a falha fica guardada por ttl_falha e aparece na proxima consulta
            finally:
                with self._trava:
                    self._em_segundo_plano.discard(texto)
        threading.Thread(target=rodar, name=f"cache-{chave[0] if isinstance(chave, tuple) else chave}", daemon=True).start()

    def em_segundo_plano(self):
        """Quantas buscas em segundo plano estao rodando (testes e /api/cache)."""
        with self._trava:
            return len(self._em_segundo_plano)

    def guardar(self, chave, ttl, valor, disco=False, velho_max=None):
        """Grava um valor ja calculado (ex.: calculo com relogio fixo que deve servir as proximas consultas)."""
        texto, agora = _texto(chave), self._relogio()
        espaco = str(chave[0] if isinstance(chave, tuple) else chave)
        if disco:
            guardar_ate = agora + max(ttl, velho_max or 0) if (velho_max or 0) != SEMPRE else SEMPRE
            self._gravar_disco(texto, espaco, valor, agora, agora + ttl, guardar_ate)
        with self._trava:
            self._falhas.pop(texto, None)
            self._guardar_mem(texto, agora + ttl, agora, valor, espaco)
        return valor

    def ultimo(self, chave, disco=False):
        """Ultimo valor guardado (vencido ou nao) sem buscar nada; None se nao houver. Para quem decide dentro da
        busca se precisa baixar de novo (ex.: SIVEP, 290 MB: so quando a publicacao mudou)."""
        u = self._ultimo(_texto(chave), disco)
        return u[0] if u else None

    # --- manutencao --------------------------------------------------------------------------
    def tem(self, chave):
        texto = _texto(chave)
        with self._trava:
            return texto in self._mem

    def limpar(self, memoria=True, disco=False):
        with self._trava:
            if memoria:
                self._mem.clear()
                self._falhas.clear()
                self.stats.clear()
                self._preparado = None
        if disco and self.caminho.exists():
            con = self._con()
            try:
                with con:
                    con.execute("DELETE FROM cache")
            finally:
                con.close()

    def estatisticas(self):
        por = {}
        with self._trava:
            for _, _, _, espaco in self._mem.values():
                por.setdefault(espaco, {"memoria": 0, "disco": 0})["memoria"] += 1
            stats = {k: dict(v) for k, v in self.stats.items()}
        disco_bytes = 0
        if self.caminho.exists():
            try:
                con = self._con()
                try:
                    for espaco, n in con.execute("SELECT espaco, COUNT(*) FROM cache GROUP BY espaco"):
                        por.setdefault(espaco, {"memoria": 0, "disco": 0})["disco"] = n
                finally:
                    con.close()
                disco_bytes = sum(p.stat().st_size for p in self.caminho.parent.glob(self.caminho.name + "*"))
            except (sqlite3.Error, OSError):
                pass
        return {"arquivo": str(self.caminho), "disco_bytes": disco_bytes, "max_memoria": self.max_memoria,
                "espacos": {k: {**por.get(k, {"memoria": 0, "disco": 0}), **stats.get(k, {})} for k in sorted(set(por) | set(stats))}}


padrao = Cache()  # instancia unica do backend; os modulos usam cache.padrao
obter, obter_meta, agendar, guardar, limpar, ultimo = (padrao.obter, padrao.obter_meta, padrao.agendar, padrao.guardar,
                                                padrao.limpar, padrao.ultimo)
