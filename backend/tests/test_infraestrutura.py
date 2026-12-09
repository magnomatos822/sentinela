from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import cache, coletores, conectividade as cn, infraestrutura as inf
from app.api import Monitor, create_app
from app.config import AMARELO, VERDE, VERMELHO

AGORA = datetime(2026, 11, 11, 15, 0, tzinfo=timezone.utc)
FORTALEZA, RECIFE, LISBOA = (-3.72, -38.54), (-8.05, -34.90), (38.72, -9.14)


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    cache.limpar(disco=True)
    cache.limpar(disco=True)
    monkeypatch.setattr(inf, "_agora", lambda: AGORA)
    monkeypatch.setattr(inf.config, "TOMTOM_KEY", "")                 # vias inativas, salvo no teste delas
    monkeypatch.setattr(inf.local, "nome_municipio", lambda c: {"2304400": {"nome": "Fortaleza", "uf": "CE", "uf_nome": "Ceará"}}.get(
        str(c), {"nome": "Outra", "uf": "PA", "uf_nome": "Pará"}))


def carga(verif=lambda t: 3800.0, prog=lambda t: 3900.0, ate=AGORA):
    """Respostas falsas do ONS: pontos de 30 min de 10/11 00:00 a 12/11 03:00 UTC; a verificada vem 0 depois de `ate`."""
    ini = datetime(2026, 11, 10, 0, 0, tzinfo=timezone.utc)
    ts = [ini + timedelta(minutes=30 * i) for i in range(102)]
    iso = lambda t: t.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    v = [{"din_referenciautc": iso(t), "val_cargaglobal": verif(t) if t <= ate else 0} for t in ts]
    p = [{"din_referenciautc": iso(t), "val_cargaglobalprogramada": prog(t)} for t in ts]
    return v, p


EAR_CSV = ("id_subsistema;nom_subsistema;ear_data;ear_max_subsistema;ear_verif_subsistema_mwmes;ear_verif_subsistema_percentual\n"
           "NE;NORDESTE;2026-10-10;51616;34000;66.2\nN ;NORTE;2026-10-10;15596;8000;51.3\n"
           "NE;NORDESTE;2026-11-09;51616;31000;60.1\nNE;NORDESTE;2026-11-10;51616;31141;60.332\n"
           "N ;NORTE;2026-11-10;15596;3500;22.4\nSE;SUDESTE;2026-11-10;200339;110594;55.2034\n")


def ref(codigo, nome, la, lo, cap):
    return {"codigo": codigo, "nome": nome, "municipio": "X", "uf": "CE", "lat": la, "lon": lo, "capacidade_hm3": cap}


# Reservatorios de teste (no lugar de app/dados/reservatorios_ana.json) e as series do sarws: [(dia, volume hm3)]
RESERVATORIOS = [ref(1, "GRANDE", -3.9, -38.6, 1000.0),      # ~21 km
                 ref(2, "PEQUENO", -3.8, -38.5, 100.0),      # ~10 km
                 ref(3, "PARADO", -3.75, -38.6, 500.0),      # medicao antiga: fora do agregado
                 ref(4, "LONGE", -6.0, -38.5, 5000.0)]       # ~250 km
ANA = {1: [("2026-10-01", 200.0), ("2026-11-10", 150.0)],    # 20% -> 15% em 40 dias
       2: [("2026-11-01", 40.0)],                            # comecou no meio da janela: fica fora da tendencia
       3: [("2025-03-01", 450.0)],
       4: [("2026-11-10", 250.0)]}


def xml_ana(codigo, registros, cap):
    itens = "".join(f"<DadosHistoricosReservatorios><cod_reservatorio>{codigo}</cod_reservatorio><cota>1</cota>"
                    f"<volume>{v}</volume><data_medicao>{d}T00:00:00</data_medicao><capacidade>{cap}</capacidade>"
                    "</DadosHistoricosReservatorios>" for d, v in registros)
    return (f'<?xml version="1.0" encoding="utf-8"?><ArrayOfDadosHistoricosReservatorios xmlns="http://sarws.ana.gov.br">'
            f"{itens}</ArrayOfDadosHistoricosReservatorios>").encode()


def falsa(v, p, chamadas=None):
    def get_json(u):
        if chamadas is not None:
            chamadas.append(u)
        if "cargaverificada" in u:
            return v
        if "cargaprogramada" in u:
            return p
        raise AssertionError(u)
    return get_json


def usar(monkeypatch, v=None, p=None, ana=None):
    """ONS e ANA falsos. `ana`: {codigo: [(dia, volume)] ou excecao}; padrao ANA."""
    if v is None:
        v, p = carga()
    chamadas, ana = [], ANA if ana is None else ana
    caps = {r["codigo"]: r["capacidade_hm3"] for r in RESERVATORIOS}

    def http_get(u):
        chamadas.append(u)
        if "sarws.ana.gov.br" in u:
            codigo = int(u.split("CodigoReservatorio=")[1].split("&")[0])
            r = ana[codigo]
            if isinstance(r, Exception):
                raise r
            return xml_ana(codigo, r, caps[codigo])
        return EAR_CSV.encode()
    monkeypatch.setattr(inf, "get_json", falsa(v, p, chamadas=chamadas))
    monkeypatch.setattr(inf, "http_get", http_get)
    monkeypatch.setattr(inf, "reservatorios_ref", lambda: RESERVATORIOS)
    return chamadas


def test_queda_carga_so_com_queda_repentina():
    t = [AGORA - timedelta(minutes=30 * (12 - i)) for i in range(13)]
    serie = lambda *rs: list(zip(t[-len(rs):], rs))
    assert inf.queda_carga(serie(*[1.0] * 13)) == VERDE
    assert inf.queda_carga(serie(*[1.0] * 11, 0.82, 0.80)) == AMARELO
    assert inf.queda_carga(serie(*[1.0] * 11, 0.65, 0.60)) == VERMELHO
    assert inf.queda_carga(serie(*[1.0] * 12, 0.60)) == VERDE          # um ponto so nao basta
    assert inf.queda_carga(serie(*[0.84] * 13)) == VERDE               # previsao ruim o dia todo nao e apagao
    assert inf.queda_carga(serie(0.80, 0.79)) == VERDE                 # sem historico para comparar


def test_energia_na_uf_com_serie_e_ear(monkeypatch):
    chamadas = usar(monkeypatch)
    e = inf.energia(*FORTALEZA)
    assert (e["uf"], e["area"], e["area_nome"], e["por_subsistema"], e["subsistema"]) == ("CE", "CE", "Ceará", False, "Nordeste")
    assert (e["agora_mw"], e["programada_mw"], e["razao_pct"], e["ultimo"], e["parado"], e["queda"]) == (3800, 3900, 97, AGORA, False, VERDE)
    assert any("cod_areacarga=CE" in u and "dat_inicio=2026-11-09" in u and "dat_fim=2026-11-12" in u for u in chamadas)
    s = e["serie"]
    assert s[0]["t"] == AGORA - timedelta(hours=24) and s[-1]["t"] <= AGORA + timedelta(hours=24)
    assert s[-1]["verificada"] is None and s[-1]["programada"] == 3900.0            # futuro: so a programada
    assert e["ear"] == {"pct": 60.3, "data": "2026-11-10", "variacao_30d": -5.9, "subsistema": "Nordeste"}
    assert inf.motivos_energia(e) == [] and inf.resumo({"energia": e}) == "energia CE normal"


def test_energia_por_subsistema_queda_ear_baixo_e_fora(monkeypatch):
    queda = lambda t: 2500.0 if t >= AGORA - timedelta(minutes=30) else 3900.0
    usar(monkeypatch, *carga(verif=queda))
    e = inf.energia(-1.45, -48.49)                                    # Belem (PA): serie propria, subsistema Norte
    assert (e["area"], e["subsistema"], e["razao_pct"], e["queda"]) == ("PA", "Norte", 64, VERMELHO)
    m = inf.motivos_energia(e)
    assert m[0] == (VERMELHO, "carga de energia (Pará) em 64% da programada, queda repentina: possível apagão regional (ONS)")
    assert m[1] == (AMARELO, "energia armazenada no subsistema Norte em 22% (risco de racionamento, ONS)")
    cache.limpar(disco=True)
    chamadas = usar(monkeypatch)
    e = inf.energia(*RECIFE)                                          # PE nao tem serie: subsistema NE
    assert (e["area"], e["area_nome"], e["por_subsistema"]) == ("NE", "Nordeste", True)
    assert any("cod_areacarga=NE" in u for u in chamadas)
    n = len(chamadas)
    assert inf.energia(*LISBOA) == {"cobertura": False} and len(chamadas) == n   # fora do Brasil nao consulta nada


def test_energia_parada_e_ear_fora_do_ar(monkeypatch):
    usar(monkeypatch, *carga(ate=AGORA - timedelta(hours=3)))
    def quebra(u):
        raise TimeoutError()
    monkeypatch.setattr(inf, "http_get", quebra)
    e = inf.energia(*FORTALEZA)
    assert e["parado"] is True and e["atraso_h"] == 3.0 and e["ear"] is None and e["erro_ear"] == "EAR indisponível (TimeoutError)"


QUEDAS_CSV = ("cod_perturbacao;din_interrupcaocarga;id_subsistema;nom_subsistema;id_estado;nom_agente;val_cargainterrompida_mw;"
              "val_tempomedio_minutos;val_energianaosuprida_mwh;flg_envolveuredebasica;flg_envolveuredeoperacao\n"
              # apagao nacional: CE em duas distribuidoras, fora dos 12 meses mas entre as maiores dos 5 anos
              "0176/2026;2025-10-14 00:32:00;NE;NORDESTE;CE;ENEL CEARÁ;900.0;120.0;1800.0;S;S\n"
              "0176/2026;2025-10-14 00:32:00;NE;NORDESTE;CE;OUTRA CE;100.0;60.0;100.0;S;S\n"
              "0176/2026;2025-10-14 00:32:00;SE;SUDESTE/CENTRO-OESTE;SP;ENEL SP;5000.0;90.0;7000.0;S;S\n"
              "0100/2024;2024-03-01 10:00:00;NE;NORDESTE;CE;ENEL CEARÁ;50.0;10.0;8.0;S;S\n"       # janela de 2 anos atras
              "6330/2026;2026-10-30 09:48:00;NE;NORDESTE;CE;ENEL CEARÁ;22.8;16.7;6.3;S;S\n"       # CE + RN
              "6330/2026;2026-10-30 09:48:00;NE;NORDESTE;RN;NEOENERGIA COSERN;12.0;3.0;0.6;N;N\n"
              "6627/2026;2026-11-09 22:52:00;NE;NORDESTE;CE;ENEL CEARÁ;54.0;55.0;49.5;N;N\n"
              "6500/2026;2026-11-05 15:34:00;NE;NORDESTE;BA;NEOENERGIA COELBA;30.0;15.0;7.5;S;S\n"  # regiao
              "5000/2026;2026-06-01 10:00:00;NE;NORDESTE;BA;NEOENERGIA COELBA;30.0;15.0;7.5;S;S\n"  # regiao, > 90 dias
              "4061/2026;2026-08-01 23:06:00;N;NORTE;PA;EQUATORIAL PARA;300.0;135.0;600.0;S;S\n"     # pais: 2 estados
              "4061/2026;2026-08-01 23:06:00;SE;SUDESTE/CENTRO-OESTE;MT;ENERGISA MT;219.0;40.0;100.0;S;S\n"
              "6960/2026;2026-11-10 14:16:00;N;NORTE;RR;AMBAR RORAIMA;22.6;24.1;9.1;N;S\n"          # 1 estado longe: fora
              "9999/2026;2026-11-11 08:00:00;NE;NORDESTE;CE;ENEL CEARÁ;10.0;5.0;1.0;S;S\n"          # registro mais novo
              ";2026-11-10 00:00:00;NE;NORDESTE;CE;X;1;1;1;S;S\n"                                    # sem codigo: fora
              "1/2026;data ruim;NE;NORDESTE;CE;X;1;1;1;S;S\n")


def test_quedas_estado_regiao_pais_e_historico(monkeypatch):
    monkeypatch.setattr(inf, "http_get", lambda u: QUEDAS_CSV.encode("utf-8-sig") if u == inf.ONS_QUEDAS else EAR_CSV.encode())
    q = inf.quedas(*FORTALEZA)
    assert (q["uf"], q["uf_nome"], q["subsistema"], q["copia_de"]) == ("CE", "Ceará", "Nordeste", None)
    assert q["ultimo_registro"] == "2026-11-11T08:00"
    # 12 meses (desde 11/11/2025 12:00 de Brasilia): as quedas de 10/2026 e 11/2026
    assert [e["cod"] for e in q["estado"]] == ["9999/2026", "6627/2026", "6330/2026"] and q["n_12m"] == q["estado_total"] == 3
    multi = q["estado"][2]
    assert (multi["ufs"], multi["mw"], multi["mw_uf"], multi["minutos"], multi["rede_basica"]) == (["CE", "RN"], 34.8, 22.8, 17, True)
    assert multi["agentes"] == ["ENEL CEARÁ", "NEOENERGIA COSERN"]
    # media das 5 janelas anteriores de 12 meses, so as cobertas pelo registro (comeca em 03/2024: 1 janela inteira)
    assert (q["media_anterior"], q["anos_media"]) == (1.0, 1)
    assert [(e["cod"], e["mw_uf"], e["ufs"]) for e in q["maiores"]][0] == ("0176/2026", 1000.0, ["CE", "SP"])
    assert [e["cod"] for e in q["regiao"]] == ["6500/2026"]                        # BA nos ultimos 90 dias, sem CE
    assert [(e["cod"], e["ufs"], e["na_regiao"]) for e in q["pais"]] == [("4061/2026", ["MT", "PA"], False)]
    assert inf.quedas(*LISBOA) == {"cobertura": False}
    # Atencao: queda no estado nas 24 h depois de publicada (inicio nas ultimas 48 h: 09/11 12:00 em diante)
    assert [e["cod"] for e in q["recentes"]] == ["9999/2026", "6627/2026"] and q["atencao_h"] == 48
    assert inf.motivos_quedas(q) == [(AMARELO, "queda de energia de 10 MW em Ceará em 11/11 08:00 (+1) "
                                               "(registro do ONS, publicado no dia seguinte)")]
    so_multi = {**q, "recentes": [q["estado"][2]]}                                 # CE + RN
    assert inf.motivos_quedas(so_multi)[0][1].startswith("queda de energia de 23 MW em Ceará em 30/10 09:48, junto com RN (registro")
    assert inf.motivos_quedas({**q, "recentes": []}) == [] and inf.motivos_quedas({"cobertura": False}) == []
    assert inf.motivos_por_bloco({"quedas": q})["quedas"] == inf.motivos_quedas(q)
    assert inf.avaliar({"quedas": q})[0] == AMARELO                                # nunca passa de Atencao


def test_quedas_usa_copia_quando_o_ons_cai(monkeypatch):
    monkeypatch.setattr(inf, "http_get", lambda u: QUEDAS_CSV.encode())
    inf.quedas(*FORTALEZA)
    cache.limpar()
    def quebra(u):
        raise TimeoutError()
    monkeypatch.setattr(inf, "http_get", quebra)
    real = cache.padrao._relogio
    monkeypatch.setattr(cache.padrao, "_relogio", lambda: real() + 4 * 3600)
    q = inf.quedas(*FORTALEZA)
    assert q["copia_de"] is not None and q["estado_total"] == 3


def test_agua_raio_agregado_e_medicao_antiga(monkeypatch):
    chamadas = usar(monkeypatch)
    a = inf.agua(*FORTALEZA)
    assert (a["cobertura"], a["raio_km"], a["total"], a["desatualizados"], a["copia_de"], a["falhas"]) == (True, 100, 3, 1, None, 0)
    assert a["sistema"] == "Nordeste e semiárido"
    assert [r["nome"] for r in a["reservatorios"]] == ["GRANDE", "PARADO", "PEQUENO"]   # maior capacidade primeiro
    assert a["agregado_pct"] == round(100 * (150 + 40) / 1100, 1) and a["principal"] == "GRANDE"
    grande, parado, pequeno = a["reservatorios"]
    assert (grande["pct"], grande["data"], grande["idade_dias"], grande["atual"]) == (15.0, "2026-11-10", 1, True)
    assert parado["atual"] is False and parado["data"] == "2025-03-01" and parado["idade_dias"] > 15 and parado["pct"] == 90.0
    assert inf.motivos_agua(a) == [(AMARELO, "reservatórios a até 100 km com 17% do volume (risco de racionamento de água, ANA)")]
    sarws = [u for u in chamadas if "sarws" in u]
    assert len(sarws) == 3 and "CodigoReservatorio=4" not in " ".join(sarws)          # o de 250 km nem e consultado
    assert all("-3.7" not in u and "38.5" not in u for u in sarws)                  # a posicao do usuario nao sai
    assert "DataInicial=07/10/2026&DataFinal=11/11/2026" in sarws[0]                 # 30 dias + 5 de folga, horario de Brasilia
    assert inf.agua(*LISBOA) == {"cobertura": False}


def test_agua_tendencia_de_30_dias_sobre_o_mesmo_conjunto(monkeypatch):
    usar(monkeypatch)
    a = inf.agua(*FORTALEZA)
    grande, _, pequeno = a["reservatorios"]
    assert grande["variacao_30d"] == -5.0 and pequeno["variacao_30d"] is None       # sem medicao 30 dias antes
    # so o GRANDE tem medicao no inicio da janela: o PEQUENO (40%) entrar no meio nao vira subida falsa
    assert a["serie"][0] == {"dia": "2026-10-12", "pct": 20.0} and a["serie"][-1] == {"dia": "2026-11-11", "pct": 15.0}
    assert len(a["serie"]) == 31 and a["variacao_30d"] == -5.0 and a["tendencia_dias"] == 30
    assert inf.motivos_agua(a)[0][0] == AMARELO                                     # tendencia nao muda o nivel


def test_agua_data_no_futuro_nao_conta_como_atual(monkeypatch):
    usar(monkeypatch, ana={**ANA, 2: [("2027-05-18", 40.0)]})                         # erro de cadastro que ja apareceu
    pequeno = next(r for r in inf.agua(*FORTALEZA)["reservatorios"] if r["nome"] == "PEQUENO")
    assert pequeno["atual"] is False and pequeno["idade_dias"] < 0


def test_agua_usa_a_serie_guardada_e_aguenta_falha_parcial(monkeypatch):
    usar(monkeypatch)
    inf.agua(*FORTALEZA)                                              # grava as series em disco (memoria.db)
    cache.limpar()                                                    # "reinicio": so a memoria some
    usar(monkeypatch, ana={c: TimeoutError() for c in ANA})          # ANA fora
    real = cache.padrao._relogio
    monkeypatch.setattr(cache.padrao, "_relogio", lambda: real() + 2 * 3600)   # passou do prazo de 1 h
    a = inf.agua(*FORTALEZA)
    assert a["total"] == 3 and a["copia_de"] is not None and a["agregado_pct"] == 17.3 and a["falhas"] == 0
    cache.limpar(disco=True)                                          # sem copia nenhuma
    with pytest.raises(RuntimeError, match="nenhuma cópia"):
        inf.agua(*FORTALEZA)
    cache.limpar(disco=True)
    usar(monkeypatch, ana={**ANA, 2: TimeoutError()})                # um reservatorio sem resposta e sem copia
    a = inf.agua(*FORTALEZA)
    assert a["falhas"] == 1 and a["total"] == 3 and a["agregado_pct"] == 15.0
    assert next(r for r in a["reservatorios"] if r["nome"] == "PEQUENO")["pct"] is None


def test_agua_sem_reservatorio_perto_diz_a_rede(monkeypatch):
    chamadas = usar(monkeypatch)
    a = inf.agua(-30.0, -51.2)                                       # Porto Alegre: nenhum reservatorio a 100 km
    assert (a["total"], a["sistema"], a["agregado_pct"]) == (0, "Nordeste e semiárido", None)
    assert inf.motivos_agua(a) == [] and not [u for u in chamadas if "sarws" in u]


def test_le_a_resposta_real_do_sarws():
    from pathlib import Path
    s = inf.ler_serie_ana((Path(__file__).parent / "fixtures" / "ana" / "castanhao.xml").read_bytes())
    assert len(s) == 5 and s[0] == {"data": "2026-12-02", "volume": 1760.22, "capacidade": 6700.0}
    assert [x["data"] for x in s] == sorted(x["data"] for x in s) and s[-1]["data"] == "2026-12-06"


def test_tabela_de_reservatorios_embutida():
    lista = inf.reservatorios_ref()
    assert len(lista) == 499 and len({r["codigo"] for r in lista}) == 499
    assert all(-19 < r["lat"] < 0 and -48 < r["lon"] < -34 and r["capacidade_hm3"] > 0 for r in lista)   # Nordeste
    assert {r["uf"] for r in lista} <= {"AL", "BA", "CE", "MA", "MG", "PB", "PE", "PI", "RN", "SE"}


def test_card_rota_e_coletor(monkeypatch):
    queda = lambda t: 2500.0 if t >= AGORA - timedelta(minutes=30) else 3900.0
    usar(monkeypatch, *carga(verif=queda))
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    j = c.get("/api/infraestrutura?lat=-3.7171&lon=-38.5359").json()
    assert j["nivel"] == VERMELHO and j["energia"]["area"] == "CE" and j["agua"]["agregado_pct"] == 17.3
    assert j["motivos"][0].startswith("carga de energia (Ceará) em 64% da programada")
    assert c.get("/api/infraestrutura?janela=30d").status_code == 422
    r = inf.para_ponto(*FORTALEZA)
    assert inf.resumo(r) == "energia CE 64% da programada · reservatórios 17%"
    lisboa = inf.para_ponto(*LISBOA)
    assert lisboa["nivel"] == VERDE and inf.resumo(lisboa) == "energia e água: fontes só cobrem o Brasil"


def test_coletor_de_conectividade_soma_a_infraestrutura(monkeypatch):
    s = cn.Sonda(medir=lambda: {"ts": AGORA.isoformat(), "destinos": [{"nome": "d0", "ms": 10, "perda": 0, "erro": None}],
                                "etice": [], "dns": {"ok": 2, "total": 2, "ms": 5, "falhas": []}}, abrir_banco=None)
    monkeypatch.setattr(cn, "sonda", s)
    monkeypatch.setattr(cn, "regional_para", lambda la, lo: {"regional": [], "regional_em": None, "pais": None, "regiao": None,
                                                            "regiao_ioda": False, "cinturao_cobre": False})
    monkeypatch.setattr(cn, "ip_publico", lambda: None)
    monkeypatch.setattr(cn, "cinturao", lambda anterior: {"estado": None, "visibilidade": None})
    monkeypatch.setattr(cn, "espaco", lambda: None)
    monkeypatch.setattr(inf, "para_ponto", lambda la, lo, janela="24h": {
        "nivel": AMARELO, "motivos": ["reservatórios a até 100 km com 17% do volume"], "erros": {"energia": "indisponível (TimeoutError)"},
        "energia": None, "agua": {"cobertura": True, "agregado_pct": 17.0}})
    r = coletores.col_conectividade()
    assert r["nivel"] == AMARELO and r["resumo"] == "1/1 destinos · perda 0% · reservatórios 17%"
    t = [d["t"] for d in r["detalhes"]]
    assert "Infraestrutura: reservatórios a até 100 km com 17% do volume" in t
    assert "Infraestrutura: energia indisponível (TimeoutError)" in t

    def quebra(la, lo, janela="24h"):
        raise RuntimeError()
    monkeypatch.setattr(inf, "para_ponto", quebra)
    assert coletores.col_conectividade()["nivel"] == VERDE                  # infraestrutura fora nao derruba o card


# --- combustivel, alimentos e servicos perto --------------------------------------------------------
import io
import zipfile


def xlsx(abas):
    """XLSX minimo (celulas inlineStr) com as abas {nome: [[valores]]}."""
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        nomes = list(abas)
        z.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
                   + "".join(f'<sheet name="{n}" sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i, n in enumerate(nomes)) + "</sheets></workbook>")
        z.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   + "".join(f'<Relationship Id="rId{i + 1}" Target="worksheets/sheet{i + 1}.xml"/>' for i in range(len(nomes))) + "</Relationships>")
        for i, n in enumerate(nomes):
            linhas = "".join("<row>" + "".join(f'<c t="inlineStr"><is><t>{v}</t></is></c>' for v in l) + "</row>" for l in abas[n])
            z.writestr(f"xl/worksheets/sheet{i + 1}.xml", '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                       f"<sheetData>{linhas}</sheetData></worksheet>")
    return b.getvalue()


CAB = ["DATA INICIAL", "DATA FINAL", "ESTADO", "MUNICÍPIO", "PRODUTO", "NÚMERO DE POSTOS PESQUISADOS", "UNIDADE DE MEDIDA",
       "PREÇO MÉDIO REVENDA"]
CAB_UF = ["DATA INICIAL", "DATA FINAL", "REGIAO", "ESTADOS", "PRODUTO", "NÚMERO DE POSTOS PESQUISADOS", "UNIDADE DE MEDIDA",
          "PREÇO MÉDIO REVENDA"]


def semana_anp(fim_serial, gas, glp):
    return xlsx({"MUNICIPIOS": [["ANP"], CAB, ["1", fim_serial, "CEARA", "FORTALEZA", "GASOLINA COMUM", "44", "R$/l", str(gas)],
                                ["1", fim_serial, "CEARA", "FORTALEZA", "GLP", "21", "R$/13kg", str(glp)]],
                 "ESTADOS": [["ANP"], CAB_UF, ["1", fim_serial, "NORDESTE", "PARA", "GASOLINA COMUM", "90", "R$/l", "6.5"]]})


PAGINA = "".join(f'<a href="https://anp/arquivos-lpc/2026/resumo_semanal_lpc_2026_{a}-2026_{b}.xlsx">x</a>'
                 for a, b in [("11_01", "11_07"), ("10_25", "10_31"), ("10_18", "10_24"), ("10_11", "10_17")])
SEMANAS = {"11_07": semana_anp("46333", 7.70, 110), "10_31": semana_anp("46326", 7.2, 108),
           "10_24": semana_anp("46319", 7.0, 105), "10_17": semana_anp("46312", 6.98, 104.5)}
SIDRA_RESP = [{"V": "Valor"}] + [{"D1N": "Fortaleza (CE)", "D2C": "63", "D3C": f"2026{m:02d}", "D3N": f"mes {m}", "V": str(v)}
                                 for m, v in [(9, 0.4), (10, 0.95)]] + [{"D1N": "Fortaleza (CE)", "D2C": "2265", "D3C": "202610", "V": "5.51"}]


def servir_novos(monkeypatch, urls=None):
    def http_get(u, timeout=None):
        if urls is not None:
            urls.append(u)
        if "levantamento-de-precos" in u:
            return PAGINA.encode()
        return SEMANAS[u.split("-2026_")[1][:5]]
    monkeypatch.setattr(inf, "http_get", http_get)


def test_combustivel_municipio_estado_e_alta(monkeypatch):
    servir_novos(monkeypatch)
    c = inf.combustivel(*FORTALEZA)
    assert (c["escala"], c["lugar"], c["semana"]) == ("municipio", "Fortaleza (CE)", "2026-11-07")
    g = c["produtos"][0]
    assert (g["nome"], g["preco"], g["postos"], g["preco_antes"], g["variacao_pct"], g["semanas"]) == ("Gasolina comum", 7.7, 44, 6.98, 10.3, 3)
    assert [x["semana"] for x in g["serie"]] == ["2026-10-17", "2026-10-24", "2026-10-31", "2026-11-07"]
    assert inf.motivos_combustivel(c) == [(AMARELO, "gasolina comum +10% em 3 semanas em Fortaleza (CE) (pressão no abastecimento, ANP)")]
    assert c["produtos"][1]["nome"] == "Botijão de gás (13 kg)" and inf.motivos_combustivel(c)[1:] == []
    b = inf.combustivel(-1.45, -48.49)                                # Belem nao esta na aba de municipios: estado
    assert (b["escala"], b["lugar"], b["produtos"][0]["preco"]) == ("estado", "Pará", 6.5)
    assert inf.combustivel(*LISBOA) == {"cobertura": False}


def test_alimentos_area_do_estado_e_brasil(monkeypatch):
    urls = []
    monkeypatch.setattr(inf, "get_json", lambda u: urls.append(u) or SIDRA_RESP)
    a = inf.alimentos(*FORTALEZA)
    assert (a["area"], a["propria"], a["ultimo"]["variacao"], a["acumulado_12m"]) == ("Fortaleza (CE)", True, 0.95, 5.51)
    assert "/n7/2301/" in urls[0] and [m["mes"] for m in a["meses"]] == ["202609", "202610"]
    cache.limpar(disco=True)
    assert inf.alimentos(-9.65, -35.73)["propria"] is False and "/n1/all/" in urls[-1]   # Maceio (AL): sem area, Brasil
    assert inf.alimentos(*LISBOA) == {"cobertura": False}


def test_servicos_perto_cache_reserva_e_erro(monkeypatch):
    urls = []
    resp = {"elements": [
        {"type": "node", "lat": -3.721, "lon": -38.54, "tags": {"shop": "supermarket", "name": "Mercado A", "opening_hours": "Mo-Su 07:00-22:00"}},
        {"type": "way", "center": {"lat": -3.70, "lon": -38.54}, "tags": {"amenity": "pharmacy", "brand": "Farmácia B"}},
        {"type": "node", "lat": -3.725, "lon": -38.54, "tags": {"amenity": "fuel"}},
        {"type": "node", "lat": -3.73, "lon": -38.55, "tags": {"amenity": "bank"}}]}

    def get_json(u, timeout=None):
        urls.append(u)
        if "overpass-api.de" in u:
            raise TimeoutError()
        return resp
    monkeypatch.setattr(inf, "get_json", get_json)
    r = inf.servicos(-3.7171, -38.5359)
    assert r["contagem"] == {"supermercado": 1, "farmacia": 1, "posto": 1, "hospital": 0}
    assert r["proximos"]["supermercado"][0] == {"nome": "Mercado A", "km": 0.6, "lat": -3.721, "lon": -38.54, "horario": "Mo-Su 07:00-22:00"}
    assert r["proximos"]["farmacia"][0]["nome"] == "Farmácia B"
    assert "kumi" in urls[1] and "around%3A3000%2C-3.72%2C-38.54" in urls[0]          # reserva; area arredondada

    import time as _t

    def esperar(cond):
        for _ in range(100):
            if cond():
                return True
            _t.sleep(0.02)
        return False
    cache.limpar(disco=True)
    p = inf.servicos_ponto(-3.7171, -38.5359)
    assert p["pendente"] is True and p["contagem"] == {}                     # busca em segundo plano (cache.agendar)
    assert esperar(lambda: not inf.servicos_ponto(-3.7171, -38.5359)["pendente"])
    p = inf.servicos_ponto(-3.7171, -38.5359)
    assert p["erro"] is None and p["contagem"]["farmacia"] == 1
    cache.limpar()                                                           # "reinicio": vem do disco, na hora
    assert inf.servicos_ponto(-3.7171, -38.5359)["contagem"]["farmacia"] == 1
    cache.limpar(disco=True)
    monkeypatch.setattr(inf, "get_json", lambda u, timeout=None: (_ for _ in ()).throw(TimeoutError()))
    inf.servicos_ponto(-3.7171, -38.5359)
    assert esperar(lambda: inf.servicos_ponto(-3.7171, -38.5359)["erro"])
    p = inf.servicos_ponto(-3.7171, -38.5359)
    assert p["erro"] == "OpenStreetMap indisponível (TimeoutError)" and p["pendente"] is False
    assert inf.servicos_ponto(0.0, -30.0) == {"raio_km": 3.0, "contagem": {}, "proximos": {}, "erro": None, "pendente": False}  # alto-mar
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    assert c.get("/api/servicos-perto?lat=-3.7171&lon=-38.5359").json()["erro"].startswith("OpenStreetMap")


def incidente(cat, de, para, horas, pts, atraso=None):
    inicio = (AGORA - timedelta(hours=horas)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[x, y] for y, x in pts]},
            "properties": {"iconCategory": cat, "magnitudeOfDelay": 4 if cat == 8 else 2, "events": [{"description": "Encerrado/a"}],
                           "startTime": inicio, "from": de, "to": para, "delay": atraso, "roadNumbers": []}}


def test_vias_novas_sentidos_alagamento_e_chave(monkeypatch):
    urls = []
    resp = {"incidents": [
        incidente(8, "Rua A", "Rua B", 1, [(-3.72, -38.53), (-3.721, -38.531)]),
        incidente(8, "Rua B", "Rua A", 1.5, [(-3.721, -38.531), (-3.72, -38.53)]),       # mesmo trecho no outro sentido
        incidente(8, "Rua C", "Rua D", 2, [(-3.75, -38.55)]),
        incidente(8, "Rua E", "Rua F", 3, [(-3.70, -38.50)]),
        incidente(8, "Obra G", "Obra H", 24 * 20, [(-3.73, -38.54)]),                    # obra antiga: contexto
        incidente(6, "Av X", "Av Y", 0.2, [(-3.716, -38.535)], atraso=305),
        incidente(8, "Longe", "Longe 2", 1, [(-4.2, -38.5)])]}                           # ~50 km: fora do raio
    monkeypatch.setattr(inf, "get_json", lambda u: urls.append(u) or resp)
    assert inf.vias(*FORTALEZA) == {"ativo": False}                                    # sem chave: inativo, sem consulta
    assert urls == []
    monkeypatch.setattr(inf.config, "TOMTOM_KEY", "SEGREDO")
    v = inf.vias(-3.7171, -38.5359)
    assert "bbox=-38.630%2C-3.810%2C-38.450%2C-3.630" in urls[0] and "language=pt-PT" in urls[0]   # caixa no ponto arredondado
    assert (v["total"], v["interdicoes_novas"], v["alagamentos"], v["por_tipo"]) == (5, 3, 0, {"via interditada": 4, "congestionamento": 1})
    a = v["lista"][0]
    assert (a["de"], a["dois_sentidos"], a["nova"], a["km"]) == ("Rua A", True, True, 0.7)
    assert next(x for x in v["lista"] if x["de"] == "Obra G")["nova"] is False
    assert inf.motivos_vias(v) == [(AMARELO, "3 vias interditadas nas últimas 6 h a até 10 km (TomTom)")]
    cache.limpar(disco=True)
    resp["incidents"] = [incidente(11, "Av Beira Mar", "Rua Z", 0.5, [(-3.73, -38.52)])]
    v = inf.vias(-3.7171, -38.5359)
    assert v["alagamentos"] == 1 and v["lista"][0]["tipo"] == "alagamento"
    assert inf.motivos_vias(v) == [(AMARELO, "alagamento reportado a 2 km (Av Beira Mar; TomTom)")]
    c = TestClient(create_app(Monitor(executar=lambda: None), iniciar_laco=False))
    monkeypatch.setattr(inf, "get_json", lambda u: (_ for _ in ()).throw(OSError("SEGREDO")))
    cache.limpar(disco=True)
    cache.limpar(disco=True)
    j = c.get("/api/infraestrutura?lat=38.72&lon=-9.14").json()                        # Lisboa: vias e global
    assert j["erros"]["vias"] == "indisponível (OSError)" and "SEGREDO" not in str(j)
