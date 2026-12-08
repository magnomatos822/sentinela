// Modo Rua · app: abas (#agora #perto #viagem #guias #sos #ajustes), senha, GPS, bussola, vigia e acoes.
// O desenho de cada aba esta em telas.js (funcoes puras, testadas); aqui ficam os efeitos.
import { aceitarLeitura, ajustesContexto, apoiosCobrem, contexto, direcaoDoQuaternion, direcaoDoSensor, direcaoPeloGps, distanciaKm, mediaCircular,
  precisaConsultarPais, velocidadeDerivada } from "./logica.js";
import { FICHAS } from "./cenarios.js";
import { limparFeito } from "./adiante.js";
import { apagarMapa, avisoRede, baixarMapa, lerMeta, planoDaArea } from "./mapa-offline.js";
import { anoDecimal, declinacao } from "./wmm.js";
import { ARMAZEM, ErroAssinatura, ID_PESSOAL, LONGE_DO_PACOTE_KM, MSG_ASSINATURA, abrirChaveV4, abrirTudo, assinaturaExigida, assinaturaFixada, fixarAssinatura, buscarAcesso, buscarPais, buscarPerto, cabecalho, juntarPontos, carregarVigia, chaveGuardada,
  chaveEmSessao, chaveLembrada, entrarConta, esquecerChaves, falhaPacote, gravar, guardarChave, ler, marcarChaveLembrada,
  marcarChaveSessao, modoRuaDaConta, pacotesRetrato } from "./rua.js";
import { pontosDe, renderAgora, renderAjustes, renderGuias, renderPerto, renderSos, situacao } from "./telas.js";
import { montarViagem, planejarCaminho } from "./viagem-ui.js";

export const ABAS = ["agora", "perto", "viagem", "guias", "sos", "ajustes"];
export const RECARREGAR_PACOTE_MS = 5 * 60000;   // o pacote sai a cada 15 min; 5 min = no maximo ~5 min de atraso

/** Mesmo conteudo? (ArrayBuffer do v2/v3 ou objeto do retrato v1; null = ausente). */
export function mesmosBytes(a, b) {
  if (a == null || b == null) return a == b;
  if (a instanceof ArrayBuffer && b instanceof ArrayBuffer) {
    if (a.byteLength !== b.byteLength) return false;
    const x = new Uint8Array(a), y = new Uint8Array(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}
export const abaDoHash = (h) => { const a = String(h || "").replace(/^#/, ""); return ABAS.includes(a) ? a : "agora"; };

/** Para onde o "‹" do cabecalho leva: no servidor de casa (/crise/rua/) ha o painel; no Firebase (/rua/), o retrato. */
export function destinoVoltar(caminho) {
  return String(caminho || "").startsWith("/crise/") ? { href: "/", texto: "‹ Painel" } : { href: "../index.html", texto: "‹ Retrato" };
}

/** Troca de aba sem empilhar historico: um "voltar" do navegador sai do Modo Rua. */
export function trocarAba(aba, hist = history, loc = location) {
  const alvo = ABAS.includes(aba) ? aba : "agora";
  hist.replaceState(hist.state, "", `${loc.pathname}${loc.search}#${alvo}`);
  return alvo;
}

/** Tema: "auto" segue o celular; "claro"/"escuro" fixam (atributo data-tema no <html>). */
export function aplicarTema(tema, doc = document) {
  if (tema === "claro" || tema === "escuro") doc.documentElement.dataset.tema = tema;
  else delete doc.documentElement.dataset.tema;
}

/** Pacote pessoal (U4): ?u=<id> no link do painel fica guardado no aparelho e sai do endereco. */
export function idPessoal(loc = location, hist = history) {
  const q = new URLSearchParams(loc.search).get("u");
  if (q && ID_PESSOAL.test(q)) {
    gravar(ARMAZEM.u, q);
    hist.replaceState(hist.state, "", `${loc.pathname}${loc.hash}`);
    return q;
  }
  const g = ler(ARMAZEM.u);
  return g && ID_PESSOAL.test(g) ? g : null;
}

export async function iniciar(doc = document) {
  const raiz = doc.getElementById("tela"), entrada = doc.getElementById("entrar"), msg = doc.getElementById("msg");
  const login = doc.getElementById("login"), instrucoes = doc.getElementById("instrucoes");
  const casca = doc.getElementById("app"), usuario = doc.getElementById("usuario");
  for (const k of ["rua-seguro", "rua-travessia"]) gravar(k, null);   // travessia removida (fase 3): limpa o que ficou
  const navegacaoSalva = ler(ARMAZEM.navegacao);
  const navegacao = navegacaoSalva && navegacaoSalva.destino ? { ...navegacaoSalva, modo: null, rota: null, carregando: false, erro: null }
    : navegacaoSalva ? { destino: navegacaoSalva, modo: null, rota: null, carregando: false, erro: null } : null;
  const estado = { r: null, vigia: null, vigiaErro: null, pos: null, posT: null, precisao: null, direcao: null, direcaoT: null, bussolaFonte: null, online: navigator.onLine,
    perto: ler(ARMAZEM.perto), pertoEm: ler(ARMAZEM.pertoEm), paisAqui: ler(ARMAZEM.pais), casaPropria: ler(ARMAZEM.casa), contatos: ler(ARMAZEM.contatos) || [], tema: ler(ARMAZEM.tema) || "auto",
    navegacao, acesso: ler(ARMAZEM.acesso), filtro: null, aberto: null, guia: null, lembrada: false, agora: Date.now(),
    velocidade: null, velocidadeT: null, gpsPreciso: null, declinacao: null, feito: limparFeito(ler(ARMAZEM.feito)),
    mapa: { meta: lerMeta(), baixando: null, erro: null },
    ctx: null, ctxAnt: null, ctxServ1: 0, ctxServ3: 0, ctxConf: 0 };
  aplicarTema(estado.tema, doc);
  // voz do modo dirigindo (etapa 3): frases curtas em pt-BR; cancela a anterior para nao enfileirar manobra velha
  estado.falar = (texto) => {
    if (!("speechSynthesis" in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = "pt-BR";
    speechSynthesis.speak(u);
  };
  const destino = destinoVoltar(location.pathname);
  for (const a of doc.querySelectorAll("[data-voltar]")) {
    a.href = destino.href; a.textContent = destino.texto;
    a.addEventListener("click", (ev) => {
      if (history.length > 1) { ev.preventDefault(); history.back(); }
    });
  }
  let pacote = null, chave = null, viagem = null, u = idPessoal(), exigeLogin = false;
  if (!u && location.pathname.startsWith("/crise/")) {
    try { u = (await modoRuaDaConta()).id_publico; gravar(ARMAZEM.u, u); }
    catch (x) {
      if (x && x.status === 401) {
        exigeLogin = true;
        if (login) login.hidden = false;
        if (instrucoes) instrucoes.textContent = "Entre com sua conta. A mesma senha abre o seu Modo Rua.";
      } else if (instrucoes) instrucoes.textContent = "Ative o Modo Rua no painel antes de abrir esta página.";
    }
  }
  estado.pessoal = !!u;
  const idChave = () => (u ? `u:${u}` : cabecalho(pacote.estado).sal);   // chave lembrada: por pacote pessoal ou pelo sal

  // sem pacote pessoal e sem login possivel (pagina publica no Firebase): o formulario de senha nao abriria nada;
  // melhor dizer de onde vem o link pessoal (?u=…) do que recusar a senha certa com "senha errada"
  const mostrarLogin = (texto) => {
    exigeLogin = true;
    if (login) login.hidden = false;
    if (instrucoes) instrucoes.textContent = texto;
  };
  if (!u && !exigeLogin) {
    if (instrucoes) instrucoes.textContent = "Este aparelho ainda não tem um Modo Rua pessoal.";
    msg.textContent = location.pathname.startsWith("/crise/")
      ? "Ative o Modo Rua no painel (página Modo Rua, com a senha da sua conta) e abra esta página de novo."
      : "Abra o link com ?u=… que aparece na página Modo Rua do painel; nele a senha da conta abre os seus dados.";
    const campo = doc.getElementById("senha"), abrir = entrada && entrada.querySelector("button[type=submit]"),
      lembrar = entrada && entrada.querySelector(".lembrar");
    if (campo) { campo.hidden = true; campo.required = false; }
    if (abrir) abrir.hidden = true;
    if (lembrar) lembrar.hidden = true;
  }

  // redesenho automatico (GPS, relogio) nao apaga o que esta sendo digitado; acoes do usuario forcam
  const digitando = () => doc.activeElement && ["INPUT", "TEXTAREA"].includes(doc.activeElement.tagName) && raiz.contains(doc.activeElement);
  const desenhar = (forcar = false) => {
    if (!estado.r || (!forcar && digitando())) return;
    estado.agora = Date.now();
    const aba = abaDoHash(location.hash);
    for (const b of doc.querySelectorAll("#app [data-aba]")) b.setAttribute("aria-current", b.dataset.aba === aba ? "page" : "false");
    if (estado.gpsPreciso) estado.gpsPreciso(aba === "viagem");
    if (aba === "viagem") {
      if (!viagem || !raiz.contains(viagem.raiz)) { raiz.textContent = ""; const div = doc.createElement("div"); raiz.appendChild(div); viagem = { raiz: div, ...montarViagem(div, estado) }; }
      else viagem.desenhar();
      return;
    }
    viagem = null;
    doc.body.classList.remove("dirigindo-ativo");   // fora da Viagem (ex.: SOS) cabecalho e abas voltam
    ({ agora: renderAgora, perto: renderPerto, guias: renderGuias, sos: renderSos, ajustes: renderAjustes })[aba](estado, raiz);
  };
  const irPara = (aba) => { trocarAba(aba); estado.guia = null; window.scrollTo(0, 0); desenhar(true); };

  // --- senha e dados -----------------------------------------------------------------------------------------
  const carregarPacote = async () => { pacote = await pacotesRetrato(globalThis.fetch, u); };
  if (u) {
    try { await carregarPacote(); }
    catch (e) {
      const f = falhaPacote(e, u);
      msg.textContent = f.msg;
      // sessao expirada no servidor local: mostra o login em vez de recusar a senha certa para sempre
      if (f.login && location.pathname.startsWith("/crise/")) mostrarLogin("Entre com sua conta. A mesma senha abre o seu Modo Rua.");
    }
  }
  const atualizarVigia = async () => {
    if (!chave) return;
    const url = estado.r && estado.r.rua && estado.r.rua.vigia_url;
    const r = await carregarVigia(url, chave);
    estado.vigia = r.vigia; estado.vigiaErro = r.erro;
    desenhar();
  };
  // pacote da casa com o app aberto: antes so era lido ao abrir a pagina (os .bin ficam fora do manifesto, entao a
  // atualizacao do app nao recarrega). Revalida a cada 5 min, ao voltar para a frente e ao voltar a rede: 304 sem corpo
  // quando nada mudou; sem rede o service worker devolve a copia guardada (bytes iguais = nada a fazer).
  let recarregando = false;
  const recarregarPacote = async () => {
    if (!chave || !pacote || recarregando || globalThis.RETRATO) return;
    recarregando = true;
    try {
      const novo = await pacotesRetrato(globalThis.fetch, u);
      if (!mesmosBytes(novo.estado, pacote.estado) || !mesmosBytes(novo.pontos, pacote.pontos)) {
        estado.r = await abrirTudo(novo, chave, undefined, assinaturaExigida(u, novo.chave));   // senha trocada ou sem assinatura: fica com o que tem
        pacote = novo;
        desenhar();
      }
    } catch { /* sem rede ou servidor fora: segue com o pacote atual */ }
    recarregando = false;
  };
  const mostrar = () => {
    entrada.hidden = true; casca.hidden = false;
    const conta = estado.r && estado.r.usuario;
    if (usuario) usuario.textContent = conta ? conta.login : (u ? `pacote ${u}` : "");
    desenhar(true); atualizarVigia();
  };
  if (pacote) {
    const id = idChave();
    const guardada = (chaveEmSessao(id) || chaveLembrada(id)) ? await chaveGuardada(id) : null;
    if (guardada) {
      const exigida = assinaturaExigida(u, pacote.chave);
      try {
        estado.r = await abrirTudo(pacote, guardada, undefined, exigida);
        chave = guardada; estado.lembrada = true;
        fixarAssinatura(u, exigida);
      } catch (e) { if (e instanceof ErroAssinatura) msg.textContent = MSG_ASSINATURA; /* senao senha trocada: pede de novo */ }
    }
  }
  if (estado.r) mostrar();
  entrada.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    msg.textContent = "Abrindo…";
    const senha = doc.getElementById("senha").value;
    if (senha.length < 10) {
      msg.textContent = "A senha da conta precisa ter pelo menos 10 caracteres.";
      return;
    }
    if (exigeLogin) {
      try {
        await entrarConta(login.value, senha);
        u = (await modoRuaDaConta()).id_publico;
      } catch (e) { msg.textContent = (e && e.message) || "Não consegui entrar com a conta."; return; }
      gravar(ARMAZEM.u, u);
      exigeLogin = false;
      login.hidden = true;
    }
    if (!pacote && u) {   // download anterior falhou: tenta de novo antes de culpar a senha
      try { await carregarPacote(); } catch (e) { msg.textContent = falhaPacote(e, u).msg; return; }
    }
    if (!pacote || !u) { msg.textContent = falhaPacote(null, u).msg; return; }
    let aberta;
    try {
      aberta = await abrirChaveV4(pacote.chave, senha);
      estado.r = await abrirTudo(pacote, aberta.privada, undefined, aberta.assinatura || assinaturaFixada(u));
    } catch (e) { msg.textContent = e instanceof ErroAssinatura ? MSG_ASSINATURA : "Senha errada ou dados corrompidos."; return; }
    chave = aberta.privada;
    fixarAssinatura(u, aberta.assinatura);   // conferida com a senha: troca a fixada (servidor reinstalado, painel renovou)
    await guardarChave(idChave(), chave);
    if (doc.getElementById("lembrar").checked) { marcarChaveLembrada(idChave()); estado.lembrada = true; }
    else marcarChaveSessao(idChave());
    doc.getElementById("senha").value = "";
    msg.textContent = "";
    mostrar();
  });

  // --- GPS (baixa precisao, leitura reaproveitada por 1 min: economia de bateria) ----------------------------
  // sem bussola, o rumo vem do GPS a cada leitura em movimento e expira parado (antes ficava preso na 1a leitura)
  const rumoGps = (coords, t) => {
    const r = direcaoPeloGps({ direcao: estado.direcao, fonte: estado.bussolaFonte, t: estado.direcaoT }, coords, t);
    estado.direcao = r.direcao; estado.bussolaFonte = r.fonte; estado.direcaoT = r.t;
  };
  let ultimaBusca = 0, ultimaPais = 0;
  let anterior = null;   // ultima leitura, para a velocidade quando o aparelho nao informa
  const aoPosicao = (p) => {
      const t = p.timestamp || Date.now();
      const leitura = { lat: p.coords.latitude, lon: p.coords.longitude, t, precisao: p.coords.accuracy };
      if (!aceitarLeitura(anterior, leitura)) return;   // fora de ordem ou muito pior que uma boa recente (dois vigias)
      estado.pos = { lat: leitura.lat, lon: leitura.lon };
      estado.precisao = leitura.precisao;
      const vel = typeof p.coords.speed === "number" && p.coords.speed >= 0 ? p.coords.speed * 3.6 : velocidadeDerivada(anterior, leitura);
      if (vel != null) { estado.velocidade = vel; estado.velocidadeT = t; }   // sem velocidade confiavel, a antiga expira (30 s)
      anterior = leitura;
      estado.posT = t;   // hora da leitura: o SMS diz de quando e a posicao
      rumoGps(p.coords, t);
      const casa = estado.casaPropria || (estado.r && estado.r.rua && estado.r.rua.casa);
      // longe da casa (fora do pacote) ou no rural: busca pontos com a caixa e o intervalo do contexto (rural 10 km / 60 min);
      // no rural perto da casa, completa o pacote em vez de trocar. No rural, tambem o acesso pavimentado mais proximo.
      const longe = casa && distanciaKm(estado.pos, casa) > LONGE_DO_PACOTE_KM;
      const aj = ajustesContexto(estado.ctx);
      if ((longe || aj.rural) && navigator.onLine && Date.now() - ultimaBusca > aj.cacheMin * 60000) {
        ultimaBusca = Date.now();
        const pacote = (estado.r && estado.r.rua && estado.r.rua.pontos && estado.r.rua.pontos.lista) || [];
        const centro = { lat: Number(estado.pos.lat.toFixed(2)), lon: Number(estado.pos.lon.toFixed(2)), km: aj.caixaKm };   // a caixa da busca
        buscarPerto(estado.pos, undefined, aj.caixaKm).then((l) => {
          estado.perto = longe ? l : juntarPontos(pacote, l); gravar(ARMAZEM.perto, estado.perto);
          estado.pertoEm = centro; gravar(ARMAZEM.pertoEm, centro);   // que lugar essa busca cobre (contexto sem dados != rural)
          desenhar();
        }).catch(() => {});
        if (aj.rural) buscarAcesso(estado.pos).then((a) => { estado.acesso = a; gravar(ARMAZEM.acesso, a); desenhar(); }).catch(() => {});
      } else if (!longe && !aj.rural) estado.perto = null;
      // pais onde esta (telefones de emergencia do SOS): consulta ao andar > 20 km; falha espera 10 min
      if (navigator.onLine && precisaConsultarPais(estado.paisAqui, estado.pos) && Date.now() - ultimaPais > 10 * 60000) {
        ultimaPais = Date.now();
        buscarPais(estado.pos).then((p) => { if (p) { estado.paisAqui = p; gravar(ARMAZEM.pais, p); desenhar(); } }).catch(() => {});
      }
      // contexto urbano/rural: reclassifica com os apoios do aparelho; so muda apos 2 leituras seguidas no novo (debounce, evita piscar)
      const cobre = apoiosCobrem(estado.pos, { casa, pacoteKm: LONGE_DO_PACOTE_KM, pertoEm: estado.pertoEm,
        pacoteTemPontos: !!(estado.r && estado.r.rua && estado.r.rua.pontos && (estado.r.rua.pontos.lista || []).length) });
      const c = contexto(estado.pos, pontosDe(estado), estado.ctxAnt, cobre);
      if (c.ctx !== estado.ctxAnt) { estado.ctxConf++; estado.ctxPendente = c.ctx; } else { estado.ctxConf = 0; estado.ctxPendente = null; }
      if (estado.ctxConf >= 2 && estado.ctxPendente) { estado.ctxAnt = estado.ctx; estado.ctx = estado.ctxPendente; estado.ctxConf = 0; }
      else if (estado.ctx === null) { estado.ctx = c.ctx; estado.ctxAnt = c.ctx; }   // primeira classificacao imediata
      estado.ctxServ1 = c.serv1; estado.ctxServ3 = c.serv3;
      desenhar();
  };
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition(aoPosicao, () => desenhar(), { enableHighAccuracy: false, maximumAge: 60000, timeout: 30000 });
    // GPS preciso (leitura de ate 1 s) so com a aba Viagem aberta: dirigindo, leitura de 1 min atras = 1 km de atraso
    let vigiaPreciso = null;
    estado.gpsPreciso = (ligar) => {
      if (ligar && vigiaPreciso == null) {
        vigiaPreciso = navigator.geolocation.watchPosition(aoPosicao, () => {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 });
      } else if (!ligar && vigiaPreciso != null) { navigator.geolocation.clearWatch(vigiaPreciso); vigiaPreciso = null; }
    };
    estado.gpsPreciso(abaDoHash(location.hash) === "viagem");
  }
  const amostrasBussola = [];
  let ultimaBussolaEvento = 0;
  let bussolaRegistrada = false;
  let testeSensor = null;
  let recebeuAbsoluto = false;
  let sensorAbsoluto = null;
  const atualizarBussola = (hMag, fonte) => {
    if (hMag == null) return;
    // bussola = norte magnetico; rumos = norte verdadeiro: soma a declinacao local (WMM). Sem posicao, usa a casa.
    const ref = estado.pos || estado.casaPropria || (estado.r && estado.r.rua && estado.r.rua.casa);
    estado.declinacao = ref ? declinacao(ref.lat, ref.lon, anoDecimal(Date.now())) : null;
    const h = (hMag + (estado.declinacao || 0) + 360) % 360;
    amostrasBussola.push(h);
    if (amostrasBussola.length > 7) amostrasBussola.shift();
    const antes = estado.direcao;
    estado.direcao = mediaCircular(amostrasBussola);
    estado.bussolaFonte = fonte;
    estado.bussolaAtiva = true;
    estado.bussolaErro = null;
    const delta = antes == null ? Infinity : Math.abs(((estado.direcao - antes + 540) % 360) - 180);
    if (delta > 1) desenhar();
  };
  const bussola = (ev, absoluto = false) => {
    const ios = typeof ev.webkitCompassHeading === "number";
    if (!ios && recebeuAbsoluto && !absoluto) return;
    if (absoluto && !recebeuAbsoluto) amostrasBussola.length = 0;
    if (absoluto) recebeuAbsoluto = true;
    if (Date.now() - ultimaBussolaEvento < 40) return;
    ultimaBussolaEvento = Date.now();
    const orientacao = Number(screen.orientation?.angle ?? window.orientation ?? 0) || 0;
    atualizarBussola(direcaoDoSensor(ev, orientacao), ios ? "iPhone" : absoluto || ev.absolute ? "sensor absoluto" : "sensor relativo");
  };
  const ativarBussola = async () => {
    try {
      if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
        const permissao = await DeviceOrientationEvent.requestPermission();
        if (permissao === "denied") {
          estado.bussolaErro = "Permissão para os sensores foi recusada.";
          desenhar(true);
          return;
        }
      }
    } catch {
      estado.bussolaErro = "O navegador não liberou os sensores deste aparelho.";
      desenhar(true);
      return;
    }
    if (!bussolaRegistrada) {
      amostrasBussola.length = 0;
      recebeuAbsoluto = false;
      window.addEventListener("deviceorientationabsolute", (ev) => bussola(ev, true), { passive: true });
      window.addEventListener("deviceorientation", (ev) => bussola(ev, false), { passive: true });
      const Sensor = window.AbsoluteOrientationSensor;
      if (typeof Sensor === "function") {
        try {
          sensorAbsoluto = new Sensor({ frequency: 30, referenceFrame: "screen" });   // "screen": ja compensa a tela girada
          sensorAbsoluto.addEventListener("reading", () => {
            const h = direcaoDoQuaternion(sensorAbsoluto.quaternion);
            if (h != null) {
              recebeuAbsoluto = true;
              atualizarBussola(h, "sensor absoluto");
            }
          });
          sensorAbsoluto.addEventListener("error", () => { sensorAbsoluto = null; });
          sensorAbsoluto.start();
        } catch { sensorAbsoluto = null; }
      }
      bussolaRegistrada = true;
    }
    estado.bussolaAtiva = true;
    estado.bussolaErro = null;
    if (testeSensor) clearTimeout(testeSensor);
    testeSensor = setTimeout(() => {
      if (estado.direcao == null) {
        estado.bussolaErro = "Nenhuma leitura chegou do sensor. Confira a permissão e movimente o telefone lentamente.";
        desenhar(true);
      }
    }, 3000);
    desenhar(true);
  };

  // --- caminho unico (fase 3): Ir do plano, ponto da aba Perto ----------------------------------------------
  // Na hora abre a bussola (so GPS e sensores: funciona sem internet). Com internet, planeja o caminho pelas ruas com o
  // motor da aba Viagem (rota, tempo e avisos no trajeto, escuro, apoios), no modo do contexto (rural = carro), leva a
  // crise junto e abre o painel "A caminho". Se a pessoa saiu da bussola enquanto calculava, nao a arrasta.
  const iniciarCaminho = async (destino, modoPedido = null) => {
    const nav = { destino, modo: null, planejando: false, erro: null, aviso: null };
    estado.navegacao = nav;
    gravar(ARMAZEM.navegacao, { destino });
    if (abaDoHash(location.hash) !== "perto") irPara("perto"); else desenhar(true);
    ativarBussola();
    if (!estado.pos || !navigator.onLine) return;
    const modo = modoPedido || (ajustesContexto(estado.ctx).rural ? "veiculo" : "a_pe");
    const p = situacao(estado).cen.principal;
    const f = p && FICHAS[p.tipo];
    const crise = f ? { tipo: p.tipo, nivel: p.nivel, titulo: f.titulo, acao: f.acao, preferidos: f.preferidos } : null;
    nav.modo = modo; nav.planejando = true; desenhar(true);
    try {
      await planejarCaminho(estado.pos, { nome: destino.nome || (destino.tipo === "casa" ? "Casa" : "Destino"), tipo: destino.tipo || null,
        lat: destino.lat, lon: destino.lon },   // tipo "casa": o servico de rotas recebe 3 casas (marcarPrivado)
        modo, crise, (texto) => { nav.aviso = texto; if (estado.navegacao === nav) desenhar(true); }, estado.r);
      if (estado.navegacao !== nav) return;
      estado.navegacao = null; gravar(ARMAZEM.navegacao, null);
      irPara("viagem");
    } catch {
      nav.planejando = false; nav.erro = "Não foi possível calcular o caminho pelas ruas agora: siga a seta da bússola.";
      if (estado.navegacao === nav) desenhar(true);
    }
  };

  // --- acoes (delegadas: as telas so marcam data-acao) -------------------------------------------------------
  doc.addEventListener("click", async (ev) => {
    // abas, SOS e ajustes: troca sem empilhar historico (links continuam com href, para abrir/salvar o endereco)
    const aba = ev.target.closest && ev.target.closest("a[data-aba], a#bt-sos");
    if (aba && casca.contains(aba) && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
      ev.preventDefault();
      irPara(aba.dataset.aba || "sos");
      return;
    }
    const alvo = ev.target.closest && ev.target.closest("[data-acao]");
    if (!alvo || !casca.contains(alvo)) return;
    const { acao, valor } = alvo.dataset;
    if (acao === "ir-perto") irPara("perto");
    else if (acao === "ir-ajustes") irPara("ajustes");
    else if (acao === "mapa-baixar") {
      // regra R4b: nunca sozinho; sempre pergunta, com o tamanho, e avisa em dados moveis/economia de dados
      const casa = estado.casaPropria || (estado.r && estado.r.rua && estado.r.rua.casa);
      if (!casa || estado.mapa.baixando) return;
      const plano = planoDaArea(casa);
      const aviso = avisoRede();
      if (!window.confirm(`${aviso ? `${aviso} ` : ""}Baixar o mapa da área da casa (~${plano.estimativaMB} MB, ${plano.pecas.length} peças)?`)) return;
      const ctl = new AbortController();
      estado.mapaCtl = ctl;
      estado.mapa = { ...estado.mapa, baixando: { feitas: 0, total: plano.pecas.length, bytes: 0 }, erro: null };
      desenhar(true);
      let ultimo = 0;
      try {
        const meta = await baixarMapa(casa, { sinal: ctl.signal, progresso: (pr) => {
          estado.mapa.baixando = pr;
          if (Date.now() - ultimo > 400) { ultimo = Date.now(); desenhar(true); }
        } });
        estado.mapa = { meta, baixando: null, erro: null };
      } catch (err) {
        estado.mapa = { meta: lerMeta(), baixando: null, erro: err && err.name === "AbortError" ? "cancelado" : (err && err.message) || "falha" };
      }
      estado.mapaCtl = null;
      desenhar(true);
    }
    else if (acao === "mapa-cancelar" && estado.mapaCtl) estado.mapaCtl.abort();
    else if (acao === "mapa-apagar") {
      if (!window.confirm("Apagar o mapa guardado neste aparelho?")) return;
      await apagarMapa();
      estado.mapa = { meta: null, baixando: null, erro: null };
      desenhar(true);
    }
    else if (acao === "feito" && valor) {
      const feito = { ...estado.feito };
      if (feito[valor]) delete feito[valor]; else feito[valor] = Date.now();
      estado.feito = feito; gravar(ARMAZEM.feito, feito); desenhar(true);
    }
    else if (acao === "filtro") { estado.filtro = valor; estado.aberto = null; desenhar(true); }
    else if (acao === "abrir-ponto") { estado.aberto = estado.aberto === valor ? null : valor; desenhar(true); }
    else if (acao === "navegar") {
      const p = pontosDe(estado).find((x) => `${x.tipo}:${x.lat.toFixed(4)},${x.lon.toFixed(4)}` === valor);
      if (p) { estado.aberto = null; await iniciarCaminho(p); }
    }
    else if (acao === "modo-navegacao" && estado.navegacao && estado.navegacao.destino) await iniciarCaminho(estado.navegacao.destino, valor);
    else if (acao === "ir-plano") {
      const [lat, lon] = String(valor).split(",").map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon)) await iniciarCaminho({ tipo: alvo.dataset.tipo, nome: alvo.dataset.nome || null, lat, lon });
    }
    else if (acao === "abrir-guia" && valor) { trocarAba("guias"); estado.guia = valor; window.scrollTo(0, 0); desenhar(true); }
    else if (acao === "navegacao-voltar") { estado.navegacao = null; gravar(ARMAZEM.navegacao, null); desenhar(true); }
    else if (acao === "guia") { estado.guia = valor; desenhar(true); }
    else if (acao === "guia-voltar") { estado.guia = null; desenhar(true); }
    else if (acao === "casa-aqui" && estado.pos) { estado.casaPropria = estado.pos; gravar(ARMAZEM.casa, estado.pos); desenhar(true); }
    else if (acao === "casa-padrao") { estado.casaPropria = null; gravar(ARMAZEM.casa, null); desenhar(true); }
    else if (acao === "tema") { estado.tema = valor; gravar(ARMAZEM.tema, valor === "auto" ? null : valor); aplicarTema(valor, doc); desenhar(true); }
    else if (acao === "esquecer") { await esquecerChaves(); estado.lembrada = false; desenhar(true); }
    else if (acao === "desvincular") { await esquecerChaves(); gravar(ARMAZEM.u, null); location.reload(); }
    else if (acao === "voltar" && history.length > 1) history.back();
    else if (acao === "copiar") { try { await navigator.clipboard.writeText(valor); alvo.textContent = "Copiado"; } catch { /* sem area de transferencia */ } }
    else if (acao === "bussola") {
      await ativarBussola();
    }
  });
  doc.addEventListener("submit", (ev) => {
    if (!ev.target.classList || !ev.target.classList.contains("form-contatos") || !ev.target.contatos) return;
    ev.preventDefault();
    const nums = ev.target.contatos.value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    estado.contatos = nums;
    gravar(ARMAZEM.contatos, nums.length ? nums : null);
    doc.activeElement && doc.activeElement.blur && doc.activeElement.blur();
    desenhar(true);
  });
  window.addEventListener("hashchange", () => { estado.guia = null; window.scrollTo(0, 0); desenhar(true); });
  window.addEventListener("online", () => { estado.online = true; desenhar(); atualizarVigia(); recarregarPacote(); });
  window.addEventListener("offline", () => { estado.online = false; desenhar(); });
  doc.addEventListener("visibilitychange", () => { if (doc.visibilityState === "visible") recarregarPacote(); });
  setInterval(() => { rumoGps(null, Date.now()); desenhar(); }, 30000);   // contagem do por do sol; rumo do GPS parado expira
  setInterval(atualizarVigia, 10 * 60000);
  setInterval(recarregarPacote, RECARREGAR_PACOTE_MS);
}
