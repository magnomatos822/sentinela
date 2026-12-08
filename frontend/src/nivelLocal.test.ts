import { describe, expect, it } from "vitest";
import { AGUARDANDO_LUGAR, ajustarEstado, outroPonto, deAvisos, deConectividade, deMar, deRiscos, deSaude, deTempo, resumoInfra, resumoMar, resumoRiscos, resumoSaude, resumoTempo } from "./nivelLocal";
import { tempoCard } from "./teste/tempo";
import { marCosta } from "./teste/mar";
import { chuvaCemaden, infraCard, riscosCard, saudeCard } from "./teste/blocos";
import { avisos } from "./teste/avisos";
import { estadoTeste } from "./teste/dados";

describe("nivel pela posicao do usuario", () => {
  it("avisos, saúde e riscos substituem o card e o nivel geral e recalculado", () => {
    const e = estadoTeste(); // backend: geral 1; noticias em 2
    const semNoticias = { ...e, setores: e.setores.filter((s) => s.chave !== "noticias") };
    const verde = ajustarEstado(semNoticias, { avisos: deAvisos(avisos({ nivel: 0, ativos: [] })),
      saude: deSaude(saudeCard({ nivel: 0, motivos: [] })), riscos: deRiscos(riscosCard({ nivel: 0, motivos: [] })) });
    expect(verde.setores.find((s) => s.chave === "avisos")).toMatchObject({ nivel: 0, rotulo: "Normal",
      resumo: "Nenhum aviso ativo na sua localização · fonte INMET" });
    expect(verde.geral).toBe(0); // o AMARELO do backend (ponto fixo) nao vale para este usuario
    const ris = ajustarEstado(semNoticias, { avisos: null, riscos: deRiscos(riscosCard()) });
    expect(ris.geral).toBe(3);
    expect(ris.setores.find((s) => s.chave === "riscos")).toMatchObject({ nivel: 3, rotulo: "Perigo",
      resumo: "1 sismo(s) em 24 h · 1 alerta(s) GDACS perto de você" });
  });
  it("sem dados mantem o backend; avisos sem cobertura viram SEM DADOS", () => {
    const e = estadoTeste();
    expect(ajustarEstado(e, { avisos: null, saude: null, riscos: null })).toBe(e);
    const fora = ajustarEstado(e, { avisos: deAvisos(avisos({ cobertura: false, fonte: null, nivel: 0 })) });
    expect(fora.setores.find((s) => s.chave === "avisos")).toMatchObject({ nivel: null, rotulo: "Sem dados" });
  });
  it("longe do ponto do servidor, card ainda sem resposta fica sem nivel (nunca o do .env)", () => {
    const e = estadoTeste();
    const longe = { lat: e.local.lat + 1, lon: e.local.lon };
    expect(outroPonto(e, null)).toBe(false);
    expect(outroPonto(e, { lat: e.local.lat + 0.005, lon: e.local.lon })).toBe(false);   // ~550 m: o mesmo lugar
    expect(outroPonto(e, longe)).toBe(true);
    const r = ajustarEstado(e, { avisos: null, riscos: deRiscos(riscosCard({ nivel: 0, motivos: [] })), noticias: null }, outroPonto(e, longe));
    expect(r.setores.find((s) => s.chave === "avisos")).toMatchObject({ nivel: null, rotulo: "Sem dados", resumo: AGUARDANDO_LUGAR });
    expect(r.setores.find((s) => s.chave === "noticias")?.nivel).toBeNull();   // o 2 do backend era de outro lugar
    expect(r.setores.find((s) => s.chave === "riscos")?.nivel).toBe(0);
    const voos = (x: typeof e) => x.setores.find((s) => s.chave === "voos");
    expect(voos(r)).toEqual(voos(e));                                          // fora de subs: continua o do backend
  });
  it("resumos de saúde e riscos com e sem blocos", () => {
    expect(resumoSaude(saudeCard())).toBe("Ar moderado (AQI 53) · calor moderado · dengue baixo · 1 surto(s) recente(s) no seu país");
    // dentro da cobertura do protocolo municipal de calor, ele substitui a regra generica da previsao
    expect(resumoSaude(saudeCard({ calor_oficial: { cobertura: true, nivel: 3, nivel_nome: "Alerta" } })))
      .toBe("Ar moderado (AQI 53) · protocolo de calor: Alerta · dengue baixo · 1 surto(s) recente(s) no seu país");
    const med = { ...saudeCard().medicamentos!, variacao_pct: -22 };
    expect(resumoSaude(saudeCard({ medicamentos: med, surtos: null }))).toBe("Ar moderado (AQI 53) · calor moderado · dengue baixo · farmácia municipal com 22% menos produtos");
    expect(resumoSaude(saudeCard({ fumaca: { provavel: true, incendio_km: 5, pm25: 50 }, calor: null, mosquitos: null, surtos: null })))
      .toBe("Ar moderado (AQI 53) · fumaça provável");
    expect(resumoSaude(saudeCard({ ar: null, surtos: null, calor: null, mosquitos: null }))).toBe("Sem dados de saúde para este ponto");
    expect(resumoRiscos(riscosCard({ sismos: null, desastres: null }))).toBe("Sem dados de riscos naturais para este ponto");
  });

  it("tempo substitui o card do backend (ponto do .env) pelo da posição do usuário", () => {
    expect(resumoTempo(tempoCard())).toBe("29 °C (parcialmente nublado) · sensação 33 °C · hoje 24–31 °C · chuva 20%");
    const vazio = tempoCard({ dias: [] });
    vazio.agora = { ...vazio.agora, temp: null };
    expect(resumoTempo(vazio)).toBe("Sem previsão do tempo para este ponto");
    const e = estadoTeste();
    const semNoticias = { ...e, setores: e.setores.filter((s) => s.chave !== "noticias") };
    const r = ajustarEstado(semNoticias, { clima: deTempo(tempoCard({ nivel: 2 })) });
    expect(r.setores.find((s) => s.chave === "clima")).toMatchObject({ nivel: 2, rotulo: "Alerta" });   // previsao: no maximo Alerta
    expect(r.geral).toBe(2);
    expect(deTempo({} as never)).toBeNull();                       // resposta malformada: fica o card do backend
  });

  it("conectividade usa nivel e resumo calculados para o ponto pelo backend", () => {
    const c = { agora: { ts: "x" }, nivel: 1, resumo: "5/5 destinos · perda 0% · Lisboa instável" } as never;
    expect(deConectividade(c)).toEqual({ nivel: 1, resumo: "5/5 destinos · perda 0% · Lisboa instável" });
    expect(deConectividade({ agora: null, nivel: null, resumo: null } as never)).toBeNull();   // sem medida: fica o backend
  });

  it("energia e água somam ao nivel e ao resumo do card de conectividade", () => {
    const c = { agora: { ts: "x" }, nivel: 0, resumo: "5/5 destinos · perda 0% · Ceará normal" } as never;
    expect(deConectividade(c, infraCard())).toEqual({ nivel: 0, resumo: "5/5 destinos · perda 0% · Ceará normal · energia CE normal · reservatórios 57%" });
    const queda = infraCard({ nivel: 2, energia: { ...infraCard().energia!, queda: 2, razao_pct: 64 } });
    expect(deConectividade(c, queda)).toEqual({ nivel: 2, resumo: "5/5 destinos · perda 0% · Ceará normal · energia CE 64% da programada · reservatórios 57%" });
    expect(resumoInfra(infraCard({ energia: { cobertura: false }, agua: { cobertura: false } }))).toBe("energia e água: fontes só cobrem o Brasil");
  });

  it("chuva do Cemaden entra no resumo de riscos", () => {
    expect(resumoRiscos(riscosCard({ chuva: chuvaCemaden() }))).toBe("1 sismo(s) em 24 h · chuva 65 mm em 24 h (Cemaden) · 1 alerta(s) GDACS perto de você");
  });
});

describe("mar e costa", () => {
  it("litoral substitui o card; interior oculta o card da barra e da visao geral", () => {
    const e = estadoTeste(); // setor 3 e o mar
    const litoral = ajustarEstado(e, { mar: deMar(marCosta({ nivel: 1, motivos: ["ressaca"] })) });
    expect(litoral.setores.find((s) => s.chave === "mar")).toMatchObject({ nivel: 1, rotulo: "Atenção" });
    const interior = ajustarEstado(e, { mar: deMar(marCosta({ litoral: false, serie: [], mares: [], proximas_mares: [] })) });
    expect(interior.setores.find((s) => s.chave === "mar")).toBeUndefined();
    expect(interior.setores).toHaveLength(e.setores.length - 1);
  });
  it("resumo", () => {
    expect(resumoMar(marCosta())).toBe("ondas 1.2 m · preamar 13:54 (+1.1 m) · água 30 °C · maré de sizígia");
    expect(resumoMar(marCosta({ litoral: false }))).toBe("Longe do mar: não se aplica");
  });
});
