"""Observatorio de Riscos Climaticos (fonte municipal): leitura das paginas salvas em tests/fixtures/observatorio
(copias reais de 12/11/2026, aparadas), cobertura, integracao com Saude e Riscos e tolerancia a mudanca de layout."""
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from app import cache, observatorio, riscos, saude
from app.config import LARANJA, AMARELO, OBS_FONTE_CALOR, VERDE, VERMELHO

FIX = Path(__file__).parent / "fixtures" / "observatorio"
ARQUIVOS = {"painel-de-calor": "painel-de-calor.html", "estacoes-meteorologicas": "estacoes-meteorologicas.html",
            "analise-de-ocorrencias": "analise-de-ocorrencias.html", "recursos-hidricos": "recursos-hidricos.html",
            "holograma/estacoes": "holograma-estacoes.json"}
AGORA = datetime.fromtimestamp(1794518177 + 600, timezone.utc)   # 10 min depois da leitura de Benfica
BENFICA = (-3.748, -38.538)


@pytest.fixture
def urls(monkeypatch):
    pedidas = []

    def http_get(url, timeout=None):
        pedidas.append(url)
        caminho = url.split("/riscos-climaticos/", 1)[1]
        return (FIX / ARQUIVOS[caminho]).read_bytes()
    monkeypatch.setattr(observatorio, "http_get", http_get)
    return pedidas


def ler(nome):
    return (FIX / ARQUIVOS[nome]).read_text(encoding="utf-8")


def test_numero_padrao_brasileiro():
    assert observatorio.numero("1.011 hPa") == 1011.0
    assert observatorio.numero("28,3") == 28.3
    assert observatorio.numero("—") is None and observatorio.numero(None) is None


def test_painel_de_calor():
    p = observatorio.ler_painel(ler("painel-de-calor"))
    assert (p["nivel"], p["nivel_nome"]) == (3, "Alerta")
    assert p["situacao"].startswith("Resposta mantida desde 31/10")
    assert "Reduza atividades ao ar livre" in p["acao"] and p["aviso"].startswith("Não espere o alerta subir")
    assert p["niveis"] == {1: "Monitoramento", 2: "Atenção", 3: "Alerta", 4: "Emergência", 5: "Resposta ampliada"}
    assert len(p["agora"]) == 11 and (p["hora_agora"], p["hora_dia"], p["hoje"]) == ("18:16", "12:10", "2026-11-12")
    assert len(p["datas"]) == observatorio.SERIE_DIAS and all(len(h["maxima"]) == observatorio.SERIE_DIAS for h in p["historico"])


def test_calor_oficial_na_cobertura(urls):
    c = observatorio.calor(*BENFICA)
    assert c["cobertura"] and (c["nivel"], c["nivel_nome"]) == (3, "Alerta")
    assert c["estacao"]["nome"] == "Benfica" and c["estacao"]["km"] < 0.5 and c["estacao"]["agora"] == 30.9
    assert c["max_dia"] == {"valor": 40.9, "estacao": "Dom Lustosa", "hora": "12:10", "nivel": 3}
    assert c["ranking"][0]["nome"] == "Dom Lustosa" and len(c["serie"]) == 30
    assert all(d["cidade"] >= (d["estacao"] or 0) for d in c["serie"] if d["cidade"] is not None)
    assert c["fonte"] == OBS_FONTE_CALOR and c["link"].endswith("/painel-de-calor")
    assert observatorio.motivos_calor(c) == [(AMARELO, "protocolo municipal de calor em Alerta (nível 3 de 5)")]
    assert observatorio.motivos_calor({**c, "nivel": 4, "nivel_nome": "Emergência"})[0][0] == LARANJA
    assert observatorio.motivos_calor({**c, "nivel": 5})[0][0] == VERMELHO
    assert observatorio.motivos_calor({**c, "nivel": 2}) == [] and observatorio.motivos_calor({"cobertura": False}) == []
    observatorio.calor(*BENFICA)
    assert len(urls) == 1                                          # cache: uma pagina para todos os pontos


def test_fora_da_cobertura_nao_consulta(urls):
    for ponto in [(38.72, -9.14), (-3.73, -38.66), (-23.55, -46.63)]:   # Lisboa, municipio vizinho, outra capital
        assert observatorio.calor(*ponto) == {"cobertura": False}
        assert observatorio.chuva(*ponto) == {"cobertura": False}
        assert observatorio.estacao(*ponto) == {"cobertura": False}
        assert observatorio.ocorrencias(*ponto) == {"cobertura": False}
        assert observatorio.recursos(*ponto) == {"cobertura": False}
    assert urls == []


def test_estacao_observada_mais_proxima(urls):
    e = observatorio.estacao(*BENFICA, agora=AGORA)
    assert e["cobertura"] and e["ativas"] == 11
    s = e["estacao"]
    assert (s["nome"], s["temp"], s["min"], s["max"], s["sensacao"]) == ("Benfica", 28.3, 27.1, 31.2, 30.9)
    assert (s["umidade"], s["vento_kmh"], s["vento_de"], s["rajada_kmh"]) == (77, 2.4, "O", 37)
    assert (s["chuva_hoje"], s["chuva_mes"], s["chuva_24h"], s["uv_categoria"], s["pressao"]) == (0, 1.2, 0, "Baixo", 1011)
    assert s["idade_min"] == 10 and s["leitura"].startswith("2026-11-12T21:16")


def test_estacao_sem_leitura_recente_nao_conta(urls):
    tarde = datetime(2026, 11, 13, 6, 0, tzinfo=timezone.utc)
    e = observatorio.estacao(*BENFICA, agora=tarde)
    assert e == {"cobertura": False, "motivo": "nenhuma estação municipal ativa a até 10 km"}
    assert observatorio.chuva(*BENFICA, agora=tarde)["cobertura"] is False


def test_chuva_municipal(urls):
    c = observatorio.chuva(*BENFICA, agora=AGORA)
    assert c["cobertura"] and c["lista"][0]["nome"] == "Benfica"
    assert [e["km"] for e in c["lista"]] == sorted(e["km"] for e in c["lista"]) and all(e["km"] <= 10 for e in c["lista"])
    assert (c["max_24h"], c["estacao_max"]) == (1.5, "Centro")
    assert observatorio.motivos_chuva(c) == []
    base = {"cobertura": True, "estacao_max": "Centro"}
    assert observatorio.motivos_chuva({**base, "max_24h": 61}) == [(AMARELO, "chuva de 61 mm em 24 h na estação municipal Centro")]
    assert observatorio.motivos_chuva({**base, "max_24h": 100})[0][0] == VERMELHO


def test_ocorrencias_defesa_civil(urls):
    o = observatorio.ocorrencias(*BENFICA, hoje=date(2026, 11, 12))
    assert (o["total"], o["periodo"], o["ultimo_registro"]) == (15517, [2017, 2026], "27/10/2026")
    assert o["mes"] == {"mes": "Nov", "chuva_media": 23.1, "ocorrencias_media": 134.0, "posicao": 5}
    assert o["pico"]["mes"] == "Mar" and len(o["meses"]) == 12 and o["anos"][2] == {"ano": 2019, "chamados": 3259, "ultimo": "31/12"}
    assert o["comparacao"] == {"de": "01/01", "ate": "27/10", "anos": ["2026", "2025"], "chamados": [863, 1550]}
    assert o["tipologia"] == {"nome": "Risco de Desabamento", "pct": 73.0}


def test_recursos_hidricos(urls):
    r = observatorio.recursos(*BENFICA)
    assert r["total"] == 235 and r["por_tipo"] == {"Lagoa": 72, "Canal": 163}
    assert r["por_status"][:2] == [{"chave": "dia", "rotulo": "Em dia", "n": 124}, {"chave": "atrasada", "rotulo": "Prazo vencido", "n": 48}]
    assert r["atrasados"][0]["dias"] == 992 and len(r["atrasados"]) == 6
    assert [a["dias"] for a in r["atrasados"]] == sorted((a["dias"] for a in r["atrasados"]), reverse=True)


def test_layout_mudou_falha_so_o_bloco_e_guarda_o_ultimo_bom(urls, monkeypatch):
    with pytest.raises(observatorio.ForaDoFormato):
        observatorio.ler_painel("<html><body>página nova</body></html>")
    assert observatorio.calor(*BENFICA)["velho"] is False
    cache.limpar()                                                  # reinicio: memoria vazia, disco fica
    real = cache.padrao._relogio
    monkeypatch.setattr(cache.padrao, "_relogio", lambda: real() + 3600)   # 1 h depois: prazo de 10 min vencido
    monkeypatch.setattr(observatorio, "http_get", lambda url, timeout=None: b"<html>layout novo</html>")
    c = observatorio.calor(*BENFICA)
    assert c["velho"] is True and c["nivel"] == 3                   # ultimo valor bom, marcado como velho
    monkeypatch.setattr(cache.padrao, "_relogio", lambda: real() + 13 * 3600)   # alem de OBS_VELHO_S: nao serve mais
    cache.limpar()
    with pytest.raises(observatorio.ForaDoFormato):
        observatorio.calor(*BENFICA)


def test_saude_usa_o_protocolo_no_lugar_da_regra_generica(urls):
    generico = {"risco": 2, "categoria": "alto", "sensacao_max": 40.0, "noite_min": 26.0, "sensacao_min": 26.0, "uv": None}
    r = {"calor": generico, "calor_oficial": observatorio.calor(*BENFICA)}
    assert saude.avaliar(r) == (AMARELO, ["protocolo municipal de calor em Alerta (nível 3 de 5)"])
    rec = saude.recomendacoes(r)
    calor = [x for x in rec if "calor" in x["texto"].lower()]
    assert calor and all(x["fonte"] == OBS_FONTE_CALOR for x in calor)
    assert calor[0]["texto"].startswith("Protocolo de calor em Alerta: O calor se intensificou")
    assert "protocolo de calor: Alerta" in saude.resumo(r)
    # fora da cobertura (ou fonte fora): volta a regra generica
    assert saude.avaliar({"calor": generico, "calor_oficial": {"cobertura": False}})[1] == [
        "calor alto para a saúde: sensação de até 40 °C e noite sem alívio (26 °C)"]
    assert saude.avaliar({"calor": generico, "calor_oficial": None})[0] == AMARELO
    # monitoramento: informativo, sem mudar o nivel
    assert saude.avaliar({"calor": generico, "calor_oficial": {**r["calor_oficial"], "nivel": 1, "nivel_nome": "Monitoramento"}})[0] == VERDE


def test_riscos_conta_a_chuva_municipal(urls):
    r = {"sismos": [], "desastres": {"perto": [], "mundo": []},
         "chuva_municipal": {"cobertura": True, "max_24h": 72.0, "estacao_max": "Messejana"}}
    assert riscos.avaliar(r) == (AMARELO, ["chuva de 72 mm em 24 h na estação municipal Messejana"])
    assert "chuva 72 mm em 24 h (estação municipal)" in riscos.resumo(r)
    assert set(riscos.OPCIONAIS) >= {"chuva_municipal", "ocorrencias", "recursos"}
