"""Regua unica por bloco: o nivel de cada bloco vem do mesmo calculo que decide o nivel do card (ambiente.detalhar)."""
from datetime import datetime, timedelta, timezone

from app import ambiente as amb
from app import economia, infraestrutura, mar, riscos, saude
from app.config import AMARELO, LARANJA, VERDE, VERMELHO


def conferir(grupos, avaliado, blocos):
    """niveis e motivos_bloco batem com (nivel, motivos) do card; todo bloco existe em BLOCOS."""
    niveis, motivos_bloco = amb.detalhar(grupos)
    nivel, motivos = avaliado
    assert [m["texto"] for m in motivos_bloco] == motivos                 # mesma lista, mesma ordem de sempre
    assert max(niveis.values(), default=VERDE) == nivel
    assert set(niveis) <= set(blocos) and all(m["bloco"] in niveis for m in motivos_bloco)
    for m in motivos_bloco:
        assert niveis[m["bloco"]] >= m["nivel"]
    return niveis


def test_detalhar_mantem_a_ordem_de_consolidar():
    grupos = {"a": [(AMARELO, "a1")], "b": [], "c": [(VERMELHO, "c1"), (AMARELO, "c2")]}
    niveis, mb = amb.detalhar(grupos)
    assert niveis == {"a": AMARELO, "b": VERDE, "c": VERMELHO}            # bloco sem motivo = normal, e aparece
    assert [m["texto"] for m in mb] == amb.consolidar(amb.juntar(grupos))[1] == ["c1", "a1", "c2"]
    assert mb[0] == {"bloco": "c", "nivel": VERMELHO, "texto": "c1"}
    assert amb.detalhar({}) == ({}, [])


def test_riscos_por_bloco():
    r = {"sismos": [], "desastres": {"perto": [], "mundo": []},
         "chuva_municipal": {"cobertura": True, "max_24h": 72.0, "estacao_max": "Messejana"},
         "chuva": {"cobertura": True, "max_24h": 120.0, "estacao_max": "X"}}
    niveis = conferir(riscos.motivos_por_bloco(r), riscos.avaliar(r), riscos.BLOCOS)
    assert niveis["chuva"] == VERMELHO and niveis["chuva_municipal"] == AMARELO and niveis["sismos"] == VERDE


def test_saude_fumaca_conta_no_bloco_do_ar():
    from tests.test_saude import ar
    inc = {"ativo": True, "incendios": [{"km": 6.1, "focos": 2}]}
    r = {"ar": ar(pm25=48.0), "incendios": inc,
         "calor": {"risco": 2, "categoria": "alto", "sensacao_max": 40.0, "noite_min": 26.0, "sensacao_min": 26.0, "uv": None}}
    grupos = saude.motivos_por_bloco(r)
    niveis = conferir(grupos, saude.avaliar(r), saude.BLOCOS)
    assert grupos["ar"] == [(AMARELO, "fumaça provável: incêndio a 6 km e PM2.5 48 µg/m³")]   # no bloco do ar, onde o painel mostra
    assert niveis["ar"] == AMARELO and niveis["calor"] == AMARELO


def test_infra_e_economia_por_bloco():
    r = {"energia": None, "agua": None, "combustivel": None, "vias": None, "radar": None}
    conferir(infraestrutura.motivos_por_bloco(r), infraestrutura.avaliar(r), infraestrutura.BLOCOS)
    e = {"safra": {"culturas": [{"nome": "Arroz", "variacao_pct": -11.0, "quebra": True}]}, "macro": {"dolar": {"variacao_dia": 3.5}}}
    niveis = conferir(economia.motivos_por_bloco(e), economia.avaliar(e), economia.BLOCOS)
    assert niveis["safra"] == AMARELO and niveis["macro"] >= AMARELO and niveis["pagamentos"] == VERDE


def test_mar_ondas_e_avanco():
    agora = datetime(2026, 11, 10, 15, 0, tzinfo=timezone.utc)
    serie = [{"t": agora + timedelta(hours=h), "onda": 4.2, "mare": 1.0} for h in range(24)]
    m = {"litoral": True, "serie": serie, "sizigia": {"ativa": False}}
    grupos = mar.motivos_por_bloco(m, agora)
    niveis = conferir(grupos, mar.avaliar(m, agora), {"ondas", "avanco"})
    assert niveis == {"ondas": LARANJA, "avanco": VERDE}                  # previsao: no maximo Alerta
    assert mar.motivos_por_bloco({"litoral": False}, agora) == {} and mar.avaliar({"litoral": False}, agora) == (VERDE, [])


def test_consultar_acrescenta_niveis_so_com_por_bloco():
    ok = lambda la, lo, j: {"v": 1}   # noqa: E731
    grupos = lambda r: {"a": [(AMARELO, "x")]}   # noqa: E731
    r = amb.consultar("regua", -3.72, -38.54, "24h", {"a": ok}, lambda r: amb.consolidar(amb.juntar(grupos(r))), por_bloco=grupos)
    assert r["niveis"] == {"a": AMARELO} and r["motivos_bloco"] == [{"bloco": "a", "nivel": AMARELO, "texto": "x"}]
    assert r["motivos"] == ["x"] and r["nivel"] == AMARELO
    sem = amb.consultar("regua2", -3.72, -38.54, "24h", {"a": ok}, lambda r: (VERDE, []))
    assert "niveis" not in sem                                            # card sem regua por bloco: nada muda
