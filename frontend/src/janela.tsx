// Janela de tempo escolhida no topo do painel (Agora · 24 h · 7 dias), lembrada no navegador.
// Agora: so valores atuais e o que esta ativo (graficos escondidos). 24 h / 7 dias: horizonte para tras e para
// frente; cada card corta no limite da propria fonte e diz isso no titulo.
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type Janela = "agora" | "24h" | "7d";
export const JANELAS: { valor: Janela; rotulo: string }[] = [
  { valor: "agora", rotulo: "Agora" }, { valor: "24h", rotulo: "24 h" }, { valor: "7d", rotulo: "7 dias" },
];
const CHAVE = "sentinela.janela";

function lerSalva(): Janela {
  try {
    const v = localStorage.getItem(CHAVE);
    return v === "agora" || v === "24h" || v === "7d" ? v : "24h";
  } catch {
    return "24h";
  }
}

interface ContextoJanela {
  janela: Janela;
  setJanela: (j: Janela) => void;
}

const Contexto = createContext<ContextoJanela>({ janela: "24h", setJanela: () => {} });

export function ProvedorJanela({ children }: { children: ReactNode }) {
  const [janela, setEstado] = useState<Janela>(lerSalva);
  const setJanela = useCallback((j: Janela) => {
    setEstado(j);
    try {
      localStorage.setItem(CHAVE, j);
    } catch {
      /* modo privado: so nao lembra */
    }
  }, []);
  return <Contexto.Provider value={{ janela, setJanela }}>{children}</Contexto.Provider>;
}

/** Fora do provedor (testes de componente isolado) vale o padrao de 24 h. */
export const useJanela = () => useContext(Contexto);

/** O que pedir ao backend: "Agora" usa os dados de 24 h (so esconde graficos). */
export const janelaApi = (j: Janela): "24h" | "7d" => (j === "7d" ? "7d" : "24h");

export function SeletorJanela() {
  const { janela, setJanela } = useJanela();
  return (
    <div className="seletor-janela" role="radiogroup" aria-label="Janela de tempo dos gráficos">
      <span className="sub">Janela</span>
      {JANELAS.map((j) => (
        <button key={j.valor} type="button" role="radio" aria-checked={janela === j.valor}
          className={janela === j.valor ? "ativo" : undefined} onClick={() => setJanela(j.valor)}>
          {j.rotulo}
        </button>
      ))}
    </div>
  );
}
