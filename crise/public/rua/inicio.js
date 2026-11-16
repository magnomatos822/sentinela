import { iniciar } from "./app.js";
import { icone } from "./icones.js";
import { vigiarAtualizacoes } from "../atualizar.js";
// icones estaticos da casca (cabecalho, SOS e abas)
for (const a of document.querySelectorAll("[data-icone]")) a.prepend(icone(a.dataset.icone));
iniciar(document);
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("../sw.js", { scope: "../" }).catch(() => {});
// versao nova: recarrega sozinho, menos dirigindo ou com um campo em uso
vigiarAtualizacoes({ podeRecarregar: () => !document.body.classList.contains("dirigindo-ativo")
  && !(document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) });
