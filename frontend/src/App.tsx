import { useAlagamentos, useTempestade, useAvisos, useConectividade, useEstado, useEconomia, useInfra, useMar, useNoticias, useRiscos, useSaude, useTempo, useTendencias, useMunicipal, type Leitura } from "./api";
import { ajustarEstado, outroPonto, deAvisos, deConectividade, deEconomia, deMar, deNoticias, deRiscos, deSaude, deTempo } from "./nivelLocal";
import { BarraAbas } from "./componentes/BarraAbas";
import { Esqueleto } from "./componentes/Esqueleto";
import { BarraStatus } from "./componentes/BarraStatus";
import { Lateral, horaLocal } from "./componentes/Lateral";
import { Setor } from "./componentes/Setor";
import { ProvedorJanela, SeletorJanela, janelaApi, useJanela } from "./janela";
import { ProvedorLocalizacao, useLocal } from "./localizacao";
import { VisaoGeral, idAba } from "./componentes/VisaoGeral";
import { useHashAba } from "./useHashAba";
import { AceitarConvite, Entrar, PaginaAlertas, Pessoas, useConta, type Eu } from "./conta";
import { PaginaInstalacao } from "./componentes/Instalacao";
import { PaginaModoRua } from "./modoRua";
import { novos, useVersaoCiencia } from "./ciencia";
import { motivos, validos } from "./visao";

export function Painel({ leitura, eu = null, senhaSessao = null }: { leitura: Leitura; eu?: Eu | null; senhaSessao?: string | null }) {
  return (
    <ProvedorLocalizacao>
      <ProvedorJanela>
        <PainelConteudo leitura={leitura} eu={eu} senhaSessao={senhaSessao} />
      </ProvedorJanela>
    </ProvedorLocalizacao>
  );
}

function PainelConteudo({ leitura, eu, senhaSessao }: { leitura: Leitura; eu: Eu | null; senhaSessao: string | null }) {
  const { erro, ultimaResposta } = leitura;
  const loc = useLocal();
  // /api/estado so le a memoria do servidor (responde rapido): se veio da copia do aparelho, o servidor esta fora. Card
  // lento preso na copia ganha o proprio selo (frescor.ts), sem acusar o servidor inteiro.
  const offline = leitura.copia ?? null;
  // cards calculados para a posicao do usuario (o backend coleta num ponto fixo)
  const avisos = useAvisos(loc.ponto);
  const { janela } = useJanela();
  const tempo = useTempo(loc.ponto, janelaApi(janela));
  const saude = useSaude(loc.ponto, janelaApi(janela));
  const riscos = useRiscos(loc.ponto, janelaApi(janela));
  const mar = useMar(loc.ponto, janelaApi(janela));
  const conect = useConectividade(janela === "7d" ? 168 : 24, loc.ponto);
  const infra = useInfra(loc.ponto, janelaApi(janela));
  const noticias = useNoticias(loc.ponto);
  const tendencias = useTendencias(loc.ponto);
  const municipal = useMunicipal(loc.ponto);
  const economia = useEconomia(loc.ponto);
  const tempestade = useTempestade(loc.ponto);
  const alagamentos = useAlagamentos(loc.ponto);
  // longe do ponto do servidor, card ainda sem resposta fica sem nivel: o do backend e de outro lugar
  const estado = leitura.estado && ajustarEstado(leitura.estado, {
    avisos: deAvisos(avisos.dados), clima: deTempo(tempo.dados, tempestade.dados && Array.isArray(tempestade.dados.celulas) ? tempestade.dados : null), saude: deSaude(saude.dados), riscos: deRiscos(riscos.dados), mar: deMar(mar.dados), conectividade: deConectividade(conect.dados, infra.dados), noticias: deNoticias(noticias.dados), economia: deEconomia(economia.dados),
  }, outroPonto(leitura.estado, loc.ponto));
  const ids = estado ? ["sec-00", ...estado.setores.map((s) => idAba(s.codigo))] : undefined;
  const aba = useHashAba(ids);
  useVersaoCiencia();   // a barra conta de novo quando alguem da ciencia na Visao geral
  const cards = { avisos, tempo, saude, riscos, mar, conectividade: conect, infra, noticias, tendencias, economia, tempestade, alagamentos };
  const lugarChave = loc.lugar ? loc.lugar.nome : "minha";

  if (!estado) return <Esqueleto erro={erro} />;

  const setor = estado.setores.find((s) => idAba(s.codigo) === aba);
  const ancora = (chave: string) => {
    const s = estado.setores.find((x) => x.chave === chave);
    return s ? `#${idAba(s.codigo)}` : null;
  };
  return (
    <div className="app">
      <Lateral estado={estado} aba={aba} eu={eu} />
      <main>
        {erro && (
          <div className="aviso" role="alert">
            <i className="led" />
            {`Dados desatualizados · última resposta ${ultimaResposta ? horaLocal(ultimaResposta.toISOString()) : "?"} · ${erro}`}
          </div>
        )}
        {offline && (
          <div className="aviso" role="alert">
            <i className="led" />
            {`Sem conexão com o servidor do Sentinela: mostrando os dados guardados neste aparelho${offline !== "?" ? ` (de ${new Date(offline).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })})` : ""}.`}
          </div>
        )}
        {loc.lugar && (
          <div className="faixa-lugar" role="status">
            <span>{loc.lugar.casa ? `Vendo sua casa (${loc.lugar.nome}): não é onde você está agora.`
              : `Vendo ${loc.lugar.nome.split(",").slice(0, 2).join(",")}: não é a sua localização. Níveis e alertas são de lá.`}</span>
            <button type="button" onClick={loc.voltarParaMinha}>Voltar para a minha</button>
          </div>
        )}
        <SeletorJanela />
        <BarraStatus estado={estado} cards={cards} novos={novos(motivos(estado, validos(cards)), lugarChave)} lugarChave={lugarChave}
          lugar={loc.lugar ? loc.lugar.nome.split(",")[0] : loc.fonte === "casa" ? (loc.casa?.nome ?? "sua casa")
            : `${loc.fonte === "navegador" ? "sua posição" : "posição aproximada"}${loc.local?.pais ? ` (${loc.local.pais.nome})` : ""}`}
          pos={loc.fonte === "navegador" ? loc.ponto : null} casa={loc.casa} offline={!!offline} />
        {eu?.admin && window.location.hash === "#pessoas" ? <Pessoas eu={eu} />
          : eu?.admin && window.location.hash === "#instalacao" ? <PaginaInstalacao />
          : eu && window.location.hash === "#alertas" ? <PaginaAlertas temCasa={!!loc.casa} />
          : eu && window.location.hash === "#modo-rua" ? <PaginaModoRua temCasa={!!loc.casa} senhaConta={senhaSessao} /> : setor ? <Setor setor={setor} avisos={avisos} tempo={tempo} saude={saude} riscos={riscos} mar={mar} conectividade={conect} infra={infra} noticias={noticias} tendencias={tendencias} economia={economia} municipal={municipal} tempestade={tempestade} alagamentos={alagamentos} padrao={!loc.ponto} ancora={ancora} /> : <VisaoGeral estado={estado} ponto={loc.ponto} pos={loc.fonte === "navegador" ? loc.ponto : null} casa={loc.casa} ancora={ancora} lugar={loc.lugar ? loc.lugar.nome : "minha"}
          cards={cards} />}
        <footer>
          Os níveis vêm de limiares fixos e seguem as quatro cores das fontes oficiais (INMET, MeteoAlarm, GDACS). São
          heurísticas de triagem. Atenção: "olhe com cuidado e confirme em fonte oficial". Alerta: previsão no limiar alto
          ou aviso oficial de perigo; prepare-se. Perigo: condição medida já fora do normal ou aviso oficial máximo.
          Previsão sozinha vai no máximo a Alerta; notícias sozinhas nunca passam de Atenção.
        </footer>
      </main>
      <BarraAbas estado={estado} aba={aba} modoRua={eu ? "#modo-rua" : "/crise/rua/"} />
    </div>
  );
}

function PainelLogado({ eu, senhaSessao }: { eu: Eu; senhaSessao: string | null }) {
  return <Painel leitura={useEstado()} eu={eu} senhaSessao={senhaSessao} />;   // as consultas so comecam depois do login
}

/** Barreira de contas (U1): convite pelo link /convite/<token>; sem sessao, tela de entrar. */
export default function App() {
  const conta = useConta();
  const convite = window.location.pathname.match(/^\/convite\/([A-Za-z0-9_-]{10,})$/);
  if (convite) return <AceitarConvite token={convite[1]} onEntrou={conta.entrou} />;
  if (conta.eu === undefined) return <div className="carregando" role="status"><span>CONFERINDO ACESSO</span></div>;
  if (conta.eu === null) return <Entrar onEntrou={conta.entrou} />;
  return <PainelLogado eu={conta.eu} senhaSessao={conta.senhaSessao} />;
}
