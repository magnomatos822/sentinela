// Tempestade se aproximando, com ou sem raios (GET /api/tempestade): no card Tempo, so quando ha celula perto ou estacao
// medindo algo. Diz onde esta, de que lado vem, a que velocidade, quando chega, a intensidade, se tem raios ou so a nuvem
// (chuva estimada), o que as estacoes da regiao medem agora e o que pode trazer, com fonte e atraso.
import { Paper } from "@mui/material";
import { IconeNivel } from "../icones";
import { cls, type CelulaTempestade, type EstacaoTempo, type Nivel, type Tempestade } from "../tipos";
import { EstadoChip } from "./Estado";

const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Frase curta de uma celula: "a 25 km, vindo de NE a 30 km/h · chega em ~40 min (16:20)". */
export function fraseCelula(c: CelulaTempestade, agora: number): string {
  const vindo = c.vel_kmh != null && c.rumo != null ? `, vindo de ${c.de} a ${c.vel_kmh} km/h` : ", parada ou sem direção definida";
  const quando = c.chega ? (c.eta_min ? ` · chega em ~${c.eta_min} min (${hora(agora + c.eta_min * 60_000)})` : " · sobre você agora")
    : c.vel_kmh ? ` · deve passar a ${Math.round(c.menor_km)} km` : "";
  return `a ${Math.round(c.dist_km)} km${vindo}${quando}`;
}

/** "Tempestade forte com raios (raios aumentando)" ou "Tempestade forte sem raios (se fortalecendo), chuva estimada de ~40 mm/h". */
export function nomeCelula(c: CelulaTempestade): string {
  const raios = c.com_raios !== false;
  const salto = c.salto ? (raios ? " (raios aumentando)" : " (se fortalecendo)") : "";
  const chuva = !raios && c.chuva_mmh ? `, chuva estimada de ~${Math.round(c.chuva_mmh)} mm/h` : "";
  return `Tempestade ${c.intensidade} ${raios ? "com raios" : "sem raios"}${salto}${chuva}`;
}

const fraseEstacao = (e: EstacaoTempo) => `${e.nome} (a ${Math.round(e.km)} km${e.aprox ? ", posição aproximada" : ""}): ${e.texto}`;

export function BlocoTempestade({ t, agora = Date.now() }: { t: Tempestade | null; agora?: number }) {
  const medindo = (t?.estacoes ?? []).filter((e) => e.texto);
  if (!t || !t.cobertura || (!t.celulas.length && !medindo.length && (t.nivel ?? 0) === 0)) return null;
  const principal = t.celulas[0];
  const raios = principal ? principal.com_raios !== false : false;
  const titulo = !principal ? "Tempo medido na região"
    : `Tempestade ${raios ? "com raios" : "sem raios"} ${principal.chega ? "a caminho" : "perto"}`;
  const atraso = [t.atraso_s != null && raios ? `raios de ${Math.round(t.atraso_s / 60) || 1} min atrás` : null,
    t.nuvem_atraso_s != null ? `imagem da nuvem de ${Math.round(t.nuvem_atraso_s / 60)} min atrás` : null].filter(Boolean).join("; ");
  return (
    <Paper component="section" className={`tempestade ${cls(t.nivel)}`} aria-label="Tempestade se aproximando">
      <div className="tempestade-cab">
        <IconeNivel nivel={t.nivel} className="ic ic-nivel tempestade-forma" />
        <h3 className="amb-tit">{titulo}</h3>
        <EstadoChip nivel={t.nivel as Nivel} />
      </div>
      {principal && (
        <p className="tempestade-frase"><b>{nomeCelula(principal)}</b>{` ${fraseCelula(principal, agora)}.`}</p>
      )}
      {principal?.confirmada?.length ? <p className="tempestade-confirma">{`Confirmada em terra: ${principal.confirmada.map((x) => `${x.nome}, ${x.texto}`).join("; ")}.`}</p> : null}
      {t.raio_mais_perto_km != null && t.raio_mais_perto_km <= 20 && <p className="tempestade-raio">{`Raio a ${Math.round(t.raio_mais_perto_km)} km de você nos últimos 10 min.`}</p>}
      {t.efeitos.length > 0 && <ul className="tempestade-efeitos">{t.efeitos.map((e) => <li key={e}>{e}</li>)}</ul>}
      {t.celulas.length > 1 && (
        <details className="tempestade-outras"><summary>{`Outras ${t.celulas.length - 1} tempestade(s) perto`}</summary>
          <ul>{t.celulas.slice(1).map((c) => <li key={c.id}>{`${nomeCelula(c)}: ${fraseCelula(c, agora)}`}</li>)}</ul>
        </details>
      )}
      {medindo.length > 0 && (
        <details className="tempestade-estacoes" open={!principal}><summary>{`Medido em terra na região: ${medindo.length} estação(ões)`}</summary>
          <ul>{medindo.map((e) => <li key={e.nome} className={e.nivel ? cls(e.nivel as Nivel) : undefined}>{fraseEstacao(e)}</li>)}</ul>
        </details>
      )}
      <p className="sub">{`Fontes: ${t.fonte}${atraso ? ` (${atraso})` : ""}. ${t.nota}`}</p>
    </Paper>
  );
}
