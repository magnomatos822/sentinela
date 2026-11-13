"""API HTTP do Sentinela. Uma thread coleta em segundo plano; as rotas so leem o ultimo estado.

    uvicorn app.api:app --host 0.0.0.0 --port 8000
"""
import logging
import threading
import time
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException, Query, Response

from . import config
from . import aeronaves, avisos, backup, banco, cache, ciclo, crise, conectividade, economia, embarcacoes, infraestrutura, local, mar, noticias, lugares, observatorio, riscos, saude, tempo, tendencias
from .coletores import VETORES
from .config import (AEROPORTO, CASA_LAT, CASA_LON, INTERVALO_MIN, LAT, LON, RADAR_KM, RAIO_MAX_KM, RAIO_NM,
                     ROTULO)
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
            nome, la, lo = AEROPORTO
            radar = {**r["radar"], "centro": {"lat": CASA_LAT, "lon": CASA_LON}, "raio_km": RADAR_KM,
                     "aeroporto": {"nome": nome, "lat": la, "lon": lo}}
        setores.append({"chave": chave, "codigo": f"SEC-{i:02d}", "titulo": titulo, "nivel": r["nivel"],
                        "rotulo": ROTULO[r["nivel"]], "resumo": r["resumo"],
                        "detalhes": [{"t": d["t"], "u": d.get("u") or None} for d in r["detalhes"]],
                        "radar": radar})
    return Estado(atualizado_em=quando, geral=geral, rede=res["conectividade"]["nivel"],
                  local={"lat": LAT, "lon": LON, "raio_nm": RAIO_NM}, setores=setores)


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


def create_app(monitor=None, iniciar_laco=True, sonda=None):
    monitor = monitor or Monitor()
    sonda = sonda or conectividade.sonda

    @asynccontextmanager
    async def ciclo_de_vida(app):
        parar = threading.Event()
        if iniciar_laco:
            threading.Thread(target=monitor.laco, args=(parar,), name="coleta", daemon=True).start()
            threading.Thread(target=sonda.laco, args=(parar,), name="conectividade", daemon=True).start()
        yield
        parar.set()

    app = FastAPI(title="Sentinela Fortaleza", version="2.0", lifespan=ciclo_de_vida)
    app.state.monitor = monitor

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
        return tempo.para_ponto(la, lo, janela)

    @app.get("/api/saude-local", response_model=SaudeCard)
    def saude_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                    janela: Literal["24h", "7d"] = "24h"):
        """Qualidade do ar, polen e surtos da OMS (os do pais do usuario em destaque); sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        return saude.para_ponto(la, lo, janela)

    @app.get("/api/riscos", response_model=RiscosCard)
    def riscos_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                     janela: Literal["24h", "7d"] = "24h"):
        """Sismos, focos de incendio, rios/cheias e desastres GDACS perto do usuario; sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        return riscos.para_ponto(la, lo, janela)

    @app.get("/api/mar", response_model=MarCosta)
    def mar_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                  janela: Literal["24h", "7d"] = "24h"):
        """Mare, ondas, swell, vento costeiro, corrente e agua no ponto do usuario (so no litoral)."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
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
        return {"agora": m, **loc, "cinturao": cint or None, "espaco": sonda.espaco, "ip": sonda.ip, "historico": hist,
                "nivel": m and conectividade.nivel_conectividade(m, loc["regional"], cint or None, sonda.espaco),
                "resumo": m and conectividade.resumo(m, loc["regional"], cint or None, sonda.espaco)}

    @app.get("/api/infraestrutura", response_model=InfraCard)
    def infraestrutura_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180),
                             janela: Literal["24h", "7d"] = "24h"):
        """Energia (ONS) e agua (reservatorios da ANA) no ponto do usuario, so Brasil; sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
        return infraestrutura.para_ponto(la, lo, janela)

    @app.get("/api/economia")
    def economia_ponto(lat: Optional[float] = Query(None, ge=-90, le=90), lon: Optional[float] = Query(None, ge=-180, le=180)):
        """Economia do mundo a sua casa: FAO, cambio, safra (IBGE), Banco Central, cesta por item (IPCA) e meios de
        pagamento (maquininhas, imprensa, internet e energia); sem lat/lon usa o .env."""
        la, lo = (lat, lon) if lat is not None and lon is not None else (CASA_LAT, CASA_LON)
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
        return tendencias.para_ponto(la, lo)

    @app.get("/api/publicacao/{nome}")
    def publicacao_crise(nome: str):
        """Arquivos v2 da pagina de crise e do Modo Rua (fase T): estado.bin (muda a cada 15 min) e pontos.bin
        (semanal). Comprimidos e cifrados; conteudo igual = mesmos bytes, para o Firebase responder 304."""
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

    @app.get("/api/historico", response_model=HistoricoNiveis)
    def historico_niveis(dias: int = Query(7, ge=1, le=30)):
        """Nivel de cada card em blocos de 3 h (coleta de 15 min no ponto padrao do .env)."""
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
            r = aeronaves.listar(lat, lon, raio_km)
        except Exception as e:
            log.warning("aeronaves ao vivo indisponiveis: %s", e)
            raise HTTPException(502, f"fonte ADS-B indisponível ({type(e).__name__})")
        nome, la, lo = AEROPORTO
        return {**r, "aeroporto": {"nome": nome, "lat": la, "lon": lo}}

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
