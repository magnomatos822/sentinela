// Procedimentos por tipo de problema (como a lista de verificacao dos avioes, organizada pelo problema): os mesmos guias
// do Modo Rua (crise/public/rua/guias.js), copiados porque o build do frontend so enxerga frontend/. As duas copias
// tem de ser iguais (guiasParidade.test.js). Orientacao geral de seguranca e Defesa Civil; nao substitui instrucao de
// autoridade local e nunca muda o nivel.
export interface Guia { titulo: string; passos: string[]; rural?: string[] }

export const GUIAS: Record<string, Guia> = {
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
  incendio: {
    titulo: "Incêndio e fumaça",
    passos: [
      "Afaste-se do fogo e da fumaça, nunca na direção deles; prefira áreas abertas ou já queimadas, asfalto e ruas largas.",
      "Fumaça densa: cubra nariz e boca com um pano úmido e fique abaixado, onde o ar é mais limpo.",
      "Em lugar fechado: feche portas e janelas, desligue o ar que puxa ar de fora e vede as frestas com panos molhados.",
      "De carro: janelas fechadas, ar na recirculação e faróis acesos; se a fumaça cobrir a estrada, não siga.",
      "Falta de ar, tosse forte ou dor no peito: procure atendimento (SAMU 192); crianças, idosos e quem tem asma primeiro.",
      "Fogo começando ou se aproximando de casas: Bombeiros 193, Defesa Civil 199.",
    ],
  },
  desordem: {
    titulo: "Ataques e desordem na cidade",
    passos: [
      "Se der, volte para casa agora, enquanto ainda há ônibus, comércio aberto e gente na rua.",
      "O transporte pode parar sem aviso: não conte com o último horário; combine carona ou táxi cedo.",
      "Evite ruas vazias, paradas de ônibus isoladas e veículos parados de forma estranha.",
      "Se não der para chegar, fique num lugar movimentado e com segurança (hospital, posto 24 h) e avise a família.",
      "Não espalhe boatos: confira os avisos da Secretaria de Segurança e da prefeitura.",
      "Perigo imediato: Polícia 190.",
    ],
  },
  protesto: {
    titulo: "Protesto violento",
    passos: [
      "Afaste-se da aglomeração e dos pontos de confronto; não vá ver nem filme de perto.",
      "Saia pelas ruas laterais, no sentido contrário ao movimento da multidão.",
      "Gás lacrimogêneo: afaste-se contra o vento, não esfregue os olhos e lave com água corrente.",
      "Preso na multidão: proteja o peito com os braços, fique de pé e siga o fluxo até uma saída lateral.",
      "Ruas bloqueadas e transporte desviado: planeje outro caminho e avise a família.",
      "Feridos: SAMU 192. Perigo imediato: Polícia 190.",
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
  gps: {
    titulo: "GPS errado (interferência)",
    passos: [
      "Com interferência, o mapa pode mostrar você em outro lugar ou pular de repente, sem nenhum aviso do celular.",
      "Confira a posição pelo que você vê: placas, nomes de rua, números das casas e lugares conhecidos.",
      "Desconfie de \"fora da rota\" ou de uma volta estranha pedida pela navegação: siga as placas para o destino.",
      "Antes de sair, olhe o caminho no mapa e anote as ruas principais e o sentido.",
      "Para pedir ajuda, diga o endereço ou um ponto de referência; a localização enviada pelo celular pode estar errada.",
      "A bússola do aparelho não depende do GPS: use-a para manter o sentido.",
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

/** Guias que fazem sentido no painel (anoitecer e acesso rural sao de quem esta na rua). */
export const GUIAS_PAINEL = ["apagao", "chuva", "incendio", "calor", "desordem", "protesto", "transporte", "sem_sinal", "gps"] as const;
export type GuiaPainel = (typeof GUIAS_PAINEL)[number];

/** Passos que falam da tela do celular (Modo Rua): escondidos no painel, onde nao fazem sentido. */
export const SO_NO_CELULAR = new Set([
  "Decida cedo: quanto mais tarde, menos opções e menos luz. Veja abaixo quanto tempo falta para escurecer.",
  "Esta página funciona sem internet: casa, pontos seguros, pôr do sol e guias ficam no aparelho.",
  "Direção: o sol nasce a leste e se põe a oeste. A seta da casa usa a bússola do aparelho.",
]);

/** Passos do guia como aparecem no painel. */
export const passosPainel = (chave: GuiaPainel) => GUIAS[chave].passos.filter((p) => !SO_NO_CELULAR.has(p));
