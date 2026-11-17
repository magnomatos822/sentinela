"""Modo Rua: diagnostico por regra fixa, categoria de noticia "transporte", pontos seguros e pacote no retrato."""
from datetime import datetime, timedelta, timezone

from app import cache, crise, noticias, rua
from app.config import AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 12, 21, 0, tzinfo=timezone.utc)
ENERGIA_QUEDA = {"cobertura": True, "queda": VERMELHO, "area_nome": "Nordeste", "razao_pct": 62, "ultimo": AGORA - timedelta(minutes=10)}
IODA_QUEDA = {"regional": [{"nome": "Ceará", "estado": "queda"}, {"nome": "Brasil", "estado": "normal"}]}
IODA_OK = {"regional": [{"nome": "Ceará", "estado": "normal"}]}


def noticia(titulo, cats, horas=1, fonte="G1"):
    return {"titulo": titulo, "fonte": fonte, "data": (AGORA - timedelta(hours=horas)).isoformat(), "categorias": cats}


def test_apagao_regional_cruza_energia_e_internet():
    d = rua.diagnostico(energia=ENERGIA_QUEDA, regional=IODA_QUEDA, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA)
    assert d["situacao"] == "apagao_regional" and d["guias"] == ["apagao"] and d["fontes_fora"] == []
    assert d["frase"].startswith("Provável apagão regional") and "Não é só onde você está" in d["frase"]
    assert d["itens"][0] == {"tipo": "energia", "nivel": VERMELHO, "t": ENERGIA_QUEDA["ultimo"].isoformat(), "fonte": "ONS",
                             "texto": "Queda repentina de energia em Nordeste: carga em 62% da programada"}
    assert d["itens"][1]["texto"] == "Internet em queda em Ceará"


def test_so_energia_e_so_noticia():
    d = rua.diagnostico(energia=ENERGIA_QUEDA, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA)
    assert d["situacao"] == "queda_energia" and d["guias"] == ["apagao"]
    # ONS fora do ar: noticia sozinha so informa, com a ressalva
    d = rua.diagnostico(energia=None, regional=IODA_OK, avisos_ativos=[], serie=[], agora=AGORA,
                        cidade={"itens": [noticia("Apagão atinge bairros de Fortaleza", ["infraestrutura"])]})
    assert d["situacao"] == "queda_energia" and "o ONS não pôde ser conferido" in d["frase"]
    assert d["fontes_fora"] == ["energia (ONS)"]
    assert all(i["nivel"] == VERDE for i in d["itens"])        # texto nunca decide risco


def test_greve_de_transporte():
    cidade = {"itens": [noticia("Greve de ônibus deixa passageiros a pé", ["transporte"], fonte="G1"),
                        noticia("Rodoviários: paralisação dos rodoviários continua", ["transporte"], fonte="O Povo"),
                        noticia("Greve de ônibus antiga", ["transporte"], horas=30)]}
    d = rua.diagnostico(energia={"cobertura": True, "queda": None}, regional=IODA_OK, avisos_ativos=[], cidade=cidade, serie=[], agora=AGORA)
    assert d["situacao"] == "transporte" and d["guias"] == ["transporte"]
    item = d["itens"][0]
    assert item["texto"] == "Notícias de greve ou paralisação do transporte na sua cidade (2 veículo(s) em 12 h)"
    assert len(item["manchetes"]) == 2                           # a de 30 h atras nao conta


def test_chuva_forte_aviso_e_normal():
    serie = [{"t": AGORA + timedelta(hours=1), "chuva": 3.0}, {"t": AGORA + timedelta(hours=2), "chuva": 18.4},
             {"t": AGORA + timedelta(hours=5), "chuva": 40.0}]                 # alem de 3 h nao conta
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=serie, agora=AGORA)
    assert d["situacao"] == "chuva" and d["itens"][0]["texto"] == "Chuva forte prevista: 18 mm por hora" and d["guias"] == ["chuva"]
    av = [{"evento": "Acumulado de chuva", "severidade": "Perigo potencial", "grau": 1, "fonte": "INMET"}]
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=av, cidade={"itens": []}, serie=[], agora=AGORA)
    assert d["situacao"] == "aviso" and d["itens"][0]["nivel"] == AMARELO and d["itens"][0]["fonte"] == "INMET"
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA)
    assert (d["situacao"], d["itens"], d["guias"]) == ("normal", [], [])
    d = rua.diagnostico(agora=AGORA)
    assert len(d["fontes_fora"]) == 5 and d["situacao"] == "normal" and d["condicoes"] == []


def test_condicoes_combinadas_e_calor():
    """Varias crises ao mesmo tempo: a `situacao` continua uma so (pacotes antigos), `condicoes` lista todas."""
    serie = [{"t": AGORA + timedelta(hours=1), "chuva": 22.0, "sensacao": 30},
             {"t": AGORA + timedelta(hours=2), "chuva": 1.0, "sensacao": 43.4},
             {"t": AGORA + timedelta(hours=8), "chuva": 0, "sensacao": 50}]             # calor: so ate 6 h
    av = [{"evento": "Tempestade", "severidade": "Grande perigo", "grau": 2, "fonte": "INMET"}]
    cidade = {"itens": [noticia("Greve de ônibus", ["transporte"])]}
    d = rua.diagnostico(energia=ENERGIA_QUEDA, regional=IODA_QUEDA, avisos_ativos=av, cidade=cidade, serie=serie, agora=AGORA)
    assert d["situacao"] == "apagao_regional"
    assert [(c["tipo"], c["nivel"]) for c in d["condicoes"]] == [
        ("apagao_regional", VERMELHO), ("aviso", VERMELHO), ("chuva", AMARELO), ("calor", AMARELO), ("transporte", VERDE)]
    assert d["condicoes"][1]["eventos"] == ["Tempestade (Grande perigo) na sua região"]
    assert "calor" in d["guias"] and any(i["texto"] == "Calor extremo: sensação de 43 °C" for i in d["itens"])
    # so internet: sem_internet; calor extremo (>= 46) vira perigo
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_QUEDA, avisos_ativos=[], cidade={"itens": []}, agora=AGORA,
                        serie=[{"t": AGORA + timedelta(hours=1), "sensacao": 47}])
    assert [(c["tipo"], c["nivel"]) for c in d["condicoes"]] == [("sem_internet", AMARELO), ("calor", VERMELHO)]


def test_categoria_transporte_palavra_inteira_e_so_local():
    assert noticias.categorias("Greve de ônibus em Fortaleza nesta segunda") == ["transporte"]
    assert noticias.categorias("Metrô: greve dos metroviários começa amanhã") == ["transporte"]
    assert noticias.categorias("Empresa lança ônibus sem onibusvazio") == []
    assert "transporte" in noticias.SO_LOCAL


def test_ler_pontos():
    d = {"elements": [
        {"type": "node", "lat": -3.731, "lon": -38.52, "tags": {"amenity": "police", "name": "2º DP", "phone": "+55 85 3101"}},
        {"type": "way", "center": {"lat": -3.74, "lon": -38.51}, "tags": {"amenity": "fuel", "brand": "Shell", "opening_hours": "24/7"}},
        {"type": "node", "lat": -3.75, "lon": -38.5, "tags": {"public_transport": "station", "name": "Estação Benfica"}},
        {"type": "node", "lat": -3.75, "lon": -38.5, "tags": {"amenity": "bench"}},       # tipo que nao interessa
        {"type": "way", "center": {"lat": -3.7311, "lon": -38.5201}, "tags": {"amenity": "police", "name": "2º DP"}},   # duplicado
        {"type": "way", "tags": {"amenity": "hospital"}}]}                                # sem posicao
    p = rua.ler_pontos(d)
    assert p == [{"tipo": "policia", "lat": -3.731, "lon": -38.52, "nome": "2º DP", "h24": False, "tel": "+55 85 3101"},
                 {"tipo": "posto", "lat": -3.74, "lon": -38.51, "nome": "Shell", "h24": True, "tel": None},
                 {"tipo": "estacao", "lat": -3.75, "lon": -38.5, "nome": "Estação Benfica", "h24": False, "tel": None}]


def test_consulta_overpass_por_caixa():
    q = rua.consulta_overpass(-3.72, -38.54, 15000)
    assert "[bbox:-3.855,-38.675,-3.585,-38.405]" in q and "around" not in q
    assert 'nwr["amenity"~"^(police|fire_station|hospital|clinic|pharmacy|fuel|bus_station)$"]' in q
    assert 'nwr["public_transport"="station"]' in q


def test_pontos_em_segundo_plano(monkeypatch):
    chamadas = []

    def consultar(la, lo):
        chamadas.append((la, lo))
        return [{"tipo": "policia", "lat": la, "lon": lo, "nome": "X", "h24": False, "tel": None}]
    monkeypatch.setattr(rua, "_consultar_pontos", consultar)
    monkeypatch.setattr(cache, "agendar", lambda chave, ttl, buscar, **kw: (buscar(), {"pendente": False}))
    p = rua.pontos(-3.7171, -38.5359)
    assert chamadas == [(-3.72, -38.54)]                         # area arredondada: a posicao exata nao sai
    assert p["lista"][0]["tipo"] == "policia" and not p["pendente"] and p["raio_km"] == 15
    assert rua.pontos(0.0, -30.0)["lista"] == []                 # meio do oceano: nem consulta
    assert len(chamadas) == 1


def test_rua_vai_cifrada_no_retrato(monkeypatch):
    monkeypatch.setattr(rua, "montar", lambda la, lo: {"casa": {"lat": la, "lon": lo}, "diagnostico": {"situacao": "normal"},
                                                      "pontos": {"lista": []}})
    for nome in ("_avisos", "_tempo", "_saude", "_riscos", "_mar", "_infra", "_noticias", "_servicos"):
        monkeypatch.setattr(crise, nome, lambda la, lo: None)
    r = crise.montar(lat=-3.7171, lon=-38.5359)
    assert r["rua"]["casa"] == {"lat": -3.7171, "lon": -38.5359} and r["ponto"] == {"lat": -3.72, "lon": -38.54}
    volta = crise.decifrar(crise.cifrar(r, "senha-de-teste-longa", iteracoes=1000), "senha-de-teste-longa")
    assert volta["rua"]["diagnostico"]["situacao"] == "normal"
