// Tempestade com raios se aproximando (GET /api/tempestade, GOES-19 GLM): no card Tempo, so quando ha celula perto.
// Diz onde esta, de que lado vem, a que velocidade, quando chega, a intensidade e o que pode trazer, com fonte e atraso.
import { Paper } from "@mui/material";
import { IconeNivel } from "../icones";
import { cls, type CelulaTempestade, type Nivel, type Tempestade } from "../tipos";
import { EstadoChip } from "./Estado";

const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Frase curta de uma celula: "a 25 km, vindo de NE a 30 km/h · chega em ~40 min (16:20)". */
export function fraseCelula(c: CelulaTempestade, agora: number): string {
  const vindo = c.vel_kmh != null && c.rumo != null ? `, vindo de ${c.de} a ${c.vel_kmh} km/h` : ", parada ou sem direção definida";
  const quando = c.chega ? (c.eta_min ? ` · chega em ~${c.eta_min} min (${hora(agora + c.eta_min * 60_000)})` : " · sobre você agora")
    : c.vel_kmh ? ` · deve passar a ${Math.round(c.menor_km)} km` : "";
  return `a ${Math.round(c.dist_km)} km${vindo}${quando}`;
}

export function BlocoTempestade({ t, agora = Date.now() }: { t: Tempestade | null; agora?: number }) {
  if (!t || !t.cobertura || (!t.celulas.length && (t.nivel ?? 0) === 0)) return null;
  const principal = t.celulas[0];
  return (
    <Paper component="section" className={`tempestade ${cls(t.nivel)}`} aria-label="Tempestade se aproximando">
      <div className="tempestade-cab">
        <IconeNivel nivel={t.nivel} className="ic ic-nivel tempestade-forma" />
        <h3 className="amb-tit">{principal?.chega ? "Tempestade com raios a caminho" : "Tempestade com raios perto"}</h3>
        <EstadoChip nivel={t.nivel as Nivel} />
      </div>
      {principal && (
        <p className="tempestade-frase">
          <b>{`Tempestade ${principal.intensidade}${principal.salto ? " (raios aumentando)" : ""}`}</b>{` ${fraseCelula(principal, agora)}.`}
        </p>
      )}
      {t.raio_mais_perto_km != null && t.raio_mais_perto_km <= 20 && <p className="tempestade-raio">{`Raio a ${Math.round(t.raio_mais_perto_km)} km de você nos últimos 10 min.`}</p>}
      {t.efeitos.length > 0 && <ul className="tempestade-efeitos">{t.efeitos.map((e) => <li key={e}>{e}</li>)}</ul>}
      {t.celulas.length > 1 && (
        <details className="tempestade-outras"><summary>{`Outras ${t.celulas.length - 1} célula(s) perto`}</summary>
          <ul>{t.celulas.slice(1).map((c) => <li key={c.id}>{`${c.intensidade}: ${fraseCelula(c, agora)}`}</li>)}</ul>
        </details>
      )}
      <p className="sub">{`Raios do satélite ${t.fonte}${t.atraso_s != null ? `, de ${Math.round(t.atraso_s / 60) || 1} min atrás` : ""}. ${t.nota}`}</p>
    </Paper>
  );
}
