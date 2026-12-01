// Visao geral em cabine (fase.ts): faixa mestre na barra de status e tres colunas fixas, Alertas e acoes (motivos do
// nivel, uma lista so do que fazer, falhas em cadeia), Agora (cards por contexto e mapa) e O que vem (Prepare-se,
// 48 h, semana, vantagem); embaixo, matriz de dominios, diario, fontes e ver mais. A fase so muda a enfase, nunca a
// posicao (FAA AC 25.1322-1, ISA-101). A cadeia nunca muda o nivel.
import { Button, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from "@mui/material";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useBackup, useHistorico } from "../api";
import { distKm } from "../geo";
import { ROTULO, cls, type Backup, type Estado, type HistoricoNiveis, type Nivel, type Ponto } from "../tipos";
import { adiante, aSeguir, entradaDosCards, idaParaCasa, luzDosCards, tarefasPreparo } from "../adiante";
import { agrupar, alarmes, darCiencia, lerDiario, ordenar, registrarDiario, useVersaoCiencia, type Alarme, type Entrada } from "../ciencia";
import { cadeias, modoVisao, type Cadeia } from "../cascata";
import { COLUNAS, FOCO, RECUPERACAO_H, ROTULO_FASE, faseOperacao, type Coluna } from "../fase";
import { diaHora, planoDeAcao, dominios, eventos48h, gravarVistos, lerVistos, motivos, mudancas, type Cards, type Dominio, type Evento, type FocoMapa, type Motivo, type Vistos, validos } from "../visao";
import { ASeguir, ListaPreparo, PrepareSe, Semana, Vantagem } from "./Adiante";
import { MapaSituacao, temNoMapa } from "./MapaSituacao";
import { INTERVALO_CARD, frescor } from "../frescor";
import { ICONE_DOMINIO, Icone, IconeNivel } from "../icones";
import { SeloFrescor } from "./Estado";
import { EstadoChip } from "./Estado";
import { FalhasEmCadeia } from "./FalhasEmCadeia";
import { BlocoStatus, Procedimentos } from "./Status";
import { Planos } from "./Planos";
import { AvisosVisao } from "./AvisosVisao";
import { Resumo } from "./Resumo";
import { etapasAbertas, registrarCrises, terminadas, tipoDoGuia, type TipoPlano } from "../planos";
import { periodicoDoSetor, procedimentos, statusDaTela } from "../status";
import { ha } from "./PainelNoticias";
import { TendenciasVisao } from "./Tendencias";

/** "SEC-06" -> "sec-06" */
export const idAba = (codigo: string) => codigo.toLowerCase();
const CHAVE_ENTROU = "sentinela:entrou";   // a entrada animada so acontece na primeira abertura da sessao
const jaEntrou = () => { try { return sessionStorage.getItem(CHAVE_ENTROU) === "1"; } catch { return true; } };
const HIST_RAIO_KM = 25; // o historico so vale perto do ponto de coleta (.env)
const SETA = { sobe: "▲", desce: "▼", estavel: "▬" } as const;
const rot = (n: Nivel) => ROTULO[String(n)];

/** Um motivo do nivel com o estado de alarme: novo (destaque, "Ciente") ou ciente (compacto). */
/** "Ver no mapa" de um motivo: so quando ele tem camada exata (visao.ts) e ela tem algo desenhavel. */
type VerNoMapa = (m: Motivo) => (() => void) | null;

function LinhaMotivo({ a, ancora, nome, lugar, ver }: { a: Alarme; ancora: (k: string) => string | null; nome: (k: string) => string; lugar: string; ver: VerNoMapa }) {
  const link = ancora(a.card);
  const verMapa = ver(a);
  return (
    <li className={`vg-motivo ${cls(a.nivel as Nivel)} ${a.estado}`}>
      <span className="vg-motivo-lin">
        {a.estado === "novo" && <span className="vg-novo">novo</span>}
        {a.texto}{a.nivel >= 2 && <EstadoChip nivel={a.nivel as Nivel} />}
      </span>
      <span className="vg-meta">
        <span>{`Fonte: ${a.fonte}`}</span>{link && <a href={link}>{`Abrir ${nome(a.card)}`}</a>}
        {verMapa && <button type="button" className="vg-vermapa" onClick={verMapa}>Ver no mapa</button>}
        {a.estado === "novo" && <button type="button" className="vg-ciente" onClick={() => darCiencia([a], lugar)}>Ciente</button>}
      </span>
    </li>
  );
}

function Briefing({ estado, cards, ancora, anterior, lugar, ver }: {
  estado: Estado; cards: Cards; ancora: (k: string) => string | null; anterior: Vistos | null; lugar: string; ver: VerNoMapa;
}) {
  useVersaoCiencia();   // re-desenha quando alguem da ciencia (aqui ou na barra)
  const lista = motivos(estado, cards);
  const al = ordenar(alarmes(lista, lugar));   // mais grave primeiro; no mesmo nivel o novo sobe e o ciente desce
  const nNovos = al.filter((a) => a.estado === "novo").length;
  // aviso oficial, Alerta e Perigo nunca entram em grupo fechado: ficam soltos, na sua posicao
  const protegido = (a: Alarme) => a.card === "avisos" || a.nivel >= 2;
  const grupos = agrupar(al, 3, protegido);
  // o corte de 6 linhas vale so para o que nao e oficial nem grave: esses sempre aparecem
  let livres = 6;
  const visiveis = grupos.filter((g) => (g.itens.length === 1 && protegido(g.itens[0])) || livres-- > 0);
  const ocultos = grupos.length - visiveis.length;
  const mud = mudancas(anterior, estado);
  const nome = (k: string) => estado.setores.find((s) => s.chave === k)?.titulo ?? k;
  return (
    <Paper component="section" id="vg-briefing" tabIndex={-1} className={`vg-brief ${cls(estado.geral)}`} aria-label="Por que este nível">
      <div className="vg-cab">
        <h3 className="amb-tit">Motivos do nível</h3>
        <span className="vg-cab-acoes">
          {nNovos > 1 && <button type="button" className="vg-ciente" onClick={() => darCiencia(al.filter((a) => a.estado === "novo"), lugar)}>{`Ciente de todos (${nNovos})`}</button>}
          <EstadoChip nivel={estado.geral} />
        </span>
      </div>
      {lista.length ? (
        <ul className="vg-motivos">
          {visiveis.map((g) => (g.itens.length === 1
            ? <LinhaMotivo key={g.itens[0].id} a={g.itens[0]} ancora={ancora} nome={nome} lugar={lugar} ver={ver} />
            : (
              <li key={`g-${g.card}`} className={`vg-motivo vg-grupo ${cls(Math.max(...g.itens.map((x) => x.nivel)) as Nivel)}`}>
                <details>
                  <summary className="vg-motivo-lin">
                    {g.itens.some((x) => x.estado === "novo") && <span className="vg-novo">{`${g.itens.filter((x) => x.estado === "novo").length} novo(s)`}</span>}
                    {`${nome(g.card)}: ${g.itens[0].texto} · +${g.itens.length - 1} parecido(s)`}
                  </summary>
                  <ul className="vg-motivos">{g.itens.map((a) => <LinhaMotivo key={a.id} a={a} ancora={ancora} nome={nome} lugar={lugar} ver={ver} />)}</ul>
                </details>
              </li>
            )))}
          {ocultos > 0 && <li className="vg-motivo vg-meta">{`Mais ${ocultos} motivo(s) nos cards.`}</li>}
        </ul>
      ) : <div className="amb-txt">{`Nada fora do normal nas fontes monitoradas para a sua posição (${estado.setores.length} domínios checados).`}</div>}
      {anterior && Date.now() - anterior.ts > 10 * 60_000 && (
        <div className="vg-mudou">
          {`Desde sua última visita (${new Date(anterior.ts).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "")}): `}
          {mud.length ? mud.map((m, i) => (
            <span key={m.chave}>{i > 0 && "; "}<a href={ancora(m.chave) ?? undefined}>{m.titulo}</a>{` passou de ${rot(m.de)} para `}<b className={cls(m.para)}>{rot(m.para)}</b></span>
          )) : "nenhum card mudou de nível."}
        </div>
      )}
    </Paper>
  );
}

/** Diario (Dataminr/Everbridge): cada mudanca de nivel com a hora, 7 dias, mais nova primeiro. So neste navegador. */
function Diario({ entradas, ancora, aberto }: { entradas: Entrada[]; ancora: (k: string) => string | null; aberto: boolean }) {
  if (!entradas.length) return null;
  const quando = (t: number) => new Date(t).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "");
  return (
    <details className="vg-situacao vg-diario" open={aberto}>
      <summary>{`Diário: ${entradas.length} mudança(s) em 7 dias`}</summary>
      <ol className="vg-diario-lista">
        {[...entradas].reverse().slice(0, 30).map((e, i) => (
          <li key={`${e.t}-${e.chave}-${i}`} className={cls(e.para)}>
            <span className="vg-diario-hora">{quando(e.t)}</span>
            {ancora(e.chave) ? <a href={ancora(e.chave)!}>{e.titulo}</a> : <span>{e.titulo}</span>}
            <span>{`${rot(e.de)} → `}<b className={cls(e.para)}>{rot(e.para)}</b></span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Um card por contexto, na ordem fixa dos contextos (memoria espacial): nivel com forma, resumo, dado velho e link. */
function CardsContexto({ estado, cards, agora }: { estado: Estado; cards: Cards; agora: number }) {
  return (
    <section className="vg-cards resumo" aria-label="Contextos">
      {estado.setores.map((s) => {
        const p = periodicoDoSetor(cards, s.chave);
        return (
          <a key={s.chave} className={`mini ${cls(s.nivel)}`} href={`#${idAba(s.codigo)}`}>
            <span className="cab">
              <Icone nome={ICONE_DOMINIO[s.chave] ?? "info"} className="ic ic-card" />
              <span className="tit">{s.titulo}</span>
              <EstadoChip nivel={s.nivel} rotulo={s.rotulo} />
            </span>
            <span className="res">{s.resumo}</span>
            {p && <SeloFrescor f={frescor(p as never, INTERVALO_CARD[s.chave] ?? 600_000, agora)} />}
          </a>
        );
      })}
    </section>
  );
}

/** Raias: cada evento na primeira raia livre (sem sobrepor rotulos). */
function raias(ev: Evento[], de: number, span: number) {
  const fimRaia: number[] = [];
  return ev.map((e) => {
    const x0 = (e.ini - de) / span;
    const x1 = Math.max(x0 + 0.16, ((e.fim ?? e.ini) - de) / span); // rotulo ocupa ~16% da largura
    let r = fimRaia.findIndex((f) => f <= x0);
    if (r === -1) { r = fimRaia.length; fimRaia.push(0); }
    fimRaia[r] = x1;
    return { e, r, x0, x1: ((e.fim ?? e.ini) - de) / span };
  });
}

function Proximas48({ cards, agora, ancora, compacta = false }: { cards: Cards; agora: number; ancora: (k: string) => string | null; compacta?: boolean }) {
  const ev = eventos48h(cards, agora);
  const span = 48 * 3_600_000;
  const pos = raias(ev, agora, span);
  const nRaias = Math.max(1, ...pos.map((p) => p.r + 1));
  const marcas = Array.from({ length: 9 }, (_, i) => agora + i * 6 * 3_600_000);
  const hora = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dia = (t: number) => new Date(t).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return (
    <Paper component="section" className="vg-48" aria-label="Próximas 48 horas">
      <h3 className="amb-tit">Próximas 48 h</h3>
      {ev.length === 0 ? <div className="amb-txt">Nada relevante previsto nas próximas 48 h (chuva forte, rajadas, calor, poluição, ressaca ou avisos).</div> : compacta ? null : (
        <div className="vg-trilha" style={{ height: `${nRaias * 26 + 26}px` }}>
          {marcas.map((t, i) => (
            <span key={t} className={`vg-marca${i % 2 ? " impar" : ""}`} style={{ left: `${(i / 8) * 100}%` }}>
              <small>{i === 0 ? "agora" : `${new Date(t).getHours() < 6 || i === 1 ? dia(t) + " " : ""}${hora(t).slice(0, 2)}h`}</small>
            </span>
          ))}
          {pos.map(({ e, r, x0, x1 }, i) => {
            const link = ancora(e.card);
            const largura = e.fim ? Math.max(0.6, (x1 - x0) * 100) : 0;
            return (
              <a key={i} className={`vg-ev ${cls(e.nivel as Nivel)}${e.fim ? " faixa" : ""}`} href={link ?? undefined}
                style={{ left: `${Math.min(x0 * 100, 99)}%`, top: `${r * 26}px` }}
                title={`${e.nivel ? `${ROTULO[String(e.nivel)]}: ` : ""}${e.rotulo}, ${diaHora(e.ini)}: ${e.detalhe}`}>
                {e.fim && <i className="vg-barra" style={{ width: `${largura}%` }} />}
                {/* forma do nivel no lugar do ponto: a gravidade le-se sem cor (o losango antigo confundia com Alerta) */}
                <span className="vg-ev-rot"><IconeNivel nivel={e.nivel as Nivel} />{e.rotulo} <span className="vg-ev-hora">{hora(e.ini)}</span></span>
              </a>
            );
          })}
        </div>
      )}
      <ul className={`vg-lista-ev${compacta ? " visivel" : ""}`}>
        {ev.map((e, i) => <li key={i}>{`${e.rotulo}, ${diaHora(e.ini)}.${e.detalhe ? ` ${e.detalhe.charAt(0).toUpperCase()}${e.detalhe.slice(1)}.` : ""}`}</li>)}
      </ul>
    </Paper>
  );
}

function Tira({ niveis }: { niveis: (0 | 1 | 2 | null)[] }) {
  return (
    <span className="vg-tira" aria-label={`histórico: ${niveis.filter((n) => n).length} bloco(s) de atenção em 7 dias`}>
      {niveis.map((n, i) => <i key={i} className={cls(n)} />)}
    </span>
  );
}

/** Tabela de dominios, do mais grave ao normal. soAtencao (modo Atencao): os normais e sem dados ficam recolhidos
 *  (no DOM, escondidos) atras de um botao. Colunas largas (atualizado, 7 dias) somem no celular. */
function Matriz({ lista, agora, ancora, hist, soAtencao = false }: {
  lista: Dominio[]; agora: number; ancora: (k: string) => string | null; hist: HistoricoNiveis | null; soAtencao?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const linha = (d: Dominio, i: number) => {
    const link = ancora(d.chave);
    return (
      <TableRow key={`${d.nome}-${i}`} className={`vg-dom ${cls(d.nivel)}`} hover>
        <TableCell component="th" scope="row">
          {link ? <a className="vg-nome" href={link}>{d.nome}</a> : <span className="vg-nome">{d.nome}</span>}
          <div className="vg-det">{d.detalhe}{d.fora && <span className="vg-fora">{` Fonte fora do ar: ${d.fora}.`}</span>}</div>
        </TableCell>
        <TableCell><EstadoChip nivel={d.nivel} /></TableCell>
        <TableCell align="right" className="vg-valor">
          {d.valor}{d.tendencia && <small className={`vg-tend ${d.tendencia}`} title={`tendência: ${d.tendencia}`}>{SETA[d.tendencia]}</small>}
        </TableCell>
        <TableCell align="right" className="vg-quando col-larga">{d.atualizado ? ha(d.atualizado, agora) : "—"}</TableCell>
        {hist && <TableCell className="vg-hist col-larga">{d.historico && hist.niveis[d.historico] ? <Tira niveis={hist.niveis[d.historico]} /> : null}</TableCell>}
      </TableRow>
    );
  };
  const fora = soAtencao ? lista.filter((d) => (d.nivel ?? 0) > 0) : lista;
  const resto = soAtencao ? lista.filter((d) => !((d.nivel ?? 0) > 0)) : [];
  return (
    <section className="vg-matriz" aria-label="Domínios">
      <div className="vg-cab"><h3 className="amb-tit">{soAtencao ? "Domínios fora do normal" : "Domínios"}</h3></div>
      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Domínio</TableCell>
              <TableCell>Estado</TableCell>
              <TableCell align="right">Valor</TableCell>
              <TableCell align="right" className="col-larga">Atualizado</TableCell>
              {hist && <TableCell className="col-larga">{`7 dias (blocos de ${hist.bloco_h} h)`}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>{fora.map(linha)}</TableBody>
          {resto.length > 0 && <TableBody className="vg-normais" hidden={!aberto}>{resto.map((d, i) => linha(d, fora.length + i))}</TableBody>}
        </Table>
      </TableContainer>
      {resto.length > 0 && (
        <Button size="small" className="vg-mostrar" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
          {aberto ? "Esconder os normais" : `Mostrar os ${resto.length} normais ou sem dados`}
        </Button>
      )}
    </section>
  );
}

const CLASSE_HD: Record<string, string> = { ok: "n0", local: "n1", atrasado: "n1", vazio: "n1", sem_hd: "n3" };
const CLASSE_DRIVE: Record<string, string> = { ok: "n0", atrasado: "n1", nao_configurado: "n1", sem_hd: "n1", erro: "n3" };
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

/** Uma linha com o estado das copias de seguranca: a memoria de crise so vale se estiver fora deste computador. */
const kb = (b: number) => `${(b / 1024).toFixed(b < 10240 ? 1 : 0).replace(".", ",")} KB`;

/** Quanto o celular baixa (fase T): abertura sem mudanca ~0,3 KB por arquivo (304); com estado novo, so o estado. */
export function custoPagina(t: { estado: number; pontos: number; codigo: number; arquivos: number }) {
  return {
    resumo: `Abrir o Modo Rua: ${kb(t.estado)} se houver novidade (sem novidade ~1 KB)`,
    detalhe: `estado ${kb(t.estado)} a cada 15 min · pontos ${kb(t.pontos)} quando mudam · código ${kb(t.codigo)} só na 1ª vez e no que mudar (${t.arquivos} arquivos)`,
  };
}

export function Copias({ b }: { b: Backup }) {
  const hd = b.hd.estado === "ok" ? `HD externo ${hm(b.hd.ultima_copia)}` : `HD externo: ${b.hd.mensagem}`;
  const dr = b.drive.estado === "ok" ? `Google Drive ${hm(b.drive.ultimo_ok)}`
    : b.drive.estado === "nao_configurado" ? "Google Drive não configurado (sh backup/configurar-drive.sh)"
      : `Google Drive: ${b.drive.mensagem || b.drive.estado}${b.drive.ultimo_ok ? ` · último envio ${hm(b.drive.ultimo_ok)}` : ""}`;
  return (
    <div className="vg-copias" aria-label="Cópias de segurança">
      <span className="fraco">Cópias de segurança:</span>
      <span className={CLASSE_HD[b.hd.estado] ?? "nx"}><i className="led" />{hd}</span>
      <span className={CLASSE_DRIVE[b.drive.estado] ?? "nx"}><i className="led" />{dr}</span>
      {b.pagina && (
        <span className={CLASSE_DRIVE[b.pagina.estado] ?? "nx"}><i className="led" />
          {b.pagina.estado === "ok" ? <>{"Página de crise "}{b.pagina.endereco ? <a href={b.pagina.endereco} target="_blank" rel="noopener noreferrer">{hm(b.pagina.ultimo_ok)}</a> : hm(b.pagina.ultimo_ok)}</>
            : b.pagina.estado === "nao_configurado" ? "Página de crise não configurada (FIREBASE_PROJETO e CRISE_SENHA)"
              : `Página de crise: ${b.pagina.mensagem || b.pagina.estado}`}
        </span>
      )}
      {b.pagina?.tamanhos && <span className="nx" title={custoPagina(b.pagina.tamanhos).detalhe}>{custoPagina(b.pagina.tamanhos).resumo}</span>}
    </div>
  );
}

/** Condicoes ativas medidas (raizes da cadeia), no vocabulario do motor adiante. */
export function ativasDaCadeia(cadeia: Cadeia): Set<string> {
  const tipos = new Set(cadeia.raizes.map((r) => r.tipo));
  const saida = new Set<string>(tipos);
  if (tipos.has("energia")) saida.add(tipos.has("internet") ? "apagao_regional" : "queda_energia");
  return saida;
}

export type ModoTela = "normal" | "preparar" | "atencao" | "crise";

export function VisaoGeral({ estado, cards: brutos = {}, ponto = null, pos = null, casa = null, ancora, lugar = "minha" }: {
  estado: Estado; cards?: Cards; ponto?: Ponto | null; ancora?: (chave: string) => string | null;
  pos?: Ponto | null;  // posicao real do navegador (null com lugar escolhido): prazo para chegar em casa
  casa?: Ponto | null; // casa da conta
  lugar?: string; // "minha" ou o nome do lugar escolhido: "desde sua ultima visita" e guardado por lugar
}) {
  const entrada = useRef(!jaEntrou()).current;
  useEffect(() => { try { sessionStorage.setItem(CHAVE_ENTROU, "1"); } catch { /* sem armazenamento: sem animar de novo */ } }, []);
  const link = ancora ?? ((k: string) => {
    const s = estado.setores.find((x) => x.chave === k);
    return s ? `#${idAba(s.codigo)}` : null;
  });
  const cards = validos(brutos);
  const anterior = useRef<{ lugar: string; v: Vistos | null }>({ lugar, v: lerVistos(lugar) });
  if (anterior.current.lugar !== lugar) anterior.current = { lugar, v: lerVistos(lugar) };
  const [diario, setDiario] = useState<Entrada[]>(() => lerDiario(lugar));
  useEffect(() => {
    gravarVistos(estado, Date.now(), lugar);
    setDiario(registrarDiario(estado, lugar));
  }, [estado, lugar]);
  const { dados: brutoHist } = useHistorico();
  const { dados: copias } = useBackup();
  const hist = brutoHist?.niveis && brutoHist.ponto ? brutoHist : null;
  const perto = hist && (!ponto || distKm(ponto, hist.ponto) <= HIST_RAIO_KM) ? hist : null;
  const agora = Date.now();
  // falhas em cadeia e modo da tela (a cadeia nunca muda o nivel; so a ordem e o destaque das secoes)
  const cadeia = cadeias(cards, agora);
  const modoBase = modoVisao(estado, cadeia);
  // o que vem pela frente; crise real > atencao > prepare-se (risco previsto em 48 h) > normal
  const ativas = ativasDaCadeia(cadeia);
  const ad = adiante({ entrada: entradaDosCards(cards), agora, luz: luzDosCards(cards, agora), ida: idaParaCasa(pos, casa),
    ativas, crise: modoBase === "crise", pos: pos ?? ponto });
  const modo: ModoTela = modoBase === "normal" && ad.modo === "preparar" ? "preparar" : modoBase;
  // procedimentos ativos -> tipos de crise; a memoria anota o fim de cada um (planos.ts) para a Recuperacao
  const procs = procedimentos(cadeia, cards);
  const ativos = [...new Set(procs.map((x) => tipoDoGuia(x.chave)).filter((t): t is TipoPlano => !!t))];
  const chaveAtivos = ativos.join(",");
  const [fins, setFins] = useState(() => Object.fromEntries(terminadas(lugar, agora).map((x) => [x.tipo, x.fim])) as Partial<Record<TipoPlano, number>>);
  useEffect(() => { setFins(registrarCrises(chaveAtivos ? (chaveAtivos.split(",") as TipoPlano[]) : [], lugar)); }, [chaveAtivos, lugar]);
  const recentes = (Object.entries(fins) as [TipoPlano, number][]).filter(([, f]) => agora - f < RECUPERACAO_H * 3_600_000).map(([t]) => t);
  const fase = faseOperacao({ geral: estado.geral, modo: modoBase, preparar: ad.modo === "preparar", diario, agora, terminou: recentes.length > 0 });
  const abertas = etapasAbertas({ ativos, terminados: fase === "recuperacao" ? recentes : [],
    previsto: fase === "preparacao" ? tipoDoGuia(ad.janela?.guia) : null });
  const lista = dominios(estado, cards);
  // link "Abrir card X" nos baloes do mapa: o mesmo endereco e titulo do "Abrir card" dos motivos
  const abrirCard = (k: string) => {
    const href = link(k);
    return href ? { href, nome: estado.setores.find((x) => x.chave === k)?.titulo ?? k } : null;
  };
  // "Ver no mapa": o pedido desce ao mapa de situacao (abre, liga a camada sem gravar, enquadra, rola e foca a linha)
  const [focoMapa, setFocoMapa] = useState<FocoMapa | null>(null);
  const ver: VerNoMapa = (m) => (m.camada && temNoMapa(cards, m.camada, m.alvo)
    ? () => setFocoMapa((f) => ({ camada: m.camada!, alvo: m.alvo, n: (f?.n ?? 0) + 1 })) : null);
  const brief = <Briefing key="brief" estado={estado} cards={cards} ancora={link} anterior={anterior.current.v} lugar={lugar} ver={ver} />;
  const cad = <FalhasEmCadeia key="cadeia" cadeia={cadeia} modo={modoBase} agora={agora} ancora={link} />;
  // fora do normal, a matriz mostra so o que saiu do normal (o resto atras do botao); a posicao nao muda
  const matriz = <Matriz key="matriz" lista={lista} agora={agora} ancora={link} hist={perto} soAtencao={modo !== "normal"} />;
  // coluna estreita: as 48 h em lista (a trilha precisa de largura para nao sobrepor rotulos)
  const prox = <Proximas48 key="prox" cards={cards} agora={agora} ancora={link} compacta />;
  // STATUS (ECAM): o que esta fora do ar e o que isso limita, no fim de Alertas e acoes; substitui a linha de fontes
  const stat = <BlocoStatus key="status" s={statusDaTela(cadeia, cards, estado, agora)} ancora={link}
    extra={hist && !perto ? <div className="vg-meta"><span>Histórico de 7 dias oculto: só existe para o ponto de coleta do servidor.</span></div> : null} />;
  const proc = <Procedimentos key="proc" lista={procs} agora={agora} />;
  const diar = <Diario key="diario" entradas={diario} ancora={link} aberto={modo !== "normal"} />;
  const mais = (cards.tendencias?.dados || (copias?.hd && copias.drive)) ? (
    <details key="mais" className="vg-mais">
      <summary>Ver mais: tendências de 2 anos e cópias de segurança</summary>
      {cards.tendencias?.dados && <TendenciasVisao t={cards.tendencias.dados} ancora={link} />}
      {copias?.hd && copias.drive && <Copias b={copias} />}
    </details>
  ) : null;
  const prep = ad.janela ? <PrepareSe key="prep" ad={ad} agora={agora} ancora={link} /> : null;
  // uma lista so de acoes: o que a condicao medida pede agora + as tarefas do Prepare-se, sem repetir
  const plano = planoDeAcao(cards, ad.janela ? tarefasPreparo(ad, agora) : []);
  const acoesLista = <ListaPreparo key="acoes" tarefas={plano} titulo="O que fazer" agora={agora} ancora={link} max={6} classe="vg-acoes" />;
  const seguir = modo === "crise" ? <ASeguir key="seguir" lista={aSeguir(ad, ativas, agora)} ancora={link} /> : null;
  const vant = ad.janela ? null : <Vantagem key="vant" ad={ad} agora={agora} ancora={link} />;
  const semana = <Semana key="semana" dias={ad.semana} ancora={link} />;
  const centro = ponto ?? (cards.tempo?.dados ? { lat: cards.tempo.dados.lat, lon: cards.tempo.dados.lon } : null);
  // faixa larga logo abaixo da cabine, aberta em qualquer fase; no Normal o radar so consulta se a pessoa ligar
  const mapaSit = <MapaSituacao cards={cards} centro={centro} casa={casa} abertoInicial poupar={modo === "normal"}
    foco={focoMapa} aoLimparFoco={() => setFocoMapa(null)} abrirCard={abrirCard} />;
  // posicao fixa em qualquer fase (so a enfase muda): cabine de 3 colunas e, embaixo, matriz, diario, fontes e mais
  const conteudo: Record<Coluna, ReactNode[]> = {
    alertas: [<AvisosVisao key="avisos" avisos={cards.avisos} ancora={link} ver={(id) => ver({ nivel: 0, texto: "", card: "avisos", fonte: "", camada: "avisos", alvo: id })} />, brief, acoesLista, proc, cad, stat],
    agora: [<CardsContexto key="cards" estado={estado} cards={cards} agora={agora} />],
    vem: [prep, seguir, prox, semana, vant],
  };
  const foco = FOCO[fase];
  // resumo no topo: os eventos das 48 h (ele escolhe o proximo que nao repete a manchete) e a primeira acao da lista unica
  const eventos = eventos48h(cards, agora);
  return (
    <section className={`visao modo-${modo} fase-${fase}${entrada ? " entrada" : ""}`} data-modo={modo} data-fase={fase} aria-labelledby="tit-visao">
      <h2 id="tit-visao">Visão geral</h2>
      <Resumo estado={estado} motivos={motivos(estado, cards)} lugar={lugar} eventos={eventos} acao={plano[0] ?? null} nAcoes={plano.length}
        agora={agora} ancora={link} />
      <div className="vg-cabine">
        {COLUNAS.map((col) => (
          <section key={col.chave} className={`vg-col vg-col-${col.chave}${foco === col.chave ? " foco" : ""}`} aria-labelledby={`vg-col-${col.chave}`}>
            <h3 className="vg-col-tit" id={`vg-col-${col.chave}`}>
              {col.titulo}{foco === col.chave && <span className="vg-col-foco">{`em foco · ${ROTULO_FASE[fase]}`}</span>}
            </h3>
            {conteudo[col.chave]}
          </section>
        ))}
      </div>
      {mapaSit}
      <Planos abertas={abertas} fins={fins} agora={agora} />
      {matriz}{diar}{mais}
    </section>
  );
}
