import { useJanela } from "../janela";
import type { Detalhe, SaudeCard } from "../tipos";
import { Atencao, Bloco, BlocoAr, BlocoPolen, BlocoUv, Reserva } from "./blocosAmbiente";

const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "?");

export function PainelSaude({ dados, erro, detalhes }: { dados: SaudeCard | null; erro: string | null; detalhes: Detalhe[] }) {
  const { janela } = useJanela();
  if (!dados) return <Reserva erro={erro} detalhes={detalhes} oque="saúde" />;
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  const surtos = dados.surtos;
  return (
    <div className="ambiente">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <div className="amb-grade">
        <Bloco titulo="Qualidade do ar" erro={e.ar} classe="largo">{dados.ar && <BlocoAr ar={dados.ar} agora={agora} janela={janela} />}</Bloco>
        <Bloco titulo="Surtos de doenças (OMS)" erro={e.surtos} classe="largo">
          {surtos && (
            <>
              <div className="amb-txt">
                {(() => {
                  const meus = surtos.lista.filter((s) => s.seu_pais && s.recente).length;
                  return meus ? `${meus} boletim(ns) recente(s) sobre ${surtos.pais ?? "o seu país"}` : `Nenhum boletim recente sobre ${surtos.pais ?? "o seu país"}`;
                })()}
              </div>
              <ul className="amb-lista">
                {surtos.lista.slice(0, 6).map((s, i) => (
                  <li key={i} className={s.seu_pais ? "recente" : undefined}>
                    <b>{data(s.data)}</b>{" · "}
                    {s.link && /^https?:\/\//i.test(s.link) ? <a href={s.link} target="_blank" rel="noopener noreferrer">{s.titulo}</a> : s.titulo}
                    {s.seu_pais && " · seu país"}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Bloco>
        <Bloco titulo="Radiação UV" erro={e.ar}>
          {dados.ar?.uv ? <BlocoUv uv={dados.ar.uv} amanha={dados.ar.uv_amanha} /> : <div className="amb-na">Sem previsão de UV para este ponto.</div>}
        </Bloco>
        {dados.ar && dados.ar.polen.length > 0 && <Bloco titulo="Pólen"><BlocoPolen polen={dados.ar.polen} /></Bloco>}
      </div>
      <div className="sub">Ar e UV pelo CAMS (~40 km, estimativa de modelo); surtos pela OMS (os que citam o seu país em destaque). O índice UV é informativo.</div>
    </div>
  );
}
