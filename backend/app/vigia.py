"""Vigia na nuvem (R2): o diagnostico do Modo Rua gerado fora de casa, para valer quando a casa esta sem luz.

Roda no GitHub Actions (.github/workflows/vigia.yml) a cada 30 min, sem Docker e sem o banco da casa:
    python -m app.vigia --saida ../vigia-site
Confere so o que responde "o que aconteceu?" no ponto da casa: energia (ONS), internet regional (IODA), avisos
oficiais que atingem a casa, noticias de crise da cidade e chuva forte prevista. Cifra com CRISE_SENHA e o sal da
instalacao (CRISE_SAL, o mesmo de /data/crise_sal: o celular reaproveita a chave lembrada) e grava vigia.json, que o
workflow publica num segundo site do Firebase Hosting. A pagina crise/public/rua/ usa o mais novo entre o retrato da
casa e o vigia.

Entrada pelo ambiente (secrets do GitHub): CASA_LAT, CASA_LON, CRISE_SENHA, CRISE_SAL (base64). Nada sai em log.
"""
import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from . import avisos, config, conectividade, crise, infraestrutura, noticias, rua, tempo


def _seguro(fn):
    try:
        return fn()
    except Exception as e:  # fonte fora: so desliga a propria parte do diagnostico
        print(f"vigia: fonte indisponivel ({type(e).__name__})", file=sys.stderr)
        return None


def montar(lat, lon, agora=None):
    tarefas = {
        "energia": lambda: infraestrutura.energia(lat, lon),
        "regional": lambda: conectividade.regional_para(lat, lon),
        "avisos": lambda: avisos.para_ponto(lat, lon),
        "cidade": lambda: noticias.cidade(lat, lon),
        "tempo": lambda: tempo.para_ponto(lat, lon),
    }
    with ThreadPoolExecutor(len(tarefas)) as ex:
        fut = {k: ex.submit(_seguro, f) for k, f in tarefas.items()}
    r = {k: f.result() for k, f in fut.items()}
    av = r["avisos"]
    diag = rua.diagnostico(energia=r["energia"], regional=r["regional"],
                           avisos_ativos=[{**a, "fonte": av.get("fonte")} for a in av.get("ativos") or [] if a.get("atinge")] if av else None,
                           cidade=r["cidade"], serie=(r["tempo"] or {}).get("serie"), agora=agora)
    return {"versao": 1, "origem": "vigia", "gerado": (agora or datetime.now(timezone.utc)).isoformat(), "diagnostico": diag}


def principal(argv=None):
    p = argparse.ArgumentParser(description="Vigia na nuvem do Sentinela (diagnostico do Modo Rua, cifrado)")
    p.add_argument("--saida", required=True, help="pasta publicada no segundo site do Firebase")
    args = p.parse_args(argv)
    if not os.environ.get("CASA_LAT") or not os.environ.get("CASA_LON"):
        print("vigia: defina CASA_LAT e CASA_LON", file=sys.stderr)
        return 2
    if not config.CRISE_SENHA:
        print("vigia: defina CRISE_SENHA", file=sys.stderr)
        return 2
    dados = montar(config.CASA_LAT, config.CASA_LON)
    pacote = crise.cifrar(dados, config.CRISE_SENHA, sal=crise.sal_da_instalacao())
    os.makedirs(args.saida, exist_ok=True)
    with open(os.path.join(args.saida, "vigia.json"), "w", encoding="utf-8") as f:
        json.dump(pacote, f)
    d = dados["diagnostico"]
    # so o resumo, sem coordenadas nem texto de noticia: o log do Actions pode ser publico
    print(f"vigia: situacao={d['situacao']} itens={len(d['itens'])} fontes_fora={len(d['fontes_fora'])}")
    return 0


if __name__ == "__main__":
    sys.exit(principal())
