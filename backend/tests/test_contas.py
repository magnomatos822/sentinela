"""Contas (U1): convites, senha com hash, sessao em cookie, bloqueio, permissao em TODA rota e chave interna."""
import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app import config, contas
from app.api import ADMIN, LIVRES, LIVRES_PREFIXO, Monitor, create_app

SENHA = "senha-muito-forte-1"


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setattr(config, "EXIGIR_LOGIN", True)
    monkeypatch.setattr(config, "SENTINELA_INTERNO", "chave-interna-de-teste")
    contas._tentativas.clear()
    return create_app(Monitor(executar=lambda: None), iniciar_laco=False)


def cliente(app):
    return TestClient(app, base_url="http://testserver")


def criar(app, admin=False, login="maria"):
    c = contas.con()
    conv = contas.criar_convite(c, admin=admin)
    c.close()
    t = cliente(app)
    r = t.post(f"/api/conta/convite/{conv['token']}", json={"login": login, "nome": "Maria Souza", "senha": SENHA})
    assert r.status_code == 200, r.text
    return t, conv


def test_senha_guardada_so_como_hash():
    h = contas.hash_senha("abc-segura-123")
    assert h.startswith("scrypt$") and "abc-segura-123" not in h
    assert contas.confere_senha("abc-segura-123", h) and not contas.confere_senha("outra", h)
    assert contas.hash_senha("abc-segura-123") != h                     # sal novo a cada vez
    assert contas.confere_senha("x", "lixo") is False


def test_convite_uso_unico_vencido_e_validacoes(app):
    t, conv = criar(app, login="maria")
    assert t.get("/api/conta/eu").json()["login"] == "maria"             # aceitar ja entra
    r = cliente(app).post(f"/api/conta/convite/{conv['token']}", json={"login": "joao", "nome": "João", "senha": SENHA})
    assert r.status_code == 422 and "já usado" in r.json()["detail"]
    c = contas.con()
    velho = contas.criar_convite(c, dias=-1)
    novo = contas.criar_convite(c)
    c.close()
    assert cliente(app).get(f"/api/conta/convite/{velho['token']}").json() == {"valido": False, "admin": False}
    assert cliente(app).get(f"/api/conta/convite/{novo['token']}").json() == {"valido": True, "admin": False}
    for corpo, trecho in [({"login": "Jo", "nome": "J", "senha": SENHA}, "login"), ({"login": "joao", "nome": "J", "senha": "curta"}, "senha"),
                          ({"login": "maria", "nome": "Outra", "senha": SENHA}, "já existe")]:
        r = cliente(app).post(f"/api/conta/convite/{novo['token']}", json=corpo)
        assert r.status_code == 422 and trecho in r.json()["detail"]
    c = contas.con()
    assert "senha-muito-forte-1" not in str(c.execute("SELECT * FROM usuarios").fetchall())
    assert novo["token"] not in str(c.execute("SELECT * FROM convites").fetchall())   # so o hash do token
    c.close()


def test_entrar_sair_e_mesmo_erro_para_quem_nao_existe(app):
    criar(app, login="maria")
    t = cliente(app)
    assert t.get("/api/conta/eu").status_code == 401
    r1 = t.post("/api/conta/entrar", json={"login": "maria", "senha": "errada-errada"})
    r2 = t.post("/api/conta/entrar", json={"login": "ninguem", "senha": "errada-errada"})
    assert r1.status_code == r2.status_code == 401 and r1.json() == r2.json()
    r = t.post("/api/conta/entrar", json={"login": " MARIA ", "senha": SENHA})
    assert r.status_code == 200 and r.json()["nome"] == "Maria Souza"
    cookie = r.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie and "Secure" not in cookie   # http local
    assert t.get("/api/tempo").status_code != 401
    t.post("/api/conta/sair")
    assert t.get("/api/conta/eu").status_code == 401 and t.get("/api/tempo").status_code == 401


def test_cookie_seguro_em_https_e_ts_net(app):
    criar(app, login="maria")
    t = TestClient(app, base_url="https://sentinela.casa.ts.net")
    r = t.post("/api/conta/entrar", json={"login": "maria", "senha": SENHA})
    assert "Secure" in r.headers["set-cookie"]


def test_bloqueio_depois_de_10_erros(app):
    criar(app, login="maria")
    t = cliente(app)
    for _ in range(contas.TENTATIVAS_MAX):
        assert t.post("/api/conta/entrar", json={"login": "maria", "senha": "errada-errada"}).status_code == 401
    r = t.post("/api/conta/entrar", json={"login": "maria", "senha": SENHA})
    assert r.status_code == 429 and "15 minutos" in r.json()["detail"]   # nem a senha certa entra durante o bloqueio


def test_aparelho_conhecido_nao_fica_trancado_pelos_erros_de_outros(app):
    dona, _ = criar(app, login="maria")                                       # o convite ja marca este navegador
    joao, _ = criar(app, login="joao")
    cookie = dona.cookies.get(contas.COOKIE_APARELHO)
    assert cookie and len(cookie) > 30
    bruto = cliente(app).post("/api/conta/entrar", json={"login": "maria", "senha": SENHA}).headers["set-cookie"]
    assert "sentinela_aparelho=" in bruto and "Path=/api/conta" in bruto and "HttpOnly" in bruto and "SameSite=strict" in bruto
    contas._tentativas.clear()

    atacante = cliente(app)
    for _ in range(contas.TENTATIVAS_MAX):
        atacante.post("/api/conta/entrar", json={"login": "maria", "senha": "errada-errada"})
    assert atacante.post("/api/conta/entrar", json={"login": "maria", "senha": SENHA}).status_code == 429
    r = dona.post("/api/conta/entrar", json={"login": "maria", "senha": SENHA})   # mesmo IP, mesmo login: entra
    assert r.status_code == 200 and r.json()["login"] == "maria"
    assert dona.cookies.get(contas.COOKIE_APARELHO) == cookie                  # renovado, o mesmo token

    # cookie de outra pessoa nao vale para este login: segue trancado
    assert joao.post("/api/conta/entrar", json={"login": "maria", "senha": SENHA}).status_code == 429


def test_aparelho_conhecido_tem_limite_proprio_e_sai_com_a_conta(app):
    dona, _ = criar(app, login="maria")
    admin, _ = criar(app, admin=True, login="chefe")
    for _ in range(contas.TENTATIVAS_MAX):                                    # o proprio aparelho errando
        dona.post("/api/conta/entrar", json={"login": "maria", "senha": "errada-errada"})
    assert dona.post("/api/conta/entrar", json={"login": "maria", "senha": SENHA}).status_code == 429
    assert cliente(app).post("/api/conta/entrar", json={"login": "maria", "senha": SENHA}).status_code == 200   # balde dele so

    c = contas.con()
    uid = c.execute("SELECT id FROM usuarios WHERE login='maria'").fetchone()[0]
    assert c.execute("SELECT COUNT(*) FROM aparelhos WHERE usuario_id=?", (uid,)).fetchone()[0] == 2
    c.close()
    assert admin.delete(f"/api/conta/usuarios/{uid}").status_code == 200
    c = contas.con()
    assert c.execute("SELECT COUNT(*) FROM aparelhos WHERE usuario_id=?", (uid,)).fetchone()[0] == 0
    c.close()


def test_ip_inventado_nao_escapa_do_limite_por_ip(app, monkeypatch):
    from app import api
    monkeypatch.setattr(config, "PROXIES_CONFIAVEIS", ["10.9.0.0/24"])       # o "Caddy" desta instalacao
    api._proxies["em"] = -1e9
    t = cliente(app)
    entrar = lambda login, cab: t.post("/api/conta/entrar", json={"login": login, "senha": "errada-errada"}, headers=cab)
    # rede local: o cliente fala direto com o nginx (X-Real-IP = ele) e inventa um X-Forwarded-For a cada tentativa,
    # com um login diferente a cada vez (para nao cair no limite por login)
    for i in range(contas.TENTATIVAS_MAX):
        assert entrar(f"x{i}", {"X-Real-IP": "192.168.0.50", "X-Forwarded-For": f"203.0.113.{i}"}).status_code == 401
    assert entrar("outro", {"X-Real-IP": "192.168.0.50", "X-Forwarded-For": "198.51.100.7"}).status_code == 429
    # atras do proxy da instalacao, vale o IP que ELE pos (o ultimo do cabecalho): outro cliente nao fica bloqueado
    assert entrar("y", {"X-Real-IP": "10.9.0.3", "X-Forwarded-For": "1.2.3.4, 198.51.100.8"}).status_code == 401
    assert entrar("z", {"X-Real-IP": "10.9.0.3", "X-Forwarded-For": "192.168.0.50"}).status_code == 429


def test_proxy_por_nome_de_servico_e_chaves_vencidas_saem(monkeypatch):
    from types import SimpleNamespace
    from app import api
    monkeypatch.setattr(config, "PROXIES_CONFIAVEIS", ["caddy", "tailscale"])
    monkeypatch.setattr(api.socket, "getaddrinfo", lambda nome, _: [(0, 0, 0, "", ("172.20.0.5", 0))] if nome == "caddy" else
                        (_ for _ in ()).throw(OSError("perfil desligado")))
    api._proxies["em"] = -1e9
    req = lambda vizinho, xff: SimpleNamespace(headers={"x-real-ip": vizinho, "x-forwarded-for": xff}, client=None)
    assert api._ip(req("172.20.0.5", "8.8.8.8")) == "8.8.8.8"                 # Caddy: o cliente que ele viu
    assert api._ip(req("172.20.0.9", "8.8.8.8")) == "172.20.0.9"              # outro vizinho: ignora o cabecalho
    assert api._ip(req("172.20.0.5", "lixo")) == "172.20.0.5"
    contas._tentativas.clear()
    contas._falhou("login:fantasma", 0)
    assert contas._bloqueado("login:fantasma", contas.TENTATIVAS_JANELA_S + 1) is False
    assert "login:fantasma" not in contas._tentativas                          # vencida: a chave sai


def test_toda_rota_da_api_exige_login(app):
    """Varredura: qualquer rota /api/* nova nasce protegida (anonimo recebe 401), salvo as livres declaradas."""
    t = cliente(app)
    vistas = 0
    for rota in app.routes:
        if not isinstance(rota, APIRoute) or not rota.path.startswith("/api/"):
            continue
        caminho = rota.path.replace("{token}", "x").replace("{nome}", "estado.bin").replace("{convite_id}", "1").replace("{usuario_id}", "1")
        livre = caminho in LIVRES or caminho.startswith(LIVRES_PREFIXO)
        for metodo in rota.methods:
            r = t.request(metodo, caminho, json={})
            vistas += 1
            if livre:
                assert r.status_code != 401 or caminho == "/api/conta/eu", (metodo, caminho, r.status_code)
            else:
                assert r.status_code == 401, (metodo, caminho, r.status_code)
    assert vistas > 30


def test_rotas_de_administracao_e_chave_interna(app):
    t, _ = criar(app, login="maria")                                       # pessoa comum
    for caminho in ("/api/cache", "/api/backup", "/api/conta/usuarios", "/api/conta/convites", "/api/publicacao/estado.bin"):
        assert t.get(caminho).status_code == 403, caminho
    adm, _ = criar(app, admin=True, login="magno")
    assert adm.get("/api/conta/usuarios").status_code == 200
    r = adm.post("/api/conta/convites", json={"admin": False})
    assert r.status_code == 200 and r.json()["link"].startswith("http://testserver/convite/")
    assert len(adm.get("/api/conta/convites").json()["convites"]) == 1
    meu_id = adm.get("/api/conta/eu").json()["id"]
    assert adm.delete(f"/api/conta/usuarios/{meu_id}").status_code == 422   # nao remove a si mesmo
    maria = next(u for u in adm.get("/api/conta/usuarios").json()["usuarios"] if u["login"] == "maria")
    assert adm.delete(f"/api/conta/usuarios/{maria['id']}").status_code == 200
    assert t.get("/api/tempo").status_code == 401                          # removida: a sessao dela caiu
    anon = cliente(app)
    assert anon.get("/api/publicacao/estado.bin", headers={"X-Sentinela-Interno": "errada"}).status_code == 401
    r = anon.get("/api/publicacao/estado.bin", headers={"X-Sentinela-Interno": "chave-interna-de-teste"})
    assert r.status_code != 401 and r.status_code != 403                   # publicador entra sem login
    assert anon.get("/api/tempo", headers={"X-Sentinela-Interno": "chave-interna-de-teste"}).status_code == 401   # so nas rotas internas


def test_outro_site_nao_dispara_acoes(app):
    adm, _ = criar(app, admin=True, login="magno")
    r = adm.post("/api/conta/convites", json={}, headers={"Origin": "https://site-malicioso.com"})
    assert r.status_code == 403
    r = cliente(app).post("/api/conta/entrar", json={"login": "magno", "senha": SENHA}, headers={"Origin": "https://site-malicioso.com"})
    assert r.status_code == 403


def test_primeiro_admin_pela_linha_de_comando(capsys):
    assert contas.principal(["primeiro-admin"]) == 0
    saida = capsys.readouterr().out
    assert "/convite/" in saida and "24 h" in saida
    c = contas.con()
    contas.aceitar_convite(c, saida.strip().rsplit("/", 1)[1], "magno", "Magno", SENHA)
    assert contas.usuarios(c)[0]["admin"] is True
    c.close()
    assert contas.principal(["primeiro-admin"]) == 1                     # so enquanto nao ha usuario


def test_primeiro_admin_pode_ser_criado_por_variavel_de_ambiente(monkeypatch, capsys):
    monkeypatch.setattr(config, "ADMIN_LOGIN", "admin")
    monkeypatch.setattr(config, "ADMIN_SENHA", "senha-admin-forte")
    assert contas.principal(["primeiro-admin"]) == 0
    saida = capsys.readouterr().out
    assert "Login: admin" in saida and "senha-admin-forte" not in saida
    c = contas.con()
    usuario = contas.usuarios(c)[0]
    assert usuario["admin"] is True
    hash_guardado = c.execute("SELECT senha_hash FROM usuarios").fetchone()[0]
    assert contas.confere_senha("senha-admin-forte", hash_guardado)
    c.close()


def test_login_com_tabela_de_sessoes_de_outra_versao():
    """Banco criado por outra versao (sessoes com a coluna `visto`): o login continua funcionando."""
    import sqlite3
    db = sqlite3.connect(config.DB_PATH)
    db.executescript("""CREATE TABLE sessoes(token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, criado TEXT NOT NULL,
                        expira TEXT NOT NULL, visto TEXT)""")
    db.close()
    c = contas.con()
    c.execute("INSERT INTO usuarios(login, nome, senha_hash, admin, criado) VALUES('ana', 'Ana', 'x', 0, '2026-01-01')")
    uid = c.execute("SELECT id FROM usuarios WHERE login='ana'").fetchone()["id"]
    token = contas.criar_sessao(c, uid)
    assert contas.usuario_da_sessao(c, token)["login"] == "ana"
    c.close()
