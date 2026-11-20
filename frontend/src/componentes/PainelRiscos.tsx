import { Chip, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import type { ReactNode } from "react";
import { useJanela } from "../janela";
import type { Alagamentos, Chuva, Desastre, Detalhe, RiscosCard } from "../tipos";
import { Atencao, Bloco, BlocoFogo, BlocoRios, BlocoSismos, Reserva } from "./blocosAmbiente";
import { MapaRiscos } from "./MapaRiscos";
import { BlocoChuvaMunicipal, BlocoOcorrencias, BlocoRecursos } from "./Observatorio";
import { nomeProprio } from "./PainelSaude";

const num = (v: number) => v.toFixed(v >= 10 ? 0 : 1).replace(".", ",");
const mm = (v: number) => `${num(v)} mm`;
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Chuva observada nas estacoes do Cemaden do municipio: maior acumulado em 24 h e as estacoes que mais choveram. */
export function BlocoChuva({ c }: { c: Chuva }) {
  const lista = c.lista ?? [];
  return (
    <>
      <div className="aqi-cab">
        <span className={`aqi-num ${(c.max_24h ?? 0) >= 100 ? "var-queda" : (c.max_24h ?? 0) >= 60 ? "var-baixa" : ""}`}>{mm(c.max_24h ?? 0)}</span>
        <span className="fraco">{`em 24 h, o maior acumulado entre ${c.ativas} estação(ões) ativa(s)${c.cidade ? ` em ${nomeProprio(c.cidade)}` : ""}`}</span>
      </div>
      {c.max_72h != null && c.max_72h > (c.max_24h ?? 0) && <div className="amb-txt">{`Em 72 h: até ${mm(c.max_72h)}.`}</div>}
      {lista.some((x) => x.mm["72h"] > 0) && (
        <TableContainer component={Paper} className="saude-tabela">
          <Table aria-label="Chuva acumulada por estação (mm)">
            <TableHead><TableRow><TableCell>Estação (mm)</TableCell><TableCell align="right">1 h</TableCell><TableCell align="right">24 h</TableCell>
              <TableCell align="right">72 h</TableCell><TableCell align="right" className="col-larga">Leitura</TableCell></TableRow></TableHead>
            <TableBody>
              {lista.filter((x) => x.mm["72h"] > 0).slice(0, 6).map((x) => (
                <TableRow key={x.nome} className="tab-chuva">
                  <TableCell component="th" scope="row" className="tab-nome">{x.nome}</TableCell>
                  {(["1h", "24h", "72h"] as const).map((k) => <TableCell key={k} align="right">{num(x.mm[k])}</TableCell>)}
                  <TableCell align="right" className="col-larga fraco">{hora(x.t)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <div className="fraco">Limiar do painel: 60 mm em 24 h (atenção) e 100 mm (perigo). A Cemaden usa limiares por município, que não são públicos.</div>
    </>
  );
}

/** Desastres do GDACS em tabela; o alerta (verde/laranja/vermelho do GDACS) vira selo com a palavra. */
function TabelaDesastres({ lista, rotulo }: { lista: Desastre[]; rotulo: string }) {
  return (
    <TableContainer component={Paper} className="saude-tabela">
      <Table aria-label={rotulo}>
        <TableHead><TableRow><TableCell>Alerta</TableCell><TableCell>Tipo</TableCell><TableCell>Onde</TableCell><TableCell className="col-larga">País</TableCell></TableRow></TableHead>
        <TableBody>
          {lista.map((d, i) => (
            <TableRow key={i} className="desastre-lin">
              <TableCell component="th" scope="row"><Chip label={d.alerta} color={d.grau >= 2 ? "error" : d.grau === 1 ? "alerta" : "default"} /></TableCell>
              <TableCell>{d.link && /^https?:\/\//i.test(d.link) ? <a href={d.link} target="_blank" rel="noopener noreferrer">{d.tipo}</a> : d.tipo}</TableCell>
              <TableCell>{d.na_area ? "você está na área" : `a ${d.km} km`}</TableCell>
              <TableCell className="col-larga">{d.pais ?? "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** O que nao tem ocorrencia vira uma linha (blocos grandes so para o que existe). Fonte com erro continua em bloco. */
export function semOcorrencia(r: RiscosCard): string[] {
  const e = r.erros;
  const vazios: string[] = [];
  const d = r.desastres;
  if (!e.desastres && d && !d.perto.length && !d.mundo.length) vazios.push("alertas GDACS a até 500 km");
  if (!e.sismos && r.sismos && !r.sismos.length) vazios.push("sismos ≥ M2.5 a até 300 km em 30 dias");
  if (!e.fogo && r.fogo && !r.fogo.ativo) vazios.push("incêndios (fonte não configurada nesta instalação)");
  else if (!e.fogo && r.fogo && !(r.fogo.incendios?.length) && r.fogo.por_dia.every((x) => !x.focos)) vazios.push("incêndios a até 25 km em 7 dias");
  if (!e.rios && (!r.rios || !r.rios.relevante)) vazios.push(r.rios ? "rios (nenhum rio relevante perto)" : "rios (fora da rede do modelo)");
  const c = r.chuva;
  if (!e.chuva && c) {
    if (!c.cobertura) vazios.push("chuva observada (Cemaden: só cobre o Brasil)");
    else if (!c.estacoes) vazios.push("chuva observada (nenhuma estação do Cemaden no seu município)");
    else if (!c.ativas) vazios.push(`chuva observada (as ${c.estacoes} estações do Cemaden no seu município estão sem leitura recente)`);
    else if (!c.max_72h) vazios.push(`chuva nas ${c.ativas} estações do Cemaden do seu município em 72 h`);
  }
  return vazios;
}

const km = (v: number) => (v < 1 ? `${Math.round(v * 1000)} m` : `${num(v)} km`);
const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Onde ja alagou perto: historico proprio (vezes = dias em que alagou) primeiro, depois a camada oficial da cidade. */
export function BlocoAlagou({ a }: { a: Alagamentos }) {
  const proprios = a.pontos.filter((p) => !p.oficial).slice(0, 8);
  const oficiais = [...a.pontos.filter((p) => p.oficial), ...a.areas.map((x) => ({ rua: x.nome, km: x.km, ano: x.ano }))]
    .sort((x, y) => x.km - y.km).slice(0, 5);
  return (
    <>
      {proprios.length ? (
        <ul className="alagou-lista">
          {proprios.map((p, i) => (
            <li key={i}>{`${p.rua || "Ponto sem nome"}: alagou em ${p.vezes} dia${p.vezes === 1 ? "" : "s"}${p.ultimo ? `, último ${data(p.ultimo)}` : ""} (a ${km(p.km)})`}</li>
          ))}
        </ul>
      ) : <div className="amb-na">{`Nenhum alagamento gravado a até ${a.raio_km} km ainda: o histórico cresce a cada chuva.`}</div>}
      {oficiais.length > 0 && (
        <>
          <div className="fraco">Levantamento oficial da cidade:</div>
          <ul className="alagou-lista">{oficiais.map((p, i) => <li key={i}>{`${p.rua} (a ${km(p.km)}${p.ano ? `, ${p.ano}` : ""})`}</li>)}</ul>
        </>
      )}
      <div className="sub">{`Fontes: ${a.fontes.length ? a.fontes.join("; ") : "histórico do Sentinela (alagamentos do TomTom)"}.`}{a.nota ? ` ${a.nota}` : ""}</div>
    </>
  );
}

export function PainelRiscos({ dados, erro, detalhes, alagamentos = null }: { dados: RiscosCard | null; erro: string | null; detalhes: Detalhe[]; alagamentos?: Alagamentos | null }) {
  const { janela } = useJanela();
  if (!dados) return <Reserva erro={erro} detalhes={detalhes} oque="riscos naturais" />;
  const e = dados.erros;
  const agora = Date.parse(dados.atualizado);
  const d = dados.desastres;
  const vazios = semOcorrencia(dados);
  const vazio = (trecho: string) => vazios.some((v) => v.startsWith(trecho));
  // nivel de cada bloco pelos mesmos limiares do backend (config.py): o que tem ocorrencia sobe
  const inc = dados.fogo?.incendios ?? [];
  const nFogo = inc.some((i) => i.km <= 10) || inc.length >= 5 ? 1 : 0;
  const nSismo = Math.max(0, ...(dados.sismos ?? []).filter((s) => s.horas <= 24).map((s) => (s.mag >= 6 && s.km <= 300 ? 3 : s.mag >= 4.5 && s.km <= 100 ? 1 : 0)));
  const r = dados.rios;
  const nRio = r?.relevante && (r.fator ?? 0) >= 3 && r.pico_m3s >= 100 ? 1 : 0;
  const nChuva = (dados.chuva?.max_24h ?? 0) >= 100 ? 3 : (dados.chuva?.max_24h ?? 0) >= 60 ? 1 : 0;
  const nMun = (dados.chuva_municipal?.max_24h ?? 0) >= 100 ? 3 : (dados.chuva_municipal?.max_24h ?? 0) >= 60 ? 1 : 0;
  const nGdacs = Math.max(0, ...(d?.perto ?? []).map((x) => (x.grau >= 2 ? 3 : x.grau === 1 ? 2 : 0)));   // GDACS laranja = Alerta, vermelho = Perigo
  const pecas: { nivel: number; el: ReactNode }[] = [];
  if (e.desastres || !vazio("alertas GDACS")) pecas.push({ nivel: nGdacs, el: (
    <Bloco key="gdacs" titulo="Desastres perto de você (GDACS)" erro={e.desastres} classe="largo">
      {d && (
        <>
          {d.perto.length ? <TabelaDesastres lista={d.perto} rotulo="Desastres perto de você" />
            : <div className="amb-na">Nenhum evento do GDACS na sua área nem a até 500 km.</div>}
          {d.mundo.length > 0 && (
            <>
              <div className="fraco">{`No mundo: ${d.mundo_total} alerta(s) laranja/vermelho de eventos repentinos (secas só no seu país)`}</div>
              <TabelaDesastres lista={d.mundo.slice(0, 4)} rotulo="Desastres no mundo" />
            </>
          )}
        </>
      )}
    </Bloco>
  ) });
  if (e.fogo || !vazio("incêndios")) pecas.push({ nivel: nFogo, el: <Bloco key="fogo" titulo="Incêndios" erro={e.fogo}><BlocoFogo fogo={dados.fogo} janela={janela} /></Bloco> });
  if (e.sismos || !vazio("sismos")) pecas.push({ nivel: nSismo, el: <Bloco key="sismos" titulo="Sismos" erro={e.sismos}>{dados.sismos && <BlocoSismos sismos={dados.sismos} agora={agora} janela={janela} />}</Bloco> });
  if (e.chuva || (dados.chuva && !vazio("chuva"))) pecas.push({ nivel: nChuva, el: <Bloco key="cemaden" titulo="Chuva observada (Cemaden)" erro={e.chuva}>{dados.chuva && <BlocoChuva c={dados.chuva} />}</Bloco> });
  if (e.chuva_municipal || dados.chuva_municipal?.cobertura) pecas.push({ nivel: nMun, el: (
    <Bloco key="chuvamun" titulo="Chuva nas estações municipais" erro={e.chuva_municipal}>{dados.chuva_municipal?.cobertura && <BlocoChuvaMunicipal c={dados.chuva_municipal} />}</Bloco>
  ) });
  if (e.rios || !vazio("rios")) pecas.push({ nivel: nRio, el: <Bloco key="rios" titulo="Rios e cheias" erro={e.rios}>{dados.rios && <BlocoRios rios={dados.rios} janela={janela} />}</Bloco> });
  const ordenadas = pecas.map((p, i) => ({ p, i })).sort((a, b) => b.p.nivel - a.p.nivel || a.i - b.i).map((x) => x.p);
  return (
    <div className="ambiente">
      <Atencao motivos={dados.motivos} nivel={dados.nivel} />
      <div className="amb-grade">
        <section className="amb-bloco largo"><MapaRiscos dados={dados} /></section>
        {ordenadas.map((p) => p.el)}
        {(e.ocorrencias || dados.ocorrencias?.cobertura) && (
          <Bloco titulo="Defesa Civil: chamados por mês (histórico)" erro={e.ocorrencias} fechado>
            {dados.ocorrencias?.cobertura && <BlocoOcorrencias o={dados.ocorrencias} />}
          </Bloco>
        )}
        {alagamentos && (
          <Bloco titulo="Onde já alagou perto" fechado>
            <BlocoAlagou a={alagamentos} />
          </Bloco>
        )}
        {(e.recursos || dados.recursos?.cobertura) && (
          <Bloco titulo="Limpeza de canais e lagoas" erro={e.recursos} fechado>
            {dados.recursos?.cobertura && <BlocoRecursos r={dados.recursos} />}
          </Bloco>
        )}
        {vazios.length > 0 && (
          <section className="amb-bloco amb-vazios" aria-label="Sem ocorrência">
            <h3 className="amb-tit">Sem ocorrência</h3>
            <ul className="vazios-lista">{vazios.map((v) => <li key={v}>{v.charAt(0).toUpperCase() + v.slice(1)}</li>)}</ul>
          </section>
        )}
        <Bloco titulo="Fontes e método" fechado>
          <div className="sub">Desastres pelo GDACS (perto = você dentro da área do evento ou a até 500 km); sismos pelo USGS; incêndios pela NASA FIRMS; rios pelo GloFAS (~5 km); chuva observada pelas estações do Cemaden do seu município (leituras de até 3 h){(dados.chuva_municipal?.cobertura || dados.ocorrencias?.cobertura) ? "; estações, Defesa Civil e canais pela fonte municipal, só onde ela cobre" : ""}.</div>
        </Bloco>
      </div>
    </div>
  );
}
