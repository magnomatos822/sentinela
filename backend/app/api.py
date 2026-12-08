"""API HTTP do Sentinela. Uma thread coleta em segundo plano; as rotas so leem o ultimo estado.

    uvicorn app.api:app --host 0.0.0.0 --port 8000
"""
import logging
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

import hmac
import ipaddress
import socket

from fastapi import Body, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse

from . import config
from . import aeronaves, alagamentos, nuvens, tempestade as tempestade_, avisos, backup, banco, cache, chuva_radar, ciclo, raios, crise, conectividade, economia, embarcacoes, infraestrutura, local, mar, alertas, casas, contas, instalacao, noticias, pacotes, lugares, observatorio, riscos, saude, tempo, tendencias
from .coletores import VETORES
from .config import (CASA_LAT, CASA_LON, INTERVALO_MIN, RADAR_KM, RAIO_MAX_KM, RAIO_NM, ROTULO)
from .modelos import (Aeronaves, Avisos, Conectividade, Embarcacoes, Estado, HistoricoNiveis, InfraCard, NoticiasCard, ServicosPerto, LocalUsuario, MarCosta, RiscosCard, Saude,
                      SaudeCard, TempoCard)
from .util import agora

log = logging.getLogger("sentinela")
ESPERA_MINIMA_S = 60  # entre coletas forcadas por POST /api/coletar


def montar_estado(res, geral, quando):
    setores = []
    for i, (chave, titulo, _, _) in enumerate(VETORES, 1):
        r = res[chave]
        radar = None
        if r.get("radar"):
            radar = {**r["radar"], "centro": {"lat": CASA_LAT, "lon": CASA_LON}, "raio_km": RADAR_KM,
                     "aeroporto": aeronaves.aeroporto_proximo(CASA_LAT, CASA_LON)}
        setores.append({"chave": chave, "codigo": f"SEC-{i:02d}", "titulo": titulo, "nivel": r["nivel"],
                        "rotulo": ROTULO[r["nivel"]], "resumo": r["resumo"],
                        "detalhes": [{"t": d["t"], "u": d.get("u") or None} for d in r["detalhes"]],
                        "radar": radar})
    return Estado(atualizado_em=quando, geral=geral, rede=res["conectividade"]["nivel"],
                  local={"lat": CASA_LAT, "lon": CASA_LON, "raio_nm": RAIO_NM}, setores=setores)


class Ocupado(Exception):
    def __init__(self, motivo, espera_s=None):
        super().__init__(motivo)
        self.espera_s = espera_s


class Monitor:
    def __init__(self, executar=ciclo.executar, intervalo_s=INTERVALO_MIN * 60):
        self._executar = executar
        self.intervalo_s = intervalo_s
        self._trava_coleta = threading.Lock()
        self._trava_dados = threading.Lock()
        self._ultima_tentativa = None  # time.monotonic() do inicio da ultima coleta
        self.estado = None
        self.ultimo_ciclo = None
        self.proximo_ciclo = None

    @property
    def coletando(self):
        return self._trava_coleta.locked()

    def coletar(self):
        """Roda uma coleta se nenhuma estiver em andamento. Nunca levanta excecao."""
        if not self._trava_coleta.acquire(blocking=False):
            return False
        try:
            self._ultima_tentativa = time.monotonic()
            res, geral = self._executar()
            est = montar_estado(res, geral, agora())
            with self._trava_dados:
                self.estado, self.ultimo_ciclo = est, est.atualizado_em
            return True
        except Exception:  # nunca derrubar a thread: o painel mostra o ultimo estado bom
            log.exception("erro no ciclo")
            return False
        finally:
            self._trava_coleta.release()

    def forcar(self):
        if self.coletando:
            raise Ocupado("coleta em andamento")
        if self._ultima_tentativa is not None:
            passou = time.monotonic() - self._ultima_tentativa
            if passou < ESPERA_MINIMA_S:
                raise Ocupado("coleta recente", int(ESPERA_MINIMA_S - passou) + 1)
        return self.coletar()

    def laco(self, parar):
        while not parar.is_set():
            self.coletar()
            self.proximo_ciclo = agora() + timedelta(seconds=self.intervalo_s)
            parar.wait(self.intervalo_s)


# rotas sem login (healthcheck do Docker, entrar e convite); o resto da API exige sessao
LIVRES = {"/api/saude", "/api/conta/entrar", "/api/conta/eu", "/api/conta/sair"}
LIVRES_PREFIXO = "/api/conta/convite/"
ADMIN = ("/api/coletar", "/api/cache", "/api/backup", "/api/relatorio-crise", "/api/publicacao/", "/api/conta/convites",
         "/api/conta/usuarios", "/api/instalacao")
INTERNOS = ("/api/relatorio-crise", "/api/publicacao/", "/api/pacote/")   # aceitam a chave interna (publicador, kit)


def _https(request):
    host = (request.headers.get("host") or "").split(":")[0]
    publico = config.SENTINELA_URL.startswith("https://") and host and host in config.SENTINELA_URL
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https" or host.endswith(".ts.net") or bool(publico)


def _mesma_origem(request):
    """Protecao contra outro site disparar acoes com o cookie (CSRF): Origin, se vier, tem de ser este host."""
    origem = request.headers.get("origin")
    if not origem:
        return True
    host = request.headers.get("host") or ""
    return origem.split("://", 1)[-1] == host


_proxies = {"em": -1e9, "redes": []}


def _redes_confiaveis(recente_s=60):
    """Enderecos de PROXIES_CONFIAVEIS (nomes resolvidos pelo DNS do Docker); servico de perfil desligado nao resolve e
    simplesmente nao entra. Guardado por `recente_s` (um container recriado pode mudar de IP)."""
    agora = time.monotonic()
    if agora - _proxies["em"] < recente_s:
        return _proxies["redes"]
    redes = []
    for item in config.PROXIES_CONFIAVEIS:
        try:
            redes.append(ipaddress.ip_network(item, strict=False))
            continue
        except ValueError:
            pass
        try:
            redes += [ipaddress.ip_network(info[4][0]) for info in socket.getaddrinfo(item, None)]
        except OSError:
            pass
    _proxies.update(em=agora, redes=redes)
    return redes


def _ip(request):
    """IP de quem tenta entrar, para o limite de tentativas. O nginx manda quem falou com ele (X-Real-IP) e o
    X-Forwarded-For como recebeu, sem acrescentar nada. So um proxy da instalacao (PROXIES_CONFIAVEIS: Caddy na VPS,
    Tailscale no Funnel, que poem o IP real do cliente) diz quem e o cliente; de qualquer outro vizinho o cabecalho e
    ignorado — senao, na rede local, cada tentativa poderia inventar um IP novo e o limite por IP nao valeria."""
    vizinho = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    try:
        ip = ipaddress.ip_address(vizinho.strip())
    except ValueError:
        return vizinho
    confiavel = any(ip in r for r in _redes_confiaveis()) or any(ip in r for r in _redes_confiaveis(recente_s=5))
    if confiavel:   # o segundo olhar renova a lista (no maximo a cada 5 s) quando um proxy recriado mudou de IP
        try:
            return str(ipaddress.ip_address((request.headers.get("x-forwarded-for") or "").split(",")[-1].strip()))
        except ValueError:
            pass
    return str(ip)


def create_app(monitor=None, iniciar_laco=True, sonda=None):
    monitor = monitor or Monitor()
    sonda = sonda or conectividade.sonda

    @asynccontextmanager
    async def ciclo_de_vida(app):
        parar = threading.Event()
        if iniciar_laco:
            threading.Thread(target=monitor.laco, args=(parar,), name="coleta", daemon=True).start()
            threading.Thread(target=sonda.laco, args=(parar,), name="conectividade", daemon=True).start()
            threading.Thread(target=casas.laco, args=(parar,), name="casas", daemon=True).start()
            threading.Thread(target=raios.vigia.laco, args=(parar, raios.fixos_do_servidor), name="raios", daemon=True).start()
            threading.Thread(target=nuvens.nuvens.laco, args=(parar,), name="nuvens", daemon=True).start()
            threading.Thread(target=alertas.laco_tempestade, args=(parar,), name="alertas-tempestade", daemon=True).start()
        yield
        parar.set()

    app = FastAPI(title="Sentinela", version="2.0", lifespan=ciclo_de_vida)
    app.state.monitor = monitor

    # --- contas (U1): toda a API exige login, salvo o que esta em LIVRES ------------------------------------
    @app.middleware("http")
    async def exigir_login(request: Request, chamar):
        caminho = request.url.path
        if not config.EXIGIR_LOGIN or not caminho.startswith("/api/") or caminho in LIVRES or caminho.startswith(LIVRES_PREFIXO):
            return await chamar(request)
        if caminho.startswith(INTERNOS) and config.SENTINELA_INTERNO and hmac.compare_digest(
                request.headers.get("x-sentinela-interno", ""), config.SENTINELA_INTERNO):
            return await chamar(request)     # publicador e kit do pendrive, na rede interna
        c = contas.con()
        try:
            u = contas.usuario_da_sessao(c, request.cookies.get(contas.COOKIE))
        finally:
            c.close()
        if not u:
            return JSONResponse({"detail": "entre com sua conta"}, status_code=401)
        if caminho.startswith(ADMIN) and not u["admin"]:
            return JSONResponse({"detail": "só o administrador"}, status_code=403)
        if request.method in ("POST", "PUT", "PATCH", "DELETE") and not _mesma_origem(request):
            return JSONResponse({"detail": "origem não permitida"}, status_code=403)
        request.state.usuario = u
        return await chamar(request)

    def _cookie(resposta, request, token):
        resposta.set_cookie(contas.COOKIE, token, max_age=contas.SESSAO_DIAS * 86400, httponly=True, samesite="lax",
                            secure=_https(request), path="/")

    def _cookie_aparelho(resposta, request, c, usuario_id):
        """Aparelho conhecido (contas.py): so vai para /api/conta (onde se entra), nunca para o resto da API."""
        token = contas.lembrar_aparelho(c, usuario_id, request.cookies.get(contas.COOKIE_APARELHO))
        resposta.set_cookie(contas.COOKIE_APARELHO, token, max_age=contas.APARELHO_DIAS * 86400, httponly=True,
                            samesite="strict", secure=_https(request), path="/api/conta")

    @app.post("/api/conta/entrar")
    def conta_entrar(request: Request, response: Response, login: str = Body(...), senha: str = Body(...)):
        if not _mesma_origem(request):
            raise HTTPException(403, "origem não permitida")
        c = contas.con()
        try:
            token = contas.entrar(c, login, senha, ip=_ip(request), aparelho=request.cookies.get(contas.COOKIE_APARELHO))
            u = contas.usuario_da_sessao(c, token)
            _cookie_aparelho(response, request, c, u["id"])
        except PermissionError as e:
            raise HTTPException(429, str(e))
        except contas.ErroConta as e:
            raise HTTPException(401, str(e))
        finally:
            c.close()
        _cookie(response, request, token)
        return u

    @app.get("/api/conta/eu")
    def conta_eu(request: Request):
        if not config.EXIGIR_LOGIN:
            return {"id": 0, "login": "local", "nome": "Local", "admin": True}
        c = contas.con()
        try:
            u = contas.usuario_da_sessao(c, request.cookies.get(contas.COOKIE))
            primeiro = not contas.ha_usuarios(c)
        finally:
            c.close()
        if not u:
            raise HTTPException(401, "primeiro administrador ainda não criado" if primeiro else "entre com sua conta")
        return u

    @app.post("/api/conta/sair")
    def conta_sair(request: Request, response: Response):
        c = contas.con()
        try:
            contas.sair(c, request.cookies.get(contas.COOKIE))
        finally:
            c.close()
        response.delete_cookie(contas.COOKIE, path="/")
        return {"ok": True}

    @app.get("/api/conta/convite/{token}")
    def convite_ver(token: str):
        c = contas.con()
        try:
            return contas.ver_convite(c, token)
        finally:
            c.close()

    @app.post("/api/conta/convite/{token}")
    def convite_aceitar(token: str, request: Request, response: Response, login: str = Body(...), nome: str = Body(...),
                        senha: str = Body(...)):
        if not _mesma_origem(request):
            raise HTTPException(403, "origem não permitida")
        c = contas.con()
        try:
            uid = contas.aceitar_convite(c, token, login, nome, senha)
            sessao = contas.criar_sessao(c, uid)
            u = contas.usuario_da_sessao(c, sessao)
            _cookie_aparelho(response, request, c, uid)
            if u["admin"]:
                k = casas.con()
                try:
                    casas.migrar_admin(k)   # primeiro administrador: ja entra com a casa e o historico do .env
                except casas.ErroCasa:
                    pass
                finally:
                    k.close()
        except contas.ErroConta as e:
            raise HTTPException(422, str(e))
        finally:
            c.close()
        _cookie(response, request, sessao)
        return u

    @app.get("/api/conta/convites")
    def convites_lista():
        c = contas.con()
        try:
            return {"convites": contas.convites_pendentes(c)}
        finally:
            c.close()

    @app.post("/api/conta/convites")
    def convites_criar(request: Request, admin: bool = Body(False, embed=True)):
        c = contas.con()
        try:
            conv = contas.criar_convite(c, criado_por=request.state.usuario["id"], admin=admin)
        finally:
            c.close()
        base = (config.SENTINELA_URL or str(request.base_url)).rstrip("/")
        return {**conv, "link": f"{base}/convite/{conv['token']}"}

    @app.delete("/api/conta/convites/{convite_id}")
    def convites_cancelar(convite_id: int):
        c = contas.con()
        try:
            contas.cancelar_convite(c, convite_id)
        finally:
            c.close()
        return {"ok": True}

    # --- instalacao (so administrador): configuracao que nao e segredo, no banco por cima do .env ---------------------
    @app.get("/api/instalacao")
    def instalacao_ver():
        c = instalacao.con()
        try:
            return instalacao.listar(c)
        finally:
            c.close()

    @app.put("/api/instalacao")
    def instalacao_salvar(request: Request, valores: dict = Body(..., embed=True)):
        c = instalacao.con()
        try:
            u = getattr(request.state, "usuario", None)   # sem login (testes): sem autor
            return instalacao.salvar(c, valores, u["login"] if u else None)
        except instalacao.ErroInstalacao as e:
            raise HTTPException(422, str(e))
        finally:
            c.close()

    @app.post("/api/instalacao/padrao")
    def instalacao_padrao(chaves: list[str] = Body(..., embed=True)):
        validas = {cp[0] for cp in config.INSTALACAO_CAMPOS}
        if not chaves or any(k not in validas for k in chaves):
            raise HTTPException(422, "campo desconhecido")
        c = instalacao.con()
        try:
            return instalacao.voltar_padrao(c, chaves)
        finally:
            c.close()

    @app.post("/api/instalacao/reiniciar")
    def instalacao_reiniciar():
        instalacao.reiniciar()
        return {"ok": True, "detail": "reiniciando: o painel volta em alguns segundos"}

    @app.get("/api/conta/usuarios")
    def usuarios_lista():
        c = contas.con()
        try:
            return {"usuarios": contas.usuarios(c)}
        finally:
            c.close()

    @app.delete("/api/conta/usuarios/{usuario_id}")
    def usuarios_remover(usuario_id: int, request: Request):
        c = contas.con()
        try:
            contas.remover_usuario(c, usuario_id, request.state.usuario["id"])
            k = pacotes.con()
            try:
                pacotes.remover(k, usuario_id)   # tira o pacote dela da proxima publicacao
            finally:
                k.close()
        except contas.ErroConta as e:
            raise HTTPException(422, str(e))
        finally:
            c.close()
        return {"ok": True}

    @app.get("/api/estado", response_model=Estado)
    def estado():
        if monitor.estado is None:
            raise HTTPException(503, "primeira coleta ainda em andamento", headers={"Retry-After": "10"})
        return monitor.estado

    @app.get("/api/saude", response_model=Saude)
    def saude_servico():  # healthcheck do container (nao confundir com o card Saude: /api/saude-local)
        return Saude(ok=True, coletando=monitor.coletando, ultimo_ciclo=monitor.ultimo_ciclo,
                     proximo_ciclo=monitor.proximo_ciclo)

    @app.get("/api/local", response_model=LocalUsuario)
    def local_usuario(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Pais do ponto do usuario (calculado aqui, sem servico externo); sem lat/lon usa CASA_LAT/LON."""
        usuario = lat is not None and lon is not None
        la, lo = (lat, lon) if usuario else (CASA_LAT, CASA_LON)
        return {"lat": la, "lon": lo, "fonte": "usuario" if usuario else "padrao", "pais": local.pais(la, lo)}

    @app.get("/api/avisos", response_model=Avisos)
    def avisos_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Avisos meteorologicos oficiais para o ponto do usuario (provedor pelo pais); sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        return {"lat": la, "lon": lo, **avisos.para_ponto(la, lo)}

    @app.get("/api/tempo", response_model=TempoCard)
    def tempo_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                    janela: Literal["24h", "7d"] = "24h"):
        """Tempo agora, series horarias, proximos dias e UV no ponto do usuario; sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return tempo.para_ponto(la, lo, janela)

    @app.get("/api/saude-local", response_model=SaudeCard)
    def saude_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                    janela: Literal["24h", "7d"] = "24h"):
        """Qualidade do ar, polen e surtos da OMS (os do pais do usuario em destaque); sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return saude.para_ponto(la, lo, janela)

    @app.get("/api/riscos", response_model=RiscosCard)
    def riscos_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                     janela: Literal["24h", "7d"] = "24h"):
        """Sismos, focos de incendio, rios/cheias e desastres GDACS perto do usuario; sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return riscos.para_ponto(la, lo, janela)

    @app.get("/api/mar", response_model=MarCosta)
    def mar_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                  janela: Literal["24h", "7d"] = "24h"):
        """Mare, ondas, swell, vento costeiro, corrente e agua no ponto do usuario (so no litoral)."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return mar.para_ponto(la, lo, janela=janela)

    @app.get("/api/conectividade", response_model=Conectividade)
    def conectividade_detalhe(horas: int = Query(24, ge=1, le=24 * 7), lat: Optional[float] = Query(None, ge=-90, le=90),
                              lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Rede do servidor (a cada 60 s, com historico), visao regional da IODA no ponto do usuario, Cinturao (so na
        cobertura), clima espacial e IP; sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        loc = conectividade.regional_para(la, lo)
        con = banco.db()
        try:
            conectividade.preparar(con)
            hist = conectividade.historico(con, horas=horas, bloco_min=5 if horas <= 24 else 30)
        finally:
            con.close()
        cint = loc["cinturao_cobre"] and sonda.cinturao and {
            **sonda.cinturao, "problemas": conectividade.problemas_cinturao(sonda.cinturao, sonda.ultima)}
        m = sonda.ultima
        if m and not loc["cinturao_cobre"]:
            m = {**m, "etice": []}  # servidores da ETICE so interessam a quem esta no Ceara
        esp = conectividade.espaco_no_ponto(sonda.espaco, la, lo)  # tempestade G pesa pela latitude geomagnetica do ponto
        return {"agora": m, **loc, "cinturao": cint or None, "espaco": esp, "ip": sonda.ip, "historico": hist,
                "nivel": m and conectividade.nivel_conectividade(m, loc["regional"], cint or None, esp),
                "resumo": m and conectividade.resumo(m, loc["regional"], cint or None, esp)}

    @app.get("/api/infraestrutura", response_model=InfraCard)
    def infraestrutura_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                             janela: Literal["24h", "7d"] = "24h"):
        """Energia (ONS) e agua (reservatorios da ANA) no ponto do usuario, so Brasil; sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return infraestrutura.para_ponto(la, lo, janela)

    @app.get("/api/alagamentos")
    def alagamentos_(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Onde ja alagou perto: historico proprio (TomTom gravado a cada chuva) + camadas oficiais da cidade."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        return alagamentos.perto(la, lo)

    @app.get("/api/tempestade")
    def tempestade(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Tempestades perto, com ou sem raios (GOES-19 GLM e infravermelho, METAR, Cemaden): celulas, chegada,
        intensidade, o que medem as estacoes da regiao e o que podem trazer."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)

        def previsao_hora(t_epoch):
            try:
                serie = tempo.para_ponto(la, lo).get("serie") or []
                alvo = datetime.fromtimestamp(t_epoch, timezone.utc)
                return min((h for h in serie if isinstance(h.get("t"), datetime)), key=lambda h: abs((h["t"] - alvo).total_seconds()), default=None)
            except Exception:
                return None
        return tempestade_.para_ponto(la, lo, previsao_hora=previsao_hora)

    @app.get("/api/radar-chuva")
    def radar_chuva():
        """Quadros do radar de chuva (RainViewer, ultimas 2 h) para o mapa de situacao; as pecas o navegador baixa direto."""
        return chuva_radar.quadros()

    @app.get("/api/economia")
    def economia_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Economia do mundo a sua casa: FAO, cambio, safra (IBGE), Banco Central, cesta por item (IPCA) e meios de
        pagamento (maquininhas, imprensa, internet e energia); sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return economia.para_ponto(la, lo)

    @app.get("/api/buscar-lugar")
    def buscar_lugar(q: str = Query(..., min_length=2, max_length=lugares.TEXTO_MAX)):
        """Lugares que casam com o texto (Nominatim/OSM, global), para "ver outro lugar" no painel. So o texto sai
        do servidor; cache de 30 dias por texto; no maximo 1 consulta por segundo ao servico."""
        try:
            return {"lugares": lugares.buscar(q)}
        except ValueError as e:
            raise HTTPException(422, str(e))
        except Exception as e:
            raise HTTPException(503, f"busca indisponível ({type(e).__name__})")

    @app.get("/api/municipal")
    def municipal_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Estacao meteorologica municipal mais proxima (fonte da prefeitura, so dentro da cobertura); sem lat/lon usa
        o .env. Falha da fonte vira {"cobertura": true, "erro": ...}, nunca 500."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        try:
            return observatorio.estacao(la, lo)
        except Exception as e:
            return {"cobertura": True, "erro": f"indisponível ({type(e).__name__})"}

    @app.get("/api/tendencias")
    def tendencias_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """2 anos de historico no ponto: chuva e temperatura x normal 1991-2020, El Nino/La Nina (ONI), dengue, energia
        armazenada, alimentos e as series gravadas no ponto do .env. Informativo."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return tendencias.para_ponto(la, lo)

    @app.get("/api/publicacao/{nome}")
    def publicacao_crise(nome: str):
        """Arquivos v2 da pagina de crise e do Modo Rua (fase T): estado.bin (muda a cada 15 min) e pontos.bin
        (semanal). Comprimidos e cifrados; conteudo igual = mesmos bytes, para o Firebase responder 304."""
        if nome == "usuarios.tar":   # U4: pacotes de cada pessoa (u/<id>/...), para o publicador gravar no Firebase
            return Response(pacotes.tar_publicacao(), media_type="application/x-tar")
        if nome not in ("estado.bin", "pontos.bin"):
            raise HTTPException(404, "arquivo desconhecido")
        if not config.CRISE_SENHA or len(config.CRISE_SENHA) < crise.SENHA_MIN:
            raise HTTPException(503, f"defina CRISE_SENHA no .env (pelo menos {crise.SENHA_MIN} caracteres)")
        return Response(crise.publicacao(monitor.estado)[nome], media_type="application/octet-stream")

    @app.get("/api/relatorio-crise")
    def relatorio_crise():
        """Retrato de crise da casa (.env), criptografado com CRISE_SENHA: e o que o publicador manda para a pagina
        publica no Firebase Hosting e o que vai no kit do pendrive. Sem a senha, o conteudo e ilegivel."""
        if not config.CRISE_SENHA or len(config.CRISE_SENHA) < crise.SENHA_MIN:
            raise HTTPException(503, f"defina CRISE_SENHA no .env (pelo menos {crise.SENHA_MIN} caracteres)")
        return crise.pacote(monitor.estado)

    @app.get("/api/backup")
    def backup_estado():
        """Copias de seguranca: replica do Litestream no HD externo e espelho criptografado no Google Drive."""
        return backup.estado()

    @app.get("/api/cache")
    def cache_estado():
        """Diagnostico do cache e da memoria de crise: entradas em memoria e no disco, acertos, buscas, falhas e
        quantas vezes um valor antigo foi servido porque a fonte caiu (por fonte)."""
        return cache.padrao.estatisticas()

    @app.get("/api/servicos-perto", response_model=ServicosPerto)
    def servicos_perto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Supermercados, farmacias, postos e hospitais perto do ponto (OpenStreetMap, cache de 1 dia por area)."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        return infraestrutura.servicos_ponto(la, lo)

    @app.get("/api/conta/casa")
    def casa_ver(request: Request):
        """A casa de quem esta logado (ou null). Ninguem ve a casa de outra pessoa: nao ha rota para isso."""
        u = getattr(request.state, "usuario", None)
        if not u:
            return {"casa": None}
        c = casas.con()
        try:
            return {"casa": casas.obter(c, u["id"])}
        except casas.ErroCasa as e:
            raise HTTPException(503, str(e))
        finally:
            c.close()

    def _remontar_pacote(usuario_id):
        """Casa nova ou removida muda o pacote do Modo Rua: remonta ja, sem esperar o ciclo de casas (ate 30 min)."""
        c = pacotes.con()
        try:
            tem = pacotes.obter(c, usuario_id)["configurado"]
        finally:
            c.close()
        if tem:
            pacotes.pedir_montagem()

    @app.put("/api/conta/casa")
    def casa_salvar(request: Request, nome: str = Body("Casa"), lat: float = Body(...), lon: float = Body(...)):
        u = request.state.usuario
        c = casas.con()
        try:
            casa = casas.salvar(c, u["id"], nome, lat, lon)
        except casas.ErroCasa as e:
            raise HTTPException(422, str(e))
        finally:
            c.close()
        _remontar_pacote(u["id"])
        return {"casa": casa}

    @app.delete("/api/conta/casa")
    def casa_remover(request: Request):
        c = casas.con()
        try:
            casas.remover(c, request.state.usuario["id"])
        finally:
            c.close()
        _remontar_pacote(request.state.usuario["id"])
        return {"ok": True}

    @app.get("/api/conta/modo-rua")
    def modo_rua_ver(request: Request):
        c = pacotes.con()
        try:
            r = pacotes.obter(c, request.state.usuario["id"])
        finally:
            c.close()
        projeto = config.FIREBASE_PROJETO
        return {**r, "endereco": f"https://{projeto}.web.app" if projeto and projeto.replace("-", "").isalnum() else None}

    @app.put("/api/conta/modo-rua")
    def modo_rua_configurar(request: Request, chave_publica: str = Body(...), privada: str = Body(...), sal: str = Body(...),
                            iter: int = Body(...), assinatura: Optional[str] = Body(None)):
        """Recebe a chave publica e a privada JA cifrada pelo navegador (o servidor nao conhece a senha). `assinatura`:
        a chave publica do servidor que o navegador prendeu a privada (AAD), para os pacotes saírem assinados (SNT4)."""
        c = pacotes.con()
        try:
            r = pacotes.configurar(c, request.state.usuario["id"], chave_publica, privada, sal, iter, assinatura)
        except pacotes.ErroPacote as e:
            raise HTTPException(422, str(e))
        finally:
            c.close()
        pacotes.pedir_montagem()   # pronto sem esperar o ciclo
        return r

    @app.delete("/api/conta/modo-rua")
    def modo_rua_remover(request: Request):
        c = pacotes.con()
        try:
            pacotes.remover(c, request.state.usuario["id"])
        finally:
            c.close()
        return {"ok": True}

    @app.get("/api/pacote/{id_publico}/{nome}")
    def pacote_arquivo(id_publico: str, nome: str, request: Request):
        """O pacote de uma pessoa: para ela mesma (servidor local, /crise/u/...) ou para o publicador (chave interna)."""
        if nome not in ("estado.bin", "pontos.bin", "chave.json"):
            raise HTTPException(404, "arquivo desconhecido")
        u = getattr(request.state, "usuario", None)
        if u:
            c = pacotes.con()
            try:
                if pacotes.dono(c, id_publico) != u["id"]:
                    raise HTTPException(404, "pacote não encontrado")   # nao revela se o pacote de outra pessoa existe
            finally:
                c.close()
        conteudo = pacotes.arquivo(id_publico, nome)
        if conteudo is None:
            raise HTTPException(404, "pacote ainda não montado (aguarde o próximo ciclo)")
        return Response(conteudo, media_type="application/json" if nome.endswith(".json") else "application/octet-stream")

    @app.get("/api/conta/alertas")
    def alertas_ver(request: Request):
        c = alertas.con(casas.con())
        try:
            return alertas.obter(c, request.state.usuario["id"])
        finally:
            c.close()

    @app.post("/api/conta/alertas")
    def alertas_mudar(request: Request, acao: str = Body(..., embed=True), nivel_min: Optional[int] = Body(None, embed=True)):
        """acao: ativar | desativar | trocar | minimo | teste. So os alertas da propria conta."""
        uid = request.state.usuario["id"]
        c = alertas.con(casas.con())
        try:
            if acao == "ativar":
                return alertas.ativar(c, uid, nivel_min)
            if acao == "desativar":
                return alertas.desativar(c, uid)
            info = alertas.obter(c, uid)
            if not info["topico"]:
                raise HTTPException(409, "ative os alertas primeiro")
            if acao == "trocar":
                return alertas.trocar_topico(c, uid)
            if acao == "minimo":
                try:
                    alertas.definir_minimo(c, uid, nivel_min)
                except ValueError as e:
                    raise HTTPException(422, str(e))
                return alertas.obter(c, uid)
            if acao == "teste":
                ok = alertas.enviar(info["topico"], "Sentinela · teste", "Os alertas da sua casa chegam assim.", 3, "bell",
                                    config.SENTINELA_URL or None)
                if not ok:
                    raise HTTPException(503, "não consegui falar com o ntfy agora")
                return {**info, "teste": True}
            raise HTTPException(422, "ação desconhecida")
        finally:
            c.close()

    @app.get("/api/historico", response_model=HistoricoNiveis)
    def historico_niveis(request: Request, dias: int = Query(7, ge=1, le=30)):
        """Nivel de cada card em blocos de 3 h: da casa de quem esta logado (ciclo de casas) ou, sem casa/sem login,
        do ponto padrao do .env (ciclo de 15 min)."""
        u = getattr(request.state, "usuario", None)
        if u:
            c = casas.con()
            try:
                casa = casas.obter(c, u["id"])
                if casa:
                    h = casas.historico(c, u["id"], [k for k, *_ in VETORES], dias=dias)
                    return {**h, "ponto": {"lat": casa["lat"], "lon": casa["lon"]}}
            except casas.ErroCasa:
                pass
            finally:
                c.close()
        con = banco.db()
        try:
            h = banco.historico_niveis(con, [c for c, *_ in VETORES], dias=dias)
        finally:
            con.close()
        return {**h, "ponto": {"lat": CASA_LAT, "lon": CASA_LON}}

    @app.get("/api/noticias", response_model=NoticiasCard)
    def noticias_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Noticias da sua cidade e do seu pais e sinais de crise no mundo; sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        with cache.renovando():   # card vencido volta na hora e renova em 2o plano (app/cache.py)
            return noticias.para_ponto(la, lo)

    @app.get("/api/embarcacoes", response_model=Embarcacoes)
    def embarcacoes_ao_vivo(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Embarcacoes (AIS) a ate EMB_RAIO_KM do ponto; a primeira consulta de uma area passa a assina-la."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        return embarcacoes.para_ponto(la, lo)

    @app.get("/api/aeronaves", response_model=Aeronaves)
    def aeronaves_ao_vivo(lat: float = Query(CASA_LAT, ge=-90, le=90), lon: float = Query(CASA_LON, ge=-180, le=180),
                          raio_km: float = Query(RADAR_KM, gt=0, le=RAIO_MAX_KM)):
        """Aeronaves agora (cache de 10 s) num raio do ponto; sem lat/lon usa CASA_LAT/CASA_LON."""
        try:
            return aeronaves.listar(lat, lon, raio_km)  # inclui o aeroporto mais proximo do ponto
        except Exception as e:
            log.warning("aeronaves ao vivo indisponiveis: %s", e)
            raise HTTPException(502, f"fonte ADS-B indisponível ({type(e).__name__})")

    @app.post("/api/coletar", response_model=Estado)
    def coletar():
        try:
            ok = monitor.forcar()
        except Ocupado as e:
            h = {"Retry-After": str(e.espera_s)} if e.espera_s else None
            raise HTTPException(429, str(e), headers=h)
        if not ok:
            raise HTTPException(502, "coleta falhou; veja o log do backend")
        return monitor.estado

    return app


app = create_app()
