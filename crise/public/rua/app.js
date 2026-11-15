// Modo Rua · app: abas (#agora #perto #viagem #guias #sos #ajustes), senha, GPS, bussola, vigia e acoes.
// O desenho de cada aba esta em telas.js (funcoes puras, testadas); aqui ficam os efeitos.
import { distanciaKm } from "./logica.js";
import { ARMAZEM, ID_PESSOAL, LONGE_DO_PACOTE_KM, abrirChaveV3, abrirTudo, buscarPerto, cabecalho, carregarVigia, chaveGuardada,
  entrarConta, esquecerChaves, gravar, guardarChave, ler, modoRuaDaConta, pacotesRetrato } from "./rua.js";
import { pontosDe, renderAgora, renderAjustes, renderGuias, renderPerto, renderSos } from "./telas.js";
import { montarViagem } from "./viagem-ui.js";
import { planejarTravessia } from "./travessia.js";

export const ABAS = ["agora", "perto", "viagem", "guias", "sos", "ajustes"];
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
  const nav = doc.getElementById("abas"), sos = doc.getElementById("bt-sos"), casca = doc.getElementById("app"), usuario = doc.getElementById("usuario");
  const estado = { r: null, vigia: null, vigiaErro: null, pos: null, precisao: null, direcao: null, online: navigator.onLine,
    perto: ler(ARMAZEM.perto), casaPropria: ler(ARMAZEM.casa), contatos: ler(ARMAZEM.contatos) || [], tema: ler(ARMAZEM.tema) || "auto",
    seguro: ler(ARMAZEM.seguro), travessia: ler(ARMAZEM.travessia), filtro: "todos", aberto: null, guia: null, lembrada: false, agora: Date.now() };
  aplicarTema(estado.tema, doc);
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

  // redesenho automatico (GPS, relogio) nao apaga o que esta sendo digitado; acoes do usuario forcam
  const digitando = () => doc.activeElement && ["INPUT", "TEXTAREA"].includes(doc.activeElement.tagName) && raiz.contains(doc.activeElement);
  const desenhar = (forcar = false) => {
    if (!estado.r || (!forcar && digitando())) return;
    estado.agora = Date.now();
    const aba = abaDoHash(location.hash);
    for (const b of doc.querySelectorAll("#app [data-aba]")) b.setAttribute("aria-current", b.dataset.aba === aba ? "page" : "false");
    sos.hidden = aba === "sos";
    if (aba === "viagem") {
      if (!viagem || !raiz.contains(viagem.raiz)) { raiz.textContent = ""; const div = doc.createElement("div"); raiz.appendChild(div); viagem = { raiz: div, ...montarViagem(div, estado) }; }
      else viagem.desenhar();
      return;
    }
    viagem = null;
    ({ agora: renderAgora, perto: renderPerto, guias: renderGuias, sos: renderSos, ajustes: renderAjustes })[aba](estado, raiz);
  };
  const irPara = (aba) => { trocarAba(aba); estado.guia = null; window.scrollTo(0, 0); desenhar(true); };

  // --- senha e dados -----------------------------------------------------------------------------------------
  const carregarPacote = async () => { pacote = await pacotesRetrato(globalThis.fetch, u); };
  if (u) {
    try { await carregarPacote(); } catch { msg.textContent = "Não consegui baixar os dados (sem internet e nada guardado neste aparelho)."; }
  }
  const atualizarVigia = async () => {
    if (!chave) return;
    const url = estado.r && estado.r.rua && estado.r.rua.vigia_url;
    const r = await carregarVigia(url, chave);
    estado.vigia = r.vigia; estado.vigiaErro = r.erro;
    desenhar();
  };
  const mostrar = () => {
    entrada.hidden = true; casca.hidden = false;
    const conta = estado.r && estado.r.usuario;
    if (usuario) usuario.textContent = conta ? `Usuário: ${conta.login}` : (u ? `Pacote: ${u}` : "");
    desenhar(true); atualizarVigia();
  };
  if (pacote) {
    const guardada = await chaveGuardada(idChave());
    if (guardada) {
      try { estado.r = await abrirTudo(pacote, guardada); chave = guardada; estado.lembrada = true; } catch { /* senha trocada: pede de novo */ }
    }
  }
  if (estado.r) mostrar();
  entrada.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    msg.textContent = "Abrindo…";
    try {
      const senha = doc.getElementById("senha").value;
      if (senha.length < 10) {
        msg.textContent = "A senha da conta precisa ter pelo menos 10 caracteres.";
        return;
      }
      if (exigeLogin) {
        await entrarConta(login.value, senha);
        u = (await modoRuaDaConta()).id_publico;
        gravar(ARMAZEM.u, u);
        exigeLogin = false;
        login.hidden = true;
        await carregarPacote();
      }
      if (!pacote || !u) throw new Error("pacote pessoal indisponível");
      chave = await abrirChaveV3(pacote.chave, senha);
      estado.r = await abrirTudo(pacote, chave);
      if (doc.getElementById("lembrar").checked) { await guardarChave(idChave(), chave); estado.lembrada = true; }
      doc.getElementById("senha").value = "";
      msg.textContent = "";
      mostrar();
    } catch { msg.textContent = "Senha errada ou dados corrompidos."; }
  });

  // --- GPS (baixa precisao, leitura reaproveitada por 1 min: economia de bateria) ----------------------------
  let ultimaBusca = 0;
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition((p) => {
      estado.pos = { lat: p.coords.latitude, lon: p.coords.longitude };
      estado.precisao = p.coords.accuracy;
      const casa = estado.casaPropria || (estado.r && estado.r.rua && estado.r.rua.casa);
      const longe = casa && distanciaKm(estado.pos, casa) > LONGE_DO_PACOTE_KM;
      if (longe && navigator.onLine && Date.now() - ultimaBusca > 15 * 60000) {
        ultimaBusca = Date.now();
        buscarPerto(estado.pos).then((l) => { estado.perto = l; gravar(ARMAZEM.perto, l); desenhar(); }).catch(() => {});
      } else if (!longe) estado.perto = null;
      desenhar();
    }, () => desenhar(), { enableHighAccuracy: false, maximumAge: 60000, timeout: 30000 });
  }
  const bussola = (ev) => {
    const h = typeof ev.webkitCompassHeading === "number" ? ev.webkitCompassHeading : ev.absolute && ev.alpha != null ? 360 - ev.alpha : null;
    if (h == null) return;
    const antes = estado.direcao;
    estado.direcao = h;
    if (antes == null || Math.abs(antes - h) > 8) desenhar();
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
    else if (acao === "filtro") { estado.filtro = valor; estado.aberto = null; desenhar(true); }
    else if (acao === "abrir-ponto") { estado.aberto = estado.aberto === valor ? null : valor; desenhar(true); }
    else if (acao === "seguro") {
      const p = pontosDe(estado).find((x) => `${x.tipo}:${x.lat.toFixed(4)},${x.lon.toFixed(4)}` === valor);
      if (p) {
        estado.seguro = p; estado.travessia = null;
        gravar(ARMAZEM.seguro, p); gravar(ARMAZEM.travessia, null);
        estado.aberto = null; irPara("agora");
      }
    }
    else if (acao === "limpar-seguro") { estado.seguro = null; gravar(ARMAZEM.seguro, null); desenhar(true); }
    else if (acao === "conferir-travessia" && estado.pos && estado.seguro && !estado.travessia) {
      alvo.disabled = true;
      try {
        estado.travessia = await planejarTravessia(estado.pos, estado.seguro, Date.now(), (texto) => { alvo.textContent = texto; });
        gravar(ARMAZEM.travessia, estado.travessia);
      } catch { estado.travessia = { erro: "Não foi possível conferir o trajeto agora.", criado: Date.now() }; }
      desenhar(true);
    }
    else if (acao === "apagar-travessia") { estado.travessia = null; gravar(ARMAZEM.travessia, null); desenhar(true); }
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
      try {
        if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function"
          && (await DeviceOrientationEvent.requestPermission()) !== "granted") return;
      } catch { return; }
      window.addEventListener("deviceorientationabsolute", bussola);
      window.addEventListener("deviceorientation", bussola);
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
  window.addEventListener("online", () => { estado.online = true; desenhar(); atualizarVigia(); });
  window.addEventListener("offline", () => { estado.online = false; desenhar(); });
  setInterval(() => desenhar(), 30000);   // contagem do por do sol
  setInterval(atualizarVigia, 10 * 60000);
}
