from datetime import date

from fastapi.testclient import TestClient

from app import economia as e
from app.api import Monitor, create_app
from app.config import AMARELO, VERDE, VERMELHO

FORTALEZA, LISBOA = (-3.72, -38.54), (38.72, -9.14)
HOJE = date(2026, 11, 12)

FAO_CSV = ("FAO Food Price Index,,\n2014-2016=100,,\nDate,Food Price Index,Meat,Dairy,Cereals,Oils,Sugar\n"
           "2025-10,126.4,125.0,141.8,103.8,169.4,94.1\n2026-09,135.6,127.1,119.1,122.3,198.6,113.7\n"
           "2026-10,133.9,125.5,117.8,116.8,199.2,121.3\n")


def lspa():
    linhas = [{"V": "Valor"}]
    dados = {"39432": (12_000_000, 10_632_000), "39436": (1_000_000, 900_000), "39437": (1_200_000, 1_200_000),
             "39438": (800_000, 800_000), "39441": (25e6, 25e6), "39442": (90e6, 92e6), "39445": (8e6, 6.08e6),
             "39443": (150e6, 158e6), "39467": (18e6, 18e6), "40527": (3e6, 3e6)}
    for c, (antes, agora) in dados.items():
        linhas += [{"D4C": c, "D3C": "202512", "V": str(antes)}, {"D4C": c, "D3C": "202609", "V": str(agora)}]
    return linhas


def ipca(area):
    linhas = [{"V": "Valor"}]
    for c, _, _ in e.ITENS:
        v = {"7212": 4.5, "7482": 2.0}.get(c, 0.5)
        linhas += [{"D1N": area, "D4C": c, "D3C": f"2025{m:02d}" if m > 10 else f"2026{m:02d}", "V": str(v)} for m in range(1, 14)]
    return linhas


def servir(monkeypatch, status=None, relatos=0, internet="normal", energia=0):
    status = status or {}

    def get_json(u, timeout=None):
        if "statuspage" in u or "/api/v2/status.json" in u:
            ind = next((v for k, v in status.items() if k in u), "none")
            return {"status": {"indicator": ind, "description": ind}}
        if "frankfurter" in u:
            moeda = u.rsplit("=", 1)[1]
            return {"rates": {"2026-10-13": {moeda: 5.0}, "2026-11-12": {moeda: 5.6}}}
        if "t/6588" in u:
            return lspa()
        if "t/7060" in u:
            return ipca("Fortaleza (CE)" if "/n7/" in u else "Brasil")
        if "bcdata.sgs.432" in u:
            return [{"data": "12/11/2026", "valor": "13.75"}]
        if "bcdata.sgs.13522" in u:
            return [{"data": "01/10/2026", "valor": "4.63"}]
        if "bcdata.sgs.1/" in u:
            return [{"data": "14/10/2026", "valor": "5.00"}, {"data": "11/11/2026", "valor": "5.40"}, {"data": "12/11/2026", "valor": "5.61"}]
        if "Expectativas" in u:
            return {"value": [{"Data": "2026-11-06", "DataReferencia": "2027", "Mediana": 4.9}, {"Data": "2026-10-30", "DataReferencia": "2027", "Mediana": 4.8}]}
        raise AssertionError(u)

    def http_get(u, timeout=None):
        if "fao.org" in u:
            return FAO_CSV.encode()
        itens = "".join(f"<item><title>Instabilidade no Pix da Caixa {i} - Veiculo {i}</title><link>https://n/{i}</link>"
                        f"<source url='https://v{i}'>Veiculo {i}</source></item>" for i in range(relatos))
        return f"<rss><channel>{itens}</channel></rss>".encode()
    monkeypatch.setattr(e, "get_json", get_json)
    monkeypatch.setattr(e, "http_get", http_get)
    monkeypatch.setattr(e, "_hoje", lambda: HOJE)
    monkeypatch.setattr(e.conectividade, "regional_para", lambda la, lo: {"regional": [{"estado": internet}]})
    monkeypatch.setattr(e.infraestrutura, "energia", lambda la, lo: {"cobertura": True, "queda": energia})
    monkeypatch.setattr(e.local, "nome_municipio", lambda c: {"nome": "Fortaleza", "uf": "CE", "uf_nome": "Ceará"})


def test_mundo_fao_e_cambio(monkeypatch):
    servir(monkeypatch)
    m = e.mundo(*FORTALEZA, hoje=HOJE)
    assert m["fao"]["ultimo"]["indice"] == 133.9 and m["fao"]["variacao_12m"]["oleos"] == round(100 * (199.2 / 169.4 - 1), 1)
    assert (m["cambio"]["moeda"], m["cambio"]["valor"], m["cambio"]["variacao_30d"]) == ("BRL", 5.6, 12.0)
    assert e.mundo(*LISBOA, hoje=HOJE)["cambio"]["moeda"] == "EUR"


def test_safra_quebra_com_safras_somadas(monkeypatch):
    servir(monkeypatch)
    s = e.safra(*FORTALEZA)
    c = {x["nome"]: x for x in s["culturas"]}
    assert (s["referencia"], s["comparado_com"]) == ("202609", "202512")
    assert c["Arroz"]["variacao_pct"] == -11.4 and c["Arroz"]["quebra"] is True
    assert c["Feijão"]["variacao_pct"] == -3.3 and c["Feijão"]["quebra"] is False          # 3 safras somadas
    assert c["Trigo"]["quebra"] is True and c["Soja"]["quebra"] is False                  # soja nao e basica
    assert "CONAB" in s["estoques_conab"] and e.safra(*LISBOA) == {"cobertura": False}


def test_macro_e_cesta(monkeypatch):
    servir(monkeypatch)
    m = e.macro(*FORTALEZA)
    assert (m["selic"], m["ipca_12m"], m["dolar"]["valor"], m["dolar"]["variacao_30d"], m["focus_ipca"]) == (13.75, 4.63, 5.61, 12.2, {"2027": 4.9})
    assert m["dolar"]["variacao_dia"] == round(100 * (5.61 / 5.40 - 1), 2)
    c = e.cesta(*FORTALEZA)
    assert c["area"] == "Fortaleza (CE)" and c["propria"] is True
    tomate = c["mais_subiram"][0]
    assert tomate["nome"] == "Tomate" and tomate["acum_12m"] == round(100 * (1.045 ** 12 - 1), 1) and tomate["brasil_12m"] == tomate["acum_12m"]
    assert [i["nome"] for i in c["aceleraram"]] == ["Tomate"]
    assert next(i for i in c["itens"] if i["codigo"] == "7171")["categoria"] == "mercado"


def test_pagamentos_regras(monkeypatch):
    servir(monkeypatch)
    p = e.pagamentos(*FORTALEZA)
    assert e.motivos_pagamentos(p) == []
    e.cache.limpar(disco=True)
    servir(monkeypatch, status={"cloudflare": "minor"})
    assert e.motivos_pagamentos(e.pagamentos(*FORTALEZA)) == []                          # Cloudflare so informa
    e.cache.limpar(disco=True)
    servir(monkeypatch, status={"cielo": "minor"})
    assert e.motivos_pagamentos(e.pagamentos(*FORTALEZA)) == [(AMARELO, "maquininha com problema: Cielo")]
    e.cache.limpar(disco=True)
    servir(monkeypatch, relatos=6)
    p = e.pagamentos(*FORTALEZA)
    assert p["relatos"]["veiculos"] == 6 and p["relatos"]["citadas"][0] in (("Pix", 6), ("Caixa", 6))
    assert e.motivos_pagamentos(p) == [(AMARELO, "falhas de pagamento relatadas por 6 veículos em 24 h (Caixa, Pix)")]
    e.cache.limpar(disco=True)
    servir(monkeypatch, status={"cielo": "major", "pagar.me": "critical"}, internet="queda")
    m = e.motivos_pagamentos(e.pagamentos(*FORTALEZA))
    assert m[0][0] == VERMELHO and "2 maquininhas fora do ar" in m[0][1]


def test_card_cadeia_recomendacoes_e_rota(monkeypatch):
    servir(monkeypatch, relatos=6)
    r = e.para_ponto(*FORTALEZA)
    assert r["nivel"] == AMARELO and any(x.startswith("quebra de safra: arroz") for x in r["motivos"])
    camadas = [x["camada"] for x in r["cadeia"]["elos"]]
    assert camadas[0] == "mundo" and camadas[-1] == "casa" and "cidade" in camadas
    assert set(r["cadeia"]["risco_alta"]) >= {"arroz", "trigo", "tomate"}
    assert r["recomendacoes"][0]["texto"].startswith("Tenha dinheiro em espécie")
    assert any("não perecíveis (arroz, trigo)" in x["texto"] for x in r["recomendacoes"])
    assert e.resumo(r).startswith("Dólar R$ 5.61") and e.resumo(r).endswith("pagamentos com alerta")
    lis = e.para_ponto(*LISBOA)
    assert lis["safra"] == {"cobertura": False} and lis["mundo"]["cambio"]["moeda"] == "EUR" and lis["pagamentos"]["relatos"] is None
    j = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False)).get("/api/economia?lat=-3.72&lon=-38.54").json()
    assert j["nivel"] == AMARELO and j["cadeia"]["elos"]


def test_dolar_no_dia(monkeypatch):
    r = {"macro": {"dolar": {"variacao_dia": -5.5}}}
    assert e.avaliar(r)[0] == VERMELHO and e.avaliar({"macro": {"dolar": {"variacao_dia": 0.3}}})[0] == VERDE


def test_pagamentos_busca_as_fontes_em_paralelo(monkeypatch):
    """Em sequencia o bloco levava ~27 s na VPS (12/2026) e segurava o card inteiro."""
    import threading
    servir(monkeypatch)
    juntas = threading.Barrier(len(e.STATUS) + 3, timeout=2)   # status pages, imprensa, internet e energia ao mesmo tempo
    get_json, http_get = e.get_json, e.http_get
    monkeypatch.setattr(e, "get_json", lambda u, timeout=None: juntas.wait() is not None and get_json(u))
    monkeypatch.setattr(e, "http_get", lambda u, timeout=None: juntas.wait() is not None and http_get(u))
    monkeypatch.setattr(e.conectividade, "regional_para", lambda la, lo: juntas.wait() is not None and {"regional": [{"estado": "normal"}]})
    monkeypatch.setattr(e.infraestrutura, "energia", lambda la, lo: juntas.wait() is not None and {"cobertura": True, "queda": 0})
    p = e.pagamentos(*FORTALEZA)
    assert all(s["erro"] is None for s in p["status"]) and p["internet"] == "normal" and p["energia"] == "normal"
    assert "erro" not in p["relatos"]
