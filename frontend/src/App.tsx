import { useEstado, type Leitura } from "./api";
import { FaixaAmeaca } from "./componentes/FaixaAmeaca";
import { Lateral, horaLocal } from "./componentes/Lateral";
import { Setor } from "./componentes/Setor";
import { ProvedorLocalizacao } from "./localizacao";
import { VisaoGeral, idAba } from "./componentes/VisaoGeral";
import { useHashAba } from "./useHashAba";

export function Painel({ leitura }: { leitura: Leitura }) {
  return (
    <ProvedorLocalizacao>
      <PainelConteudo leitura={leitura} />
    </ProvedorLocalizacao>
  );
}

function PainelConteudo({ leitura }: { leitura: Leitura }) {
  const { estado, erro, ultimaResposta } = leitura;
  const ids = estado ? ["sec-00", ...estado.setores.map((s) => idAba(s.codigo))] : undefined;
  const aba = useHashAba(ids);

  if (!estado) {
    return (
      <div className="carregando" role="status">
        <span>{erro ? `AGUARDANDO BACKEND · ${erro}` : "INICIANDO VARREDURA"}</span>
      </div>
    );
  }

  const setor = estado.setores.find((s) => idAba(s.codigo) === aba);
  return (
    <div className="app">
      <Lateral estado={estado} aba={aba} />
      <main>
        {erro && (
          <div className="aviso" role="alert">
            <i className="led" />
            {`Dados desatualizados · última resposta ${ultimaResposta ? horaLocal(ultimaResposta.toISOString()) : "?"} · ${erro}`}
          </div>
        )}
        <FaixaAmeaca nivel={estado.geral} />
        {setor ? <Setor setor={setor} /> : <VisaoGeral setores={estado.setores} />}
        <footer>
          Os níveis vêm de limiares fixos definidos em backend/app/config.py. São heurísticas de triagem, não
          previsões. Amarelo significa "olhe com atenção e confirme em fonte oficial"; vermelho significa "condição
          medida já fora do normal". Notícias sozinhas nunca passam de amarelo.
        </footer>
      </main>
    </div>
  );
}

export default function App() {
  return <Painel leitura={useEstado()} />;
}
