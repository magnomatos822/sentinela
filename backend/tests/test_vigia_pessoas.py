import base64
import json

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from app import config, pacotes, vigia_pessoas


def _par():
    priv = ec.generate_private_key(ec.SECP256R1())
    pub = priv.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return priv, base64.b64encode(pub).decode()


def test_entradas_valida_pontos_e_rejeita_id_repetido():
    assert vigia_pessoas.entradas('[{"id":"abcdefgh","lat":0,"lon":0}]') == [{"id": "abcdefgh", "lat": 0.0, "lon": 0.0}]
    try:
        vigia_pessoas.entradas('[{"id":"abcdefgh","lat":0,"lon":0},{"id":"abcdefgh","lat":1,"lon":1}]')
    except ValueError as e:
        assert "repetido" in str(e)
    else:
        raise AssertionError("id repetido deveria falhar")


def test_principal_publica_diagnostico_cifrado_por_pessoa(monkeypatch, capsys):
    _, publica = _par()
    pessoa = {"id": "abcdefgh", "lat": -3.72, "lon": -38.54}
    monkeypatch.setattr(config, "FIREBASE_PROJETO", "pacotes-site")
    monkeypatch.setenv("VIGIA_PESSOAS_SITE", "vigia-pessoas")
    monkeypatch.setenv("VIGIA_PESSOAS_JSON", json.dumps([pessoa]))
    monkeypatch.setenv("FIREBASE_SA_JSON", '{"client_email":"x@y"}')
    monkeypatch.setattr(vigia_pessoas.vigia, "montar", lambda lat, lon: {"diagnostico": {"situacao": "normal"}})
    monkeypatch.setattr(vigia_pessoas, "_chave_publica", lambda *args, **kwargs: base64.b64decode(publica))
    chamadas = []
    monkeypatch.setattr(vigia_pessoas.firebase_hosting, "publicar",
                        lambda site, arquivos, conta, cabecalhos, http: chamadas.append((site, arquivos, conta)) or
                        {"enviados": 1})

    assert vigia_pessoas.principal(["--publicar"]) == 0
    assert chamadas[0][0] == "vigia-pessoas"
    assert list(chamadas[0][1]) == ["/u/abcdefgh/vigia.bin"]
    assert "lat" not in capsys.readouterr().out


def test_pacote_aponta_para_vigia_pessoal(monkeypatch):
    monkeypatch.setattr(config, "VIGIA_PESSOAS_SITE", "vigia-pessoas")
    assert pacotes._vigia_url("abcdefgh") == "https://vigia-pessoas.web.app/u/abcdefgh/vigia.bin"
