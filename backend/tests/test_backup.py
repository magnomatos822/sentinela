import json
import os

from fastapi.testclient import TestClient

from app import backup, config
from app.api import Monitor, create_app

AGORA = 2_000_000_000.0


def preparar(tmp_path, monkeypatch, externo=True, marca=True, idade_s=60, drive=None):
    rep, st = tmp_path / "replica", tmp_path / "status"
    (rep / "sentinela" / "memoria" / "generations").mkdir(parents=True)
    st.mkdir()
    f = rep / "sentinela" / "memoria" / "generations" / "wal.lz4"
    f.write_bytes(b"x")
    os.utime(f, (AGORA - idade_s, AGORA - idade_s))
    if marca:
        (rep / "SENTINELA_REPLICA").write_text("")
    if drive is not None:
        (st / "drive.json").write_text(json.dumps(drive))
    monkeypatch.setattr(config, "BACKUP_REPLICA_DIR", str(rep))
    monkeypatch.setattr(config, "BACKUP_STATUS_DIR", str(st))
    monkeypatch.setattr(config, "BACKUP_PAGINA_DIR", str(st))
    monkeypatch.setattr(config, "HD_EXTERNO_DIR", "/mnt/d/sentinela-replica" if externo else "")


def test_hd_ok_atrasado_sem_marca_e_local(tmp_path, monkeypatch):
    preparar(tmp_path, monkeypatch, drive={"estado": "ok", "ultimo_ok": "2033-05-18T03:30:00Z", "ultima_tentativa": "2033-05-18T03:30:00Z"})
    e = backup.estado(AGORA)
    assert e["hd"]["estado"] == "ok" and e["hd"]["bancos"]["memoria"] is not None and e["hd"]["bancos"]["leituras"] is None
    assert e["drive"]["estado"] == "ok" and e["drive"]["ultimo_ok"] == "2033-05-18T03:30:00Z"
    preparar(tmp_path / "b", monkeypatch, idade_s=3600)
    assert backup.estado(AGORA)["hd"] == {**backup.estado(AGORA)["hd"], "estado": "atrasado", "mensagem": "última cópia há 60 min"}
    preparar(tmp_path / "c", monkeypatch, marca=False)
    assert backup.estado(AGORA)["hd"]["estado"] == "sem_hd"                       # HD desconectado: nao finge que copiou
    preparar(tmp_path / "d", monkeypatch, externo=False)
    assert backup.estado(AGORA)["hd"]["estado"] == "local"


def test_drive_atrasado_desconhecido_e_rota(tmp_path, monkeypatch):
    preparar(tmp_path, monkeypatch, drive={"estado": "ok", "ultimo_ok": "2033-05-18T00:00:00Z"})
    assert backup.estado(AGORA)["drive"]["estado"] == "atrasado"                  # 3 h sem envio bem-sucedido
    preparar(tmp_path / "b", monkeypatch)
    assert backup.estado(AGORA)["drive"]["estado"] == "desconhecido"
    preparar(tmp_path / "c", monkeypatch, drive={"estado": "nao_configurado", "mensagem": "rode backup/configurar-drive.sh"})
    j = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False)).get("/api/backup").json()
    assert j["drive"] == {"estado": "nao_configurado", "mensagem": "rode backup/configurar-drive.sh", "ultimo_ok": None, "ultima_tentativa": None}
    assert j["pagina"]["estado"] == "desconhecido"
    (tmp_path / "c" / "status" / "firebase.json").write_text(json.dumps({"estado": "ok", "ultimo_ok": "2033-05-18T03:30:00Z",
                                                                           "endereco": "https://x.web.app",
                                                                           "tamanhos": {"estado": 4100, "pontos": 21000, "codigo": 70000, "arquivos": 22}}))
    assert backup.estado(AGORA)["pagina"] == {"estado": "ok", "mensagem": "", "ultimo_ok": "2033-05-18T03:30:00Z", "endereco": "https://x.web.app",
                                              "tamanhos": {"estado": 4100, "pontos": 21000, "codigo": 70000, "arquivos": 22}}
