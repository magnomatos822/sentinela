// Atualizacao do app no aparelho: o service worker serve a copia guardada (funciona offline) e baixa a versao nova em
// segundo plano. Sem isto a versao nova so aparecia na abertura seguinte — e no iPhone, o app da tela inicial volta da
// suspensao sem recarregar, entao parecia nunca atualizar. Aqui a pagina pergunta ao service worker ao abrir e sempre
// que volta para a frente; se os arquivos mudaram depois que ela abriu, recarrega — mas so quando `podeRecarregar()`
// (nao dirigindo, nada sendo digitado); senao tenta de novo a cada 30 s.
const INTERVALO_MS = 2 * 60 * 1000;
const GUARDA = "sentinela-recarregou-em";

/** Pergunta ao service worker ativo; devolve {baixados, mudouEm} ou null (sem resposta em 60 s ou SW antigo). */
function perguntar(sw) {
  return new Promise((ok) => {
    const canal = new MessageChannel();
    const prazo = setTimeout(() => ok(null), 60000);
    canal.port1.onmessage = (ev) => { clearTimeout(prazo); ok(ev.data || null); };
    sw.postMessage({ tipo: "sincronizar" }, [canal.port2]);
  });
}

/** Decide se esta pagina (aberta em `abriuEm`) esta velha frente a resposta do service worker. */
export const precisaRecarregar = (resposta, abriuEm) => !!(resposta && resposta.mudouEm && resposta.mudouEm > abriuEm);

export function vigiarAtualizacoes({ podeRecarregar = () => true, doc = document } = {}) {
  if (!("serviceWorker" in navigator) || !location.protocol.startsWith("http")) return;
  const abriuEm = Math.round(performance.timeOrigin || Date.now());
  let ultima = 0, pendente = false;
  const tentar = () => {
    if (!pendente) return;
    let recente = 0;
    try { recente = Number(sessionStorage.getItem(GUARDA)) || 0; } catch { /* sem armazenamento */ }
    if (Date.now() - recente < 60000) return;                      // nunca em laco
    if (!podeRecarregar()) { setTimeout(tentar, 30000); return; }
    try { sessionStorage.setItem(GUARDA, String(Date.now())); } catch { /* sem armazenamento */ }
    location.reload();
  };
  const conferir = async () => {
    if (Date.now() - ultima < INTERVALO_MS) return;
    ultima = Date.now();
    try {
      const reg = await navigator.serviceWorker.ready;
      if (!reg.active) return;
      if (precisaRecarregar(await perguntar(reg.active), abriuEm)) { pendente = true; tentar(); }
    } catch { /* sem service worker: segue com o que tem */ }
  };
  conferir();
  doc.addEventListener("visibilitychange", () => { if (doc.visibilityState === "visible") conferir(); });
  navigator.serviceWorker.addEventListener("controllerchange", () => { ultima = 0; conferir(); });
}
