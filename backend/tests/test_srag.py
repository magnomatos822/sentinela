import io
import time
from datetime import datetime, timezone

from app import cache, saude, srag

FORTALEZA, LISBOA = (-3.72, -38.54), (38.72, -9.14)
AGORA = datetime(2026, 12, 8, 12, tzinfo=timezone.utc)
# cabecalho real do SIVEP (recorte): aspas, ";", datas ISO com hora
CAB = ["NU_NOTIFIC", "DT_NOTIFIC", "SEM_NOT", "DT_SIN_PRI", "SEM_PRI", "SG_UF_NOT", "CO_MUN_RES", "UTI", "CLASSI_FIN",
       "EVOLUCAO", "PCR_VSR"]


def linha(notific, sintomas, mun="230440", uti="2", classe="4", evolucao="1", vsr=""):
    z = lambda d: f"{d}T00:00:00.000Z" if d else ""
    return [ "1", z(notific), "1", z(sintomas), "1", "CE", mun, uti, classe, evolucao, vsr]


def csv_sivep(linhas):
    return ("\n".join(";".join(f'"{c}"' for c in x) for x in [CAB] + linhas) + "\n").encode("latin-1")


def pagina(*arquivos):
    return "".join(f'<a href="https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SRAG/{a}/INFLUD{a % 100}-{p}.csv">x</a>'
                   f'<a href="https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SRAG/{a}/INFLUD{a % 100}-{p}.parquet">x</a>'
                   for a, p in arquivos).encode()


def simular(monkeypatch, html, arquivos):
    abertos = []
    cache.limpar(disco=True)                            # o agregado fica no disco: cada teste comeca sem copia
    monkeypatch.setattr(srag, "http_get", lambda url, timeout=None: html)

    def abrir(url):
        abertos.append(url.rsplit("/", 1)[1])
        return io.BytesIO(arquivos[url.rsplit("/", 1)[1]])
    monkeypatch.setattr(srag, "_abrir", abrir)
    monkeypatch.setattr(srag.local, "nome_municipio", lambda c: {"nome": "Fortaleza", "uf": "CE", "uf_nome": "Ceará"})
    return abertos


def esperar():
    while cache.padrao.em_segundo_plano():
        time.sleep(0.01)


def semanal():
    """Uma notificacao por semana em Fortaleza (domingos de jun a nov) e uma por semana em Caucaia (mesmo estado)."""
    from datetime import date, timedelta
    d, saida = date(2026, 6, 7), []
    while d <= date(2026, 11, 29):
        saida += [linha(d.isoformat(), d.isoformat()), linha(d.isoformat(), d.isoformat(), mun="230370")]
        d += timedelta(weeks=1)
    return saida


def test_le_o_csv_por_semana_epidemiologica_municipio_e_estado():
    a = srag.ler_srag(io.StringIO(csv_sivep([
        linha("2026-11-25", "2026-11-22", uti="1", classe="1"),             # domingo: abre a semana
        linha("2026-11-27", "2026-11-28", classe="5", evolucao="2"),        # sabado: mesma semana
        linha("2026-11-29", "", vsr="1", classe="2"),                       # sem inicio dos sintomas: usa a notificacao
        linha("2026-11-20", "2026-11-18", mun="230370"),                    # Caucaia: so no estado
        linha("2026-11-30", "2026-11-30", mun=""),                          # sem municipio: fora, mas conta para "ate"
    ]).decode("latin-1")))
    assert a["ate"] == "2026-11-30"
    assert a["mun"]["230440"] == {"2026-11-22": [2, 1, 1, 1, 1, 0], "2026-11-29": [1, 0, 0, 0, 0, 1]}
    assert a["uf"]["23"] == {"2026-11-22": [2, 1, 1, 1, 1, 0], "2026-11-29": [1, 0, 0, 0, 0, 1], "2026-11-15": [1, 0, 0, 0, 0, 0]}


def test_acha_o_arquivo_mais_novo_de_cada_ano_na_pagina(monkeypatch):
    simular(monkeypatch, pagina((2025, "30-11-2026"), (2026, "23-11-2026"), (2026, "30-11-2026")), {})
    a = srag.arquivos()
    assert a[2026] == ("https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SRAG/2026/INFLUD26-30-11-2026.csv", "2026-11-30")
    assert a[2025][1] == "2026-11-30"


def test_srag_em_segundo_plano_com_semanas_incompletas_e_resumo(monkeypatch):
    abertos = simular(monkeypatch, pagina((2026, "30-11-2026")), {"INFLUD26-30-11-2026.csv": csv_sivep(semanal())})
    r = srag.srag(*FORTALEZA, agora=AGORA)
    assert r["pendente"] is True and r["semanas"] == [] and r["municipio"]["codigo"] == "230440"   # nunca espera os 290 MB
    esperar()
    r = srag.srag(*FORTALEZA, agora=AGORA)
    assert r["pendente"] is False and r["publicado"] == "2026-11-30" and r["ate"] == "2026-11-29" and r["atraso_dias"] == 8
    s = r["semanas"]
    assert len(s) == srag.SRAG_SEMANAS and s[-1]["t"] == "2026-11-29" and s[0]["t"] == "2026-06-07"
    assert [x["completa"] for x in s[-3:]] == [True, False, False]
    assert (s[-1]["municipio"], s[-1]["uf"]) == (1, 2)
    assert r["recentes"] == {"semanas": 4, "desde": "2026-10-25", "municipio": dict(zip(srag.CAMPOS, [4, 0, 0, 0, 0, 0])),
                             "uf": dict(zip(srag.CAMPOS, [8, 0, 0, 0, 0, 0]))}
    assert abertos == ["INFLUD26-30-11-2026.csv"]


def test_so_baixa_de_novo_quando_a_publicacao_muda(monkeypatch):
    arquivos = {"INFLUD26-30-11-2026.csv": csv_sivep(semanal()), "INFLUD26-07-12-2026.csv": csv_sivep(semanal()[:-2])}
    abertos = simular(monkeypatch, pagina((2026, "30-11-2026")), arquivos)
    monkeypatch.setattr(srag, "SRAG_CACHE_S", 0)        # vence na hora: toda consulta confere a publicacao
    monkeypatch.setattr(srag, "SRAG_PAGINA_S", 0)
    srag.srag(*FORTALEZA, agora=AGORA)
    esperar()
    srag.srag(*FORTALEZA, agora=AGORA)
    esperar()
    assert abertos == ["INFLUD26-30-11-2026.csv"]      # mesma publicacao: nao baixa os 290 MB de novo
    monkeypatch.setattr(srag, "http_get", lambda url, timeout=None: pagina((2026, "07-12-2026")))
    srag.srag(*FORTALEZA, agora=AGORA)
    esperar()
    assert abertos[-1] == "INFLUD26-07-12-2026.csv"
    assert srag.srag(*FORTALEZA, agora=AGORA)["publicado"] == "2026-12-07"


def test_comeco_do_ano_junta_o_arquivo_do_ano_anterior(monkeypatch):
    jan = [linha("2027-01-05", "2027-01-04")]
    arquivos = {"INFLUD27-11-01-2027.csv": csv_sivep(jan), "INFLUD26-30-11-2026.csv": csv_sivep(semanal())}
    abertos = simular(monkeypatch, pagina((2026, "30-11-2026"), (2027, "11-01-2027")), arquivos)
    agora = datetime(2027, 1, 12, tzinfo=timezone.utc)
    srag.srag(*FORTALEZA, agora=agora)
    esperar()
    r = srag.srag(*FORTALEZA, agora=agora)
    assert sorted(abertos) == ["INFLUD26-30-11-2026.csv", "INFLUD27-11-01-2027.csv"]
    assert r["publicado"] == "2027-01-11" and r["semanas"][-1]["t"] == "2027-01-03"
    assert [x["municipio"] for x in r["semanas"] if x["t"] in ("2026-11-29", "2027-01-03")] == [1, 1]


def test_fora_do_brasil_nao_consulta(monkeypatch):
    abertos = simular(monkeypatch, b"", {})
    assert srag.srag(*LISBOA, agora=AGORA) == {"cobertura": False} and abertos == []


def test_bloco_no_card_saude():
    assert "srag" in saude.BLOCOS
