from datetime import datetime, timezone

import pytest

from app import ambiente, riscos
from app.config import AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 11, 22, 45, tzinfo=timezone.utc)


def estacao(nome, ibge, quando, acc24, acc72="-", acc1="-"):
    return {"idestacao": 1, "uf": "CE", "codibge": ibge, "cidade": "FORTALEZA", "nomeestacao": nome, "ultimovalor": 0,
            "datahoraUltimovalor": quando, "acc1hr": acc1, "acc3hr": "-", "acc6hr": "-", "acc12hr": "-", "acc24hr": acc24,
            "acc48hr": "-", "acc72hr": acc72, "acc96hr": "-", "tipoestacao": 1, "status": 0}


ESTACOES = [estacao("Vila Pery", 2304400, "11/11/26 22:00", 7.48, 7.48),
            estacao("João XXIII", 2304400, "11/11/26 22:00", 65.2, 80.1, acc1=3),
            estacao("Passaré", 2304400, "11/11/26 22:20", "-"),              # ativa e seca: "-" = 0 mm
            estacao("Rio Cocó", 2304400, "15/06/22 10:10", 150),             # parada ha anos: nao entra
            estacao("Futuro", 2304400, "11/11/26 23:00", 2),                 # fim do intervalo, poucos min a frente: ativa
            estacao("Caucaia", 2303709, "11/11/26 22:00", 300)]              # outro municipio


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    ambiente._cache.clear()
    riscos._estacoes_uf.clear()


def test_chuva_no_municipio_do_usuario(monkeypatch):
    urls = []
    monkeypatch.setattr(riscos, "get_json", lambda u: urls.append(u) or ESTACOES)
    c = riscos.chuva(-3.72, -38.54, agora=AGORA)
    assert urls == ["https://resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=CE"]   # so a UF sai do servidor
    assert (c["municipio"], c["cidade"], c["estacoes"], c["ativas"]) == ("2304400", "FORTALEZA", 5, 4)
    assert [e["nome"] for e in c["lista"]] == ["João XXIII", "Vila Pery", "Futuro", "Passaré"]
    assert c["lista"][0]["mm"]["1h"] == 3.0 and c["lista"][-1]["mm"]["24h"] == 0.0
    assert (c["max_24h"], c["estacao_max"], c["max_72h"]) == (65.2, "João XXIII", 80.1)
    assert riscos.motivos_chuva(c) == [(AMARELO, "chuva de 65 mm em 24 h na estação João XXIII (Cemaden)")]
    riscos.chuva(-3.72, -38.54, agora=AGORA)
    assert len(urls) == 1                                                          # cache por UF


def test_limiares_sem_estacao_e_fora_do_brasil(monkeypatch):
    monkeypatch.setattr(riscos, "get_json", lambda u: ESTACOES)
    base = {"cobertura": True, "estacao_max": "X"}
    assert riscos.motivos_chuva({**base, "max_24h": 120})[0][0] == VERMELHO
    assert riscos.motivos_chuva({**base, "max_24h": 59.9}) == []
    assert riscos.chuva(-3.88, -38.62, agora=AGORA)["estacoes"] == 0   # Maracanau: estacoes da UF, nenhuma do municipio
    assert riscos.chuva(38.72, -9.14, agora=AGORA) == {"cobertura": False}
    assert riscos.motivos_chuva({"cobertura": False}) == []


def test_chuva_entra_no_card_de_riscos(monkeypatch):
    monkeypatch.setattr(riscos, "get_json", lambda u: ESTACOES)
    monkeypatch.setattr(riscos, "datetime", type("DT", (datetime,), {"now": staticmethod(lambda tz=None: AGORA)}))
    r = {"chuva": riscos.chuva(-3.72, -38.54), "sismos": [], "desastres": {"perto": [], "mundo": []}}
    assert riscos.avaliar(r) == (AMARELO, ["chuva de 65 mm em 24 h na estação João XXIII (Cemaden)"])
    assert riscos.resumo(r) == "0 sismo(s) em 24 h · chuva 65 mm em 24 h (Cemaden) · nenhum alerta GDACS perto de você"
    assert riscos.avaliar({"chuva": {"cobertura": False}})[0] == VERDE
