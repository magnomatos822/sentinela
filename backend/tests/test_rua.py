"""Modo Rua: diagnostico por regra fixa, categoria de noticia "transporte", pontos seguros e pacote no retrato."""
from datetime import datetime, timedelta, timezone

from app import cache, crise, noticias, rua
from app.config import LARANJA, AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 12, 21, 0, tzinfo=timezone.utc)
ENERGIA_QUEDA = {"cobertura": True, "queda": VERMELHO, "area_nome": "Nordeste", "razao_pct": 62, "ultimo": AGORA - timedelta(minutes=10)}
IODA_QUEDA = {"regional": [{"nome": "Ceará", "estado": "queda"}, {"nome": "Brasil", "estado": "normal"}]}
IODA_OK = {"regional": [{"nome": "Ceará", "estado": "normal"}]}
SEM_FOGO = {"ativo": True, "incendios": [], "satelites": ["SIPAM (BDQueimadas)"]}


def noticia(titulo, cats, horas=1, fonte="G1"):
    return {"titulo": titulo, "fonte": fonte, "data": (AGORA - timedelta(hours=horas)).isoformat(), "categorias": cats}


def test_apagao_regional_cruza_energia_e_internet():
    d = rua.diagnostico(energia=ENERGIA_QUEDA, regional=IODA_QUEDA, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA, fogo=SEM_FOGO)
    assert d["situacao"] == "apagao_regional" and d["guias"] == ["apagao"] and d["fontes_fora"] == []
    assert d["frase"].startswith("Provável apagão regional") and "Não é só onde você está" in d["frase"]
    assert d["itens"][0] == {"tipo": "energia", "nivel": VERMELHO, "t": ENERGIA_QUEDA["ultimo"].isoformat(), "fonte": "ONS",
                             "texto": "Queda repentina de energia em Nordeste: carga em 62% da programada"}
    assert d["itens"][1]["texto"] == "Internet em queda em Ceará"


def test_so_energia_e_so_noticia():
    d = rua.diagnostico(energia=ENERGIA_QUEDA, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA, fogo=SEM_FOGO)
    assert d["situacao"] == "queda_energia" and d["guias"] == ["apagao"]
    # ONS fora do ar: noticia sozinha so informa, com a ressalva
    d = rua.diagnostico(energia=None, regional=IODA_OK, avisos_ativos=[], serie=[], agora=AGORA, fogo=SEM_FOGO,
                        cidade={"itens": [noticia("Apagão atinge bairros de Fortaleza", ["infraestrutura"])]})
    assert d["situacao"] == "queda_energia" and "o ONS não pôde ser conferido" in d["frase"]
    assert d["fontes_fora"] == ["energia (ONS)"]
    assert all(i["nivel"] == VERDE for i in d["itens"])        # texto nunca decide risco


def test_greve_de_transporte():
    cidade = {"itens": [noticia("Greve de ônibus deixa passageiros a pé", ["transporte"], fonte="G1"),
                        noticia("Rodoviários: paralisação dos rodoviários continua", ["transporte"], fonte="O Povo"),
                        noticia("Greve de ônibus antiga", ["transporte"], horas=30)]}
    d = rua.diagnostico(energia={"cobertura": True, "queda": None}, regional=IODA_OK, avisos_ativos=[], cidade=cidade, serie=[], agora=AGORA, fogo=SEM_FOGO)
    assert d["situacao"] == "transporte" and d["guias"] == ["transporte"]
    item = d["itens"][0]
    assert item["texto"] == "Notícias de greve ou paralisação do transporte na sua cidade (2 veículo(s) em 12 h)"
    assert len(item["manchetes"]) == 2                           # a de 30 h atras nao conta


def test_chuva_forte_aviso_e_normal():
    serie = [{"t": AGORA + timedelta(hours=1), "chuva": 3.0}, {"t": AGORA + timedelta(hours=2), "chuva": 18.4},
             {"t": AGORA + timedelta(hours=5), "chuva": 40.0}]                 # alem de 3 h nao conta
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=serie, agora=AGORA, fogo=SEM_FOGO)
    assert d["situacao"] == "chuva" and d["itens"][0]["texto"] == "Chuva forte prevista: 18 mm por hora" and d["guias"] == ["chuva"]
    av = [{"evento": "Acumulado de chuva", "severidade": "Perigo potencial", "grau": 1, "fonte": "INMET"}]
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=av, cidade={"itens": []}, serie=[], agora=AGORA, fogo=SEM_FOGO)
    assert d["situacao"] == "aviso" and d["itens"][0]["nivel"] == AMARELO and d["itens"][0]["fonte"] == "INMET"
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA, fogo=SEM_FOGO)
    assert (d["situacao"], d["itens"], d["guias"]) == ("normal", [], [])
    d = rua.diagnostico(agora=AGORA)
    assert len(d["fontes_fora"]) == 6 and d["situacao"] == "normal" and d["condicoes"] == []


def test_condicoes_combinadas_e_calor():
    """Varias crises ao mesmo tempo: a `situacao` continua uma so (pacotes antigos), `condicoes` lista todas."""
    serie = [{"t": AGORA + timedelta(hours=1), "chuva": 22.0, "sensacao": 30},
             {"t": AGORA + timedelta(hours=2), "chuva": 1.0, "sensacao": 43.4},
             {"t": AGORA + timedelta(hours=8), "chuva": 0, "sensacao": 50}]             # calor: so ate 6 h
    av = [{"evento": "Tempestade", "severidade": "Grande perigo", "grau": 3, "fonte": "INMET"}]   # INMET: Grande Perigo = grau 3
    cidade = {"itens": [noticia("Greve de ônibus", ["transporte"])]}
    d = rua.diagnostico(energia=ENERGIA_QUEDA, regional=IODA_QUEDA, avisos_ativos=av, cidade=cidade, serie=serie, agora=AGORA, fogo=SEM_FOGO)
    assert d["situacao"] == "apagao_regional"
    assert [(c["tipo"], c["nivel"]) for c in d["condicoes"]] == [
        ("apagao_regional", VERMELHO), ("aviso", VERMELHO), ("chuva", AMARELO), ("calor", AMARELO), ("transporte", VERDE)]
    assert d["condicoes"][1]["eventos"] == ["Tempestade (Grande perigo) na sua região"]
    assert "calor" in d["guias"] and any(i["texto"] == "Calor extremo: sensação de 43 °C" for i in d["itens"])
    # so internet: sem_internet; calor extremo (>= 46) vira Alerta (previsao: no maximo Alerta)
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_QUEDA, avisos_ativos=[], cidade={"itens": []}, agora=AGORA,
                        serie=[{"t": AGORA + timedelta(hours=1), "sensacao": 47}])
    assert [(c["tipo"], c["nivel"]) for c in d["condicoes"]] == [("sem_internet", AMARELO), ("calor", LARANJA)]


def test_incendio_perto_da_casa():
    """Mesma regra do card Riscos: incendio a ate 10 km (ou 5 no raio) = atencao; mais longe so conta no card."""
    perto = {"ativo": True, "satelites": ["SIPAM (BDQueimadas)"],
             "incendios": [{"km": 6.2, "lat": -3.66, "lon": -38.52, "focos": 12, "frp": None, "confianca": "alta"}]}
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA, fogo=perto)
    assert d["situacao"] == "incendio" and d["guias"] == ["incendio"] and "incêndios (FIRMS/SIPAM)" not in d["fontes_fora"]
    assert d["frase"] == "Incêndio a 6 km (12 foco(s), 24 h): há fogo perto da casa."
    assert d["itens"][0]["fonte"] == "SIPAM (BDQueimadas)" and d["itens"][0]["nivel"] == AMARELO
    assert d["condicoes"] == [{"tipo": "incendio", "nivel": AMARELO, "km": 6.2, "lat": -3.66, "lon": -38.52}]
    longe = {**perto, "incendios": [{**perto["incendios"][0], "km": 18}]}
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA, fogo=longe)
    assert d["situacao"] == "normal" and d["condicoes"] == []
    # sem fonte (fora do Brasil e sem chave do FIRMS): nao conferido, nunca "sem incendio"
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA,
                        fogo={"ativo": False})
    assert d["fontes_fora"] == ["incêndios (FIRMS/SIPAM)"]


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


def test_desordem_e_protesto_confirmados_por_varios_veiculos():
    """So a cidade (sem bairro): atencao com 3+ veiculos distintos em 6 h; menos, ou mais velho, so informa."""
    base = dict(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], serie=[], agora=AGORA, fogo=SEM_FOGO)
    tres = {"itens": [noticia("Ônibus incendiados em Fortaleza", ["desordem"], fonte="G1"),
                      noticia("Comércio fechado após ordem de facção", ["desordem"], fonte="O Povo"),
                      noticia("Frota recolhida após ataques a ônibus", ["desordem"], horas=5, fonte="Diário do Nordeste"),
                      noticia("Ataques a ônibus de ontem", ["desordem"], horas=9, fonte="CNN")]}   # > 6 h: nao conta
    d = rua.diagnostico(cidade=tres, **base)
    assert d["situacao"] == "desordem" and "desordem" in d["guias"]
    item = next(i for i in d["itens"] if i["tipo"] == "desordem")
    assert item["nivel"] == AMARELO and item["veiculos"] == 3 and len(item["manchetes"]) == 3
    assert item["texto"] == "Notícias de ataques ou desordem na sua cidade (3 veículo(s) em 6 h)"
    assert d["condicoes"] == [{"tipo": "desordem", "nivel": AMARELO, "veiculos": 3, "ruas": []}]
    assert not any(i["tipo"] == "noticia" for i in d["itens"])          # nao cai em "outras noticias"
    # dois veiculos: so informa, sem condicao
    dois = {"itens": tres["itens"][:2]}
    d = rua.diagnostico(cidade=dois, **base)
    assert d["situacao"] == "normal" and d["condicoes"] == []
    assert next(i for i in d["itens"] if i["tipo"] == "desordem")["nivel"] == VERDE
    # mesma historia agrupada (campo "fontes") conta cada veiculo
    agrupada = {"itens": [{**noticia("Quebra-quebra e barricadas no Centro", ["protesto_violento"]), "fontes": ["G1", "O Povo", "UOL"]}]}
    vias = {"ativo": True, "lista": [{"de": "Av. Duque de Caxias", "para": "Rua Senador Pompeu", "nova": True},
                                     {"de": "Av. Antiga", "para": "Rua X", "nova": False},
                                     {"de": None, "para": None, "descricao": "Via fechada", "nova": True}]}
    d = rua.diagnostico(cidade=agrupada, vias=vias, **base)
    assert d["situacao"] == "protesto" and "protesto" in d["guias"]
    assert d["condicoes"] == [{"tipo": "protesto", "nivel": AMARELO, "veiculos": 3,
                               "ruas": ["Av. Duque de Caxias → Rua Senador Pompeu", "Via fechada"]}]


def test_interferencia_de_gps_avisa_sem_mudar_para_onde_ir():
    g = {"nivel": AMARELO, "faixa": "média", "ruins": 2, "avioes": 22, "raio_km": 100}
    d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA,
                        fogo=SEM_FOGO, gps=g)
    assert d["situacao"] == "gps" and d["frase"] == "Interferência de GPS na região: a posição do celular pode estar errada."
    assert d["guias"] == ["gps"] and d["condicoes"] == [{"tipo": "gps", "nivel": AMARELO, "t": None}]
    assert d["itens"][0]["texto"] == "Interferência de GPS média na região: 2 de 22 aviões a até 100 km com posição imprecisa"
    # junto de uma crise de verdade, a frase e a da crise; o GPS continua como condicao e guia
    d = rua.diagnostico(energia=ENERGIA_QUEDA, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA,
                        fogo=SEM_FOGO, gps=g)
    assert d["situacao"] == "queda_energia" and "gps" in d["guias"] and ("gps", AMARELO) in [(c["tipo"], c["nivel"]) for c in d["condicoes"]]
    # baixa ou amostra pequena: nada
    for g0 in ({"nivel": VERDE, "faixa": "baixa"}, {"nivel": None}, None):
        d = rua.diagnostico(energia={"cobertura": True}, regional=IODA_OK, avisos_ativos=[], cidade={"itens": []}, serie=[], agora=AGORA,
                            fogo=SEM_FOGO, gps=g0)
        assert d["situacao"] == "normal" and "gps" not in d["guias"]
