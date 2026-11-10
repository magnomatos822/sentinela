from app.config import AMARELO, VERDE, VERMELHO
from app.util import R, dist_km, ler_feed, link_seguro, nivel_por


def test_dist_km_um_grau_de_latitude():
    assert abs(dist_km(0, 0, 1, 0) - 111.19) < 0.05
    assert dist_km(-3.7, -38.5, -3.7, -38.5) == 0


def test_nivel_por_limiares():
    assert nivel_por(10, (50, 100)) == VERDE
    assert nivel_por(50, (50, 100)) == AMARELO
    assert nivel_por(100, (50, 100)) == VERMELHO


def test_link_seguro_so_http():
    assert link_seguro("https://a.b/c") == "https://a.b/c"
    assert link_seguro("http://a.b") == "http://a.b"
    assert link_seguro("javascript:alert(1)") == ""
    assert link_seguro(None) == ""


def test_R_padroes():
    assert R(None, "x") == {"nivel": None, "resumo": "x", "detalhes": [], "dados": {}}


def test_ler_feed_rss_e_atom():
    rss = b"""<rss><channel><item><title>Oi</title><link>https://x/1</link>
              <pubDate>Mon, 10 Nov 2026 12:00:00 +0000</pubDate><description>d</description></item></channel></rss>"""
    atom = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>A</title>
               <link href="https://x/2"/><updated>2026-11-10T12:00:00Z</updated></entry></feed>"""
    (i,) = ler_feed(rss)
    assert (i["titulo"], i["link"], i["texto"], i["data"].year) == ("Oi", "https://x/1", "d", 2026)
    (j,) = ler_feed(atom)
    assert (j["titulo"], j["link"], j["data"].hour) == ("A", "https://x/2", 12)
