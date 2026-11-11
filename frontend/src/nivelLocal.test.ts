import { describe, expect, it } from "vitest";
import { ajustarEstado, deAvisos, deMar, deRiscos, deSaude, resumoMar, resumoRiscos, resumoSaude } from "./nivelLocal";
import { marCosta } from "./teste/mar";
import { riscosCard, saudeCard } from "./teste/blocos";
import { avisos } from "./teste/avisos";
import { estadoTeste } from "./teste/dados";

describe("nivel pela posicao do usuario", () => {
  it("avisos, saúde e riscos substituem o card e o nivel geral e recalculado", () => {
    const e = estadoTeste(); // backend: geral 1; noticias em 2
    const semNoticias = { ...e, setores: e.setores.filter((s) => s.chave !== "noticias") };
    const verde = ajustarEstado(semNoticias, { avisos: deAvisos(avisos({ nivel: 0, ativos: [] })),
      saude: deSaude(saudeCard({ nivel: 0, motivos: [] })), riscos: deRiscos(riscosCard({ nivel: 0, motivos: [] })) });
    expect(verde.setores.find((s) => s.chave === "avisos")).toMatchObject({ nivel: 0, rotulo: "VERDE",
      resumo: "Nenhum aviso ativo na sua localização · fonte INMET" });
    expect(verde.geral).toBe(0); // o AMARELO do backend (ponto fixo) nao vale para este usuario
    const ris = ajustarEstado(semNoticias, { avisos: null, riscos: deRiscos(riscosCard()) });
    expect(ris.geral).toBe(2);
    expect(ris.setores.find((s) => s.chave === "riscos")).toMatchObject({ nivel: 2, rotulo: "VERMELHO",
      resumo: "1 sismo(s) em 24 h · 1 alerta(s) GDACS perto de você" });
  });
  it("sem dados mantem o backend; avisos sem cobertura viram SEM DADOS", () => {
    const e = estadoTeste();
    expect(ajustarEstado(e, { avisos: null, saude: null, riscos: null })).toBe(e);
    const fora = ajustarEstado(e, { avisos: deAvisos(avisos({ cobertura: false, fonte: null, nivel: 0 })) });
    expect(fora.setores.find((s) => s.chave === "avisos")).toMatchObject({ nivel: null, rotulo: "SEM DADOS" });
  });
  it("resumos de saúde e riscos com e sem blocos", () => {
    expect(resumoSaude(saudeCard())).toBe("Ar moderado (AQI 53) · 1 surto(s) recente(s) no seu país");
    expect(resumoSaude(saudeCard({ ar: null, surtos: null }))).toBe("Sem dados de saúde para este ponto");
    expect(resumoRiscos(riscosCard({ sismos: null, desastres: null }))).toBe("Sem dados de riscos naturais para este ponto");
  });
});

describe("mar e costa", () => {
  it("litoral substitui o card; interior oculta o card da barra e da visao geral", () => {
    const e = estadoTeste(); // setor 3 e o mar
    const litoral = ajustarEstado(e, { mar: deMar(marCosta({ nivel: 1, motivos: ["ressaca"] })) });
    expect(litoral.setores.find((s) => s.chave === "mar")).toMatchObject({ nivel: 1, rotulo: "AMARELO" });
    const interior = ajustarEstado(e, { mar: deMar(marCosta({ litoral: false, serie: [], mares: [], proximas_mares: [] })) });
    expect(interior.setores.find((s) => s.chave === "mar")).toBeUndefined();
    expect(interior.setores).toHaveLength(e.setores.length - 1);
  });
  it("resumo", () => {
    expect(resumoMar(marCosta())).toBe("ondas 1.2 m · preamar 13:54 (+1.1 m) · água 30 °C · maré de sizígia");
    expect(resumoMar(marCosta({ litoral: false }))).toBe("Longe do mar: não se aplica");
  });
});
