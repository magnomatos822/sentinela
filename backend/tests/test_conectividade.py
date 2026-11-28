from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app import cache, banco, coletores, conectividade as cn, infraestrutura
from app.api import Monitor, create_app
from app.config import AMARELO, VERDE, VERMELHO
from app.util import agora


class Conexao:
    def close(self):
        pass


def conectar_roteiro(*resultados):
    """Conexao falsa: cada chamada consome o proximo resultado (True = conecta, False = falha)."""
    fila = list(resultados)

    def conectar(endereco, timeout):
        if fila.pop(0):
            return Conexao()
        raise TimeoutError("sem resposta")
    return conectar


@pytest.fixture(autouse=True)
def caches_limpos(monkeypatch):
    cache.limpar(disco=True)
    # o coletor tambem consulta energia/agua (testadas em test_infraestrutura.py): aqui, sem nada a dizer
    monkeypatch.setattr(infraestrutura, "para_ponto", lambda la, lo, janela="24h": {
        "nivel": VERDE, "motivos": [], "erros": {}, "energia": None, "agua": None})


def loc(regional, cobre=True, regiao=("BR-CE", "Ceará"), pais=("BR", "Brasil"), regiao_ioda=True):
    """Resultado de regional_para para os testes do coletor e da API."""
    return {"regional": regional, "regional_em": agora().isoformat(), "pais": {"codigo": pais[0], "nome": pais[1]},
            "regiao": regiao and {"codigo": regiao[0], "nome": regiao[1]}, "regiao_ioda": regiao_ioda, "cinturao_cobre": cobre}


IODA_BR = {"data": [{"code": "493", "name": "Ceará", "attrs": {"ne_region_id": "621"}},
                    {"code": "477", "name": "Goiás", "attrs": {"ne_region_id": "1294"}},
                    {"code": "999", "name": "[Invalid Region]", "attrs": {}}]}


def ioda_falsa(urls, regioes=IODA_BR, quebrar=False):
    def get_json(u):
        urls.append(u)
        if quebrar:
            raise TimeoutError("IODA fora")
        if "entities/query" in u:
            return regioes
        if "outages/alerts" in u:
            return {"data": [{"datasource": "bgp", "level": "critical", "time": 1}]} if "region&entityCode=477" in u else {"data": []}
        return {"data": [[]]}
    return get_json


def test_ioda_regiao_por_codigo_do_natural_earth_com_cache(monkeypatch):
    urls = []
    monkeypatch.setattr(cn, "get_json", ioda_falsa(urls))
    assert cn.ioda_regiao("BR", 621) == "493" and cn.ioda_regiao("BR", 1294) == "477"
    assert cn.ioda_regiao("BR", 5) is None                                  # estado que a IODA nao tem
    assert len(urls) == 1                                                   # lista do pais em cache
    monkeypatch.setattr(cn, "get_json", ioda_falsa(urls, quebrar=True))
    assert cn.ioda_regiao("PT", 746) is None                                 # IODA fora: sem regiao, sem cache
    assert not cache.padrao.tem(("ioda_regioes", "PT"))


def test_regional_para_estado_pais_e_cobertura_do_cinturao(monkeypatch):
    urls = []
    monkeypatch.setattr(cn, "get_json", ioda_falsa(urls))
    r = cn.regional_para(-3.7319, -38.5267)                                  # Fortaleza
    assert r["regiao"] == {"codigo": "BR-CE", "nome": "Ceará"} and r["pais"] == {"codigo": "BR", "nome": "Brasil"}
    assert r["regiao_ioda"] and r["cinturao_cobre"]
    assert [x["nome"] for x in r["regional"]] == ["Ceará", "Brasil"]
    assert any("entityType=region&entityCode=493" in u for u in urls)         # Ceara pelo codigo, nao pelo nome
    g = cn.regional_para(-16.68, -49.25)                                      # Goiania
    assert not g["cinturao_cobre"] and g["regional"][0] == {**g["regional"][0], "nome": "Goiás", "estado": "queda"}
    n = len(urls)
    cn.regional_para(-16.6801, -49.2499)
    assert len(urls) == n                                                     # cache por ponto arredondado
    monkeypatch.setattr(cn, "get_json", ioda_falsa(urls, regioes={"data": []}))
    lx = cn.regional_para(38.72, -9.14)                                       # Lisboa: IODA sem o distrito
    assert lx["regiao"]["codigo"] == "PT-11" and not lx["regiao_ioda"] and [x["nome"] for x in lx["regional"]] == ["Portugal"]
    mar = cn.regional_para(0.0, -30.0)                                        # oceano
    assert mar["regional"] == [] and mar["pais"] is None and not mar["cinturao_cobre"]


def test_resumo_usa_a_regiao_mais_especifica():
    m = medida((12, 0), (40, 0))
    assert cn.resumo(m, [{"nome": "Ontário", "estado": None}, {"nome": "Canadá", "estado": "instavel"}]) == \
        "2/2 destinos · perda 0% · Canadá instável"
    assert cn.resumo(m, []) == "2/2 destinos · perda 0%"


def medida(*destinos, dns_ok=2):
    return {"ts": agora().isoformat(), "destinos": [{"nome": f"d{i}", "ms": ms, "perda": p, "erro": None}
                                                     for i, (ms, p) in enumerate(destinos)],
            "dns": {"ok": dns_ok, "total": 2, "ms": 5.0, "falhas": []}}


def test_medir_destino_mediana_e_perda():
    r = cn.medir_destino("x", "h", 443, n=3, conectar=conectar_roteiro(True, False, True))
    assert r["perda"] == 33 and r["ms"] is not None and r["erro"] is None
    r = cn.medir_destino("x", "h", 443, n=3, conectar=conectar_roteiro(False, False, False))
    assert (r["ms"], r["perda"], r["erro"]) == (None, 100, "TimeoutError")


def test_medir_dns():
    def resolver(nome, porta):
        if nome == "ruim":
            raise OSError("NXDOMAIN")
    r = cn.medir_dns(["bom", "ruim"], resolver=resolver)
    assert (r["ok"], r["total"], r["falhas"]) == (1, 2, ["ruim"])
    assert cn.medir_dns(["ruim"], resolver=resolver)["ms"] is None


def test_nivel_conectividade():
    normal = [{"estado": "normal"}]
    assert cn.nivel_conectividade(medida((10, 0), (20, 0), (30, 0)), normal) == VERDE
    assert cn.nivel_conectividade(medida((None, 100), (None, 100)), normal) == VERMELHO
    assert cn.nivel_conectividade(medida((10, 0), (None, 100), (None, 100)), normal) == AMARELO  # metade ou menos
    assert cn.nivel_conectividade(medida((10, 0), (20, 0), dns_ok=1), normal) == AMARELO        # DNS
    assert cn.nivel_conectividade(medida((10, 33), (20, 0), (30, 33)), normal) == AMARELO      # perda media 22%
    assert cn.nivel_conectividade(medida((10, 0), (20, 0)), [{"estado": "queda"}]) == AMARELO  # queda regional
    assert cn.nivel_conectividade(medida((10, 0), (20, 0)), [{"estado": None, "erro": "x"}]) == VERDE  # IODA fora


def test_alertas_ioda():
    assert cn._estado_alertas([]) == {"bgp": "normal", "ping-slash24": "normal"}
    voltou = [{"time": 1, "datasource": "ping-slash24", "level": "critical"},
              {"time": 2, "datasource": "ping-slash24", "level": "normal"}]
    assert cn._estado_alertas(voltou)["ping-slash24"] == "normal"
    caiu = [{"time": 2, "datasource": "ping-slash24", "level": "critical"},
            {"time": 1, "datasource": "ping-slash24", "level": "normal"},
            {"time": 3, "datasource": "bgp", "level": "warning"},
            {"time": 4, "datasource": "merit-nt", "level": "critical"}]   # telescopio ignorado
    assert cn._estado_alertas(caiu) == {"bgp": "instavel", "ping-slash24": "queda"}


def test_pct_sinais():
    brutos = [[{"datasource": "ping-slash24", "values": [3800, 3900, None, 685]},
               {"datasource": "bgp", "values": [100, 100, 100]},
               {"datasource": "merit-nt", "values": [1, 2]}]]
    assert cn._pct_sinais(brutos) == {"ping-slash24": 18, "bgp": 100}


def test_regional_um(monkeypatch):
    def falsa(u):
        if "/outages/alerts" in u:
            assert "entityType=region&entityCode=493" in u
            return {"data": [{"time": 9, "datasource": "ping-slash24", "level": "critical"}]}
        return {"data": [[{"datasource": "ping-slash24", "values": [3800, 700]}]]}
    monkeypatch.setattr(cn, "get_json", falsa)
    r = cn.regional_um("region", "493", "Ceará")
    assert r["estado"] == "queda" and r["erro"] is None
    sinal = next(s for s in r["sinais"] if s["chave"] == "ping-slash24")
    assert (sinal["estado"], sinal["pct"]) == ("queda", 31)

    def quebra(u):
        raise TimeoutError()
    monkeypatch.setattr(cn, "get_json", quebra)
    r = cn.regional_um("region", "493", "Ceará")
    assert r["estado"] is None and r["erro"] == "IODA indisponível (TimeoutError)"


def test_historico_blocos_e_limpeza():
    con = banco.db()
    cn.preparar(con)
    base = agora().replace(minute=10, second=0, microsecond=0) - timedelta(hours=1)
    linhas = [(base + timedelta(minutes=0), "A", 10, 0), (base + timedelta(minutes=2), "A", 30, 33),
              (base + timedelta(minutes=4), "A", 20, 0), (base + timedelta(minutes=6), "A", None, 100),
              (base - timedelta(days=2), "A", 99, 0), (base - timedelta(days=9), "A", 99, 0)]
    con.executemany("INSERT INTO conectividade VALUES(?,?,?,?)", [(t.isoformat(), d, ms, p) for t, d, ms, p in linhas])
    h = cn.historico(con, horas=24, bloco_min=5)
    a = h["destinos"]["A"]
    assert [(p["ms"], p["perda"]) for p in a] == [(20, 33), (None, 100)]  # bloco 10-14: mediana 20, pior perda 33
    assert a[0]["t"] == base.isoformat()
    cn.limpar(con, dias=7)
    assert con.execute("SELECT count(*) FROM conectividade").fetchone()[0] == 5  # so a de 9 dias saiu
    con.close()


def test_sonda_grava_destinos_e_dns():
    s = cn.Sonda(medir=lambda: medida((10, 0), (None, 100), dns_ok=1))
    s.medir_e_gravar()
    con = banco.db()
    linhas = con.execute("SELECT destino, ms, perda FROM conectividade ORDER BY destino").fetchall()
    con.close()
    assert linhas == [("DNS", 5.0, 50), ("d0", 10, 0), ("d1", None, 100)]
    assert s.ultima["destinos"][0]["ms"] == 10


def test_col_conectividade_queda_regional(monkeypatch):
    s = cn.Sonda(medir=lambda: medida((12, 0), (40, 0), (55, 0)), abrir_banco=None)
    monkeypatch.setattr(cn, "sonda", s)
    monkeypatch.setattr(cn, "regional_para", lambda lat, lon: loc([
        {"nome": "Ceará", "estado": "queda", "erro": None,
         "sinais": [{"chave": "ping-slash24", "nome": "sondagem ativa", "estado": "queda", "pct": 18}]},
        {"nome": "Brasil", "estado": None, "erro": "IODA indisponível (TimeoutError)", "sinais": []}]))
    monkeypatch.setattr(cn, "ip_publico", lambda: {"ip": "200.1.2.3", "provedor": "AS7738 V tal", "cidade": "Fortaleza"})
    monkeypatch.setattr(cn, "cinturao", lambda anterior: CINT_OK)
    monkeypatch.setattr(cn, "espaco", lambda: {"r": 0, "s": 0, "g": 0, "kp": 2.0, "previsao_g": []})  # sem ir a NOAA
    r = coletores.col_conectividade()
    assert r["nivel"] == AMARELO
    assert r["resumo"] == "3/3 destinos · perda 0% · Ceará QUEDA DETECTADA"
    textos = [d["t"] for d in r["detalhes"]]
    assert "d0: 12 ms (perda 0%)" in textos and "DNS: 2/2 nomes resolvidos (5 ms)" in textos
    assert "Ceará: QUEDA DETECTADA (sondagem ativa 18% do normal)" in textos
    assert "Brasil: IODA indisponível (TimeoutError)" in textos and "IP público 200.1.2.3 · AS7738 V tal" in textos
    assert r["dados"]["regional"] == {"Ceará": "queda", "Brasil": None}
    assert s.ip["provedor"] == "AS7738 V tal" and s.regional_em is not None


CINT_OK = {"nome": "Cinturão Digital", "estado": "normal", "erro": None, "sinais": [], "visibilidade": 99, "vistos": 318,
           "coletores": 320, "prefixos": 2, "transito": [{"asn": 14840, "nome": "BR.Digital Telecom"}],
           "transito_perdido": [], "erro_ripe": None}


def test_medir_tudo_separa_etice(monkeypatch):
    monkeypatch.setattr(cn, "HOSTS_TESTE", [("A", "a", 443), ("B", "b", 443)])
    monkeypatch.setattr(cn, "ETICE_HOSTS", [("ETICE 1", "189.90.164.21", 53)])
    m = cn.medir_tudo(conectar=lambda end, timeout: Conexao(), resolver=lambda n, p: None)
    assert [d["nome"] for d in m["destinos"]] == ["A", "B"] and [d["nome"] for d in m["etice"]] == ["ETICE 1"]
    con = banco.db()
    cn.preparar(con)
    cn.gravar_medida(con, m)
    assert {r[0] for r in con.execute("SELECT destino FROM conectividade")} == {"A", "B", "ETICE 1", "DNS"}
    con.close()


def test_roteamento_etice_e_nomes(monkeypatch):
    cache.limpar(disco=True)
    def falsa(u):
        if "routing-status" in u:
            assert "resource=AS28197" in u
            return {"data": {"visibility": {"v4": {"ris_peers_seeing": 318, "total_ris_peers": 320}},
                             "announced_space": {"v4": {"prefixes": 1}, "v6": {"prefixes": 1}}}}
        if "asn-neighbours" in u:
            return {"data": {"neighbours": [{"asn": 61568, "type": "left", "power": 142},
                                            {"asn": 14840, "type": "left", "power": 208},
                                            {"asn": 52965, "type": "left", "power": 85},
                                            {"asn": 6057, "type": "left", "power": 2},       # ruido
                                            {"asn": 262427, "type": "uncertain", "power": 50}]}}
        nomes = {"14840": "AS14840 - BR.Digital Telecom", "61568": "AS61568 - ALOO TELECOM - FSF TECNOLOGIA SA",
                 "52965": "AS52965 - 1TELECOM SERVICOS DE TECNOLOGIA EM INTERNET LTDA"}
        return {"data": {"holder": nomes[u.rsplit("AS", 1)[1]]}}
    monkeypatch.setattr(cn, "get_json", falsa)
    r = cn.roteamento_etice()
    assert (r["visibilidade"], r["vistos"], r["coletores"], r["prefixos"], r["erro_ripe"]) == (99, 318, 320, 2, None)
    assert r["transito"] == [{"asn": 14840, "nome": "BR.Digital Telecom"}, {"asn": 61568, "nome": "ALOO TELECOM"},
                             {"asn": 52965, "nome": "1TELECOM SERVICOS DE TECNOLOGIA EM INTERNET"}]

    def quebra(u):
        raise TimeoutError()
    monkeypatch.setattr(cn, "get_json", quebra)
    r = cn.roteamento_etice()
    assert r["visibilidade"] is None and r["transito"] == [] and r["erro_ripe"] == "RIPEstat indisponível (TimeoutError)"


def test_cinturao_aponta_transito_perdido(monkeypatch):
    monkeypatch.setattr(cn, "regional_um", lambda t, c, n: {"nome": n, "estado": "normal", "erro": None, "sinais": []})
    rot = {"visibilidade": 99, "vistos": 318, "coletores": 320, "prefixos": 2, "erro_ripe": None,
           "transito": [{"asn": 14840, "nome": "BR.Digital Telecom"}]}
    monkeypatch.setattr(cn, "roteamento_etice", lambda: rot)
    anterior = {**CINT_OK, "transito": [{"asn": 14840, "nome": "BR.Digital Telecom"}, {"asn": 61568, "nome": "Aloo"}]}
    c = cn.cinturao(anterior)
    assert c["nome"] == "Cinturão Digital" and c["transito_perdido"] == ["Aloo"]
    assert cn.cinturao(None)["transito_perdido"] == []
    assert cn.cinturao({**anterior, "erro_ripe": "x"})["transito_perdido"] == []  # anterior sem dado: nao compara


def test_problemas_cinturao_e_nivel():
    m = medida((10, 0), (20, 0))
    m["etice"] = [{"nome": "E1", "ms": 20, "perda": 0, "erro": None}]
    normal = [{"estado": "normal"}]
    assert cn.problemas_cinturao(CINT_OK, m) == [] and cn.nivel_conectividade(m, normal, CINT_OK) == VERDE
    assert cn.problemas_cinturao({**CINT_OK, "estado": "queda"}, m) == ["queda detectada pela IODA"]
    assert cn.problemas_cinturao({**CINT_OK, "visibilidade": 60}, m) == ["prefixo visível em só 60% dos coletores BGP"]
    fora = {**m, "etice": [{"nome": "E1", "ms": None, "perda": 100, "erro": "TimeoutError"}]}
    assert cn.problemas_cinturao(CINT_OK, fora) == ["servidores da ETICE sem resposta"]
    assert cn.nivel_conectividade(fora, normal, CINT_OK) == AMARELO
    assert cn.nivel_conectividade(m, normal, {**CINT_OK, "visibilidade": 60}) == AMARELO
    sem_dados = {**CINT_OK, "estado": None, "visibilidade": None, "erro": "IODA indisponível", "erro_ripe": "x"}
    assert cn.nivel_conectividade(m, normal, sem_dados) == VERDE   # fonte fora nao muda o nivel
    assert cn.nivel_conectividade(m, normal, None) == VERDE


def test_col_conectividade_cinturao_com_problema(monkeypatch):
    def med():
        x = medida((12, 0), (40, 0))
        x["etice"] = [{"nome": "ETICE DNS intsrv007", "ms": None, "perda": 100, "erro": "TimeoutError"}]
        return x
    s = cn.Sonda(medir=med, abrir_banco=None)
    monkeypatch.setattr(cn, "sonda", s)
    monkeypatch.setattr(cn, "regional_para", lambda lat, lon: loc([{"nome": "Ceará", "estado": "normal", "erro": None, "sinais": []}]))
    monkeypatch.setattr(cn, "ip_publico", lambda: None)
    monkeypatch.setattr(cn, "cinturao", lambda anterior: {**CINT_OK, "transito_perdido": ["Aloo"]})
    r = coletores.col_conectividade()
    assert r["nivel"] == AMARELO and r["resumo"].endswith(" · Cinturão Digital com problema")
    t = [d["t"] for d in r["detalhes"]]
    assert ("Cinturão Digital (ETICE · AS28197): normal · BGP visível em 318/320 coletores (99%) · "
            "trânsito: BR.Digital Telecom") in t
    assert "Cinturão Digital: servidores da ETICE sem resposta" in t
    assert "Cinturão Digital: deixou de usar trânsito Aloo" in t
    assert "ETICE DNS intsrv007: FALHOU (TimeoutError)" in t
    assert r["dados"]["cinturao"] == {"estado": "normal", "visibilidade": 99} and s.cinturao["transito_perdido"] == ["Aloo"]


def test_col_conectividade_fora_do_ceara_nao_mostra_cinturao(monkeypatch):
    def med():
        x = medida((12, 0), (40, 0))
        x["etice"] = [{"nome": "ETICE DNS intsrv007", "ms": None, "perda": 100, "erro": "TimeoutError"}]
        return x
    monkeypatch.setattr(cn, "sonda", cn.Sonda(medir=med, abrir_banco=None))
    monkeypatch.setattr(cn, "regional_para", lambda lat, lon: loc([{"nome": "São Paulo", "estado": "normal", "erro": None, "sinais": []}],
                                                                  cobre=False, regiao=("BR-SP", "São Paulo")))
    monkeypatch.setattr(cn, "ip_publico", lambda: None)
    monkeypatch.setattr(cn, "cinturao", lambda anterior: {**CINT_OK, "estado": "queda"})
    r = coletores.col_conectividade()
    assert r["nivel"] == VERDE and r["resumo"] == "2/2 destinos · perda 0% · São Paulo normal"   # queda do Cinturao nao pesa
    assert not any("Cinturão" in d["t"] or "ETICE" in d["t"] for d in r["detalhes"])


def test_api_conectividade(monkeypatch):
    monkeypatch.setattr(cn, "get_json", ioda_falsa([]))                       # sem rede nos testes
    s = cn.Sonda(medir=lambda: medida((10, 0), (None, 100)))
    s.medir_e_gravar()
    s.atualizar_externo([{"nome": "Ceará", "estado": "normal", "erro": None, "sinais": []}],
                        {"ip": "1.2.3.4", "provedor": "X", "cidade": "Fortaleza"}, CINT_OK)
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False, sonda=s))
    j = c.get("/api/conectividade").json()
    assert [d["nome"] for d in j["agora"]["destinos"]] == ["d0", "d1"] and j["agora"]["dns"]["ok"] == 2
    assert j["regional"][0]["estado"] == "normal" and j["ip"]["ip"] == "1.2.3.4"
    assert j["cinturao"]["visibilidade"] == 99 and j["cinturao"]["transito"][0]["asn"] == 14840
    assert j["agora"]["etice"] == []
    assert j["cinturao"]["problemas"] == []
    assert set(j["historico"]["destinos"]) == {"d0", "d1", "DNS"} and j["historico"]["bloco_min"] == 5
    assert c.get("/api/conectividade?horas=72").json()["historico"]["bloco_min"] == 30
    assert c.get("/api/conectividade?horas=999").status_code == 422
    assert j["regiao"]["codigo"] == "BR-CE" and j["cinturao_cobre"] and j["nivel"] == AMARELO   # 1 de 2 destinos fora
    assert j["resumo"] == "1/2 destinos · perda 50% · Ceará normal"
    sp = c.get("/api/conectividade?lat=-23.55&lon=-46.63").json()            # Sao Paulo: fora da cobertura
    assert sp["regiao"]["codigo"] == "BR-SP" and not sp["cinturao_cobre"] and sp["cinturao"] is None
    assert sp["agora"]["etice"] == [] and sp["pais"]["codigo"] == "BR"
    assert c.get("/api/conectividade?lat=-16.68&lon=-49.25").json()["resumo"].endswith(" · Goiás QUEDA DETECTADA")
