// Guias offline do Modo Rua: curtos, do mais urgente ao menos, para ler em 30 segundos com o celular na mao.
// Orientacao geral de seguranca e Defesa Civil; nao substitui instrucao de autoridade local.
export const GUIAS = {
  apagao: {
    titulo: "Apagão",
    passos: [
      "Não é só onde você está quando energia e internet caem juntas na região: espere horas, não minutos.",
      "Economize bateria agora: brilho no mínimo, modo economia, feche aplicativos e use dados só para o essencial.",
      "Avise a família por SMS (gasta menos e costuma funcionar quando a internet cai).",
      "Sinais de trânsito apagados: cruzamento vira parada obrigatória. A pé, atravesse só com os carros parados.",
      "Saia de elevadores e metrô pelas saídas de emergência; não espere a energia voltar dentro deles.",
      "Antes de escurecer, vá para casa ou para um lugar conhecido e movimentado. Postos e hospitais costumam ter gerador.",
      "Em casa: desligue aparelhos da tomada (o retorno da energia pode queimá-los) e deixe uma lâmpada ligada para saber quando voltar.",
      "Rádio a pilha ou do carro (AM/FM) informa mesmo sem internet.",
    ],
  },
  transporte: {
    titulo: "Greve ou falta de transporte",
    passos: [
      "Decida cedo: quanto mais tarde, menos opções e menos luz. Veja abaixo quanto tempo falta para escurecer.",
      "Combine com alguém de confiança uma carona ou um ponto de encontro e mande sua posição por SMS.",
      "Táxi e aplicativo ficam caros e demorados: peça com antecedência e confira a placa antes de entrar.",
      "A pé, prefira avenidas iluminadas e movimentadas, mesmo que mais longas. Evite atalhos por lugares vazios.",
      "Se escurecer longe de casa, fique num lugar movimentado (posto 24 h, hospital, terminal com segurança) e peça busca.",
      "Celular guardado na rua; olhe o caminho antes de sair e use o fone só de um lado.",
    ],
  },
  anoitecer: {
    titulo: "Anoitecer longe de casa",
    passos: [
      "Compare o tempo a pé até em casa com o tempo até escurecer (acima). Se não der, mude o plano agora.",
      "Mande sua posição e o caminho que vai fazer para alguém, e combine avisar quando chegar.",
      "Ruas iluminadas e com comércio aberto; evite praças vazias, viadutos e terrenos baldios.",
      "Se sentir perigo, entre num estabelecimento aberto e peça ajuda. Polícia: 190.",
      "Use os pontos seguros da lista: posto 24 h, hospital, delegacia, estação.",
    ],
    rural: [
      "Compare o tempo de carro até em casa com o tempo até escurecer (acima). Se não der, mude o plano agora.",
      "Mande sua posição e o caminho para alguém, com a hora prevista de chegada.",
      "Estrada de terra à noite tem buracos, animais na pista e pouca sinalização: prefira a rodovia pavimentada, mesmo que mais longa.",
      "Não pegue atalho que você não conhece. Devagar e com farol baixo: animal na pista fica parado diante da luz alta.",
      "Se não der para chegar com luz, pare numa vila, posto ou casa com gente e peça para ficar ou para ligar por você.",
      "Polícia: 190. SAMU: 192.",
    ],
  },
  chuva: {
    titulo: "Chuva forte e alagamento",
    passos: [
      "Não atravesse rua ou passagem alagada, a pé ou de carro: 15 cm de água corrente derrubam uma pessoa.",
      "Fique longe de canais, córregos, encostas, árvores grandes e fios caídos.",
      "Abrigue-se num prédio firme e espere a chuva passar; ela costuma ser forte por pouco tempo.",
      "Raios: saia de áreas abertas e da beira da água; dentro de carro fechado é seguro.",
      "Defesa Civil: 199. Bombeiros: 193.",
    ],
  },
  calor: {
    titulo: "Calor",
    passos: [
      "Água aos poucos e sempre; evite álcool.",
      "Sombra e lugares com ar-condicionado (shopping, banco, igreja) entre 10 h e 16 h.",
      "Tontura, dor de cabeça forte, pele quente e seca ou confusão: procure atendimento (SAMU 192).",
    ],
  },
  sem_sinal: {
    titulo: "Sem internet ou bateria acabando",
    passos: [
      "Esta página funciona sem internet: casa, pontos seguros, pôr do sol e guias ficam no aparelho.",
      "SMS e ligação de emergência (190, 192, 193 e 112) costumam funcionar quando os dados móveis caem.",
      "Bateria baixa: anote num papel o endereço de casa e um telefone da família.",
      "Sem sinal nenhum: suba para um lugar mais alto ou aberto e tente de novo; mande SMS curto.",
      "Direção: o sol nasce a leste e se põe a oeste. A seta da casa usa a bússola do aparelho.",
    ],
    rural: [
      "Esta página funciona sem internet: casa, pontos seguros, pôr do sol e guias ficam no aparelho.",
      "No campo a cobertura acaba entre uma torre e outra: suba um morro ou volte até o último lugar em que havia sinal.",
      "Ligação de emergência (190, 192, 193 e 112) não precisa de crédito e costuma passar pela antena de outra operadora.",
      "Procurar sinal gasta bateria: deixe em modo avião e ligue só para tentar mandar um SMS curto.",
      "Bateria baixa: anote num papel o endereço de casa e um telefone da família.",
      "Direção: o sol nasce a leste e se põe a oeste. A seta da casa usa a bússola do aparelho.",
    ],
  },
  acesso_rural: {
    titulo: "Longe da cidade",
    passos: [
      "Antes de sair: tanque cheio, água, lanterna e bateria extra; diga a alguém o caminho e a hora em que pretende chegar.",
      "Hospital e polícia podem estar a dezenas de km: conte o tempo de carro (aba Perto), não a pé.",
      "Estrada de terra com chuva vira lama e atoleiro. Se a água cobre a estrada ou a ponte, não passe: espere ou volte.",
      "Sem sinal: vá até um ponto alto ou até a rodovia pavimentada mais próxima; SMS passa com sinal fraco.",
      "Atolou ou quebrou à noite: fique no carro com o pisca-alerta ligado; não caminhe no escuro por estrada que não conhece.",
      "Fumaça ou fogo no mato: saia pelo caminho por onde veio, contra o vento, nunca morro acima (o fogo sobe mais rápido).",
      "Picada de cobra ou escorpião: não corte, não chupe e não amarre; mantenha a pessoa parada e procure atendimento (SAMU 192).",
    ],
  },
};

export const ORDEM = ["apagao", "transporte", "anoitecer", "chuva", "calor", "sem_sinal"];

/** Passos do guia para o contexto: a variante rural quando existe, senao a comum. */
export function passosDe(chave, rural = false) {
  const g = GUIAS[chave];
  if (!g) return [];
  return rural && g.rural ? g.rural : g.passos;
}

/** Ordem da grade: "Longe da cidade" primeiro no rural, por ultimo na cidade. */
export function ordemPara(rural = false) {
  return rural ? ["acesso_rural", ...ORDEM] : [...ORDEM, "acesso_rural"];
}
