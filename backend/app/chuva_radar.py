"""Radar de chuva para o mapa de situacao do painel (RainViewer, gratuito para uso pessoal com credito).

So a lista de quadros passa pelo servidor (com cache: a fonte pede "cache aggressively"); as pecas do mapa o navegador
baixa direto de `host` (liberado no CSP do nginx). Limites da fonte (11/2026): ultimas 2 h em passos de 10 min, zoom
maximo 7 (visao de regiao, nao de bairro), sem previsao, cobertura so onde ha radar. Nada da posicao vai para a fonte:
a lista e a mesma para o mundo inteiro.
"""
from . import cache
from .util import get_json, link_seguro

URL = "https://api.rainviewer.com/public/weather-maps.json"
TTL_S = 300                 # a fonte publica um quadro novo a cada 10 min
VELHO_S = 3600              # fonte fora: a ultima lista vale por 1 h (quadros mais velhos que isso ja nao servem)
ZOOM_MAX = 7
ATRIBUICAO = "Radar: RainViewer"


def ler(d):
    """{"host", "quadros": [{"t", "caminho"}], "zoom_max", "fonte", "link"}; formato inesperado vira lista vazia."""
    host = d.get("host") if isinstance(d, dict) else None
    passado = ((d or {}).get("radar") or {}).get("past") or [] if isinstance(d, dict) else []
    quadros = [{"t": int(q["time"]), "caminho": q["path"]} for q in passado
               if isinstance(q, dict) and isinstance(q.get("time"), (int, float)) and isinstance(q.get("path"), str)
               and q["path"].startswith("/") and ".." not in q["path"]]
    host = link_seguro(host) if isinstance(host, str) else None
    return {"host": host if host and host.startswith("https://") else None, "quadros": quadros if host else [],
            "zoom_max": ZOOM_MAX, "fonte": ATRIBUICAO, "link": "https://www.rainviewer.com/"}


def quadros():
    v, meta = cache.obter_meta(("rainviewer",), TTL_S, lambda: ler(get_json(URL, 20)), velho_max=VELHO_S, ttl_falha=120)
    return {**v, "velho": bool(meta.get("velho"))}
