from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, coletores, noticias as n
from app.api import Monitor, create_app
from app.config import VERDE

AGORA = datetime(2026, 11, 12, 15, 0, tzinfo=timezone.utc)
FORTALEZA, LISBOA = (-3.72, -38.54), (38.72, -9.14)


def rss(*itens):
    """[(titulo, horas atras, fonte google ou None, resumo)] -> RSS."""
    corpo = ""
    for titulo, h, fonte, resumo in itens:
        data = (AGORA - timedelta(hours=h)).strftime("%a, %d %b %Y %H:%M:%S GMT")
        src = f"<source url='https://x'>{fonte}</source>" if fonte else ""
        corpo += f"<item><title>{titulo}</title><link>https://n/{abs(hash(titulo))}</link><pubDate>{data}</pubDate>{src}<description>{resumo}</description></item>"
    return f"<rss><channel>{corpo}</channel></rss>".encode()


CIDADE = rss(("Mais de 90 bairros de Fortaleza têm abastecimento de água suspenso - G1", 3, "G1", ""),
             ("Complexo Cultural é inaugurado em Fortaleza - O POVO", 2, "O POVO", ""),
             ("Ceará registra chuva; Fortaleza tem alagamento - O POVO", 5, "O POVO", ""),
             ("Notícia velha de Fortaleza - G1", 60, "G1", ""))
PAIS = rss(("Inflação sobe 0,14% em outubro - CNN Brasil", 1, "CNN Brasil", ""))
MUNDO = rss(("Millions join Spain's general strike as anger over housing grows", 2, None, ""),
            ("Spain general strike: millions join as anger over housing grows", 1, None, ""),
            ("Kenya Starts Countdown to End of Ebola Outbreak", 4, None, ""),
            ("Tourists Brave a Jungle Trek to See a Famed World War II Wreck", 3, None, ""),
            ("Smart homes: could everyday appliances be hacked?", 2, None, ""),
            ("Ex-agent says Iran's nuclear clock is paused", 2, None, ""),
            ("AI helped UK defy expectations", 1, None, "<p>Economy " + "x" * 400 + " since the war</p>"),
            ("Cup final ends in draw", 1, None, ""))


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    cache.limpar(disco=True)
    cache.limpar(disco=True)
    monkeypatch.setattr(n, "_agora", lambda: AGORA)


def servir(monkeypatch, cidade=CIDADE, falha_mundo=False, urls=None):
    def http_get(u):
        if urls is not None:
            urls.append(u)
        if "news.google.com/rss/search" in u:
            return cidade
        if "news.google.com/rss?" in u:
            return PAIS
        if falha_mundo:
            raise TimeoutError()
        return MUNDO if "bbc" in u else rss()
    monkeypatch.setattr(n, "http_get", http_get)
    monkeypatch.setattr(n.local, "nome_municipio", lambda c: {"nome": "Fortaleza", "uf": "CE", "uf_nome": "Ceará"})


def test_categorias_palavra_inteira_exclusoes_e_ignorados():
    assert n.categorias("Mais de 90 bairros têm abastecimento de água suspenso") == ["infraestrutura"]
    assert n.categorias("Casos de Mpox confirmados sobem para 78") == ["saude"]
    assert n.categorias("Kenya Starts Countdown to End of Ebola Outbreak") == []           # fim do surto
    assert n.categorias("Famed World War II wreck draws tourists") == []                   # historia, nao conflito
    assert n.categorias("Worst war since World War II, says UN") == ["conflito"]
    assert n.categorias("Ex-agent says Iran's nuclear clock is paused") == []             # "nuclear" saiu
    assert n.categorias("Could everyday appliances be hacked?") == []                     # "hacked" nao e "hackers"
    assert n.categorias("Warsaw mayor opens park") == []                                   # "war" so como palavra
    assert n.categorias("Apagão deixa cidade sem energia; protestos") == ["infraestrutura", "social"]


def test_categorias_desordem_e_protesto_violento():
    """Ondas de ataques (como as do Ceara) e protestos com violencia: so a cidade; palavras especificas."""
    assert n.categorias("Ônibus incendiados e comércio fechado após ordem de facção em Fortaleza") == ["conflito", "desordem"]
    assert n.categorias("Sindiônibus anuncia frota recolhida após ataques a ônibus") == ["desordem"]
    assert "desordem" in n.categorias("Governo pede Força Nacional após onda de ataques no Ceará")
    assert n.categorias("Protesto termina em quebra-quebra e barricadas na Avenida Bezerra de Menezes") == ["social", "protesto_violento"]
    assert n.categorias("Manifestantes feridos em confronto com a polícia") == ["protesto_violento"]
    # falsos positivos: saque do FGTS, ataque no futebol, tumulto so como parte de outra palavra
    assert n.categorias("Saque do FGTS: veja o calendário") == []
    assert n.categorias("Ataque do Fortaleza decide o jogo") == []
    assert n.categorias("Tumultuada sessão na Câmara aprova projeto") == []
    assert {"desordem", "protesto_violento"} <= n.SO_LOCAL            # nunca entram no "mundo"


def test_agrupar_mesma_historia_em_varias_fontes():
    itens = [{"titulo": "Millions join Spain's general strike over housing", "fonte": "BBC", "data": "2026-11-12T13:00:00+00:00", "categorias": ["social"]},
             {"titulo": "Spain general strike: millions join over housing", "fonte": "DW", "data": "2026-11-12T14:00:00+00:00", "categorias": ["social"]},
             {"titulo": "Spain general strike: millions join over housing", "fonte": "DW", "data": "2026-11-12T14:05:00+00:00", "categorias": []},
             {"titulo": "Floods hit Valencia", "fonte": "BBC", "data": None, "categorias": ["clima"]}]
    g = n.agrupar(itens)
    assert len(g) == 2 and g[0]["fontes"] == ["DW", "BBC"] and g[0]["categorias"] == ["social"]


def test_secoes_cidade_pais_mundo(monkeypatch):
    urls = []
    servir(monkeypatch, urls=urls)
    r = n.para_ponto(*FORTALEZA)
    c = r["cidade"]
    assert (c["lugar"], c["escala"]) == ("Fortaleza (CE)", "municipio")
    assert [i["titulo"] for i in c["itens"]] == ["Mais de 90 bairros de Fortaleza têm abastecimento de água suspenso",
                                                  "Ceará registra chuva; Fortaleza tem alagamento",
                                                  "Complexo Cultural é inaugurado em Fortaleza"]   # crise primeiro; velha fora
    assert c["itens"][0]["fonte"] == "G1" and c["itens"][0]["idioma"] == "pt"
    busca = next(u for u in urls if "rss/search" in u)
    assert "%22Fortaleza%22%20%22Cear%C3%A1%22%20when%3A2d" in busca and "gl=BR" in busca
    assert r["pais"]["pais"] == "Brasil" and r["pais"]["itens"][0]["categorias"] == []
    m = r["mundo"]["itens"]
    assert len(m) == 1 and m[0]["fontes"] == ["BBC World"] and m[0]["categorias"] == ["social"] and m[0]["idioma"] == "en"
    assert (r["nivel"], r["motivos"]) == (VERDE, []) and r["por_categoria"] == {"infraestrutura": 1, "clima": 1, "social": 1}
    assert [b["crise"] for b in r["linha"]][-1] == 2 and len(r["linha"]) == 8        # so a cidade conta
    assert n.resumo(r) == "Fortaleza (CE): 3 notícia(s), 2 com sinal de crise · mundo: 1 sinal(is) de crise"


def test_fora_do_brasil_estado_e_edicao_do_pais(monkeypatch):
    urls = []
    servir(monkeypatch, urls=urls)
    r = n.para_ponto(*LISBOA)
    assert (r["cidade"]["lugar"], r["cidade"]["escala"]) == ("Lisboa", "estado") and r["pais"]["pais"] == "Portugal"
    assert all("gl=PT" in u for u in urls if "news.google" in u)
    assert n.para_ponto(0.0, -30.0)["cidade"] == {"cobertura": False, "lugar": None, "itens": []}   # alto-mar


def test_falha_isolada_coletor_e_rota(monkeypatch):
    servir(monkeypatch, falha_mundo=True)
    r = n.para_ponto(*FORTALEZA)
    assert r["mundo"] is None and r["erros"]["mundo"] == "indisponível (RuntimeError)" and r["cidade"]["itens"]
    cache.limpar(disco=True)
    servir(monkeypatch)
    monkeypatch.setattr(coletores, "CASA_LAT", FORTALEZA[0])
    monkeypatch.setattr(coletores, "CASA_LON", FORTALEZA[1])
    col = coletores.col_noticias()
    assert col["nivel"] == VERDE and col["detalhes"][0]["t"] == "infraestrutura · G1: Mais de 90 bairros de Fortaleza têm abastecimento de água suspenso"
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/noticias?lat=-3.7171&lon=-38.5359").json()
    assert j["cidade"]["lugar"] == "Fortaleza (CE)" and j["mundo"]["itens"][0]["fontes"] == ["BBC World"]
