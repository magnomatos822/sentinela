// Selos (Chip do MUI) com a palavra e a cor do estado. Cor nunca sozinha.
import { Chip } from "@mui/material";
import type { Frescor } from "../frescor";
import { Icone, IconeNivel } from "../icones";
import { ROTULO, type Nivel } from "../tipos";

const COR = { 0: "success", 1: "warning", 2: "alerta", 3: "error" } as const;

/** Estado do Sentinela: Normal, Atencao, Alerta, Perigo ou Sem dados. */
export function EstadoChip({ nivel, rotulo, className, grande = false }: { nivel: Nivel; rotulo?: string; className?: string; grande?: boolean }) {
  return (
    <Chip className={`vg-estado${className ? ` ${className}` : ""}`} label={rotulo ?? ROTULO[String(nivel)]}
      icon={<IconeNivel nivel={nivel} />} color={nivel == null ? "default" : COR[nivel]} size={grande ? "medium" : "small"} />
  );
}

/** Nivel com o nome que a propria fonte usa (ex.: Alerta do protocolo de calor, "alto", "baixo"); a cor vem da classe
 *  (n0/n1/n2/n3, id-1..4, prot-txt-1..5 em tema.css). Primeira letra maiuscula para ler como os outros selos. */
export function SeloFonte({ classe, texto }: { classe: string; texto: string }) {
  return <Chip className={`saude-nivel ${classe}`} label={texto.charAt(0).toUpperCase() + texto.slice(1)} />;
}

/** Dado atrasado ou velho (ISA-101): selo com relogio e fundo hachurado; dado em dia nao mostra nada. */
export function SeloFrescor({ f, className }: { f: Frescor; className?: string }) {
  if (f.estado !== "atrasado" && f.estado !== "velho") return null;
  return (
    <Chip className={`selo-frescor ${f.estado}${className ? ` ${className}` : ""}`} icon={<Icone nome="relogio" className="ic ic-nivel" />}
      label={f.estado === "velho" ? `Velho: ${f.texto}` : `Atrasado: ${f.texto}`} />
  );
}
