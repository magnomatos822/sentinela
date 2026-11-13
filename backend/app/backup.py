"""Estado das copias de seguranca (M2): replica do Litestream no HD externo e espelho criptografado no Google Drive.

O backend so le: a pasta da replica (montada so leitura em BACKUP_REPLICA_DIR) e o arquivo de estado que o container
rclone grava em BACKUP_STATUS_DIR/drive.json. Nada aqui grava nas copias.
"""
import json
from datetime import datetime, timezone
from pathlib import Path

from . import config


def _iso(ts):
    return datetime.fromtimestamp(ts, timezone.utc).isoformat() if ts else None


def _mais_recente(pasta):
    """Maior mtime dos arquivos da pasta (recursivo), ou None."""
    p = Path(pasta)
    if not p.exists():
        return None
    try:
        return max((f.stat().st_mtime for f in p.rglob("*") if f.is_file()), default=None)
    except OSError:
        return None


def estado(agora=None):
    agora = agora or datetime.now(timezone.utc).timestamp()
    raiz = Path(config.BACKUP_REPLICA_DIR)
    bancos = {nome: _iso(_mais_recente(raiz / "sentinela" / nome)) for nome in ("memoria", "leituras")}
    ult = max((datetime.fromisoformat(v).timestamp() for v in bancos.values() if v), default=None)
    externo = bool(config.HD_EXTERNO_DIR)
    marca = (raiz / "SENTINELA_REPLICA").exists()
    if not externo:
        hd_estado, hd_msg = "local", "HD externo não configurado: réplica no mesmo disco (protege de corrupção, não de perda)"
    elif not marca:
        hd_estado, hd_msg = "sem_hd", "HD externo desconectado ou sem a marca SENTINELA_REPLICA"
    elif not ult:
        hd_estado, hd_msg = "vazio", "nenhuma cópia gravada ainda"
    elif agora - ult > config.BACKUP_ATRASO_MAX_S:
        hd_estado, hd_msg = "atrasado", f"última cópia há {round((agora - ult) / 60)} min"
    else:
        hd_estado, hd_msg = "ok", ""
    try:
        drive = json.loads((Path(config.BACKUP_STATUS_DIR) / "drive.json").read_text())
    except (OSError, ValueError):
        drive = {"estado": "desconhecido", "mensagem": "espelho do Google Drive ainda não rodou"}
    ok = drive.get("ultimo_ok") or None
    if drive.get("estado") == "ok" and ok and agora - datetime.fromisoformat(ok.replace("Z", "+00:00")).timestamp() > config.DRIVE_ATRASO_MAX_S:
        drive = {**drive, "estado": "atrasado", "mensagem": "último envio bem-sucedido há mais de 1 h"}
    try:
        fb = json.loads((Path(config.BACKUP_PAGINA_DIR) / "firebase.json").read_text())
    except (OSError, ValueError):
        fb = {"estado": "desconhecido", "mensagem": "publicador ainda não rodou"}
    fb_ok = fb.get("ultimo_ok") or None
    if fb.get("estado") == "ok" and fb_ok and agora - datetime.fromisoformat(fb_ok.replace("Z", "+00:00")).timestamp() > config.DRIVE_ATRASO_MAX_S:
        fb = {**fb, "estado": "atrasado", "mensagem": "última publicação há mais de 1 h"}
    return {"pagina": {"estado": fb.get("estado", "desconhecido"), "mensagem": fb.get("mensagem") or "", "ultimo_ok": fb_ok,
                       "endereco": fb.get("endereco") or None,
                       "tamanhos": fb.get("tamanhos") if isinstance(fb.get("tamanhos"), dict) else None},
            "hd": {"estado": hd_estado, "mensagem": hd_msg, "externo": externo, "marca": marca, "ultima_copia": _iso(ult),
                   "bancos": bancos},
            "drive": {"estado": drive.get("estado", "desconhecido"), "mensagem": drive.get("mensagem") or "",
                      "ultimo_ok": ok, "ultima_tentativa": drive.get("ultima_tentativa") or None}}
