// Retrato de crise do Sentinela: baixa retrato.json (cifrado), decifra no navegador com a senha (WebCrypto,
// PBKDF2-SHA256 + AES-256-GCM, o mesmo formato de backend/app/crise.py) e mostra. Nada vindo dos dados vira HTML:
// tudo e textContent. Funciona offline depois de aberto uma vez (sw.js) e direto do pendrive (arquivo local).

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function decifrar(pacote, senha, c = globalThis.crypto) {
  if (!pacote || pacote.v !== 1 || pacote.kdf !== "PBKDF2-SHA256") throw new Error("formato desconhecido");
  const base = await c.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
  const chave = await c.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(pacote.sal), iterations: pacote.iter },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const claro = await c.subtle.decrypt({ name: "AES-GCM", iv: b64(pacote.iv) }, chave, b64(pacote.dados));
  return JSON.parse(new TextDecoder().decode(claro));
}

const NIVEL = ["VERDE", "AMARELO", "VERMELHO"];
const CLASSE = ["n0", "n1", "n2"];

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined && texto !== null) e.textContent = String(texto);
  return e;
}

function secao(raiz, titulo, nivel) {
  const s = el("section", `bloco ${nivel != null ? CLASSE[nivel] ?? "" : ""}`);
  s.appendChild(el("h2", "", titulo));
  raiz.appendChild(s);
  return s;
}

function lista(pai, itens, classe = "") {
  const ul = el("ul", classe);
  for (const i of itens) ul.appendChild(typeof i === "string" ? el("li", "", i) : i);
  pai.appendChild(ul);
  return ul;
}

const dataHora = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "?");
const num = (v, casas = 0) => (v == null ? "—" : Number(v).toFixed(casas).replace(".", ","));

export function idade(iso, agora = Date.now()) {
  const min = Math.max(0, Math.round((agora - Date.parse(iso)) / 60000));
  return min < 60 ? `há ${min} min` : min < 2880 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} dias`;
}

function falhou(s, b) {
  if (b && b.erro) { s.appendChild(el("p", "fraco", `Fonte ${b.erro} quando o retrato foi gerado.`)); return true; }
  return false;
}

/** Monta o retrato em `raiz` (so textContent). */
export function render(r, raiz, agora = Date.now()) {
  raiz.textContent = "";
  const cab = el("div", `cab ${r.geral != null ? CLASSE[r.geral] : ""}`);
  cab.appendChild(el("h1", "", r.lugar || "Sua casa"));
  cab.appendChild(el("div", "nivel", r.geral != null ? NIVEL[r.geral] : "SEM DADOS"));
  const velho = agora - Date.parse(r.gerado) > 3600_000;
  cab.appendChild(el("p", velho ? "alerta" : "fraco", `Gerado ${dataHora(r.gerado)} (${idade(r.gerado, agora)})`
    + (velho ? ": o Sentinela da casa parou de publicar; estes são os últimos dados conhecidos." : "")));
  raiz.appendChild(cab);

  const em = secao(raiz, "Telefones de emergência");
  const ulT = el("ul", "tel");
  for (const t of r.emergencia || []) {
    const li = el("li");
    const a = el("a", "", `${t.nome} · ${t.numero}`);
    a.href = `tel:${String(t.numero).replace(/[^0-9+]/g, "")}`;
    li.appendChild(a);
    ulT.appendChild(li);
  }
  em.appendChild(ulT);

  const av = r.avisos;
  if (av && !av.erro && av.ativos && av.ativos.length) {
    const s = secao(raiz, `Avisos oficiais na sua localização (${av.fonte || ""})`, 2);
    for (const a of av.ativos) {
      s.appendChild(el("p", "forte", `${a.evento} · ${a.severidade} · até ${dataHora(a.fim)}`));
      lista(s, [...(a.riscos || []), ...(a.instrucoes || [])]);
    }
  }

  const motivos = ["tempo", "saude", "riscos", "mar", "infraestrutura"].flatMap((k) => (r[k] && r[k].motivos) || []);
  if (motivos.length) lista(secao(raiz, "O que está fora do normal", 1), motivos);

  const sd = r.saude;
  if (sd && !sd.erro && sd.recomendacoes && sd.recomendacoes.length) {
    lista(secao(raiz, "Para sua saúde", sd.nivel), sd.recomendacoes.map((x) => (x.grupo === "sensiveis" ? `Grupos sensíveis: ${x.texto}` : x.texto)));
  }

  const inf = r.infraestrutura;
  const si = secao(raiz, "Serviços essenciais", inf && inf.nivel);
  if (!falhou(si, inf) && inf) {
    const l = [];
    if (inf.energia) l.push(`Energia (${inf.energia.area}): ${num(inf.energia.razao_pct)}% da carga programada${inf.energia.queda ? " (QUEDA REPENTINA)" : ""} · reservatórios das usinas ${num(inf.energia.armazenada_pct)}%`);
    if (inf.agua) l.push(`Água: reservatórios a até 100 km com ${num(inf.agua.agregado_pct)}% do volume`);
    if (inf.combustivel) l.push(`Combustível (${inf.combustivel.lugar}): ${inf.combustivel.produtos.map((p) => `${p.nome} R$ ${num(p.preco, 2)}${p.variacao_pct != null ? ` (${p.variacao_pct > 0 ? "+" : ""}${num(p.variacao_pct, 1)}%)` : ""}`).join(" · ")}`);
    if (inf.alimentos && inf.alimentos.ultimo) l.push(`Alimentos (${inf.alimentos.area}): ${num(inf.alimentos.ultimo.variacao, 2)}% em ${inf.alimentos.ultimo.nome}`);
    if (inf.vias) l.push(`Vias: ${inf.vias.interdicoes_novas} interdição(ões) nova(s) em 6 h${inf.vias.alagamentos ? ` · ${inf.vias.alagamentos} alagamento(s)` : ""}`);
    lista(si, l.length ? l : ["Sem dados de serviços para este ponto."]);
    if (inf.vias && inf.vias.lista.length) lista(si, inf.vias.lista.map((o) => `${o.tipo}${o.nova ? " (nova)" : ""}: ${[o.de, o.para].filter(Boolean).join(" → ")} · ${num(o.km, 1)} km`), "menor");
  }

  const sv = r.servicos;
  const sp = secao(raiz, "Onde se abastecer (OpenStreetMap)");
  if (sv && sv.proximos && Object.keys(sv.proximos).length) {
    const nomes = { supermercado: "Supermercados", farmacia: "Farmácias", posto: "Postos", hospital: "Hospitais" };
    for (const [k, nome] of Object.entries(nomes)) {
      const itens = (sv.proximos[k] || []).map((l) => {
        const li = el("li");
        const a = el("a", "", `${l.nome || nome.slice(0, -1)} · ${num(l.km, 1)} km${l.horario ? ` · ${l.horario}` : ""}`);
        a.href = `geo:${l.lat},${l.lon}?q=${l.lat},${l.lon}`;   // abre no app de mapas do celular (mapas offline, se baixados)
        li.appendChild(a);
        return li;
      });
      if (itens.length) { sp.appendChild(el("h3", "", nome)); lista(sp, itens); }
    }
  } else sp.appendChild(el("p", "fraco", "Lista ainda não disponível no momento da publicação."));

  const t = r.tempo;
  const st = secao(raiz, "Tempo nos próximos dias", t && t.nivel);
  if (!falhou(st, t) && t) {
    st.appendChild(el("p", "", `Agora: ${num(t.agora.temp)} °C (sensação ${num(t.agora.sensacao)} °C) · ${t.agora.condicao || ""}`));
    lista(st, t.dias.map((d) => `${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)}: ${d.condicao || ""}, ${num(d.min)}–${num(d.max)} °C, chuva ${num(d.chuva)} mm (${num(d.chuva_prob)}%)${d.rajada ? `, rajada ${num(d.rajada)} km/h` : ""}`));
  }

  const m = r.mar;
  if (m && !m.erro) lista(secao(raiz, "Marés", m.nivel), m.mares.map((x) => `${x.tipo === "alta" ? "Preamar" : "Baixa-mar"} ${dataHora(x.t)} · ${num(x.altura, 1)} m`));

  const rs = r.riscos;
  if (rs && !rs.erro) {
    const s = secao(raiz, "Riscos naturais", rs.nivel);
    s.appendChild(el("p", "", rs.resumo));
  }

  const n = r.noticias;
  if (n && !n.erro && (n.cidade.length || n.mundo.length)) {
    const s = secao(raiz, `Notícias com sinal de crise${n.lugar ? ` · ${n.lugar}` : ""}`);
    lista(s, [...n.cidade, ...n.mundo].map((x) => {
      const li = el("li");
      if (x.link && /^https?:\/\//.test(x.link)) {
        const a = el("a", "", x.titulo);
        a.href = x.link; a.rel = "noopener noreferrer"; a.target = "_blank";
        li.appendChild(a);
      } else li.appendChild(el("span", "", x.titulo));
      li.appendChild(el("small", "fraco", ` · ${x.fonte}${x.data ? ` · ${idade(x.data, agora)}` : ""}`));
      return li;
    }));
  }

  if (r.setores && r.setores.length) lista(secao(raiz, "Painel completo no momento da publicação"), r.setores.map((x) => `${x.titulo}: ${x.nivel != null ? NIVEL[x.nivel] : "sem dados"} · ${x.resumo}`), "menor");
  raiz.appendChild(el("p", "fraco rodape", "Retrato publicado pelo Sentinela da sua casa. Confirme em fonte oficial antes de agir; em emergência, ligue para os números acima."));
}

export async function iniciar(doc, buscar = (u) => fetch(u, { cache: "no-store" })) {
  const form = doc.getElementById("entrar");
  const msg = doc.getElementById("msg");
  const saida = doc.getElementById("retrato");
  // no kit do pendrive (arquivo local) o retrato vem embutido em retrato.js: o navegador bloqueia fetch de file://
  let pacote = (typeof window !== "undefined" && window.RETRATO) || null;
  if (!pacote) {
    try {
      const resp = await buscar("retrato.json");
      if (resp.ok) pacote = await resp.json();
    } catch { /* offline sem copia: a mensagem abaixo explica */ }
  }
  if (!pacote) msg.textContent = "Não foi possível carregar o retrato (sem internet e sem cópia guardada neste aparelho).";
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pacote) return;
    msg.textContent = "abrindo…";
    try {
      const r = await decifrar(pacote, doc.getElementById("senha").value);
      render(r, saida);
      saida.hidden = false;
      form.hidden = true;
      msg.textContent = "";
    } catch {
      msg.textContent = "Senha incorreta ou arquivo corrompido.";
    }
  });
}
