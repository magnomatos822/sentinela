// Modo Rua (crise/public/rua/): o que fazer fora de casa. Le o retrato de crise cifrado (parte "rua": casa,
// diagnostico, pontos seguros), decifra no aparelho e faz as contas com o GPS e a bussola do proprio celular.
// A posicao atual nao vai para o servidor; so Overpass recebe a area arredondada (~1 km) quando voce esta longe de casa.
// Nada vindo dos dados vira HTML: tudo e textContent.
import { chegada, distanciaKm, duracao, escolherDiagnostico, guiasPara, idadeMin, linkSms, luz, pontoCardeal, pontosEssenciais, rumo, textoSms } from "./logica.js";
import { GUIAS, ORDEM } from "./guias.js";
import { abrir, baixar, cabecalho, derivar, eBinario } from "../cofre.js";

export { abrir, derivar };

// guardar o vigia (binario, ~1 KB) no localStorage, que so aceita texto
const paraTexto = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deTexto = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
const NOMES_TIPO = { policia: "Polícia", bombeiros: "Bombeiros", hospital: "Hospital", upa: "Clínica/UPA", farmacia: "Farmácia",
  posto: "Posto", estacao: "Estação", terminal: "Terminal" };
const ARMAZEM = { casa: "rua-casa", contatos: "rua-contatos", perto: "rua-perto", vigia: "rua-vigia" };
const LONGE_DO_PACOTE_KM = 13;   // o pacote cobre 15 km da casa; alem disso busca perto de voce (com rede)

// --- armazenamento local (tudo opcional: sem ele a pagina funciona) ------------------------------------------
const ler = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const gravar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

function banco() {
  return new Promise((ok, falha) => {
    const r = indexedDB.open("sentinela-rua", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("chaves");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
}
async function chaveGuardada(sal) {
  try {
    const db = await banco();
    return await new Promise((ok) => { const g = db.transaction("chaves").objectStore("chaves").get(sal); g.onsuccess = () => ok(g.result || null); g.onerror = () => ok(null); });
  } catch { return null; }
}
async function guardarChave(sal, chave) {
  try { const db = await banco(); db.transaction("chaves", "readwrite").objectStore("chaves").put(chave, sal); } catch { /* sem IndexedDB */ }
}
export async function esquecerChaves() {
  try { const db = await banco(); db.transaction("chaves", "readwrite").objectStore("chaves").clear(); } catch { /* nada */ }
}

/** Estado (v2, muda a cada 15 min) + pontos seguros (v2, semanal) aplicados sobre ele; pontos fora nao impede abrir. */
export async function abrirTudo(pacotes, chave, c = globalThis.crypto) {
  const r = await abrir(pacotes.estado, chave, c);
  if (pacotes.pontos && r.rua) {
    try { r.rua.pontos = (await abrir(pacotes.pontos, chave, c)).pontos; } catch { /* sem pontos: segue */ }
  }
  return r;
}

// --- DOM ---------------------------------------------------------------------------------------------------------
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined && texto !== null) e.textContent = String(texto);
  return e;
}
function secao(raiz, titulo, classe = "") {
  const s = el("section", `bloco ${classe}`);
  s.appendChild(el("h2", "", titulo));
  raiz.appendChild(s);
  return s;
}
const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const km = (v) => (v < 1 ? `${Math.round(v * 1000)} m` : `${v.toFixed(1).replace(".", ",")} km`);

function seta(graus, direcao) {
  const s = el("span", "seta", "↑");
  const rel = direcao == null ? graus : graus - direcao;
  s.style.transform = `rotate(${Math.round(rel)}deg)`;
  s.setAttribute("aria-hidden", "true");
  return s;
}

/** Monta a tela. `e` = {r (retrato), pos, direcao (bussola), online, agora, perto (pontos buscados perto de voce)}. */
export function render(e, raiz) {
  const { r, pos, direcao = null, online = true, agora = Date.now() } = e;
  const rua = (r && r.rua) || {};
  raiz.textContent = "";

  // 1. o que esta acontecendo: o mais novo entre a casa e o vigia na nuvem (que segue com a casa sem luz)
  const escolha = escolherDiagnostico(rua, e.vigia);
  const d = escolha.d;
  const nivelDiag = d && d.itens && d.itens.length ? Math.max(...d.itens.map((i) => i.nivel)) : 0;
  const s1 = secao(raiz, "O que está acontecendo", `n${nivelDiag}`);
  if (!d) s1.appendChild(el("p", "fraco", "Sem diagnóstico no pacote: o Sentinela da casa ainda não publicou o Modo Rua."));
  else {
    s1.appendChild(el("p", "frase", d.frase));
    const ul = el("ul");
    for (const i of d.itens || []) {
      const li = el("li", `n${i.nivel}`, i.texto + (i.t ? ` (${hora(Date.parse(i.t))})` : "") + ` · ${i.fonte}`);
      if (i.manchetes && i.manchetes.length) {
        const m = el("ul", "menor");
        for (const t of i.manchetes) m.appendChild(el("li", "", t));
        li.appendChild(m);
      }
      ul.appendChild(li);
    }
    if (ul.children.length) s1.appendChild(ul);
    if (d.fontes_fora && d.fontes_fora.length) s1.appendChild(el("p", "fraco", `Não foi possível conferir: ${d.fontes_fora.join(", ")}.`));
  }
  if (escolha.origem === "vigia") {
    const min = idadeMin(escolha.gerado, agora);
    s1.appendChild(el("p", min > 75 ? "alerta" : "fraco", `Vigia na nuvem de ${hora(Date.parse(escolha.gerado))} (há ${duracao(min)})`
      + (min > 75 ? ": o vigia também está atrasado. Estes são os últimos dados conhecidos." : "")));
  }
  if (rua.gerado) {
    const min = idadeMin(rua.gerado, agora);
    s1.appendChild(el("p", min > 60 ? "alerta" : "fraco", `Dados da casa de ${hora(Date.parse(rua.gerado))} (há ${duracao(min)})`
      + (min > 60 ? ": o Sentinela da casa parou de publicar (casa sem luz ou sem internet?)."
        + (escolha.origem === "vigia" ? " O diagnóstico acima vem do vigia na nuvem." : " Estes são os últimos dados conhecidos.") : "")));
  }
  if (e.vigiaErro) s1.appendChild(el("p", "fraco", e.vigiaErro));
  if (!online) s1.appendChild(el("p", "alerta", "Sem internet agora: usando o que está guardado neste aparelho."));

  // 2. luz
  const l = pos ? luz(pos.lat, pos.lon, agora) : (rua.casa ? luz(rua.casa.lat, rua.casa.lon, agora) : null);
  const s2 = secao(raiz, "Luz do dia", l && (!l.dia || l.porMs - agora < 3600_000) ? "n1" : "");
  if (!l) s2.appendChild(el("p", "fraco", "Sem posição para calcular o pôr do sol."));
  else if (l.dia) {
    s2.appendChild(el("p", "grande", `Escurece em ${duracao((l.porMs - agora) / 60000)}`));
    s2.appendChild(el("p", "fraco", `Pôr do sol às ${hora(l.porMs)}. Calculado no aparelho, sem internet.`));
  } else {
    s2.appendChild(el("p", "grande", `Escuro desde ${hora(l.porMs)}`));
    s2.appendChild(el("p", "fraco", `Amanhece às ${hora(l.nascerMs)}.`));
  }

  // 3. casa
  const casa = ler(ARMAZEM.casa) || rua.casa;
  const s3 = secao(raiz, "Casa");
  if (!casa) s3.appendChild(el("p", "fraco", "Casa não definida."));
  else if (!pos) s3.appendChild(el("p", "fraco", "Esperando a localização do aparelho (permita o acesso à localização)."));
  else {
    const dist = distanciaKm(pos, casa), g = rumo(pos, casa);
    const linha = el("p", "grande");
    linha.appendChild(seta(g, direcao));
    linha.appendChild(document.createTextNode(` ${km(dist)} · ${pontoCardeal(g)}`));
    s3.appendChild(linha);
    s3.appendChild(el("p", "", chegada(dist, l, agora)));
    s3.appendChild(el("p", "fraco", direcao == null ? "A seta aponta em relação ao norte (topo da tela = norte). Ative a bússola para apontar para a frente."
      : "Seta pela bússola do aparelho (±15°; metal e carros atrapalham)."));
  }
  const bts = el("div", "botoes");
  const bCasa = el("button", "", "Minha casa é aqui");
  bCasa.dataset.acao = "casa-aqui";
  bts.appendChild(bCasa);
  if (ler(ARMAZEM.casa)) { const b = el("button", "", "Voltar à casa do Sentinela"); b.dataset.acao = "casa-padrao"; bts.appendChild(b); }
  if (direcao == null) { const b = el("button", "", "Ativar bússola"); b.dataset.acao = "bussola"; bts.appendChild(b); }
  s3.appendChild(bts);

  // 4. perto de voce
  const s4 = secao(raiz, "Perto de você");
  const lista = (e.perto && e.perto.length ? e.perto : (rua.pontos && rua.pontos.lista)) || [];
  if (!pos) s4.appendChild(el("p", "fraco", "Esperando a localização."));
  else if (!lista.length) s4.appendChild(el("p", "fraco", rua.pontos && rua.pontos.pendente ? "Lista de pontos ainda sendo montada pelo Sentinela da casa." : "Nenhum ponto guardado para esta área."));
  else {
    const perto = pontosEssenciais(lista, pos, 8);
    const longe = perto.length && perto[0].km > 5;
    const ul = el("ul", "pontos");
    for (const p of perto) {
      const li = el("li");
      li.appendChild(seta(p.graus, direcao));
      li.appendChild(el("b", "", ` ${km(p.km)} `));
      li.appendChild(document.createTextNode(`${NOMES_TIPO[p.tipo] || p.tipo}${p.nome ? ` · ${p.nome}` : ""}${p.h24 ? " · 24 h" : ""}`));
      if (p.tel) { const a = el("a", "tel-mini", p.tel); a.href = `tel:${String(p.tel).replace(/[^0-9+]/g, "")}`; li.appendChild(document.createTextNode(" ")); li.appendChild(a); }
      ul.appendChild(li);
    }
    s4.appendChild(ul);
    if (longe) s4.appendChild(el("p", "alerta", "Você está fora da área guardada: os pontos podem estar longe."));
    s4.appendChild(el("p", "fraco", "OpenStreetMap: mostra onde fica, não se está aberto agora."));
  }

  // 5. avisar
  const s5 = secao(raiz, "Avisar");
  const contatos = ler(ARMAZEM.contatos) || [];
  const linhaSms = el("div", "botoes");
  for (const [tipo, rotulo] of [["bem", "Estou bem"], ["ajuda", "Preciso de ajuda"]]) {
    const a = el("a", `botao ${tipo === "ajuda" ? "perigo" : ""}`, rotulo);
    a.href = linkSms(contatos, textoSms(tipo, pos, agora));
    linhaSms.appendChild(a);
  }
  s5.appendChild(linhaSms);
  s5.appendChild(el("p", "fraco", contatos.length ? `SMS para: ${contatos.join(", ")}` : "Sem contatos salvos: o SMS abre para você escolher. Salve abaixo."));
  const form = el("form", "contatos");
  const inp = el("input");
  inp.name = "contatos"; inp.type = "tel"; inp.placeholder = "telefones separados por vírgula"; inp.value = contatos.join(", ");
  const salvar = el("button", "", "Salvar contatos");
  salvar.type = "submit";
  form.appendChild(inp); form.appendChild(salvar);
  s5.appendChild(form);
  s5.appendChild(el("p", "fraco", "Os contatos ficam só neste aparelho."));
  const ulT = el("ul", "tel");
  for (const t of (r && r.emergencia) || [{ nome: "Emergência", numero: "112" }]) {
    const li = el("li"), a = el("a", "", `${t.nome} · ${t.numero}`);
    a.href = `tel:${String(t.numero).replace(/[^0-9+]/g, "")}`;
    li.appendChild(a); ulT.appendChild(li);
  }
  s5.appendChild(ulT);

  // 6. o que fazer
  const s6 = secao(raiz, "O que fazer agora");
  const primeiro = guiasPara(d, l, agora, !online);
  for (const k of [...primeiro, ...ORDEM.filter((x) => !primeiro.includes(x))]) {
    const g = GUIAS[k];
    const det = el("details", primeiro.includes(k) ? "guia destaque" : "guia");
    if (primeiro.includes(k)) det.open = true;
    det.appendChild(el("summary", "", g.titulo));
    const ol = el("ol");
    for (const p of g.passos) ol.appendChild(el("li", "", p));
    det.appendChild(ol);
    s6.appendChild(det);
  }
}

// --- busca perto de voce (longe da casa, com rede) -------------------------------------------------------------
const TIPOS_OSM = [["policia", '["amenity"="police"]'], ["bombeiros", '["amenity"="fire_station"]'], ["hospital", '["amenity"="hospital"]'],
  ["upa", '["amenity"="clinic"]'], ["farmacia", '["amenity"="pharmacy"]'], ["posto", '["amenity"="fuel"]'],
  ["estacao", '["public_transport"="station"]'], ["terminal", '["amenity"="bus_station"]']];

export function lerOverpass(d) {
  const out = [];
  for (const x of (d && d.elements) || []) {
    const tags = x.tags || {}, c = x.center || x;
    const tipo = (TIPOS_OSM.find(([, f]) => [...f.matchAll(/"(\w+)"="(\w+)"/g)].every(([, k, v]) => tags[k] === v)) || [])[0];
    if (!tipo || typeof c.lat !== "number" || typeof c.lon !== "number") continue;
    out.push({ tipo, lat: c.lat, lon: c.lon, nome: tags.name || tags.brand || null, h24: (tags.opening_hours || "").trim() === "24/7",
      tel: tags.phone || tags["contact:phone"] || null });
  }
  return out;
}

async function buscarPerto(pos) {
  const la = pos.lat.toFixed(2), lo = pos.lon.toFixed(2);   // area (~1 km): a posicao exata nao sai do aparelho
  const dlat = 3 / 111, dlon = 3 / (111 * Math.max(0.1, Math.cos(pos.lat * Math.PI / 180)));   // caixa de ~3 km
  const caixa = [Number(la) - dlat, Number(lo) - dlon, Number(la) + dlat, Number(lo) + dlon].map((v) => v.toFixed(3)).join(",");
  const q = `[out:json][timeout:25][bbox:${caixa}];(nwr["amenity"~"^(police|fire_station|hospital|clinic|pharmacy|fuel|bus_station)$"];`
    + `nwr["public_transport"="station"];);out center tags;`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 40000);
  try {
    const r = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return lerOverpass(await r.json());
  } finally { clearTimeout(t); }
}

// --- inicio ----------------------------------------------------------------------------------------------------
/** v2 (estado.bin + pontos.bin: comprimidos, 304 quando nada mudou); sem eles, o retrato v1. */
export async function pacotesRetrato(fetch_ = globalThis.fetch) {
  if (globalThis.RETRATO) return { estado: globalThis.RETRATO, pontos: null };   // kit do pendrive (file://)
  try {
    const estado = await baixar("../", "estado.bin", fetch_);
    const pontos = await baixar("../", "pontos.bin", fetch_).catch(() => null);
    return { estado, pontos };
  } catch {
    return { estado: await baixar("../", "retrato.json", fetch_), pontos: null };
  }
}

export async function iniciar(doc = document) {
  const raiz = doc.getElementById("rua"), form = doc.getElementById("entrar"), msg = doc.getElementById("msg");
  const estado = { r: null, pos: null, direcao: null, online: navigator.onLine, perto: ler(ARMAZEM.perto) || null, vigia: null, vigiaErro: null };
  let pacote, chave = null;
  const desenhar = () => { if (estado.r) render({ ...estado, agora: Date.now() }, raiz); };

  try { pacote = await pacotesRetrato(); } catch { msg.textContent = "Não consegui baixar os dados (sem internet e nada guardado ainda)."; }
  if (pacote) {
    const guardada = await chaveGuardada(cabecalho(pacote.estado).sal);
    if (guardada) {
      try { estado.r = await abrirTudo(pacote, guardada); chave = guardada; } catch { /* senha trocada: pede de novo */ }
    }
  }
  // vigia na nuvem: mesmo sal e mesma senha = mesma chave; sem rede, a ultima copia (cifrada) guardada no aparelho
  const atualizarVigia = async () => {
    const url = estado.r && estado.r.rua && estado.r.rua.vigia_url;
    if (!chave || (!url && !ler(ARMAZEM.vigia))) return;
    let p = null;
    if (url && /^https:\/\/[a-z0-9-]+\.web\.app\/vigia\.(bin|json)$/.test(url) && navigator.onLine) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
      try {
        const resp = await fetch(url, { cache: "no-cache", signal: ctl.signal });
        if (resp.ok) {
          p = url.endsWith(".bin") ? await resp.arrayBuffer() : await resp.json();
          gravar(ARMAZEM.vigia, eBinario(p) ? { bin: paraTexto(p) } : p);
        }
      } catch { /* fora */ }
      clearTimeout(t);
    }
    if (!p) { const g = ler(ARMAZEM.vigia); p = g && g.bin ? deTexto(g.bin) : g; }
    if (!p) return;
    try { estado.vigia = await abrir(p, chave); estado.vigiaErro = null; }
    catch { estado.vigiaErro = "O vigia na nuvem usa outra senha ou outro sal (confira CRISE_SENHA e CRISE_SAL no GitHub)."; }
    desenhar();
  };
  const mostrar = () => { form.hidden = true; raiz.hidden = false; desenhar(); atualizarVigia(); };
  if (estado.r) mostrar();
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!pacote) return;
    msg.textContent = "Abrindo…";
    try {
      chave = await derivar(doc.getElementById("senha").value, pacote.estado);
      estado.r = await abrirTudo(pacote, chave);
      if (doc.getElementById("lembrar").checked) await guardarChave(cabecalho(pacote.estado).sal, chave);
      doc.getElementById("senha").value = "";
      mostrar();
    } catch { msg.textContent = "Senha errada ou dados corrompidos."; }
  });

  // GPS: baixa precisao e leitura reaproveitada por 1 min (economia de bateria)
  let ultimaBusca = 0;
  if ("geolocation" in navigator) {
    navigator.geolocation.watchPosition((p) => {
      estado.pos = { lat: p.coords.latitude, lon: p.coords.longitude };
      const casa = ler(ARMAZEM.casa) || (estado.r && estado.r.rua && estado.r.rua.casa);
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
  raiz.addEventListener("click", async (ev) => {
    const acao = ev.target && ev.target.dataset && ev.target.dataset.acao;
    if (acao === "casa-aqui" && estado.pos) { gravar(ARMAZEM.casa, estado.pos); desenhar(); }
    if (acao === "casa-padrao") { gravar(ARMAZEM.casa, null); desenhar(); }
    if (acao === "bussola") {
      try {
        if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
          if ((await DeviceOrientationEvent.requestPermission()) !== "granted") return;
        }
      } catch { return; }
      window.addEventListener("deviceorientationabsolute", bussola);
      window.addEventListener("deviceorientation", bussola);
    }
  });
  raiz.addEventListener("submit", (ev) => {
    if (ev.target && ev.target.classList.contains("contatos")) {
      ev.preventDefault();
      const nums = ev.target.contatos.value.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
      gravar(ARMAZEM.contatos, nums.length ? nums : null);
      desenhar();
    }
  });
  window.addEventListener("online", () => { estado.online = true; desenhar(); });
  window.addEventListener("offline", () => { estado.online = false; desenhar(); });
  setInterval(desenhar, 30000);   // contagem do por do sol
  setInterval(atualizarVigia, 10 * 60000);
  window.addEventListener("online", atualizarVigia);
}
