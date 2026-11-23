import { Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import type { Detalhe, MarCosta } from "../tipos";
import { useJanela } from "../janela";
import { Atencao, Bloco } from "./blocosAmbiente";
import { BlocoMaregrafo, BlocoTsunami } from "./CostaMedida";
import { BlocoEmbarcacoes } from "./Embarcacoes";
import { SerieTempo } from "./SerieTempo";

const CARDEAIS = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
export const cardeal = (graus: number) => CARDEAIS[Math.round((((graus % 360) + 360) % 360) / 45) % 8];

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" }).replace(".", "");

/** Seta para onde o fluxo VAI. Ondas e vento sao informados "de onde vem" (meteorologia): gira 180°. */
export function Seta({ graus, deOndeVem = true }: { graus: number; deOndeVem?: boolean }) {
  const para = deOndeVem ? graus + 180 : graus;
  return (
    <svg className="seta" width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true">
      <path d="M0 -7L4.5 4L0 1.5L-4.5 4Z" transform={`rotate(${Math.round(para)})`} />
    </svg>
  );
}

export function Medida({ rotulo, valor, detalhe, dir, deOndeVem = true }: {
  rotulo: string; valor: string; detalhe?: string; dir?: number | null; deOndeVem?: boolean;
}) {
  return (
    <div className="mar-med">
      <div className="rot">{rotulo}</div>
      <div className="mar-val">{valor}{dir != null && <Seta graus={dir} deOndeVem={deOndeVem} />}</div>
      {(detalhe || dir != null) && (
        <div className="fraco">
          {[detalhe, dir != null && `${deOndeVem ? "de" : "para"} ${cardeal(dir)} (${Math.round(dir)}°)`].filter(Boolean).join(" · ")}
        </div>
      )}
    </div>
  );
}

const fmt = (v: number | null | undefined, casas: number, u: string) => (v == null ? "—" : `${v.toFixed(casas)} ${u}`);

export function PainelMar({ dados, erro, detalhes }: { dados: MarCosta | null; erro: string | null; detalhes: Detalhe[] }) {
  if (!dados) {
    return (
      <>
        <div className="sub">{erro ? `mar para sua localização indisponível (${erro}) · mostrando a última coleta` : "buscando condições do mar…"}</div>
        <ul>{detalhes.map((d, i) => <li key={i}>{d.t}</li>)}</ul>
      </>
    );
  }
  if (!dados.litoral) return <div className="amb-na">Longe do mar: este card não se aplica à sua localização.</div>;

  const a = dados.agora;
  const agora = Date.parse(dados.atualizado);
  const { janela } = useJanela();
  const titulo = janela === "7d" ? "7 dias atrás até 7 à frente (limite da previsão)" : "24 h atrás até 72 h à frente";
  const pts = (k: "mare" | "onda" | "swell" | "vento" | "rajada") => dados.serie.map((p) => ({ t: Date.parse(p.t), v: p[k] }));
  // em 7 dias sao ~50 extremos: todos ganham o ponto, so os das proximas 72 h ganham horario (o que se planeja)
  const rotular = (t: number) => janela !== "7d" || (t >= agora && t <= agora + 72 * 3_600_000);
  const marcas = dados.mares.map((m) => {
    const t = Date.parse(m.t);
    return { t, v: m.altura, texto: rotular(t) ? `${hora(m.t)} ${m.altura >= 0 ? "+" : ""}${m.altura.toFixed(1)}` : "" };
  });
  return (
    <div className="mar">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <div className="mar-agora">
        <Medida rotulo="Ondas" valor={fmt(a?.onda, 1, "m")} detalhe={a?.onda_periodo != null ? `período ${a.onda_periodo.toFixed(0)} s` : undefined} dir={a?.onda_dir} />
        <Medida rotulo="Swell" valor={fmt(a?.swell, 1, "m")} detalhe={a?.swell_periodo != null ? `período ${a.swell_periodo.toFixed(0)} s` : undefined} dir={a?.swell_dir} />
        <Medida rotulo="Vento" valor={fmt(a?.vento, 0, "km/h")} detalhe={a?.rajada != null ? `rajada ${a.rajada.toFixed(0)}` : undefined} dir={a?.vento_dir} />
        <Medida rotulo="Água" valor={fmt(a?.agua, 1, "°C")} />
        <Medida rotulo="Corrente" valor={fmt(a?.corrente, 1, "km/h")} dir={a?.corrente_dir} deOndeVem={false} />
        {dados.sol && <Medida rotulo="Sol" valor={`${hora(dados.sol.nascer)} – ${hora(dados.sol.por)}`} detalhe="nascer – pôr" />}
      </div>

      <div className="mar-mares">
        <div>
          <div className="rot">Próximas marés</div>
          <TableContainer component={Paper} className="saude-tabela">
            <Table aria-label="Próximas marés">
              <TableHead><TableRow><TableCell>Maré</TableCell><TableCell>Dia</TableCell><TableCell align="right">Hora</TableCell>
                <TableCell align="right">Altura</TableCell></TableRow></TableHead>
              <TableBody>
                {dados.proximas_mares.map((m) => (
                  <TableRow key={m.t} className="mare-lin">
                    <TableCell component="th" scope="row" className="tab-nome">{m.tipo === "alta" ? "Preamar" : "Baixa-mar"}</TableCell>
                    <TableCell>{dia(m.t)}</TableCell>
                    <TableCell align="right">{hora(m.t)}</TableCell>
                    <TableCell align="right">{`${m.altura >= 0 ? "+" : ""}${m.altura.toFixed(2)} m`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </div>
        <div>
          <div className="rot">Maré de hoje</div>
          <div className="mar-val">{fmt(dados.amplitude_hoje, 2, "m")}</div>
          <div className="fraco">amplitude</div>
          {dados.sizigia && (
            <div className="mar-lua">
              <span>{dados.sizigia.fase}</span>
              <Chip label={dados.sizigia.ativa ? "Maré de sizígia (mais forte)" : "Maré de quadratura"}
                color={dados.sizigia.ativa ? "primary" : "default"} />
            </div>
          )}
        </div>
      </div>

      {/* medido na costa (so contexto, nunca nivel): marégrafo ao lado da mare prevista, depois tsunami */}
      {dados.maregrafo && <BlocoMaregrafo m={dados.maregrafo} serie={dados.serie} agora={agora} />}
      {dados.tsunami && <BlocoTsunami t={dados.tsunami} />}

      <BlocoEmbarcacoes centro={{ lat: dados.lat, lon: dados.lon }} />

      {janela !== "agora" && (
      <>
      <SerieTempo titulo={`Maré · nível do mar (m) · ${titulo}`} series={[{ nome: "Maré", classe: "s-principal", pontos: pts("mare") }]}
        agora={agora} unidade="m" marcas={marcas} formato={(v) => v.toFixed(1)} altura={180} />
      <SerieTempo titulo="Ondas (m)" agora={agora} unidade="m"
        semDados="Sem ondas no modelo para este ponto (área abrigada, como baías e estuários); a maré acima continua valendo."
        series={[{ nome: "Altura total", classe: "s-principal", pontos: pts("onda") }, { nome: "Swell", classe: "s-secundaria", pontos: pts("swell") }]} />
      <SerieTempo titulo="Vento costeiro (km/h)" agora={agora} unidade="km/h" formato={(v) => v.toFixed(0)}
        series={[{ nome: "Vento", classe: "s-principal", pontos: pts("vento") }, { nome: "Rajada", classe: "s-secundaria", pontos: pts("rajada") }]} />
      </>
      )}

      <Bloco titulo="Fontes e método" fechado>
        <div className="sub">
          {`Modelo Open-Meteo Marine (célula a ${dados.celula_km ?? "?"} km; você a ${dados.costa_km ?? "?"} km da costa). `}
          Horários de maré aproximados (±30 min): para navegação use a tábua oficial (no Brasil, Marinha/DHN).
          Balneabilidade não tem fonte global; consulte o órgão ambiental local.
          {" Nível do mar medido: marégrafos da IOC/UNESCO (VLIZ), uso não comercial. Tsunami: centros NTWC e PTWC e"}
          {" estações DART da NOAA (NDBC), só as do mesmo oceano. Boias costeiras do PNBOIA não têm acesso aberto automatizado."}
        </div>
      </Bloco>
    </div>
  );
}
