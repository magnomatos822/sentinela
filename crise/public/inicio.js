import { iniciar } from "./crise.js";
import { vigiarAtualizacoes } from "./atualizar.js";
iniciar(document);
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
vigiarAtualizacoes({ podeRecarregar: () => !(document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) });
