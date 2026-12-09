"""Vigia na nuvem (R2): o diagnostico do Modo Rua gerado fora de casa, para valer quando a casa esta sem luz.

Roda no GitHub Actions (.github/workflows/vigia.yml) a cada 30 min, sem Docker, sem Node e sem o banco da casa:
    python -m app.vigia --publicar          # FIREBASE_SA_JSON e VIGIA_SITE no ambiente
    python -m app.vigia --saida <pasta>     # so grava vigia.bin (teste)
Confere so o que responde "o que aconteceu?" no ponto da casa: energia (ONS), internet regional (IODA), avisos
oficiais que atingem a casa, noticias de crise da cidade, chuva forte prevista e interferencia de GPS. Cifra com CRISE_SENHA e o sal da
instalacao (CRISE_SAL, o mesmo de /data/crise_sal: o celular reaproveita a chave lembrada) no formato v2 (gzip +
AES-GCM, binario) e publica vigia.bin num segundo site do Firebase Hosting pela API REST (app/firebase_hosting.py). A pagina crise/public/rua/ usa o mais novo entre o retrato da
casa e o vigia.

Entrada pelo ambiente (secrets do GitHub): CASA_LAT, CASA_LON, CRISE_SENHA, CRISE_SAL (base64). Nada sai em log.
"""
import argparse
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from . import ambiente, avisos, config, conectividade, crise, firebase_hosting, gps, infraestrutura, noticias, radar, rua, tempo

CABECALHOS = [{"glob": "**", "headers": {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache",
                                          "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer"}}]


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
        "radar": lambda: radar.trafego(lat, lon, incluir_casa=False),   # opcional: secret CLOUDFLARE_RADAR_TOKEN
        # incendio: no GitHub nao ha FIRMS_MAP_KEY, entao so o SIPAM (Brasil, sem chave); fora do Brasil fica "nao conferido"
        "fogo": lambda: ambiente.fogo(lat, lon),
        "gps": lambda: gps.interferencia(lat, lon),   # avioes ADS-B (adsb.lol/adsb.fi, sem chave)
    }
    with ThreadPoolExecutor(len(tarefas)) as ex:
        fut = {k: ex.submit(_seguro, f) for k, f in tarefas.items()}
    r = {k: f.result() for k, f in fut.items()}
    av = r["avisos"]
    diag = rua.diagnostico(energia=r["energia"], regional=r["regional"],
                           avisos_ativos=[{**a, "fonte": av.get("fonte")} for a in av.get("ativos") or [] if a.get("atinge")] if av else None,
                           cidade=r["cidade"], serie=(r["tempo"] or {}).get("serie"), agora=agora, radar=r["radar"],
                           fogo=r["fogo"], gps=r["gps"])
    return {"versao": 1, "escala": config.ESCALA, "origem": "vigia", "gerado": (agora or datetime.now(timezone.utc)).isoformat(), "diagnostico": diag}


def principal(argv=None):
    p = argparse.ArgumentParser(description="Vigia na nuvem do Sentinela (diagnostico do Modo Rua, cifrado)")
    p.add_argument("--saida", help="grava vigia.bin nesta pasta")
    p.add_argument("--publicar", action="store_true", help="publica no site VIGIA_SITE com FIREBASE_SA_JSON")
    args = p.parse_args(argv)
    if not args.saida and not args.publicar:
        p.error("use --saida e/ou --publicar")
    if not os.environ.get("CASA_LAT") or not os.environ.get("CASA_LON"):
        print("vigia: defina CASA_LAT e CASA_LON", file=sys.stderr)
        return 2
    if not config.CRISE_SENHA:
        print("vigia: defina CRISE_SENHA", file=sys.stderr)
        return 2
    dados = montar(config.CASA_LAT, config.CASA_LON)
    conteudo = crise.cifrar_v2(dados, config.CRISE_SENHA, sal=crise.sal_da_instalacao())
    if args.saida:
        os.makedirs(args.saida, exist_ok=True)
        with open(os.path.join(args.saida, "vigia.bin"), "wb") as f:
            f.write(conteudo)
    if args.publicar:
        site = os.environ.get("VIGIA_SITE", "")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,62}", site) or not os.environ.get("FIREBASE_SA_JSON"):
            print("vigia: defina VIGIA_SITE (ID valido) e FIREBASE_SA_JSON", file=sys.stderr)
            return 2
        r = firebase_hosting.publicar(site, {"/vigia.bin": conteudo}, json.loads(os.environ["FIREBASE_SA_JSON"]), CABECALHOS)
        print(f"vigia: publicado ({r['enviados']} arquivo(s), {r['bytes_enviados']} bytes enviados)")
    d = dados["diagnostico"]
    # so o resumo, sem coordenadas nem texto de noticia: o log do Actions pode ser publico
    print(f"vigia: situacao={d['situacao']} itens={len(d['itens'])} fontes_fora={len(d['fontes_fora'])}")
    return 0


if __name__ == "__main__":
    sys.exit(principal())
